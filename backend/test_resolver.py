import asyncio
from collections import OrderedDict
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
import app
from resolver import choose_stream, choose_cover, valid_url, ResolveError

URL = 'https://rr1.googlevideo.com/videoplayback?signature=abc'

def fmt(ext, codec, abr, **extra):
    return {'url': URL, 'vcodec': 'none', 'acodec': codec, 'ext': ext, 'abr': abr, **extra}

def test_stream_selection():
    assert choose_stream([fmt('webm', 'opus', 256), fmt('m4a', 'mp4a.40.2', 64), fmt('m4a', 'mp4a.40.2', 128, url=URL+'2')]) == URL+'2'
    with pytest.raises(ResolveError, match='audio stream'):
        choose_stream([fmt('m4a', 'mp4a', 128, fragments=[{}]), fmt('m4a', 'mp4a', 128, protocol='m3u8_native')])

def test_urls_and_cover():
    assert valid_url(URL)
    for url in ['https://googlevideo.com/videoplayback', 'https://evilgooglevideo.com/videoplayback', 'https://x.googlevideo.com.evil/videoplayback', 'http://x.googlevideo.com/videoplayback', 'https://x.googlevideo.com/other']:
        assert not valid_url(url)
    small = 'https://i.ytimg.com/vi/id/small.jpg'
    large = 'https://i.ytimg.com/vi/id/large.jpg'
    assert choose_cover({'thumbnails': [{'url': small, 'width': 10, 'height': 10}, {'url': large, 'width': 20, 'height': 20}]}) == large
    with pytest.raises(ResolveError):
        choose_cover({'thumbnail': 'https://i.ytimg.com.evil/a'})

def test_validation_and_errors(monkeypatch):
    client = TestClient(app.app)
    for data in [{}, {'query': '  '}, {'query': 'ok', 'video_id': 'abcdefghijk'}, {'video_id': 'bad'}, {'query': 123}, {'query': None, 'video_id': 'abcdefghijk'}, {'query': 'x', 'extra': 1}]:
        response = client.post('/api/v1/resolve', json=data)
        assert response.status_code == 422 and response.json()['error']['code'] == 'INVALID_REQUEST'
    assert client.post('/api/v1/resolve', content='{', headers={'content-type':'application/json'}).json()['error']['code'] == 'INVALID_REQUEST'
    for code, status in [('TRACK_NOT_FOUND', 404), ('STREAM_UNAVAILABLE', 502), ('COVER_UNAVAILABLE', 502), ('RESOLVE_FAILED', 502), ('RESOLVE_TIMEOUT', 504)]:
        monkeypatch.setattr(app, 'run_resolve', lambda *args: ('error', (code, 'message')))
        response = client.post('/api/v1/resolve', json={'query':' test '})
        assert response.status_code == status and response.json()['error']['code'] == code
        assert response.headers['cache-control'] == 'no-store'
    response = client.options('/api/v1/resolve', headers={'Origin':'http://localhost:4173', 'Access-Control-Request-Method':'POST', 'Access-Control-Request-Headers':'content-type'})
    assert response.status_code == 200


@pytest.mark.parametrize('mode', ['songs', 'videos'])
def test_search_window_is_flat_and_bounded(monkeypatch, mode):
    import sys
    import types
    from resolver import search
    calls = []
    monkeypatch.setattr('resolver.register_music_search', lambda ydl: None)
    class FakeYDL:
        def __init__(self, options):
            self.options = options
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
        def extract_info(self, url, download=False):
            calls.append((url, self.options))
            return {'entries': [{'id': f'{i:011d}', 'title': f'Song {i}', 'duration': 120} for i in range(11)]}
    monkeypatch.setitem(sys.modules, 'yt_dlp', types.SimpleNamespace(YoutubeDL=FakeYDL))
    monkeypatch.setitem(sys.modules, 'yt_dlp.utils', types.SimpleNamespace(DownloadError=RuntimeError))
    result = search('song & artist', 2, mode)
    assert len(result['items']) == 10 and result['has_more'] is True
    assert result['items'][0]['cover_link'] == 'https://i.ytimg.com/vi/00000000000/mqdefault.jpg'
    assert len(calls) == 1  # No per-track requests or stream extraction.
    url, options = calls[0]
    assert url == f'https://music.youtube.com/search?q=song%20%26%20artist#{mode}'
    assert options['playliststart'] == 11 and options['playlistend'] == 21
    assert options['lazy_playlist'] and options['extract_flat'] == 'in_playlist'


