"""Resolve a YouTube Music search to validated direct media URLs."""
import math
from functools import partial
import re
from urllib.parse import parse_qs, quote, urlsplit

ID = re.compile(r'^[A-Za-z0-9_-]{11}$')


class ResolveError(Exception):
    def __init__(self, code, message):
        self.code, self.message = code, message
        super().__init__(message)


def valid_url(value, cover=False):
    try:
        u = urlsplit(value)
        host = u.hostname or ''
        return (u.scheme == 'https' and not u.username and not u.password
                and u.port in (None, 443)
                and (host in ('i.ytimg.com', 'yt3.googleusercontent.com', 'lh3.googleusercontent.com', 'lh3.ggpht.com') if cover else host.endswith('.googlevideo.com') and u.path == '/videoplayback'))
    except (ValueError, TypeError):
        return False


def choose_stream(formats):
    candidates = []
    for f in formats or []:
        if not isinstance(f, dict) or f.get('vcodec') != 'none' or not f.get('acodec') or f['acodec'] == 'none':
            continue
        if f.get('fragments') or f.get('protocol', 'https') not in ('https', 'http') or not valid_url(f.get('url')):
            continue
        ext, codec = f.get('ext', '').lower(), f['acodec'].lower()
        group = 2 if ext == 'm4a' and (codec.startswith('mp4a') or codec.startswith('aac')) else 1 if ext == 'webm' and codec.startswith('opus') else 0
        if group:
            abr = f.get('abr')
            abr = abr if isinstance(abr, (int, float)) and math.isfinite(abr) else 0
            candidates.append((group, abr, f['url']))
    if not candidates:
        raise ResolveError('STREAM_UNAVAILABLE', 'The audio stream is unavailable.')
    return max(candidates, key=lambda c: (c[0], c[1]))[2]


def choose_cover(info):
    images = [t for t in (info.get('thumbnails') or []) if isinstance(t, dict) and valid_url(t.get('url'), True)]
    if images:
        def area(t):
            w, h = t.get('width'), t.get('height')
            return w * h if isinstance(w, (int, float)) and isinstance(h, (int, float)) and w > 0 and h > 0 else 0
        return max(images, key=area)['url']
    if valid_url(info.get('thumbnail'), True):
        return info['thumbnail']
    raise ResolveError('COVER_UNAVAILABLE', 'Artwork is unavailable.')


class SafeLogger:
    def debug(self, message):
        pass

    def warning(self, message):
        pass

    def error(self, message):
        pass


def resolve(query=None, video_id=None):
    import yt_dlp
    from yt_dlp.utils import DownloadError
    options = {'quiet': True, 'no_warnings': True, 'skip_download': True, 'socket_timeout': 10, 'logger': SafeLogger()}
    try:
        if query is not None:
            with yt_dlp.YoutubeDL({**options, 'extract_flat': 'in_playlist', 'playlistend': 5}) as ydl:
                result = ydl.extract_info('https://music.youtube.com/search?q=' + quote(query, safe='') + '#songs', download=False)
            entries = (result or {}).get('entries') or []
            video_id = next((e['id'] for e in entries if isinstance(e, dict) and isinstance(e.get('id'), str) and ID.fullmatch(e['id'])), None)
            if not video_id:
                raise ResolveError('TRACK_NOT_FOUND', 'Track not found.')
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info('https://www.youtube.com/watch?v=' + video_id, download=False)
    except DownloadError as exc:
        # Only clear unavailability signals are classified as not found; never log signed URLs.
        msg = str(exc).lower()
        if any(s in msg for s in ('video unavailable', 'video is unavailable', 'private video', 'has been removed')):
            raise ResolveError('TRACK_NOT_FOUND', 'Track not found.') from None
        raise ResolveError('RESOLVE_FAILED', 'Could not load track details.') from None
    if not isinstance(info, dict) or info.get('id') != video_id:
        raise ResolveError('RESOLVE_FAILED', 'Could not load track details.')
    title = info.get('track') or info.get('title')
    duration = info.get('duration')
    if not isinstance(title, str) or not title.strip() or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0:
        raise ResolveError('RESOLVE_FAILED', 'Track details are incomplete.')
    return {'video_id': video_id, 'title': title, 'artist': info.get('artist') or info.get('uploader') or None,
            'duration_seconds': duration, 'stream_url': choose_stream(info.get('formats')), 'cover_link': choose_cover(info)}


