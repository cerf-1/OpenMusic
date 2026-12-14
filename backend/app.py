"""Local API. Each resolve runs in a disposable process with a hard deadline."""
import asyncio
import logging
import multiprocessing
import os
import signal
import re
import time
from collections import OrderedDict

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi import HTTPException
from pathlib import Path
from typing import Annotated, Literal
import pymysql
import settings
from accounts import router as accounts_router
from library import router as library_router
from pydantic import BaseModel, ConfigDict, model_validator, Field
from resolver import resolve, search, search_video_id, ResolveError
from artists import get_artist, get_artist_catalog
from lyrics import get_timed_lyrics
from recommendations import ALBUM_ID, LIMIT, get_discovery, get_recommendations
from audio_relay import register_audio, relay_audio
from downloads import router as downloads_router

class RedactOAuthQuery(logging.Filter):
    def filter(self, record):
        # Uvicorn logs request targets including query strings by default.
        if isinstance(record.args, tuple) and len(record.args) == 5:
            args = list(record.args)
            if isinstance(args[2], str) and args[2].startswith('/api/v1/auth/telegram/callback'):
                args[2] = args[2].split('?', 1)[0]
                record.args = tuple(args)
        return True


logging.getLogger('uvicorn.access').addFilter(RedactOAuthQuery())
log = logging.getLogger('openmusic')
app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=settings.ALLOWED_ORIGINS, allow_credentials=True, allow_methods=['POST', 'GET', 'PUT', 'DELETE'], allow_headers=['Content-Type', 'Range', 'X-CSRF-Token'], expose_headers=['Content-Length', 'Content-Range', 'Accept-Ranges', 'Content-Disposition'])
app.include_router(accounts_router)
app.include_router(library_router)
app.include_router(downloads_router)