def test_search_api_validation_and_empty_page(monkeypatch):
    monkeypatch.setattr(app, 'search_cache', OrderedDict())
    client = TestClient(app.app)
    for data in [{}, {'query':' '}, {'query':'song','page':0}, {'query':'song','page':101}, {'query':'song','page':True}, {'query':'song','page':'2'}, {'query':'song','extra':1}, {'query':'song','mode':'all'}]:
        assert client.post('/api/v1/search', json=data).status_code == 422
    calls = []
    def fake(query, video_id, **kwargs):
        calls.append((query, video_id, kwargs))
        return 'ok', {'items': [], 'page': 3, 'has_more': False}
    monkeypatch.setattr(app, 'run_resolve', fake)
    response = client.post('/api/v1/search', json={'query':' song ', 'page':3})
    assert response.json() == {'items': [], 'page': 3, 'has_more': False}
    assert calls == [('song', None, {'page':3, 'search_mode':'songs'})]


def test_cache_partitions_modes_and_preserves_case_sensitive_video_ids(monkeypatch):
    monkeypatch.setattr(app, 'search_cache', OrderedDict())
    calls = []

    def fake(query, video_id, *, page, search_mode):
        calls.append((query, search_mode))
        return 'ok', {'items': [], 'page': page, 'has_more': False}

    monkeypatch.setattr(app, 'run_resolve', fake)
    with TestClient(app.app) as client:
        for query, mode in [
            ('Face', 'songs'), ('face', 'videos'), ('FACE', 'songs'), ('Face', 'videos'),
            ('https://music.youtube.com/watch?v=-x-x21HeWdk&si=example', 'songs'),
            ('https://youtu.be/-x-x21HeWdk', 'videos'),
            ('https://youtu.be/-x-x21hewdk', 'videos'),
        ]:
            assert client.post('/api/v1/search', json={'query': query, 'mode': mode}).status_code == 200
    assert calls == [
        ('Face', 'songs'), ('face', 'videos'),
        ('https://music.youtube.com/watch?v=-x-x21HeWdk&si=example', 'songs'),
        ('https://youtu.be/-x-x21hewdk', 'videos'),
    ]


def test_search_watch_link_uses_exact_metadata_without_text_search(monkeypatch):
    import ytmusicapi
    from resolver import search, search_video_id

    video_id = '-x-x21HeWdk'
    query = f'https://music.youtube.com/watch?v={video_id}&si=example&drli=1'
    calls = []

    def get_song(self, candidate):
        calls.append(candidate)
        return {
            'videoDetails': {'videoId': candidate, 'title': 'Track', 'author': 'Artist', 'lengthSeconds': '120'},
            'streamingData': {'adaptiveFormats': [{'url': URL}]},
        }

    monkeypatch.setattr(ytmusicapi.YTMusic, 'get_song', get_song)
    assert search(query, mode='videos') == {'page': 1, 'has_more': False, 'items': [{
        'video_id': video_id, 'title': 'Track', 'artist': 'Artist', 'duration_seconds': 120,
        'cover_link': f'https://i.ytimg.com/vi/{video_id}/mqdefault.jpg', 'artist_browse_id': None,
    }]}
    assert search(query, page=2)['items'] == []
    assert calls == [video_id]
    assert search_video_id(f'https://music.youtube.com.example/watch?v={video_id}') is None
    assert search_video_id(f'https://music.youtube.com@other.example/watch?v={video_id}') is None


def test_search_caches_metadata_by_query_and_page(monkeypatch):
    clock = SimpleNamespace(now=0)
    monkeypatch.setattr(app, 'time', SimpleNamespace(monotonic=lambda: clock.now))
    monkeypatch.setattr(app, 'search_cache', OrderedDict())
    monkeypatch.setattr(app, 'SEARCH_CACHE_SIZE', 2)
    item = {'video_id': 'abcdefghijk', 'title': 'Track', 'artist': 'Artist'}
    calls = []

    def fake(query, video_id, *, page, search_mode):
        calls.append(page)
        if page == 4 and calls.count(page) == 1:
            return 'error', ('RESOLVE_TIMEOUT', 'The request timed out.')
        return 'ok', {'items': [item] if page == 1 else [], 'page': page, 'has_more': page == 1}

    monkeypatch.setattr(app, 'run_resolve', fake)
    with TestClient(app.app) as client:
        def find(query='Track Artist', page=1):
            return client.post('/api/v1/search', json={'query': query, 'page': page})

        assert find().json() == {'items': [item], 'page': 1, 'has_more': True}
        assert find(page=2).json()['items'] == []
        assert find('  track   ARTIST ').json()['items'] == [item]
        assert find(page=3).json()['page'] == 3
        assert find().json()['items'] == [item]
        assert calls == [1, 2, 3]
        assert find(page=2).status_code == 200  # Least recently used page was evicted.
        clock.now = app.EMPTY_SEARCH_CACHE_TTL
        assert find(page=2).status_code == 200
        assert find().json()['items'] == [item]
        clock.now = app.SEARCH_CACHE_TTL
        assert find().json()['items'] == [item]
        assert find(page=4).status_code == 504
        assert find(page=4).status_code == 200
        assert calls == [1, 2, 3, 2, 2, 1, 4, 4]