def music_search_metadata(renderer):
    """Keep artwork and artists already present in the music search response.

    yt-dlp 2026.10.26 drops these fields when building flat music entries.
    This adapter does not fetch individual videos or resolve their streams.
    """
    columns = renderer.get('flexColumns') or []
    credits, duration = [], None
    album = None
    for index, column in enumerate(columns[1:]):
        runs = column.get('musicResponsiveListItemFlexColumnRenderer', {}).get('text', {}).get('runs') or []
        byline = []
        plain = ''
        in_byline = index == 0
        for run in runs:
            browse = run.get('navigationEndpoint', {}).get('browseEndpoint', {})
            page_type = browse.get('browseEndpointContextSupportedConfigs', {}).get('browseEndpointContextMusicConfig', {}).get('pageType')
            raw = run.get('text', '')
            text = raw.strip()
            is_artist = text and page_type == 'MUSIC_PAGE_TYPE_ARTIST'
            is_duration = re.fullmatch(r'\d+(?::\d{2}){1,2}', text)
            if in_byline and (' • ' in raw or text == '•' or (page_type and not is_artist) or is_duration):
                plain += raw.split(' • ', 1)[0] if ' • ' in raw else ''
                in_byline = False
            if in_byline and not is_artist and text not in (',', '&'):
                plain += raw
            elif plain:
                byline.extend({'name': name.strip()} for name in re.split(r',\s+', plain) if name.strip())
                plain = ''
            if is_artist:
                credit = {'name': text}
                browse_id = browse.get('browseId') or ''
                if re.fullmatch(r'UC[A-Za-z0-9_-]{22}', browse_id):
                    credit['browse_id'] = browse_id
                credits.append(credit)
                if in_byline:
                    byline.append(credit)
            if text and page_type == 'MUSIC_PAGE_TYPE_ALBUM' and re.fullmatch(
                r'MP[A-Za-z0-9_-]{3,100}', browse.get('browseId') or ''
            ):
                album = {'id': browse['browseId'], 'title': text}
            if is_duration:
                duration = 0
                for part in text.split(':'):
                    duration = duration * 60 + int(part)
        if plain.strip():
            byline.extend({'name': name.strip()} for name in re.split(r',\s+', plain) if name.strip())
        if byline and (not credits or any(credit in credits for credit in byline)):
            credits = byline + [credit for credit in credits if credit not in byline]
    credits = list({(credit['name'], credit.get('browse_id')): credit for credit in credits}.values())
    artists = [credit['name'] for credit in credits]
    thumbnails = renderer.get('thumbnail', {}).get('musicThumbnailRenderer', {}).get('thumbnail', {}).get('thumbnails') or []
    metadata = {'artist': ', '.join(artists) or None, 'duration': duration, 'thumbnails': thumbnails}
    if artists:
        metadata['artists'] = artists
        metadata['artist_credits'] = credits
    if album:
        metadata['album'] = album
    if len(credits) == 1 and credits[0].get('browse_id'):
        metadata['artist_browse_id'] = credits[0]['browse_id']
    return metadata


def register_music_search(ydl):
    from yt_dlp.extractor.youtube import YoutubeMusicSearchURLIE

    class MusicSearchWithMetadata(YoutubeMusicSearchURLIE):
        @classmethod
        def ie_key(cls):
            # Replace this one extractor within this YoutubeDL instance only.
            return YoutubeMusicSearchURLIE.ie_key()

        def _music_reponsive_list_entry(self, renderer):
            entry = super()._music_reponsive_list_entry(renderer)
            if entry and ID.fullmatch(str(entry.get('id', ''))):
                entry.update({k: v for k, v in music_search_metadata(renderer).items() if v})
            return entry

    ydl.add_info_extractor(MusicSearchWithMetadata())


PAGE_SIZE = 10


def search_video_id(query):
    try:
        url = urlsplit(query)
        if url.scheme not in ('http', 'https') or url.username or url.password:
            return None
        if url.hostname == 'youtu.be':
            candidate = url.path.removeprefix('/')
        elif url.hostname in ('music.youtube.com', 'www.youtube.com', 'youtube.com', 'm.youtube.com') and url.path == '/watch':
            candidate = parse_qs(url.query).get('v', [''])[0]
        else:
            return None
    except ValueError:
        return None
    return candidate if ID.fullmatch(candidate) else None


