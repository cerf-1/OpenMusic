"""Account playlists and rolling 30-day listening history."""
import json
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from accounts import Metadata, mutation, session
from database import database, lock_library
from security import safe_image

router = APIRouter(prefix='/api/v1')
UUID_PATTERN = r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
DAY_MS = 86400000
HISTORY_DAYS = 30
MAX_HISTORY = 250
TRACK_BATCH = 8
MAX_PLAYLISTS = 100
MAX_PLAYLIST_TRACKS = 500
MAX_ACCOUNT_TRACKS = 5000
HOME_CACHE_BYTES = 512 * 1024


class Track(Metadata):
    video_id: str = Field(pattern=r'^[A-Za-z0-9_-]{11}$')


class HomeRecommendations(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    key: str = Field(pattern=r'^[A-Za-z0-9_-]{11}(,[A-Za-z0-9_-]{11}){0,2}$')
    seeds: list[dict] = Field(min_length=1, max_length=3)
    items: list[dict] = Field(min_length=1, max_length=108)
    artistCandidates: list[dict] = Field(max_length=12)
    artists: list[dict] = Field(max_length=12)
    albums: list[dict] = Field(max_length=8)


@router.get('/listening/home')
def read_home_recommendations(user=Depends(session)):
    with database() as cursor:
        cursor.execute('SELECT snapshot, saved_at_ms FROM home_recommendations WHERE user_id=%s', (user['id'],))
        cached = cursor.fetchone()
    if cached is None:
        return None
    return {'snapshot': json.loads(cached['snapshot']),
            'age_ms': max(0, time.time_ns() // 1_000_000 - cached['saved_at_ms'])}


@router.put('/listening/home', status_code=204)
def save_home_recommendations(body: HomeRecommendations, user=Depends(mutation)):
    snapshot = body.model_dump_json()
    if len(snapshot.encode()) > HOME_CACHE_BYTES:
        raise HTTPException(413, 'Recommendation snapshot is too large.')
    with database() as cursor:
        cursor.execute('INSERT INTO home_recommendations (user_id, snapshot, saved_at_ms) VALUES (%s,%s,%s) '
                       'ON DUPLICATE KEY UPDATE snapshot=VALUES(snapshot), saved_at_ms=VALUES(saved_at_ms)',
                       (user['id'], snapshot, time.time_ns() // 1_000_000))
    return Response(status_code=204)


class Playlist(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    name: str = Field(min_length=1, max_length=50)
    tracks: list[Track] = Field(max_length=TRACK_BATCH)

    @field_validator('name')
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError('Empty playlist name')
        return value.strip()


class TrackBatch(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    tracks: list[Track] = Field(min_length=1, max_length=TRACK_BATCH)


def insert_tracks(cursor, user_id, playlist_id, tracks):
    if not tracks:
        return
    seen = set()
    new = []
    for track in tracks:
        if track.video_id in seen:
            continue
        seen.add(track.video_id)
        cursor.execute('SELECT 1 FROM playlist_tracks WHERE user_id=%s AND playlist_id=%s AND video_id=%s',
                       (user_id, playlist_id, track.video_id))
        if not cursor.fetchone():
            new.append(track)
    if not new:
        return
    cursor.execute('SELECT COUNT(*) AS count FROM playlist_tracks WHERE user_id=%s AND playlist_id=%s',
                   (user_id, playlist_id))
    if cursor.fetchone()['count'] + len(new) > MAX_PLAYLIST_TRACKS:
        raise HTTPException(409, 'This playlist is full.')
    cursor.execute('SELECT COUNT(*) AS count FROM playlist_tracks WHERE user_id=%s', (user_id,))
    if cursor.fetchone()['count'] + len(new) > MAX_ACCOUNT_TRACKS:
        raise HTTPException(409, 'This account has reached its playlist track limit.')
    cursor.executemany('INSERT INTO playlist_tracks (user_id, playlist_id, video_id, metadata) '
                       'VALUES (%s,%s,%s,%s)',
                       [(user_id, playlist_id, track.video_id, track.model_dump_json()) for track in new])


def read_playlist_tracks(cursor, user_id, playlist_id, limit, offset=0):
    cursor.execute('SELECT metadata FROM playlist_tracks WHERE user_id=%s AND playlist_id=%s '
                   'ORDER BY position LIMIT %s OFFSET %s', (user_id, playlist_id, limit + 1, offset))
    rows = cursor.fetchall()
    items = [json.loads(row['metadata']) for row in rows[:limit]]
    for item in items:
        item['cover'] = safe_image(item.get('cover'))
    return items, len(rows) > limit


@router.get('/playlists')
def playlists(limit: int = Query(default=10, ge=1, le=20),
              offset: int = Query(default=0, ge=0, le=2147483647), user=Depends(session)):
    with database() as cursor:
        cursor.execute('SELECT id,name FROM playlists WHERE user_id=%s '
                       'ORDER BY created_at,id LIMIT %s OFFSET %s', (user['id'], limit + 1, offset))
        items = cursor.fetchall()
        for item in items[:limit]:
            cursor.execute('SELECT COUNT(*) AS count FROM playlist_tracks WHERE user_id=%s AND playlist_id=%s',
                           (user['id'], item['id']))
            item['track_count'] = cursor.fetchone()['count']
            item['tracks'], item['tracks_has_more'] = read_playlist_tracks(cursor, user['id'], item['id'], 4)
    return {'items': items[:limit], **({'has_more': True} if len(items) > limit else {})}


@router.get('/playlists/{playlist_id}/tracks')
def playlist_tracks(playlist_id: str = Path(pattern=UUID_PATTERN),
                    limit: int = Query(default=20, ge=1, le=20),
                    offset: int = Query(default=0, ge=0, le=2147483647), user=Depends(session)):
    with database() as cursor:
        require_playlist(cursor, user['id'], playlist_id)
        items, more = read_playlist_tracks(cursor, user['id'], playlist_id, limit, offset)
    return {'items': items, 'has_more': more}


def require_playlist(cursor, user_id, playlist_id):
    cursor.execute('SELECT 1 FROM playlists WHERE user_id=%s AND id=%s', (user_id, playlist_id))
    if not cursor.fetchone():
        raise HTTPException(404, 'Playlist not found.')


@router.put('/playlists/{playlist_id}', status_code=204)
def create_playlist(body: Playlist, playlist_id: str = Path(pattern=UUID_PATTERN),
                    user=Depends(mutation)):
    with database() as cursor:
        lock_library(cursor, user['id'])
        cursor.execute('SELECT 1 FROM playlists WHERE user_id=%s AND id=%s', (user['id'], playlist_id))
        if cursor.fetchone():
            return
        cursor.execute('SELECT COUNT(*) AS count FROM playlists WHERE user_id=%s', (user['id'],))
        if cursor.fetchone()['count'] >= MAX_PLAYLISTS:
            raise HTTPException(409, 'This account has reached its playlist limit.')
        cursor.execute('INSERT INTO playlists (user_id,id,name) VALUES (%s,%s,%s)',
                       (user['id'], playlist_id, body.name))
        insert_tracks(cursor, user['id'], playlist_id, body.tracks)


@router.delete('/playlists/{playlist_id}', status_code=204)
def delete_playlist(playlist_id: str = Path(pattern=UUID_PATTERN), user=Depends(mutation)):
    with database() as cursor:
        lock_library(cursor, user['id'])
        cursor.execute('DELETE FROM playlists WHERE user_id=%s AND id=%s', (user['id'], playlist_id))


def save_playlist_tracks(user_id, playlist_id, tracks):
    with database() as cursor:
        lock_library(cursor, user_id)
        require_playlist(cursor, user_id, playlist_id)
        insert_tracks(cursor, user_id, playlist_id, tracks)


@router.put('/playlists/{playlist_id}/tracks', status_code=204)
def add_playlist_track(body: Track, playlist_id: str = Path(pattern=UUID_PATTERN),
                       user=Depends(mutation)):
    save_playlist_tracks(user['id'], playlist_id, [body])


@router.post('/playlists/{playlist_id}/tracks', status_code=204)
def add_playlist_tracks(body: TrackBatch, playlist_id: str = Path(pattern=UUID_PATTERN),
                        user=Depends(mutation)):
    save_playlist_tracks(user['id'], playlist_id, body.tracks)


class Listen(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    id: str = Field(pattern=UUID_PATTERN)
    track: Track


class LegacyListen(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    track: Track
    days: dict[Annotated[str, Field(pattern=r'^[0-9]{1,6}$')], int] = Field(max_length=HISTORY_DAYS)
    lastPlayed: int = Field(ge=0)


class LegacyHistory(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    items: list[LegacyListen] = Field(max_length=TRACK_BATCH)


def profile(cursor, user_id, *, write=False):
    if write:
        cursor.execute("INSERT INTO listening_profiles (user_id,history) VALUES (%s,'{}') "
                       'ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)', (user_id,))
    cursor.execute('SELECT history FROM listening_profiles WHERE user_id=%s' +
                   (' FOR UPDATE' if write else ''), (user_id,))
    row = cursor.fetchone()
    return json.loads(row['history']) if row else {}


def trim_history(history, today):
    recent = {}
    for video_id, entry in sorted(history.items(), key=lambda item: -item[1]['lastPlayed']):
        days = {day: count for day, count in entry['days'].items()
                if today - HISTORY_DAYS < int(day) <= today}
        if days:
            events = {day: ids for day, ids in entry.get('events', {}).items() if day in days}
            recent[video_id] = {**entry, 'days': days, 'events': events}
        if len(recent) == MAX_HISTORY:
            break
    return recent


def listening_response(history, today):
    def score(entry):
        return sum((1.4 if count == 2 else 1) / (1 + (today - int(day)) / 7)
                   for day, count in entry['days'].items())

    ranked = sorted((entry for entry in history.values() if sum(entry['days'].values()) >= 2),
                    key=lambda entry: (score(entry), entry['lastPlayed']), reverse=True)
    def safe_track(track):
        return {**track, 'cover': safe_image(track.get('cover'))}

    return {
        'history': {key: {'track': safe_track(entry['track']), 'days': entry['days'],
                          'lastPlayed': entry['lastPlayed']} for key, entry in history.items()},
        'on_repeat': [safe_track(entry['track']) for entry in ranked[:12]],
    }


def save_profile(cursor, user_id, history, today, *, include_history=True):
    history = trim_history(history, today)
    cursor.execute('UPDATE listening_profiles SET history=%s WHERE user_id=%s',
                   (json.dumps(history, ensure_ascii=False), user_id))
    return listening_response(history, today) if include_history else Response(status_code=204)


@router.get('/listening')
def listening(user=Depends(session)):
    today = time.time_ns() // 1_000_000 // DAY_MS
    with database() as cursor:
        history = profile(cursor, user['id'])
    return listening_response(trim_history(history, today), today)


@router.post('/listening')
def record_listening(body: Listen, user=Depends(mutation)):
    with database() as cursor:
        history = profile(cursor, user['id'], write=True)
        now = time.time_ns() // 1_000_000
        today = now // DAY_MS
        day = str(today)
        entry = history.setdefault(body.track.video_id, {'days': {}, 'events': {}})
        events = entry['events'].setdefault(day, [])
        if body.id not in events:
            count = entry['days'].get(day, 0)
            if count < 2:
                events.append(body.id)
            entry['days'][day] = min(count + 1, 2)
            entry.update(track=body.track.model_dump(), lastPlayed=now)
        return save_profile(cursor, user['id'], history, today)


@router.post('/listening/import')
def import_listening(body: LegacyHistory, include_history: bool = True, user=Depends(mutation)):
    with database() as cursor:
        history = profile(cursor, user['id'], write=True)
        now = time.time_ns() // 1_000_000
        today = now // DAY_MS
        for item in body.items:
            days = {str(day): count for day, count in item.days.items()
                    if today - HISTORY_DAYS < int(day) <= today and count in (1, 2)}
            if not days:
                continue
            entry = history.setdefault(item.track.video_id, {'days': {}, 'events': {}})
            for day, count in days.items():
                entry['days'][day] = max(count, entry['days'].get(day, 0))
            last_played = min(item.lastPlayed, now)
            if last_played >= entry.get('lastPlayed', 0):
                entry.update(track=item.track.model_dump(), lastPlayed=last_played)
        return save_profile(cursor, user['id'], history, today, include_history=include_history)
