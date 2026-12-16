"""Bound the preparation, disk use, lifetime and delivery of MP3/ZIP downloads."""
from contextlib import contextmanager
import logging
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory, gettempdir
from threading import BoundedSemaphore
from time import monotonic
from typing import Annotated
from urllib.parse import quote
from zipfile import ZipFile

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from media_response import TimedFileResponse
from media_sandbox import ENCODER_VERSION, checked_tool, run_media

router = APIRouter(prefix='/api/v1/download')
log = logging.getLogger('openmusic')
preparation = BoundedSemaphore(2)
delivery = BoundedSemaphore(2)
reservations = BoundedSemaphore(2)
MAX_TRACK_BYTES = 48 * 1024 * 1024
MAX_ARCHIVE_BYTES = 192 * 1024 * 1024
MAX_TRACK_SECONDS = 45
MAX_ARCHIVE_SECONDS = 120
MAX_DELIVERY_SECONDS = 120
# At most two reservations. Each holds an archive and one input/output pair.
DISK_RESERVATION = MAX_ARCHIVE_BYTES + 2 * MAX_TRACK_BYTES
_spool = None

Title = Annotated[str, Field(min_length=1, max_length=300)]


@contextmanager
def download_spool():
    global _spool
    import fcntl

    root = Path(os.environ.get('OPENMUSIC_SPOOL', '/var/spool/openmusic')).resolve(strict=True)
    with (root / '.lock').open('a') as lock:
        # The production mount is isolated to the systemd service. This also enforces one API worker.
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for directory in root.glob('openmusic-download-*'):
            if directory.is_dir() and not directory.is_symlink() and directory.stat().st_uid == os.getuid():
                shutil.rmtree(directory)
        if shutil.disk_usage(root).free < 2 * DISK_RESERVATION:
            raise RuntimeError('Download spool has insufficient reserved space')
        _spool = root
        try:
            yield
        finally:
            _spool = None