@app.middleware('http')
async def private_responses(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(('/api/v1/auth', '/api/v1/likes', '/api/v1/follows',
                                    '/api/v1/playlists', '/api/v1/listening')):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['Referrer-Policy'] = 'no-referrer'
    return response


@app.exception_handler(pymysql.MySQLError)
async def database_unavailable(request: Request, exc):
    return error('DATABASE_UNAVAILABLE', 'The database is temporarily unavailable. Try again later.', 503)


@app.exception_handler(HTTPException)
async def account_error(request: Request, exc):
    return error('AUTH_REQUIRED' if exc.status_code == 401 else 'REQUEST_FAILED', exc.detail, exc.status_code)


class ResolveRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    query: str | None = None
    video_id: str | None = None

    @model_validator(mode='after')
    def validate_request(self):
        if len(self.model_fields_set) != 1 or (self.query is None) == (self.video_id is None):
            raise ValueError('exactly one field required')
        if self.query is not None:
            self.query = self.query.strip()
            if not 1 <= len(self.query) <= 300:
                raise ValueError('invalid query')
        if self.video_id is not None and not re.fullmatch(r'[A-Za-z0-9_-]{11}', self.video_id):
            raise ValueError('invalid video id')
        return self


def error(code, message, status):
    return JSONResponse({'error': {'code': code, 'message': message}}, status_code=status, headers={'Cache-Control': 'no-store'})


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    return error('INVALID_REQUEST', 'Invalid request.', 422)


def worker(conn, query, video_id, page=None, artist_request=None, recommendation_request=None,
           discovery_request=None, lyrics_video_id=None, search_mode='songs', artist_catalog_request=None):
    if os.name == 'posix':
        os.setsid()
    try:
        if artist_catalog_request is not None:
            result = get_artist_catalog(**artist_catalog_request)
        elif lyrics_video_id is not None:
            result = get_timed_lyrics(lyrics_video_id)
        elif discovery_request is not None:
            result = get_discovery(**discovery_request)
        elif recommendation_request is not None:
            result = get_recommendations(**recommendation_request)
        elif artist_request is not None:
            result = get_artist(**artist_request)
        elif page is not None:
            result = search(query, page, search_mode)
        else:
            result = resolve(query, video_id)
        conn.send(('ok', result))
    except ResolveError as exc:
        log.warning('Resolve failed: %s', exc.code)
        conn.send(('error', (exc.code, exc.message)))
    except Exception as exc:
        log.warning('Resolve failed: %s', type(exc).__name__)
        failure = ('ARTIST_UNAVAILABLE', 'Could not load the artist profile') if artist_request is not None else ('RESOLVE_FAILED', 'Could not load track details.')
        conn.send(('error', failure))
    finally:
        conn.close()


def run_resolve(query, video_id, timeout=30, page=None, artist_request=None, recommendation_request=None,
                discovery_request=None, lyrics_video_id=None, search_mode='songs', artist_catalog_request=None):
    ctx = multiprocessing.get_context('spawn')
    parent, child = ctx.Pipe(duplex=False)
    process = ctx.Process(target=worker, args=(child, query, video_id, page, artist_request,
                                              recommendation_request, discovery_request, lyrics_video_id, search_mode, artist_catalog_request))
    start = time.monotonic()
    try:
        process.start()
        child.close()
        if parent.poll(max(0, timeout - (time.monotonic() - start))):
            try:
                return parent.recv()
            except EOFError:
                return ('error', ('RESOLVE_FAILED', 'Could not load track details.'))
        log.warning('Resolve timed out')
        return ('error', ('RESOLVE_TIMEOUT', 'The request timed out.'))
    finally:
        parent.close()
        child.close()
        if process.pid is not None:
            if process.is_alive():
                if os.name == 'posix':
                    try:
                        os.killpg(process.pid, signal.SIGTERM)
                    except ProcessLookupError:
                        process.terminate()
                else:
                    process.terminate()
            process.join(timeout=1)
            if process.is_alive():
                process.kill()
                process.join()


@app.post('/api/v1/resolve')
async def resolve_endpoint(body: ResolveRequest):
    kind, result = await asyncio.to_thread(run_resolve, body.query, body.video_id)
    if kind == 'ok':
        result['audio_path'] = register_audio(result['stream_url'])
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    code, message = result
    return error(code, message, 404 if code == 'TRACK_NOT_FOUND' else 504 if code == 'RESOLVE_TIMEOUT' else 502)


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    query: str
    page: int = Field(default=1, ge=1, le=100)
    mode: Literal['songs', 'videos', 'artists', 'albums'] = 'songs'

    @model_validator(mode='after')
    def validate_query(self):
        self.query = self.query.strip()
        if not 1 <= len(self.query) <= 300:
            raise ValueError('invalid query')
        return self


SEARCH_CACHE_SIZE = 256
SEARCH_CACHE_TTL = 15 * 60
EMPTY_SEARCH_CACHE_TTL = 30
search_cache = OrderedDict()
pending_searches = {}


async def fetch_search_page(query, page, mode, key):
    try:
        kind, result = await asyncio.to_thread(run_resolve, query, None, page=page, search_mode=mode)
        if kind == 'ok':
            ttl = SEARCH_CACHE_TTL if result['items'] else EMPTY_SEARCH_CACHE_TTL
            search_cache[key] = (time.monotonic() + ttl, result)
            if len(search_cache) > SEARCH_CACHE_SIZE:
                search_cache.popitem(last=False)
        return kind, result
    finally:
        pending_searches.pop(key, None)


@app.post('/api/v1/search')
async def search_endpoint(body: SearchRequest):
    video_id = search_video_id(body.query) if body.mode in ('songs', 'videos') else None
    key = ('video', video_id, body.page) if video_id else (body.mode, ' '.join(body.query.lower().split()), body.page)
    cached = search_cache.pop(key, None)
    if cached is not None and cached[0] > time.monotonic():
        search_cache[key] = cached
        return JSONResponse(cached[1], headers={'Cache-Control': 'no-store'})

    pending = pending_searches.get(key)
    if pending is None:
        pending = asyncio.create_task(fetch_search_page(body.query, body.page, body.mode, key))
        pending_searches[key] = pending
    # A cancelled waiter must not interrupt a search shared with other requests.
    kind, result = await asyncio.shield(pending)
    if kind == 'ok':
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    code, message = result
    return error(code, message, 504 if code == 'RESOLVE_TIMEOUT' else 502)


class VideoRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_strip_whitespace=True)
    video_id: str = Field(pattern=r'^[A-Za-z0-9_-]{11}$')
    expanded: bool = False