def search_video_metadata(video_id):
    from requests import Session, RequestException
    from ytmusicapi import YTMusic
    from ytmusicapi.exceptions import YTMusicError

    try:
        with Session() as session:
            session.request = partial(session.request, timeout=5)
            response = YTMusic(requests_session=session).get_song(video_id)
    except (RequestException, YTMusicError, ValueError):
        raise ResolveError('SEARCH_FAILED', 'Search failed. Try again.') from None

    details = response.get('videoDetails') or {}
    if details.get('videoId') != video_id:
        return None
    duration = details.get('lengthSeconds')
    return {'id': video_id, 'title': details.get('title'), 'artist': details.get('author'),
            'duration': int(duration) if isinstance(duration, str) and re.fullmatch(r'[0-9]{1,10}', duration) else None,
            'thumbnails': (details.get('thumbnail') or {}).get('thumbnails')}


def search(query, page=1, mode='songs'):
    """Fetch only a bounded flat metadata window, never resolve audio here.

    yt-dlp may traverse preceding upstream pages for an offset; it stops after
    this window plus one lookahead item, rather than enumerating all results.
    """
    if mode in ('artists', 'albums'):
        return search_catalog(query, page, mode)
    video_id = search_video_id(query)
    if video_id:
        entry = search_video_metadata(video_id) if page == 1 else None
        entries = [entry] if entry else []
    else:
        entries = search_music_entries(query, page, mode)
    items = []
    for entry in entries[:PAGE_SIZE]:
        if not isinstance(entry, dict) or not ID.fullmatch(str(entry.get('id', ''))):
            continue
        title = entry.get('track') or entry.get('title')
        if not isinstance(title, str) or not title.strip():
            continue
        duration = entry.get('duration')
        duration = duration if isinstance(duration, (int, float)) and math.isfinite(duration) and duration > 0 else None
        try:
            cover = choose_cover(entry)
        except ResolveError:
            cover = f"https://i.ytimg.com/vi/{entry['id']}/mqdefault.jpg"
        items.append({'video_id': entry['id'], 'title': title,
                      'artist': entry.get('artist') or entry.get('uploader') or entry.get('channel') or None,
                      'duration_seconds': duration, 'cover_link': cover,
                      'artist_browse_id': entry.get('artist_browse_id')})
        for key in ('artists', 'artist_credits', 'album'):
            if entry.get(key):
                items[-1][key] = entry[key]
    return {'items': items, 'page': page, 'has_more': page < 100 and len(entries) > PAGE_SIZE}


def search_catalog(query, page, mode):
    """Find artist profiles or releases without loading their tracks."""
    from requests import Session
    from ytmusicapi import YTMusic

    try:
        with Session() as session:
            session.request = partial(session.request, timeout=5)
            results = YTMusic(requests_session=session).search(query, filter=mode, limit=page * PAGE_SIZE + 1)
    except Exception:
        raise ResolveError('SEARCH_FAILED', 'Search failed. Try again.') from None
    items = []
    for result in results[(page - 1) * PAGE_SIZE:page * PAGE_SIZE]:
        if not isinstance(result, dict):
            continue
        identifier = result.get('browseId')
        title = result.get('artist') if mode == 'artists' else result.get('title')
        pattern = r'UC[A-Za-z0-9_-]{22}' if mode == 'artists' else r'MPRE[A-Za-z0-9_-]{3,100}'
        if not isinstance(identifier, str) or not re.fullmatch(pattern, identifier) or not isinstance(title, str) or not title.strip():
            continue
        try:
            cover = choose_cover({'thumbnails': result.get('thumbnails')})
        except ResolveError:
            cover = None
        credits = []
        for artist in result.get('artists') or []:
            if isinstance(artist, dict) and isinstance(artist.get('name'), str) and artist['name'].strip():
                credit = {'name': artist['name'].strip()}
                if re.fullmatch(r'UC[A-Za-z0-9_-]{22}', artist.get('id') or ''):
                    credit['browse_id'] = artist['id']
                credits.append(credit)
        items.append({'id': identifier, 'title': title.strip(), 'cover_link': cover, 'artist_credits': credits})
    return {'items': items, 'page': page, 'has_more': page < 100 and len(results) > page * PAGE_SIZE}


def search_music_entries(query, page, mode):
    import yt_dlp
    from yt_dlp.utils import DownloadError
    start = (page - 1) * PAGE_SIZE + 1
    options = {'quiet': True, 'no_warnings': True, 'skip_download': True,
               'socket_timeout': 10, 'logger': SafeLogger(),
               'extract_flat': 'in_playlist', 'lazy_playlist': True,
               'playliststart': start, 'playlistend': start + PAGE_SIZE}
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            register_music_search(ydl)
            url = f'https://music.youtube.com/search?q={quote(query, safe="")}#{mode}'
            result = ydl.extract_info(url, download=False)
            return list((result or {}).get('entries') or [])
    except DownloadError:
        raise ResolveError('SEARCH_FAILED', 'Search failed. Try again.') from None
