"""Catalog genres and genre queues for My Vibe."""
import logging
from functools import lru_cache, partial
from time import monotonic

from requests import Session, get
from ytmusicapi import YTMusic

from artists import artist_key
from recommendations import EXPANDED_LIMIT, collect_discovery, playable_tracks, queue_item

log = logging.getLogger(__name__)


@lru_cache(maxsize=1024)
def catalog_genre(name, cache_day):
    response = get('https://itunes.apple.com/search', params={
        'term': name, 'media': 'music', 'entity': 'musicArtist', 'limit': 10,
    }, timeout=3)
    response.raise_for_status()
    for result in response.json()['results']:
        genre = result.get('primaryGenreName')
        if (artist_key(result.get('artistName')) == name and isinstance(genre, str)
                and 0 < len(genre.strip()) <= 80 and genre.strip().lower() != 'music'):
            return genre.strip()
    return None


def load_genres(names):
    cache_day = int(monotonic() // 86400)

    def lookup(name):
        try:
            return name, catalog_genre(artist_key(name), cache_day)
        except Exception as exc:
            log.warning('My Vibe genre lookup unavailable: %s', type(exc).__name__)
            return None

    return {'genres': dict(collect_discovery(lookup, names, timeout=5))}


def genre_radio(genre):
    try:
        with Session() as session:
            session.request = partial(session.request, timeout=3)
            music = YTMusic(requests_session=session)
            playlists = music.search(genre, filter='featured_playlists', limit=4)
            for playlist in playlists[:4]:
                browse_id = playlist.get('browseId') or ''
                if not browse_id.startswith('VL'):
                    continue
                release = music.get_playlist(browse_id[2:], limit=EXPANDED_LIMIT)
                items = {}
                for track, video_id, title in playable_tracks(release.get('tracks') or []):
                    if video_id not in items:
                        items[video_id] = queue_item(track, video_id, title)
                if items:
                    return {'items': list(items.values())[:EXPANDED_LIMIT]}
    except Exception as exc:
        log.warning('My Vibe genre radio unavailable: %s', type(exc).__name__)
    return {'items': []}
