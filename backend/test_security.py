import asyncio
from functools import partial
from threading import Event

import httpx
import pytest
from fastapi.testclient import TestClient

import app
import audio_relay
import security
from media_sandbox import allowed_destination, global_address
from media_response import TimedFileResponse


def test_rejects_chunked_oversize_and_decorates_errors(monkeypatch):
    monkeypatch.setattr(security, 'BODY_BYTES', 24)
    with TestClient(app.app) as client:
        response = client.post('/api/v1/search', content=iter([b'{"query":"', b'a' * 24, b'"}']))
        assert response.status_code == 413
        assert response.headers['x-frame-options'] == 'DENY'
        assert "frame-ancestors 'none'" in response.headers['content-security-policy']
        assert client.get('/missing-page').headers['x-content-type-options'] == 'nosniff'


def test_media_budget_does_not_enqueue_or_release_on_cancel(monkeypatch):
    monkeypatch.setattr(security, 'MEDIA_JOBS', 1)
    finish = Event()
    started = Event()

    def work():
        started.set()
        assert finish.wait(3)

    async def verify():
        budget = security.MediaBudget()
        waiter = asyncio.create_task(budget.run(work))
        try:
            assert await asyncio.to_thread(started.wait, 1)
            waiter.cancel()
            with pytest.raises(asyncio.CancelledError):
                await waiter
            with pytest.raises(security.MediaBusy):
                await budget.run(lambda: None)
        finally:
            finish.set()
            await asyncio.gather(*budget.active)
        assert await budget.run(lambda: 42) == 42

    asyncio.run(verify())


def test_egress_does_not_allow_private_mapped_or_link_local_addresses():
    assert allowed_destination('rr1.googlevideo.com')
    assert not allowed_destination('www.youtube.com.example.test')
    assert global_address('8.8.8.8')
    assert global_address('2607:f8b0:4002:c03::64')
    for address in ('127.0.0.1', '10.0.0.1', '100.64.0.1', '169.254.169.254', '224.0.0.1',
                    '::1', '::ffff:127.0.0.1', 'fe80::a', 'fc00::a', 'ff02::1', '64:ff9b::a00:1'):
        assert not global_address(address)


@pytest.mark.parametrize('headers', [
    {'Content-Type': 'text/html', 'Content-Length': '1'},
    {'Content-Type': 'audio/mp4', 'Content-Length': str(64 * 1024 ** 2 + 1)},
    {'Content-Type': 'audio/mp4', 'Content-Encoding': 'gzip', 'Content-Length': '1'},
])
def test_audio_rejects_unexpected_upstream_before_sending(monkeypatch, headers):
    transport = httpx.MockTransport(lambda request: httpx.Response(200, headers=headers, content=b'a'))
    monkeypatch.setattr(audio_relay.httpx, 'AsyncClient', partial(httpx.AsyncClient, transport=transport))
    with TestClient(app.app) as client:
        url = audio_relay.register_audio('https://rr1.googlevideo.com/videoplayback')
        assert client.get(url).status_code == 502
        assert audio_relay._slots._value == 6


def test_file_cleanup_runs_on_failed_send(tmp_path):
    path = tmp_path / 'media.zip'
    path.write_bytes(b'zip')

    async def failed_send(message):
        raise OSError('socket closed')

    async def receive():
        await asyncio.Future()

    response = TimedFileResponse(path, close=path.unlink, seconds=3)
    scope = {'type': 'http', 'method': 'POST', 'headers': [], 'extensions': {}}
    with pytest.raises(ExceptionGroup) as failure:
        asyncio.run(response(scope, receive, failed_send))
    assert isinstance(failure.value.exceptions[0], OSError)
    assert not path.exists()
