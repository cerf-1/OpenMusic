"""Telegram OIDC, opaque server sessions and user-scoped favorites."""
import base64
import hashlib
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from artists import BROWSE_ID
from database import database, lock_library
from security import safe_image
from media_process import egress_url
from recommendations import ALBUM_ID
import settings

router = APIRouter(prefix='/api/v1')
DEMO_TRACKS = frozenset(('weightless', 'ocean-drive', 'midnight-city', 'in-bloom', 'slow-motion',
                         'somewhere-else', 'first-light', 'saltwater', 'neon-memories', 'golden',
                         'warm-sand', 'between-the-trees'))
DEMO_ALBUMS = frozenset(('afterglow', 'blue-hours', 'night-people', 'soft-focus', 'dune', 'evergreen'))


def digest(token):
    return hashlib.sha256(token.encode()).digest()


def expiry(seconds):
    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=seconds)


def set_cookie(response, name, value, seconds):
    response.set_cookie(name, value, max_age=seconds, httponly=True, secure=settings.PRODUCTION,
                        samesite='lax', path='/')


def session(request: Request):
    token = request.cookies.get(settings.SESSION_COOKIE, '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        raise HTTPException(401, 'Sign in with Telegram')
    with database() as cursor:
        cursor.execute('SELECT u.id, u.name, u.username, u.avatar, s.csrf_token FROM sessions s '
                       'JOIN users u ON u.id=s.user_id WHERE s.token_hash=%s AND s.expires_at>UTC_TIMESTAMP(6)',
                       (digest(token),))
        user = cursor.fetchone()
    read_token = request.headers.get('x-csrf-token')
    if not user or (request.method == 'GET' and read_token is not None
                    and not secrets.compare_digest(read_token.encode(), user['csrf_token'].encode())):
        raise HTTPException(401, 'Your session changed. Sign in again.')
    return user


def mutation(request: Request, user=Depends(session)):
    origin = request.headers.get('origin')
    if origin not in [settings.PUBLIC_ORIGIN, *settings.ALLOWED_ORIGINS] or not secrets.compare_digest(
            request.headers.get('x-csrf-token', '').encode(), user['csrf_token'].encode()):
        raise HTTPException(403, 'Refresh the page and try again.')
    return user


@router.get('/auth/telegram/start')
def start():
    if not settings.CLIENT_ID or not settings.CLIENT_SECRET:
        raise HTTPException(503, 'Telegram sign-in is not configured yet.')
    state, browser, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    with database() as cursor:
        cursor.execute('INSERT INTO oauth_states (state_hash,browser_hash,verifier,expires_at) VALUES (%s,%s,%s,%s)',
                       (digest(state), digest(browser), verifier, expiry(600)))
    challenge = base64.urlsafe_b64encode(digest(verifier)).decode().rstrip('=')
    response = RedirectResponse(settings.ISSUER + '/auth?' + urlencode({
        'client_id': settings.CLIENT_ID, 'redirect_uri': settings.CALLBACK_URL,
        'response_type': 'code', 'scope': 'openid profile', 'state': state,
        'code_challenge': challenge, 'code_challenge_method': 'S256'}), status_code=302)
    set_cookie(response, settings.STATE_COOKIE, browser, 600)
    return response


def verify_token(token):
    """Only Telegram's fixed JWKS endpoint and RS256 keys are trusted."""
    try:
        # Fetch with bounded timeout and without redirects; never follow token-supplied key URLs.
        response = httpx.get(settings.ISSUER + '/.well-known/jwks.json', timeout=8, trust_env=False, proxy=egress_url())
        response.raise_for_status()
        keys = jwt.PyJWKSet.from_dict(response.json())
        header = jwt.get_unverified_header(token)
        key = next((key for key in keys.keys if key.key_id == header.get('kid')
                    and key.algorithm_name == 'RS256'), None)
        if key is None:
            raise jwt.InvalidTokenError('Unknown key')
        claims = jwt.decode(token, key.key, algorithms=['RS256'], audience=settings.CLIENT_ID,
                            issuer=settings.ISSUER, options={'require': ['iss', 'sub', 'aud', 'exp', 'iat']})
        if (not isinstance(claims['sub'], str) or not re.fullmatch(r'[\x21-\x7e]{1,191}', claims['sub'])
                or not isinstance(claims.get('name', ''), str)
                or len(claims.get('name', '')) > 256):
            raise jwt.InvalidTokenError('Invalid profile')
        for key, limit in [('preferred_username', 128), ('picture', 2048)]:
            if claims.get(key) is not None and (not isinstance(claims[key], str) or len(claims[key]) > limit):
                raise jwt.InvalidTokenError('Invalid profile')
        claims['picture'] = safe_image(claims.get('picture'), local=False)
        return claims
    except httpx.HTTPError:
        raise HTTPException(502, 'Telegram is temporarily unavailable.') from None
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        raise HTTPException(401, 'Invalid Telegram token.') from None


@router.get('/auth/telegram/callback')
def callback(request: Request, state: str = Query(max_length=128),
             code: str | None = Query(default=None, max_length=4096)):
    browser = request.cookies.get(settings.STATE_COOKIE, '')
    # Consume under a row lock before code exchange. Replays fail across workers and restarts.
    with database() as cursor:
        cursor.execute('SELECT browser_hash,verifier FROM oauth_states WHERE state_hash=%s '
                       'AND expires_at>UTC_TIMESTAMP(6) FOR UPDATE', (digest(state),))
        pending = cursor.fetchone()
        if not pending or not secrets.compare_digest(pending['browser_hash'], digest(browser)):
            raise HTTPException(401, 'The sign-in request is invalid or has already been used.')
        cursor.execute('DELETE FROM oauth_states WHERE state_hash=%s', (digest(state),))
    if not code:
        raise HTTPException(401, 'Sign-in was canceled.')
    try:
        response = httpx.post(settings.ISSUER + '/token', data={
            'grant_type': 'authorization_code', 'code': code, 'redirect_uri': settings.CALLBACK_URL,
            'client_id': settings.CLIENT_ID, 'code_verifier': pending['verifier']},
            auth=(settings.CLIENT_ID, settings.CLIENT_SECRET), timeout=8, trust_env=False, proxy=egress_url())
        if response.status_code in (400, 401):
            raise HTTPException(401, 'Invalid Telegram authorization code.')
        response.raise_for_status()
        claims = verify_token(response.json()['id_token'])
    except httpx.HTTPError:
        raise HTTPException(502, 'Telegram is temporarily unavailable.') from None
    except (ValueError, KeyError, TypeError):
        raise HTTPException(401, 'Invalid response from Telegram.') from None
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    with database() as cursor:
        cursor.execute('INSERT INTO users (telegram_issuer,telegram_subject,name,username,avatar) '
                       'VALUES (%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE '
                       'name=VALUES(name),username=VALUES(username),avatar=VALUES(avatar)',
                       (claims['iss'], claims['sub'], claims.get('name') or 'Telegram user',
                        claims.get('preferred_username'), claims.get('picture')))
        cursor.execute('SELECT id FROM users WHERE telegram_issuer=%s AND telegram_subject=%s',
                       (claims['iss'], claims['sub']))
        user_id = cursor.fetchone()['id']
        cursor.execute('DELETE FROM sessions WHERE token_hash=%s',
                       (digest(request.cookies.get(settings.SESSION_COOKIE, '')),))
        cursor.execute('INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (%s,%s,%s,%s)',
                       (digest(token), user_id, csrf, expiry(settings.SESSION_SECONDS)))
    response = RedirectResponse(settings.FRONTEND_URL + '/?session=changed', status_code=302)
    set_cookie(response, settings.SESSION_COOKIE, token, settings.SESSION_SECONDS)
    response.delete_cookie(settings.STATE_COOKIE, path='/', secure=settings.PRODUCTION, httponly=True, samesite='lax')
    return response


@router.get('/auth/me')
def me(user=Depends(session)):
    return {'user': {**{key: user[key] for key in ('id', 'name', 'username')},
                     'avatar': safe_image(user['avatar'], local=False)}, 'csrf_token': user['csrf_token']}


@router.post('/auth/logout')
def logout(request: Request, user=Depends(mutation)):
    with database() as cursor:
        cursor.execute('DELETE FROM sessions WHERE token_hash=%s', (digest(request.cookies[settings.SESSION_COOKIE]),))
    response = Response(status_code=204)
    response.delete_cookie(settings.SESSION_COOKIE, path='/', secure=settings.PRODUCTION, httponly=True, samesite='lax')
    return response


class ArtistCredit(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    name: str = Field(min_length=1, max_length=300)
    browse_id: str | None = Field(default=None, pattern=r'^UC[A-Za-z0-9_-]{22}$')


class Metadata(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    title: str = Field(min_length=1, max_length=300)
    artist: str = Field(max_length=300)
    artist_credits: list[ArtistCredit] | None = Field(default=None, max_length=50)
    cover: str | None = Field(default=None, max_length=2048)
    duration_seconds: int | None = Field(default=None, ge=0, le=604800)

    @field_validator('title')
    @classmethod
    def title_not_blank(cls, value):
        if not value.strip():
            raise ValueError('Empty title')
        return value

    @field_validator('cover')
    @classmethod
    def safe_cover(cls, value):
        if value is not None and safe_image(value) is None:
            raise ValueError('Invalid cover')
        return value



def identity(kind, source, source_id):
    youtube_id = r'[A-Za-z0-9_-]{11}' if kind == 'track' else ALBUM_ID
    valid = (source == 'youtube' and re.fullmatch(youtube_id, source_id)
             or source == 'demo' and source_id in (DEMO_TRACKS if kind == 'track' else DEMO_ALBUMS))
    if not valid:
        raise HTTPException(422, 'Unknown type, source, or ID.')


@router.get('/likes')
def likes(type: Literal['track', 'album'], limit: int = Query(default=50, ge=1, le=100),
          offset: int = Query(default=0, ge=0, le=2147483647), user=Depends(session)):
    with database() as cursor:
        cursor.execute('SELECT id,type,source,source_id,title,artist,artist_credits,cover,duration_seconds,created_at '
                       'FROM likes WHERE user_id=%s AND type=%s ORDER BY created_at DESC,id DESC LIMIT %s OFFSET %s',
                       (user['id'], type, limit + 1, offset))
        rows = cursor.fetchall()
    items = rows[:limit]
    for item in items:
        item['cover'] = safe_image(item['cover'])
        credits = item.pop('artist_credits')
        if credits:
            item['artist_credits'] = json.loads(credits)
    return {'items': items, 'has_more': len(rows) > limit}


@router.put('/likes/{type}/{source}/{source_id}')
def put_like(type: Literal['track', 'album'], source: str, source_id: str,
             body: Metadata, user=Depends(mutation)):
    identity(type, source, source_id)
    credits = json.dumps([credit.model_dump(exclude_none=True) for credit in body.artist_credits]) if body.artist_credits else None
    with database() as cursor:
        lock_library(cursor, user['id'])
        cursor.execute('SELECT 1 FROM likes WHERE user_id=%s AND type=%s AND source=%s AND source_id=%s',
                       (user['id'], type, source, source_id))
        if not cursor.fetchone():
            cursor.execute('SELECT COUNT(*) AS count FROM likes WHERE user_id=%s AND type=%s',
                           (user['id'], type))
            if cursor.fetchone()['count'] >= 2000:
                raise HTTPException(409, 'This favorites collection is full.')
        cursor.execute('INSERT INTO likes (user_id,type,source,source_id,title,artist,artist_credits,cover,duration_seconds) '
                       'VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE '
                       'title=VALUES(title),artist=VALUES(artist),'
                       'artist_credits=COALESCE(VALUES(artist_credits),artist_credits),'
                       'cover=VALUES(cover),duration_seconds=VALUES(duration_seconds)',
                       (user['id'], type, source, source_id, body.title, body.artist, credits, body.cover, body.duration_seconds))
    return {'saved': True}


@router.delete('/likes/{type}/{source}/{source_id}', status_code=204)
def delete_like(type: Literal['track', 'album'], source: str, source_id: str, user=Depends(mutation)):
    identity(type, source, source_id)
    with database() as cursor:
        cursor.execute('DELETE FROM likes WHERE user_id=%s AND type=%s AND source=%s AND source_id=%s',
                       (user['id'], type, source, source_id))


class FollowMetadata(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=300)
    cover: str | None = Field(default=None, max_length=2048)

    _safe_cover = field_validator('cover')(Metadata.safe_cover)


def follow_id(browse_id):
    if not BROWSE_ID.fullmatch(browse_id):
        raise HTTPException(422, 'Invalid artist ID.')


@router.get('/follows')
def artist_follows(limit: int = Query(default=50, ge=1, le=100),
                   offset: int = Query(default=0, ge=0, le=2147483647), user=Depends(session)):
    with database() as cursor:
        cursor.execute('SELECT browse_id,name,cover FROM artist_follows WHERE user_id=%s '
                       'ORDER BY created_at DESC,browse_id DESC LIMIT %s OFFSET %s',
                       (user['id'], limit + 1, offset))
        rows = cursor.fetchall()
    for row in rows:
        row['cover'] = safe_image(row['cover'])
    return {'items': rows[:limit], 'has_more': len(rows) > limit}


@router.put('/follows/{browse_id}')
def put_follow(browse_id: str, body: FollowMetadata, user=Depends(mutation)):
    follow_id(browse_id)
    with database() as cursor:
        lock_library(cursor, user['id'])
        cursor.execute('SELECT 1 FROM artist_follows WHERE user_id=%s AND browse_id=%s',
                       (user['id'], browse_id))
        if not cursor.fetchone():
            cursor.execute('SELECT COUNT(*) AS count FROM artist_follows WHERE user_id=%s', (user['id'],))
            if cursor.fetchone()['count'] >= 1000:
                raise HTTPException(409, 'This followed artists collection is full.')
        cursor.execute('INSERT INTO artist_follows (user_id,browse_id,name,cover) VALUES (%s,%s,%s,%s) '
                       'ON DUPLICATE KEY UPDATE name=VALUES(name),cover=COALESCE(VALUES(cover),cover)',
                       (user['id'], browse_id, body.name, body.cover))
    return {'saved': True}


@router.delete('/follows/{browse_id}', status_code=204)
def delete_follow(browse_id: str, user=Depends(mutation)):
    follow_id(browse_id)
    with database() as cursor:
        cursor.execute('DELETE FROM artist_follows WHERE user_id=%s AND browse_id=%s', (user['id'], browse_id))
