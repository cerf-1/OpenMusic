"""Admission controls and response policy for the public API."""
import asyncio
import re
from urllib.parse import urlsplit
from collections import OrderedDict
from time import monotonic

from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders

BODY_BYTES = 1024 * 1024
BODY_SECONDS = 10
BODY_READERS = 24
MEDIA_JOBS = 4
IMAGE_HOSTS = (
    'i.ytimg.com', 'yt3.googleusercontent.com', 'lh3.googleusercontent.com',
    'lh3.ggpht.com', 'yt3.ggpht.com', 't.me', 'cdn1.telegram-cdn.org',
    'cdn2.telegram-cdn.org', 'cdn3.telegram-cdn.org', 'cdn4.telegram-cdn.org',
    'cdn5.telegram-cdn.org',
    'cdn1.telesco.pe', 'cdn2.telesco.pe', 'cdn3.telesco.pe', 'cdn4.telesco.pe', 'cdn5.telesco.pe',
)
PUBLIC_MEDIA = {
    '/resolve', '/search', '/artist', '/artist/catalog', '/lyrics', '/discovery',
    '/recommendations', '/download/track', '/download/archive',
}


def safe_image(value, *, local=True):
    if not isinstance(value, str) or re.search(r'[\\\s\x00-\x1f]', value):
        return None
    if local and re.fullmatch(r'\./assets/[a-z0-9-]+\.(jpg|png)', value):
        return value
    try:
        url = urlsplit(value)
        if (url.scheme == 'https' and url.hostname in IMAGE_HOSTS
                and url.username is None and url.password is None and url.port in (None, 443)):
            return value
    except ValueError:
        pass
    return None


def response_error(code, message, status, headers=None):
    return JSONResponse({'error': {'code': code, 'message': message}}, status_code=status,
                        headers={'Cache-Control': 'no-store', **(headers or {})})


class TokenBuckets:
    def __init__(self, burst, per_second, per_ip, ip_per_second):
        self.burst = burst
        self.rate = per_second
        self.per_ip = per_ip
        self.ip_rate = ip_per_second
        self.clients = OrderedDict()
        self.global_bucket = (burst, monotonic())

    def take(self, ip):
        now = monotonic()
        tokens, at = self.global_bucket
        total = min(self.burst, tokens + (now - at) * self.rate)
        if total < 1:
            return False
        tokens, at = self.clients.pop(ip, (self.per_ip, now))
        local = min(self.per_ip, tokens + (now - at) * self.ip_rate)
        allowed = local >= 1
        self.clients[ip] = (local - int(allowed), now)
        if len(self.clients) > 4096:
            self.clients.popitem(last=False)
        self.global_bucket = (total - int(allowed), now)
        return allowed


def browser_headers(production):
    images = ' '.join('https://' + host for host in IMAGE_HOSTS)
    connect = "'self'" if production else "'self' http://127.0.0.1:8000 http://localhost:8000"
    headers = {
        'Content-Security-Policy': (
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            f"font-src https://fonts.gstatic.com; img-src 'self' data: {images}; "
            f"connect-src {connect}; media-src 'self' blob: https://*.googlevideo.com; "
            "manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
        ),
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
    }
    if production:
        headers['Strict-Transport-Security'] = 'max-age=31536000'
    return headers


class RequestBudget:
    """Count ASGI body bytes before parsing, including requests using chunked framing."""

    def __init__(self, app):
        self.app = app
        self.readers = 0
        self.media = TokenBuckets(120, 10, 40, 4)
        self.audio = TokenBuckets(120, 15, 30, 5)
        self.oauth_start = TokenBuckets(60, 2, 15, 1 / 3)
        self.oauth_callback = TokenBuckets(60, 2, 25, 1 / 2)

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or not scope['path'].startswith('/api/v1/'):
            await self.app(scope, receive, send)
            return
        path = scope['path'][len('/api/v1'):]
        quota = None
        if scope['method'] != 'OPTIONS':
            if path in PUBLIC_MEDIA:
                quota = self.media
            elif path.startswith('/audio/'):
                quota = self.audio
            elif path == '/auth/telegram/start':
                quota = self.oauth_start
            elif path == '/auth/telegram/callback':
                quota = self.oauth_callback
        ip = (scope.get('client') or ('unknown',))[0]
        if quota and not quota.take(ip):
            await response_error('RATE_LIMIT', 'Too many requests. Try again shortly.', 429,
                                 {'Retry-After': '3'})(scope, receive, send)
            return
        if scope['method'] not in ('POST', 'PUT', 'PATCH', 'DELETE'):
            await self.app(scope, receive, send)
            return
        headers = dict(scope['headers'])
        length = headers.get(b'content-length', b'0')
        if len(length) > 16 or not length.isdigit() or int(length) > BODY_BYTES:
            await self.reject_body(scope, receive, send)
            return
        if self.readers >= BODY_READERS:
            await response_error('SERVER_BUSY', 'Server is busy. Try again shortly.', 503,
                                 {'Retry-After': '3'})(scope, receive, send)
            return
        self.readers += 1
        body = bytearray()
        try:
            async with asyncio.timeout(BODY_SECONDS):
                while True:
                    message = await receive()
                    if message['type'] == 'http.disconnect':
                        return
                    chunk = message.get('body', b'')
                    if len(chunk) > BODY_BYTES - len(body):
                        await self.reject_body(scope, receive, send)
                        return
                    body.extend(chunk)
                    if not message.get('more_body'):
                        break
        except TimeoutError:
            await response_error('BODY_TIMEOUT', 'The request body timed out.', 408)(scope, receive, send)
            return
        finally:
            self.readers -= 1

        async def replay():
            nonlocal body
            if body is None:
                return await receive()
            message = {'type': 'http.request', 'body': bytes(body), 'more_body': False}
            body = None
            return message

        await self.app(scope, replay, send)

    @staticmethod
    async def reject_body(scope, receive, send):
        await response_error('BODY_TOO_LARGE', 'Request body is too large.', 413)(scope, receive, send)


class MediaBusy(Exception):
    pass


class MediaBudget:
    def __init__(self):
        self.active = set()

    async def run(self, fn, *args, **kwargs):
        # No pending queue: new work is rejected before entering the default executor.
        if len(self.active) >= MEDIA_JOBS:
            raise MediaBusy
        job = asyncio.create_task(asyncio.to_thread(fn, *args, **kwargs))
        self.active.add(job)
        job.add_done_callback(self.finished)
        return await asyncio.shield(job)

    def finished(self, job):
        self.active.discard(job)
        if not job.cancelled():
            job.exception()


class BrowserHeaders:
    def __init__(self, app, production):
        self.app = app
        self.headers = browser_headers(production)

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            await self.app(scope, receive, send)
            return
        private = scope['path'].startswith(('/api/v1/auth', '/api/v1/likes', '/api/v1/follows',
                                           '/api/v1/playlists', '/api/v1/listening'))

        async def decorate(message):
            if message['type'] == 'http.response.start':
                headers = MutableHeaders(scope=message)
                headers.update(self.headers)
                if private:
                    headers['Cache-Control'] = 'no-store'
            await send(message)

        await self.app(scope, receive, decorate)
