"""Bounded in-memory handles for resolved audio; never accepts a caller URL."""
import asyncio
import logging
import re
import secrets
import time
from urllib.parse import urljoin, urlsplit
from collections import OrderedDict

import anyio
import httpx
from fastapi.responses import JSONResponse
from media_response import TimedStreamResponse
from media_sandbox import egress_url
from resolver import valid_url

log = logging.getLogger('openmusic')
_handles = OrderedDict()
_slots = asyncio.Semaphore(6)
TTL = 3600
MAX_HANDLES = 64
MAX_BYTES = 64 * 1024 * 1024
MAX_SECONDS = 180
AUDIO_TYPES = {'audio/mp4', 'audio/webm', 'audio/mpeg', 'audio/aac', 'audio/ogg'}
RANGE = r'bytes=(?:[0-9]{1,10}-[0-9]{0,10}|-[0-9]{1,10})'
CONTENT_RANGE = r'bytes ([0-9]{1,10})-([0-9]{1,10})/([0-9]{1,10})'


def audio_length(response, requested):
    if (response.headers.get('content-type', '').split(';', 1)[0].strip().lower() not in AUDIO_TYPES
            or response.headers.get('content-encoding', 'identity').lower() != 'identity'):
        raise ValueError('Unexpected upstream audio format')
    length = response.headers.get('content-length')
    if length is not None:
        if not re.fullmatch(r'[0-9]{1,10}', length) or not 0 < int(length) <= MAX_BYTES:
            raise ValueError('Unexpected upstream audio length')
        length = int(length)
    if response.status_code == 206:
        match = re.fullmatch(CONTENT_RANGE, response.headers.get('content-range', ''))
        if requested is None or match is None:
            raise ValueError('Missing upstream audio range')
        start, end, size = map(int, match.groups())
        first, last = requested[6:].split('-')
        expected_start = int(first) if first else max(0, size - int(last))
        expected_end = min(size - 1, int(last)) if first and last else size - 1
        if not (0 <= start <= end < size <= MAX_BYTES and start == expected_start
                and end <= expected_end and (length is None or length == end - start + 1)):
            raise ValueError('Unexpected upstream audio range')
        length = end - start + 1
    elif 'content-range' in response.headers:
        raise ValueError('Unexpected upstream audio range')
    return length


def register_audio(url):
    if not valid_url(url):
        raise ValueError('Invalid resolved audio host')
    now = time.monotonic()
    for token, (_, expiry) in list(_handles.items()):
        if expiry <= now:
            del _handles[token]
    token = secrets.token_urlsafe(24)
    _handles[token] = (url, now + TTL)
    while len(_handles) > MAX_HANDLES:
        _handles.popitem(last=False)
    return f'/api/v1/audio/{token}'


def failure(status):
    return JSONResponse({'error': {'code': 'AUDIO_UNAVAILABLE', 'message': 'Please play this track again.'}}, status_code=status, headers={'Cache-Control': 'no-store'})


async def relay_audio(token, request):
    entry = _handles.get(token)
    if not entry or entry[1] <= time.monotonic():
        _handles.pop(token, None)
        return failure(410)
    byte_range = request.headers.get('range')
    if byte_range:
        if not re.fullmatch(RANGE, byte_range):
            return failure(416)
        first, last = byte_range[6:].split('-')
        if (first and int(first) >= MAX_BYTES
                or first and last and int(last) < int(first)
                or not first and not 0 < int(last) <= MAX_BYTES):
            return failure(416)
    if _slots.locked():
        return failure(429)
    await _slots.acquire()
    deadline = time.monotonic() + MAX_SECONDS
    client = None
    response = None
    accepted = False

    async def cleanup():
        with anyio.CancelScope(shield=True):
            try:
                if response is not None:
                    await response.aclose()
            finally:
                try:
                    if client is not None:
                        await client.aclose()
                finally:
                    _slots.release()

    url = entry[0]
    try:
        # Validate every redirect. The production proxy connects only to approved global IPs.
        client = httpx.AsyncClient(timeout=httpx.Timeout(20, connect=10), follow_redirects=False,
                                   trust_env=False, proxy=egress_url())
        # googlevideo URLs returned by yt-dlp are signed for a normal YouTube
        # client request. Supplying the same basic headers avoids an upstream
        # 403 when the relay itself is the HTTP client.
        headers = {
            'Accept-Encoding': 'identity',
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15'
                          'AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
            'Referer': 'music.youtube.com'
        }
        if byte_range:
            headers['Range'] = byte_range
        async with asyncio.timeout(min(25, MAX_SECONDS)):
            for hop in range(4):
                response = await client.send(client.build_request('GET', url, headers=headers), stream=True)
                if response.status_code not in (301, 302, 303, 307, 308):
                    break
                target = urljoin(url, response.headers.get('location', ''))
                if hop == 3 or not valid_url(target) or target == url:
                    break
                await response.aclose()
                url = target
        if response.status_code not in (200, 206):
            log.warning('Audio upstream returned HTTP %s from %s', response.status_code, urlsplit(url).hostname)
            return failure(416 if response.status_code == 416 else 502)
        length = audio_length(response, byte_range)
        accepted = True
    except (httpx.HTTPError, TimeoutError, ValueError) as exc:
        log.warning('Audio upstream failed: %s for %s', type(exc).__name__, urlsplit(url).hostname)
        return failure(502)
    finally:
        if not accepted:
            await cleanup()

    async def chunks():
        remaining = length if length is not None else MAX_BYTES
        async for chunk in response.aiter_raw(chunk_size=32768):
            if len(chunk) > remaining:
                raise OSError('Audio exceeded its byte limit')
            remaining -= len(chunk)
            yield chunk
        if length is not None and remaining:
            raise OSError('Incomplete upstream audio')

    output_headers = {key: response.headers[key] for key in ('content-type', 'content-range', 'accept-ranges')
                      if key in response.headers}
    if length is not None:
        output_headers['Content-Length'] = str(length)
    output_headers['Cache-Control'] = 'no-store'
    return TimedStreamResponse(chunks(), status_code=response.status_code, headers=output_headers,
                               close=cleanup, seconds=max(0, deadline - time.monotonic()))
