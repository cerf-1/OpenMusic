import pytest
from fastapi.testclient import TestClient
import app
from artists import parse_artist, select_artist, get_artist
from resolver import ResolveError, music_search_metadata

BROWSE_ID = 'UCfRoOGGP0qMFHK7sYiL34_g'
IMAGE = 'https://lh3.googleusercontent.com/real-artist-header=w2880-h1200'


def renderer(name, browse_id=BROWSE_ID):
    return {'musicResponsiveListItemRenderer': {
        'flexColumns': [{'musicResponsiveListItemFlexColumnRenderer': {'text': {'runs': [{'text': name}]}}}],
        'navigationEndpoint': {'browseEndpoint': {'browseId': browse_id}}}}


def test_exact_artist_identity():
    response = {'items': [renderer('Монеточка каверы'), renderer('Монеточка')]}
    assert select_artist(response, ' МОНЕТОЧКА ') == BROWSE_ID
    with pytest.raises(ResolveError):
        select_artist({'items': [renderer('Someone else')]}, 'Монеточка')
    with pytest.raises(ResolveError):
        select_artist({'items': [renderer('Монеточка', 'https://example.com')]}, 'Монеточка')


def test_only_profile_header_images_are_used():
    for key in ('musicImmersiveHeaderRenderer', 'musicVisualHeaderRenderer', 'musicResponsiveHeaderRenderer'):
        response = {'header': {key: {'title': {'runs': [{'text': 'Монеточка'}]},
            'thumbnail': {'musicThumbnailRenderer': {'thumbnail': {'thumbnails': [
                {'url': IMAGE, 'width': 2880, 'height': 1200},
                {'url': 'https://lh3.googleusercontent.com/small', 'width': 120, 'height': 50}]}}}}},
            'contents': {'thumbnail': {'url': 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg'}}}
        result = parse_artist(response, BROWSE_ID)
        assert result['header_image'] == IMAGE
        assert result['name'] == 'Монеточка'
        response['header'][key]['thumbnail'] = {'thumbnails': [{'url': 'https://lh3.googleusercontent.com.evil/test'}]}
        assert parse_artist(response, BROWSE_ID)['header_image'] is None
    with pytest.raises(ResolveError):
        parse_artist({'contents': {}}, BROWSE_ID)


def test_browse_id_skips_name_search(monkeypatch):
    import yt_dlp
    calls = []
    class FakeExtractor:
        def _extract_response(self, item_id, query, **kwargs):
            calls.append((item_id, query, kwargs))
            return {'header': {'musicImmersiveHeaderRenderer': {'title': {'simpleText': 'Монеточка'}}}}
    class FakeYDL:
        def __init__(self, options): pass
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def get_info_extractor(self, name): return FakeExtractor()
    monkeypatch.setattr(yt_dlp, 'YoutubeDL', FakeYDL)
    assert get_artist('Монеточка', BROWSE_ID)['header_image'] is None
    assert len(calls) == 1
    assert calls[0][1] == {'browseId': BROWSE_ID}
    assert calls[0][2]['default_client'] == 'web_music'


def test_search_preserves_artist_browse_identity():
    browse = {'browseId': BROWSE_ID, 'browseEndpointContextSupportedConfigs': {'browseEndpointContextMusicConfig': {'pageType': 'MUSIC_PAGE_TYPE_ARTIST'}}}
    metadata = music_search_metadata({'flexColumns': [{}, {'musicResponsiveListItemFlexColumnRenderer': {'text': {'runs': [{'text': 'Монеточка', 'navigationEndpoint': {'browseEndpoint': browse}}]}}}]})
    assert metadata['artist_browse_id'] == BROWSE_ID


def test_profile_api_validation_and_errors(monkeypatch):
    client = TestClient(app.app)
    for body in ({}, {'name': ' '}, {'name': 1}, {'name': 'x', 'browse_id': 'https://example.com'}, {'name': 'x', 'extra': 1}):
        assert client.post('/api/v1/artist', json=body).status_code == 422
    calls = []
    def fake(*args, **kwargs):
        calls.append(kwargs)
        return 'ok', {'name': 'Монеточка', 'header_image': IMAGE}
    monkeypatch.setattr(app, 'run_resolve', fake)
    result = client.post('/api/v1/artist', json={'name': ' Монеточка ', 'browse_id': BROWSE_ID})
    assert result.status_code == 200
    assert result.json()['header_image'] == IMAGE
    assert calls[0]['artist_request'] == {'name': 'Монеточка', 'browse_id': BROWSE_ID}
    for code, status in [('ARTIST_NOT_FOUND', 404), ('ARTIST_UNAVAILABLE', 502), ('RESOLVE_TIMEOUT', 504)]:
        monkeypatch.setattr(app, 'run_resolve', lambda *a, **kw: ('error', (code, 'message')))
        assert client.post('/api/v1/artist', json={'name': 'Test'}).status_code == status


def test_artist_catalog_preserves_popular_order_and_loads_albums(monkeypatch):
    import ytmusicapi
    from artists import get_artist_catalog
    album_id = 'MPRE' + 'a' * 10
    calls = []
    class FakeMusic:
        def __init__(self, **kwargs): pass
        def get_artist(self, browse_id):
            calls.append(browse_id)
            return {'name': 'Artist', 'songs': {'results': [
                {'videoId': 'abcdefghijk', 'title': 'Most popular'},
                {'videoId': 'lmnopqrstuv', 'title': 'Next'},
            ]}, 'albums': {'browseId': BROWSE_ID, 'params': 'params', 'results': []}}
        def get_artist_albums(self, browse_id, params, limit):
            return [{'browseId': album_id, 'title': 'Album'}, {'browseId': album_id, 'title': 'Duplicate'}]
    monkeypatch.setattr(ytmusicapi, 'YTMusic', FakeMusic)
    result = get_artist_catalog('Artist', BROWSE_ID)
    assert [item['title'] for item in result['tracks']] == ['Most popular', 'Next']
    assert result['tracks'][0]['artist_credits'] == [{'name': 'Artist', 'browse_id': BROWSE_ID}]
    assert [item['id'] for item in result['albums']] == [album_id]
    assert result['has_more'] is False
    assert calls == [BROWSE_ID]


def test_artist_catalog_pages_the_ranked_playlist(monkeypatch):
    import ytmusicapi
    from artists import get_artist_catalog

    ranked = [{'videoId': f'{rank:011d}', 'title': f'Track {rank}'} for rank in range(1, 19)]
    raw = ranked[:2] + [ranked[0], {'videoId': 'abcdefghijk', 'title': 'Unavailable', 'isAvailable': False}] + ranked[2:]
    playlist_id = 'VLPL_artist_songs'

    class FakeMusic:
        def __init__(self, **kwargs): pass
        def get_artist(self, browse_id):
            assert browse_id == BROWSE_ID
            return {'songs': {'browseId': playlist_id, 'results': ranked[:5]}}
        def get_playlist(self, browse_id, limit):
            assert browse_id == playlist_id
            return {'tracks': raw[:limit]}

    monkeypatch.setattr(ytmusicapi, 'YTMusic', FakeMusic)
    for page, start, end, has_more in [(1, 0, 8, True), (2, 8, 16, True), (3, 16, 18, False)]:
        result = get_artist_catalog('Artist', BROWSE_ID, page=page)
        assert [item['video_id'] for item in result['tracks']] == [item['videoId'] for item in ranked[start:end]]
        assert result['has_more'] is has_more


def test_artist_catalog_api_passes_page_to_worker(monkeypatch):
    client = TestClient(app.app)
    calls = []

    def fake(*args, **kwargs):
        calls.append(kwargs['artist_catalog_request'])
        return 'ok', {'tracks': [], 'albums': [], 'has_more': False}

    monkeypatch.setattr(app, 'run_resolve', fake)
    for params in ({}, {'page': 2}):
        assert client.post('/api/v1/artist/catalog', json={'name': 'Artist', **params}).status_code == 200
    assert [request['page'] for request in calls] == [1, 2]
    assert client.post('/api/v1/artist/catalog', json={'name': 'Artist', 'page': 0}).status_code == 422
