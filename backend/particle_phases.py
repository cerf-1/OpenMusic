"""Analyze a resolved track for the fullscreen effect without blocking playback."""

import asyncio
import json
import logging
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import httpx
from fastapi.responses import JSONResponse, StreamingResponse

from audio_relay import relay_audio

log = logging.getLogger('openmusic')
_slots = asyncio.Semaphore(2)
_MAX_BYTES = 24 * 1024 * 1024
_ANALYZER = Path(__file__).with_name('track_phases.py')


def _analyze(audio):
    with tempfile.NamedTemporaryFile() as source:
        source.write(audio)
        source.flush()
        result = subprocess.run(
            [sys.executable, str(_ANALYZER), '--max-seconds', '720', source.name],
            capture_output=True, check=True, timeout=22,
        )
    return json.loads(result.stdout)


async def track_phases_endpoint(token, request):
    if _slots.locked():
        return JSONResponse({'segments': []}, status_code=503)

    async with _slots:
        try:
            async with asyncio.timeout(25):
                # The media CDN throttles full requests without a Range header.
                stream = await relay_audio(token, request, range_override='bytes=0-')
                if not isinstance(stream, StreamingResponse):
                    return stream
                try:
                    size = int(stream.headers.get('content-length', 0))
                    if stream.status_code == 206:
                        span = re.fullmatch(r'bytes 0-(\d+)/(\d+)', stream.headers.get('content-range', ''))
                        if not span or int(span[1]) + 1 != int(span[2]):
                            return JSONResponse({'segments': []}, status_code=502)
                        size = int(span[2])
                    if size > _MAX_BYTES:
                        return JSONResponse({'segments': []}, status_code=413)
                    audio = bytearray()
                    async for chunk in stream.body_iterator:
                        if len(audio) + len(chunk) > _MAX_BYTES:
                            return JSONResponse({'segments': []}, status_code=413)
                        audio.extend(chunk)
                    if size and len(audio) != size:
                        return JSONResponse({'segments': []}, status_code=502)
                finally:
                    await stream.body_iterator.aclose()
                    await stream.background()
            phases = await asyncio.to_thread(_analyze, audio)
        except (TimeoutError, subprocess.SubprocessError, httpx.HTTPError, OSError, ValueError) as exc:
            log.info('Track phase analysis unavailable: %s', type(exc).__name__)
            return JSONResponse({'segments': []}, status_code=502)

    return JSONResponse(phases, headers={'Cache-Control': 'private, max-age=3600'})
