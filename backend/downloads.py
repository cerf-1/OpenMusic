"""Prepare downloadable MP3 files and ZIP archives in temporary storage."""
import logging
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore
from time import monotonic
from typing import Annotated
from urllib.parse import quote
from zipfile import ZipFile

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.background import BackgroundTask

router = APIRouter(prefix='/api/v1/download')
log = logging.getLogger('openmusic')
slots = BoundedSemaphore(2)
MAX_TRACK_BYTES = 64 * 1024 * 1024
MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
MAX_TRACK_SECONDS = 75
MAX_ARCHIVE_SECONDS = 20 * 60

Title = Annotated[str, Field(min_length=1, max_length=300)]


class DownloadTrack(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    video_id: str = Field(pattern=r'^[A-Za-z0-9_-]{11}$')
    title: Title


class DownloadArchive(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    title: Title
    tracks: list[DownloadTrack] = Field(min_length=1, max_length=500)


def filename_stem(title):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', '_', title)
    # Limit bytes as well as characters for ZIP extraction on common filesystems.
    name = name.encode('utf-8')[:180].decode('utf-8', errors='ignore').strip(' .')
    if re.fullmatch(r'(?i)(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?', name):
        name = '_' + name
    return name or 'OpenMusic'


def ffmpeg_path():
    system_ffmpeg = shutil.which('ffmpeg')
    if system_ffmpeg:
        return system_ffmpeg
    try:
        from imageio_ffmpeg import get_ffmpeg_exe

        return get_ffmpeg_exe()
    except (ImportError, RuntimeError) as exc:
        raise HTTPException(503, 'Download encoder is unavailable. Install the backend requirements.') from exc


def run_download(command, timeout):
    with subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          start_new_session=os.name == 'posix') as process:
        try:
            _, stderr = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name == 'posix':
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            else:
                process.kill()
            process.communicate()
            raise
    return process.returncode, stderr.decode('utf-8', errors='replace').lower()


def convert_track(track, directory, ffmpeg, timeout):
    output = directory / 'audio.mp3'
    command = [
        sys.executable, '-m', 'yt_dlp', '--ignore-config', '--no-playlist',
        '--quiet', '--no-warnings', '--no-progress', '--no-continue', '--socket-timeout', '10',
        '--retries', '1', '--max-filesize', str(MAX_TRACK_BYTES),
        '--format', 'bestaudio[protocol=https]/bestaudio', '--extract-audio',
        '--audio-format', 'mp3', '--audio-quality', '192K',
        '--ffmpeg-location', ffmpeg,
        '--output', str(directory / 'audio.%(ext)s'), '--',
        f'https://www.youtube.com/watch?v={track.video_id}',
    ]
    deadline = monotonic() + timeout
    for attempt in range(2):
        remaining = deadline - monotonic()
        try:
            if remaining <= 0:
                raise subprocess.TimeoutExpired(command, timeout)
            status, details = run_download(command, remaining)
        except subprocess.TimeoutExpired:
            log.warning('MP3 preparation timed out for %s', track.video_id)
            raise HTTPException(504, f'Download timed out while preparing “{track.title}”.') from None
        if status == 0 and output.is_file() and output.stat().st_size > 0:
            if output.stat().st_size > MAX_TRACK_BYTES:
                raise HTTPException(413, f'“{track.title}” is too large to download.')
            return output
        # Report known upstream failures without printing yt-dlp's signed URLs.
        if any(reason in details for reason in ('video unavailable', 'video is unavailable', 'private video')):
            log.warning('YouTube track unavailable for download: %s', track.video_id)
            raise HTTPException(404, f'“{track.title}” is unavailable on YouTube.')
        if not re.search(r'http error (?:403|408|429|5\d\d)|timed? out|connection (?:reset|aborted|refused)|temporary failure|incomplete read', details):
            break
        log.warning('Temporary YouTube download failure for %s (attempt %s of 2)', track.video_id, attempt + 1)
    else:
        raise HTTPException(502, f'YouTube could not deliver “{track.title}”. Try again shortly.')
    log.warning('MP3 preparation failed for %s (status %s)', track.video_id, status)
    raise HTTPException(502, f'Could not prepare an MP3 for “{track.title}”.')


def prepare_download(title, tracks, *, archive=False):
    ffmpeg = ffmpeg_path()
    if not slots.acquire(blocking=False):
        raise HTTPException(429, 'Downloads are busy. Try again shortly.')
    temp = None
    try:
        temp = TemporaryDirectory(prefix='openmusic-download-')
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
                    bundle.write(audio, f'{index:02d} - {filename_stem(track.title)}.mp3')
                    audio.unlink()
                    if output.stat().st_size > MAX_ARCHIVE_BYTES:
                        raise HTTPException(413, 'The ZIP archive is too large to download.')
            extension, media_type = 'zip', 'application/zip'
        else:
            output = convert_track(tracks[0], directory, ffmpeg, MAX_TRACK_SECONDS)
            extension, media_type = 'mp3', 'audio/mpeg'
        name = quote(f'{filename_stem(title)}.{extension}', safe='')
        return FileResponse(
            output, media_type=media_type, background=BackgroundTask(temp.cleanup),
            headers={
                'Content-Disposition': f"attachment; filename*=UTF-8''{name}",
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
            },
        )
    except BaseException:
        if temp is not None:
            temp.cleanup()
        raise
    finally:
        slots.release()


@router.post('/track')
def download_track(track: DownloadTrack):
    return prepare_download(track.title, [track])


@router.post('/archive')
def download_archive(body: DownloadArchive):
    return prepare_download(body.title, body.tracks, archive=True)