def test_simultaneous_searches_share_work_after_cancellation(monkeypatch):
    monkeypatch.setattr(app, 'search_cache', OrderedDict())
    monkeypatch.setattr(app, 'pending_searches', {})

    async def check():
        started = asyncio.Event()
        release = asyncio.Event()
        calls = []
        result = {'items': [], 'page': 1, 'has_more': False}

        async def fake(worker, query, video_id, *, page, search_mode):
            calls.append((query, page))
            started.set()
            await release.wait()
            return 'ok', result

        monkeypatch.setattr(app.asyncio, 'to_thread', fake)
        first = asyncio.create_task(app.search_endpoint(app.SearchRequest(query='Track')))
        await started.wait()
        second = asyncio.create_task(app.search_endpoint(app.SearchRequest(query='track')))
        first.cancel()
        with pytest.raises(asyncio.CancelledError):
            await first
        release.set()
        assert (await second).body == app.JSONResponse(result).body
        assert calls == [('Track', 1)]
        assert not app.pending_searches

    asyncio.run(check())


def test_music_search_preserves_artists_and_square_cover():
    from resolver import music_search_metadata
    def artist(text, browse_id):
        return {'text': text, 'navigationEndpoint': {'browseEndpoint': {
            'browseId': browse_id,
            'browseEndpointContextSupportedConfigs': {'browseEndpointContextMusicConfig': {'pageType': 'MUSIC_PAGE_TYPE_ARTIST'}}}}}
    image = 'https://yt3.googleusercontent.com/album=w120-h120-l90-rj'
    renderer = {'flexColumns': [{}, {'musicResponsiveListItemFlexColumnRenderer': {'text': {
        'runs': [artist('Daft Punk', 'UC' + 'a' * 22), {'text': ' & '}, artist('Julian Casablancas', 'UC' + 'b' * 22),
                 {'text': ', '}, {'text': 'A guest'},
                 {'text': ' • '}, {'text': 'Random Access Memories'}, {'text': '5:38'}]}}}],
        'thumbnail': {'musicThumbnailRenderer': {'thumbnail': {'thumbnails': [{'url': image, 'width': 120, 'height': 120}]}}}}
    metadata = music_search_metadata(renderer)
    assert metadata['artist'] == 'Daft Punk, Julian Casablancas, A guest'
    assert metadata['artist_credits'] == [
        {'name': 'Daft Punk', 'browse_id': 'UC' + 'a' * 22},
        {'name': 'Julian Casablancas', 'browse_id': 'UC' + 'b' * 22},
        {'name': 'A guest'},
    ]
    assert 'artist_browse_id' not in metadata
    assert metadata['duration'] == 338
    assert choose_cover(metadata) == image
    assert music_search_metadata({}) == {'artist': None, 'duration': None, 'thumbnails': []}
    assert not valid_url('https://yt3.googleusercontent.com.evil/album', cover=True)


def test_music_search_artist_without_profile_link():
    from resolver import music_search_metadata
    renderer = {'flexColumns': [{}, {'musicResponsiveListItemFlexColumnRenderer': {'text': {'runs': [
        {'text': 'Ruben Dunn'}, {'text': ' • '}, {'text': 'Instant Crush'}, {'text': ' • '}, {'text': '2:48'}]}}}]}
    assert music_search_metadata(renderer)['artist'] == 'Ruben Dunn'


def test_catalog_search_validates_results_and_paginates(monkeypatch):
    import ytmusicapi
    from resolver import search
    artist_id = 'UC' + 'a' * 22
    album_id = 'MPRE' + 'b' * 10
    calls = []

    class FakeMusic:
        def __init__(self, **kwargs):
            pass
        def search(self, query, filter, limit):
            calls.append((query, filter, limit))
            if filter == 'artists':
                return [{'browseId': artist_id, 'artist': 'Artist', 'thumbnails': []}] * 11
            return [{'browseId': album_id, 'title': 'Album', 'artists': [{'name': 'Artist', 'id': artist_id}], 'thumbnails': []},
                    {'browseId': 'invalid', 'title': 'Invalid'}]

    monkeypatch.setattr(ytmusicapi, 'YTMusic', FakeMusic)
    artists = search('query', mode='artists')
    assert len(artists['items']) == 10 and artists['has_more']
    assert artists['items'][0]['id'] == artist_id
    albums = search('query', mode='albums')
    assert albums['items'] == [{'id': album_id, 'title': 'Album', 'cover_link': None,
                                 'artist_credits': [{'name': 'Artist', 'browse_id': artist_id}]}]
    assert calls == [('query', 'artists', 11), ('query', 'albums', 11)]