class RecommendationRequest(VideoRequest):
    pass


recommendation_slots = asyncio.Semaphore(2)


@app.post('/api/v1/recommendations')
async def recommendations_endpoint(body: RecommendationRequest):
    try:
        await asyncio.wait_for(recommendation_slots.acquire(), timeout=2)
    except TimeoutError:
        return JSONResponse({'items': []}, headers={'Cache-Control': 'no-store'})
    try:
        kind, result = await asyncio.to_thread(
            run_resolve, None, None, timeout=8, recommendation_request=body.model_dump(exclude_defaults=True)
        )
    finally:
        recommendation_slots.release()
    return JSONResponse(result if kind == 'ok' else {'items': []}, headers={'Cache-Control': 'no-store'})


lyrics_slots = asyncio.Semaphore(2)


@app.post('/api/v1/lyrics')
async def lyrics_endpoint(body: VideoRequest):
    try:
        await asyncio.wait_for(lyrics_slots.acquire(), timeout=2)
    except TimeoutError:
        return error('LYRICS_UNAVAILABLE', 'Could not load lyrics.', 503)
    try:
        kind, result = await asyncio.to_thread(run_resolve, None, None, timeout=9, lyrics_video_id=body.video_id)
    finally:
        lyrics_slots.release()
    if kind == 'ok':
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    return error('LYRICS_UNAVAILABLE', 'Could not load lyrics.', 504 if result[0] == 'RESOLVE_TIMEOUT' else 502)


class ArtistRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    name: str = Field(min_length=1, max_length=300)
    browse_id: str | None = Field(default=None, pattern=r'^UC[A-Za-z0-9_-]{22}$')

    @model_validator(mode='after')
    def validate_name(self):
        self.name = self.name.strip()
        if not self.name:
            raise ValueError('invalid artist name')
        return self


class DiscoveryRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    artists: list[ArtistRequest] = Field(max_length=24)
    album_ids: list[Annotated[str, Field(pattern=f'^{ALBUM_ID.pattern}$')]] = Field(max_length=LIMIT)


discovery_slots = asyncio.Semaphore(2)


@app.post('/api/v1/discovery')
async def discovery_endpoint(body: DiscoveryRequest):
    empty = {'artists': [], 'albums': []}
    try:
        await asyncio.wait_for(discovery_slots.acquire(), timeout=2)
    except TimeoutError:
        return JSONResponse(empty, headers={'Cache-Control': 'no-store'})
    try:
        kind, result = await asyncio.to_thread(
            run_resolve, None, None, timeout=12, discovery_request=body.model_dump()
        )
    finally:
        discovery_slots.release()
    return JSONResponse(result if kind == 'ok' else empty, headers={'Cache-Control': 'no-store'})


@app.post('/api/v1/artist')
async def artist_endpoint(body: ArtistRequest):
    kind, result = await asyncio.to_thread(run_resolve, None, None, artist_request=body.model_dump())
    if kind == 'ok':
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    code, message = result
    return error(code, message, 404 if code == 'ARTIST_NOT_FOUND' else 504 if code == 'RESOLVE_TIMEOUT' else 502)



@app.post('/api/v1/artist/catalog')
async def artist_catalog_endpoint(body: ArtistRequest):
    kind, result = await asyncio.to_thread(run_resolve, None, None, artist_catalog_request=body.model_dump())
    if kind == 'ok':
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    code, message = result
    return error(code, message, 404 if code == 'ARTIST_NOT_FOUND' else 504 if code == 'RESOLVE_TIMEOUT' else 502)

@app.get('/api/v1/audio/{token}')
async def audio_endpoint(token: str, request: Request):
    return await relay_audio(token, request)


frontend_dir = Path(__file__).resolve().parent.parent / 'dist'


@app.api_route('/settings', methods=['GET', 'HEAD'], include_in_schema=False)
def settings_page():
    return FileResponse(frontend_dir / 'index.html')


# One origin for production and the default local setup; API routes take precedence.
app.mount('/', StaticFiles(directory=frontend_dir, html=True), name='frontend')
