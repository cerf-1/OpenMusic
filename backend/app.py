"""Local API. Each resolve runs in a disposable process with a hard deadline."""
import asyncio
import hashlib
import logging
import json
import subprocess
import re
import time
from collections import OrderedDict

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi import HTTPException
from pathlib import Path
from typing import Annotated, Literal
import pymysql
import settings
from accounts import router as accounts_router
from library import router as library_router
from pydantic import BaseModel, ConfigDict, model_validator, Field
from resolver import search_video_id
from recommendations import ALBUM_ID, LIMIT
from audio_relay import register_audio, relay_audio
from downloads import router as downloads_router
from media_process import METADATA_BYTES, production_egress
from security import BrowserHeaders, MEDIA_JOBS, MediaBudget, MediaBusy, RequestBudget, browser_headers

class RedactSensitiveTargets(logging.Filter):
    def filter(self, record):
        # Uvicorn logs request targets including query strings by default.
        if isinstance(record.args, tuple) and len(record.args) == 5:
            args = list(record.args)
            if isinstance(args[2], str):
                target = args[2].split('?', 1)[0]
                if target.startswith('/api/v1/audio/'):
                    target = '/api/v1/audio/[redacted]'
                args[2] = target
                record.args = tuple(args)
        return True


logging.getLogger('uvicorn.access').addFilter(RedactSensitiveTargets())
log = logging.getLogger('openmusic')
app = FastAPI(lifespan=production_egress, **(dict(docs_url=None, redoc_url=None, openapi_url=None) if settings.PRODUCTION else {}))
media_budget = MediaBudget()
app.add_middleware(RequestBudget)
app.add_middleware(CORSMiddleware, allow_origins=settings.ALLOWED_ORIGINS, allow_credentials=True, allow_methods=['POST', 'GET', 'PUT', 'DELETE'], allow_headers=['Content-Type', 'Range', 'X-CSRF-Token'], expose_headers=['Content-Length', 'Content-Range', 'Accept-Ranges', 'Content-Disposition'])
app.include_router(accounts_router)
app.include_router(library_router)
app.include_router(downloads_router)


app.add_middleware(BrowserHeaders, production=settings.PRODUCTION)


@app.exception_handler(MediaBusy)
async def media_busy(request: Request, exc):
    response = error('MEDIA_BUSY', 'Media service is busy. Try again shortly.', 503)
    response.headers['Retry-After'] = '3'
    return response


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc):
    log.error('Request failed: %s', type(exc).__name__)
    response = error('INTERNAL_ERROR', 'The request could not be completed.', 500)
    response.headers.update(browser_headers(settings.PRODUCTION))
    return response


@app.exception_handler(pymysql.MySQLError)
async def database_unavailable(request: Request, exc):
    return error('DATABASE_UNAVAILABLE', 'The database is temporarily unavailable. Try again later.', 503)


@app.exception_handler(HTTPException)
async def account_error(request: Request, exc):
    return error('AUTH_REQUIRED' if exc.status_code == 401 else 'REQUEST_FAILED', exc.detail, exc.status_code, exc.headers)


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


def error(code, message, status, headers=None):
    return JSONResponse({'error': {'code': code, 'message': message}}, status_code=status, headers={'Cache-Control': 'no-store', **(headers or {})})


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    return error('INVALID_REQUEST', 'Invalid request.', 422)


def run_resolve(query, video_id, timeout=30, page=None, artist_request=None, recommendation_request=None,
                discovery_request=None, lyrics_video_id=None, search_mode='songs', artist_catalog_request=None):
    from media_process import run_media

    options = dict(query=query, video_id=video_id, page=page, artist_request=artist_request,
                   recommendation_request=recommendation_request, discovery_request=discovery_request,
                   lyrics_video_id=lyrics_video_id, search_mode=search_mode,
                   artist_catalog_request=artist_catalog_request)
    try:
        status, output, _ = run_media('resolve', [json.dumps(options)], timeout, max_file=METADATA_BYTES)
        if status == 0 and len(output) <= METADATA_BYTES:
            kind, result = json.loads(output)
            if (kind == 'ok' and isinstance(result, dict)
                    or kind == 'error' and isinstance(result, list) and len(result) == 2
                    and all(isinstance(value, str) for value in result)):
                return kind, result
    except subprocess.TimeoutExpired:
        log.warning('Media worker timed out')
        return 'error', ('RESOLVE_TIMEOUT', 'The request timed out.')
    except (OSError, ValueError, RuntimeError):
        log.warning('Media worker failed')
    return 'error', ('RESOLVE_FAILED', 'Could not load track details.')