class DownloadTrack(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    video_id: str = Field(pattern=r'^[A-Za-z0-9_-]{11}$')
    title: Title


class DownloadArchive(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    title: Title
    tracks: list[DownloadTrack] = Field(min_length=1, max_length=24)


def filename_stem(title):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', '_', title)
    name = name.encode('utf-8')[:180].decode('utf-8', errors='ignore').strip(' .')
    if re.fullmatch(r'(?i)(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?', name):
        name = '_' + name
    return name or 'OpenMusic'


def ffmpeg_path():
    try:
        return checked_tool('ffmpeg', ENCODER_VERSION)
    except (OSError, RuntimeError, subprocess.SubprocessError, IndexError):
        raise HTTPException(503, f'Download encoder is unavailable. Install FFmpeg {ENCODER_VERSION}.') from None


def convert_track(track, directory, ffmpeg, timeout):
    with TemporaryDirectory(prefix='track-', dir=directory) as work:
        scratch = Path(work)
        command = [
            '--ignore-config', '--no-playlist', '--quiet', '--no-warnings', '--no-progress',
            '--no-continue', '--no-cache-dir', '--socket-timeout', '8', '--retries', '1',
            '--max-filesize', str(MAX_TRACK_BYTES),
            '--format', 'bestaudio[protocol=https][ext=m4a]/bestaudio[protocol=https][ext=webm]',
            '--output', str(scratch / 'input.%(ext)s'), '--',
            f'https://www.youtube.com/watch?v={track.video_id}',
        ]
        deadline = monotonic() + timeout
        try:
            for attempt in range(2):
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(command, timeout)
                status, _, details = run_media('download', command, remaining, max_file=MAX_TRACK_BYTES,
                                                folder=scratch)
                if status == 0:
                    break
                if any(reason in details for reason in ('video unavailable', 'video is unavailable', 'private video')):
                    raise HTTPException(404, f'“{track.title}” is unavailable on YouTube.')
                if not re.search(r'http error (?:403|408|429|5\d\d)|timed? out|connection (?:reset|aborted|refused)|temporary failure|incomplete read', details):
                    break
                log.warning('Temporary YouTube download failure for %s (attempt %s of 2)', track.video_id, attempt + 1)

            inputs = [path for path in (scratch / 'input.m4a', scratch / 'input.webm')
                      if path.is_file() and not path.is_symlink()]
            if status or len(inputs) != 1 or not 0 < inputs[0].stat().st_size <= MAX_TRACK_BYTES:
                raise HTTPException(502, f'Could not download “{track.title}”.')

            output = scratch / 'output.mp3'
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise subprocess.TimeoutExpired(command, timeout)
            status, _, _ = run_media('encode', [
                '-nostdin', '-hide_banner', '-loglevel', 'error', '-threads', '1',
                '-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm',
                '-i', str(inputs[0]), '-map', '0:a:0', '-map_metadata', '-1', '-vn',
                '-threads', '1', '-codec:a', 'libmp3lame', '-b:a', '192k',
                '-fs', str(MAX_TRACK_BYTES), '-f', 'mp3', str(output),
            ], remaining, max_file=MAX_TRACK_BYTES, folder=scratch, ffmpeg=ffmpeg)
        except subprocess.TimeoutExpired:
            log.warning('MP3 preparation timed out for %s', track.video_id)
            raise HTTPException(504, f'Download timed out while preparing “{track.title}”.') from None
        if status or output.is_symlink() or not output.is_file() or output.stat().st_size == 0:
            raise HTTPException(502, f'Could not prepare an MP3 for “{track.title}”.')
        if output.stat().st_size >= MAX_TRACK_BYTES:
            raise HTTPException(413, f'“{track.title}” is too large to download.')
        return output.rename(directory / 'audio.mp3')


def prepare_download(title, tracks, *, archive=False):
    busy = HTTPException(429, 'Downloads are busy. Try again shortly.', headers={'Retry-After': '5'})
    if not reservations.acquire(blocking=False):
        raise busy
    if not preparation.acquire(blocking=False):
        reservations.release()
        raise busy
    temp = None
    sending = False

    def close():
        try:
            temp.cleanup()
        finally:
            delivery.release()
            reservations.release()

    try:
        ffmpeg = ffmpeg_path()
        spool = _spool or Path(gettempdir())
        if shutil.disk_usage(spool).free < 2 * DISK_RESERVATION:
            raise HTTPException(503, 'Download storage is temporarily unavailable.')
        temp = TemporaryDirectory(prefix='openmusic-download-', dir=spool)
        directory = Path(temp.name)
        if archive:
            output = directory / 'tracks.zip'
            deadline = monotonic() + MAX_ARCHIVE_SECONDS
            with ZipFile(output, 'w') as bundle:
                for index, track in enumerate(tracks, 1):
                    remaining = deadline - monotonic()
                    if remaining <= 0:
                        raise HTTPException(504, 'ZIP preparation timed out.')
                    audio = convert_track(track, directory, ffmpeg, min(remaining, MAX_TRACK_SECONDS))
                    # Reserve ZIP headers and the full central directory before writing.
                    if output.stat().st_size + audio.stat().st_size + 1024 * len(tracks) > MAX_ARCHIVE_BYTES:
                        raise HTTPException(413, 'The ZIP archive is too large to download.')
                    bundle.write(audio, f'{index:02d} - {filename_stem(track.title)}.mp3')
                    audio.unlink()
            extension, media_type = 'zip', 'application/zip'
        else:
            output = convert_track(tracks[0], directory, ffmpeg, MAX_TRACK_SECONDS)
            extension, media_type = 'mp3', 'audio/mpeg'
        name = quote(f'{filename_stem(title)}.{extension}', safe='')
        if not delivery.acquire(blocking=False):
            raise busy
        try:
            response = TimedFileResponse(output, media_type=media_type, close=close, seconds=MAX_DELIVERY_SECONDS,
                                         headers={'Content-Disposition': f"attachment; filename*=UTF-8''{name}",
                                                  'Cache-Control': 'no-store'})
        except BaseException:
            delivery.release()
            raise
        sending = True
        return response
    finally:
        preparation.release()
        if not sending:
            try:
                if temp is not None:
                    temp.cleanup()
            finally:
                reservations.release()


@router.post('/track')
def download_track(track: DownloadTrack):
    return prepare_download(track.title, [track])


@router.post('/archive')
def download_archive(body: DownloadArchive):
    return prepare_download(body.title, body.tracks, archive=True)
