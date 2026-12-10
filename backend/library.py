"""Account playlists and rolling 30-day listening history."""
import json
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field, field_validator

from accounts import Metadata, mutation, session
from database import database

router = APIRouter(prefix='/api/v1')
UUID_PATTERN = r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
DAY_MS = 86400000
HISTORY_DAYS = 30
MAX_HISTORY = 250


class Track(Metadata):
    video_id: str = Field(pattern=r'^[A-Za-z0-9_-]{11}$')


class Playlist(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    name: str = Field(min_length=1, max_length=50)
    tracks: list[Track] = Field(max_length=10000)

    @field_validator('name')
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError('Empty playlist name')
        return value.strip()


def insert_track(cursor, user_id, playlist_id, track):
    cursor.execute(
        'INSERT INTO playlist_tracks (user_id, playlist_id, video_id, metadata) '
        'VALUES (%s,%s,%s,%s) ON DUPLICATE KEY UPDATE video_id=VALUES(video_id)',
        (user_id, playlist_id, track.video_id, track.model_dump_json()))


@router.get('/playlists')
def playlists(user=Depends(session)):
    with database() as cursor:
        cursor.execute(
            'SELECT p.id,p.name,t.metadata FROM playlists p LEFT JOIN playlist_tracks t '
            'ON t.user_id=p.user_id AND t.playlist_id=p.id WHERE p.user_id=%s '
            'ORDER BY p.created_at,p.id,t.position', (user['id'],))
        items = {}
        for row in cursor:
            item = items.setdefault(row['id'], {'id': row['id'], 'name': row['name'], 'tracks': []})
            if row['metadata'] is not None:
                item['tracks'].append(json.loads(row['metadata']))
    return {'items': list(items.values())}


@router.put('/playlists/{playlist_id}', status_code=204)
def create_playlist(body: Playlist, playlist_id: str = Path(pattern=UUID_PATTERN),
                    user=Depends(mutation)):
    with database() as cursor:
        cursor.execute('INSERT INTO playlists (user_id,id,name) VALUES (%s,%s,%s) '
                       'ON DUPLICATE KEY UPDATE id=VALUES(id)', (user['id'], playlist_id, body.name))
        if cursor.rowcount == 1:
            for track in body.tracks:
                insert_track(cursor, user['id'], playlist_id, track)


@router.put('/playlists/{playlist_id}/tracks', status_code=204)
def add_playlist_track(body: Track, playlist_id: str = Path(pattern=UUID_PATTERN),
                       user=Depends(mutation)):
    with database() as cursor:
        cursor.execute('SELECT id FROM playlists WHERE user_id=%s AND id=%s FOR UPDATE',
                       (user['id'], playlist_id))
        if not cursor.fetchone():
            raise HTTPException(404, 'Playlist not found.')
        insert_track(cursor, user['id'], playlist_id, body)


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
    items: list[LegacyListen] = Field(max_length=MAX_HISTORY)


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
    return {
        'history': {key: {k: entry[k] for k in ('track', 'days', 'lastPlayed')}
                    for key, entry in history.items()},
        'on_repeat': [entry['track'] for entry in ranked[:12]],
    }


def save_profile(cursor, user_id, history, today):
    history = trim_history(history, today)
    cursor.execute('UPDATE listening_profiles SET history=%s WHERE user_id=%s',
                   (json.dumps(history, ensure_ascii=False), user_id))
    return listening_response(history, today)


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
def import_listening(body: LegacyHistory, user=Depends(mutation)):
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
        return save_profile(cursor, user['id'], history, today)