@app.post('/api/v1/resolve')
async def resolve_endpoint(body: ResolveRequest):
    kind, result = await media_budget.run(run_resolve, body.query, body.video_id)
    if kind == 'ok':
        try:
            result['audio_path'] = register_audio(result.get('stream_url'))
        except ValueError:
            return error('STREAM_UNAVAILABLE', 'The audio stream is unavailable.', 502)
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
        kind, result = await media_budget.run(run_resolve, query, None, page=page, search_mode=mode)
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
        if len(pending_searches) >= MEDIA_JOBS:
            raise MediaBusy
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


DISCOVERY_CACHE_TTL = 15 * 60
DISCOVERY_CACHE_SIZE = 128
DISCOVERY_CACHE_ENTRY_BYTES = 256 * 1024
discovery_cache = OrderedDict()
pending_discovery = {}


async def fetch_discovery_metadata(key, empty, timeout, options):
    try:
        kind, result = await media_budget.run(run_resolve, None, None, timeout=timeout, **options)
        if kind != 'ok':
            result = empty
        payload = JSONResponse(result).body
        if len(payload) <= DISCOVERY_CACHE_ENTRY_BYTES and any(result.get(field) for field in empty):
            discovery_cache[key] = (time.monotonic() + DISCOVERY_CACHE_TTL, payload)
            if len(discovery_cache) > DISCOVERY_CACHE_SIZE:
                discovery_cache.popitem(last=False)
        return payload
    finally:
        pending_discovery.pop(key, None)


async def cached_discovery_metadata(*, timeout, empty, **options):
    # These lookups depend only on public media inputs and never on the user's session.
    key = hashlib.sha256(json.dumps(options).encode()).digest()
    cached = discovery_cache.pop(key, None)
    if cached is not None and cached[0] > time.monotonic():
        discovery_cache[key] = cached
        payload = cached[1]
    else:
        pending = pending_discovery.get(key)
        if pending is None:
            if len(pending_discovery) >= MEDIA_JOBS:
                raise MediaBusy
            pending = asyncio.create_task(fetch_discovery_metadata(key, empty, timeout, options))
            pending_discovery[key] = pending
        payload = await asyncio.shield(pending)
    return Response(payload, media_type='application/json', headers={'Cache-Control': 'no-store'})


@app.post('/api/v1/recommendations')
async def recommendations_endpoint(body: RecommendationRequest):
    return await cached_discovery_metadata(
        timeout=8, empty={'items': []}, recommendation_request=body.model_dump(exclude_defaults=True)
    )


@app.post('/api/v1/lyrics')
async def lyrics_endpoint(body: VideoRequest):
    kind, result = await media_budget.run(run_resolve, None, None, timeout=9, lyrics_video_id=body.video_id)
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


class ArtistCatalogRequest(ArtistRequest):
    page: int = Field(default=1, ge=1)


@app.post('/api/v1/discovery')
async def discovery_endpoint(body: DiscoveryRequest):
    return await cached_discovery_metadata(
        timeout=12, empty={'artists': [], 'albums': [], 'ok': False}, discovery_request=body.model_dump()
    )


@app.post('/api/v1/artist')
async def artist_endpoint(body: ArtistRequest):
    kind, result = await media_budget.run(run_resolve, None, None, artist_request=body.model_dump())
    if kind == 'ok':
        return JSONResponse(result, headers={'Cache-Control': 'no-store'})
    code, message = result
    return error(code, message, 404 if code == 'ARTIST_NOT_FOUND' else 504 if code == 'RESOLVE_TIMEOUT' else 502)



@app.post('/api/v1/artist/catalog')
async def artist_catalog_endpoint(body: ArtistCatalogRequest):
    kind, result = await media_budget.run(run_resolve, None, None, artist_catalog_request=body.model_dump())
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
