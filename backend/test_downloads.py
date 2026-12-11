from io import BytesIO
from urllib.parse import unquote
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import app
import downloads


TRACK = {'video_id': 'Abcdefghijk', 'title': 'Трек / live'}
MP3 = b'ID3 test fixture'


def test_download_encoder_falls_back_to_packaged_ffmpeg(monkeypatch):
    import imageio_ffmpeg

    monkeypatch.setattr(downloads.shutil, 'which', lambda name: None)
    monkeypatch.setattr(imageio_ffmpeg, 'get_ffmpeg_exe', lambda: '/bundled/ffmpeg')
    assert downloads.ffmpeg_path() == '/bundled/ffmpeg'


def test_download_retries_temporary_upstream_failure(monkeypatch, tmp_path):
    calls = []

    def run(command, timeout):
        calls.append(timeout)
        if len(calls) == 1:
            return 1, 'http error 403: forbidden'
        (tmp_path / 'audio.mp3').write_bytes(MP3)
        return 0, ''

    monkeypatch.setattr(downloads, 'run_download', run)
    track = downloads.DownloadTrack(**TRACK)
    output = downloads.convert_track(track, tmp_path, '/bundled/ffmpeg', timeout=75)
    assert output.read_bytes() == MP3
    assert len(calls) == 2
    assert 0 < calls[1] <= calls[0] <= 75


def test_download_attachments_preserve_archive_order_and_safe_names(monkeypatch):
    monkeypatch.setattr(downloads.shutil, 'which', lambda name: '/usr/bin/' + name)

    def convert(track, directory, ffmpeg, timeout):
        output = directory / 'audio.mp3'
        output.write_bytes(MP3)
        return output

    monkeypatch.setattr(downloads, 'convert_track', convert)
    with TestClient(app) as client:
        single = client.post('/api/v1/download/track', json=TRACK)
        archive = client.post('/api/v1/download/archive', json={
            'title': 'Альбом', 'tracks': [TRACK, {**TRACK, 'video_id': 'Lmnopqrstuv'}],
        })
    assert single.status_code == archive.status_code == 200
    assert single.headers['content-type'] == 'audio/mpeg'
    assert single.content == MP3
    assert unquote(single.headers['content-disposition']) == "attachment; filename*=UTF-8''Трек _ live.mp3"
    assert archive.headers['content-type'] == 'application/zip'
    assert unquote(archive.headers['content-disposition']) == "attachment; filename*=UTF-8''Альбом.zip"
    with ZipFile(BytesIO(archive.content)) as bundle:
        assert bundle.namelist() == ['01 - Трек _ live.mp3', '02 - Трек _ live.mp3']
        assert all(bundle.read(name) == MP3 for name in bundle.namelist())


def test_failed_archive_cleans_up_and_rejects_non_video_ids(monkeypatch):
    monkeypatch.setattr(downloads.shutil, 'which', lambda name: '/usr/bin/' + name)
    temporary_directories = set()

    def convert(track, directory, ffmpeg, timeout):
        temporary_directories.add(directory)
        if track.video_id != TRACK['video_id']:
            raise HTTPException(502, 'Track unavailable.')
        output = directory / 'audio.mp3'
        output.write_bytes(MP3)
        return output

    monkeypatch.setattr(downloads, 'convert_track', convert)
    with TestClient(app) as client:
        invalid = client.post('/api/v1/download/track', json={**TRACK, 'video_id': 'https://example.com'})
        failed = client.post('/api/v1/download/archive', json={
            'title': 'Album', 'tracks': [TRACK, {**TRACK, 'video_id': 'Lmnopqrstuv'}],
        })
    assert invalid.status_code == 422
    assert failed.status_code == 502
    assert failed.json()['error']['message'] == 'Track unavailable.'
    assert temporary_directories and not any(directory.exists() for directory in temporary_directories)
