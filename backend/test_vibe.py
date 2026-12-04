from fastapi.testclient import TestClient

import vibe
from app import app


def test_vibe_genres_match_artist_and_handle_partial_catalog_failure(monkeypatch):
    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {'results': [
                {'artistName': 'The Test Band Experience', 'primaryGenreName': 'Pop'},
                {'artistName': 'The TEST Band', 'primaryGenreName': 'Rock'},
            ]}

    def search(url, params, timeout):
        assert params['entity'] == 'musicArtist'
        if params['term'] == 'unavailable artist':
            raise TimeoutError()
        return Response()

    monkeypatch.setattr(vibe, 'get', search)
    with TestClient(app) as client:
        result = client.post('/api/v1/vibe/genres', json={
            'artists': ['The Test Band', 'Unknown Artist', 'Unavailable Artist'],
        })
    assert result.status_code == 200
    assert result.json() == {'genres': {'The Test Band': 'Rock', 'Unknown Artist': None}}


def test_vibe_genre_radio_uses_featured_playlist_and_filters_unplayable_tracks(monkeypatch):
    class Music:
        def __init__(self, requests_session):
            pass

        def search(self, query, filter, limit):
            assert (query, filter, limit) == ('Jazz', 'featured_playlists', 4)
            return [{'browseId': 'VLPLjazz'}]

        def get_playlist(self, playlist_id, limit):
            assert (playlist_id, limit) == ('PLjazz', 36)
            playable = {'videoId': 'A1234567890', 'title': 'Jazz song'}
            return {'tracks': [
                None, playable, playable,
                {'videoId': 'B1234567890', 'title': 'Unavailable', 'isAvailable': False},
            ]}

    monkeypatch.setattr(vibe, 'YTMusic', Music)
    monkeypatch.setattr('app.run_resolve', lambda query, video_id, *, timeout, vibe_genre:
                        ('ok', vibe.genre_radio(vibe_genre)))
    with TestClient(app) as client:
        result = client.post('/api/v1/vibe/radio', json={'genre': ' Jazz '})
    assert result.status_code == 200
    assert [item['title'] for item in result.json()['items']] == ['Jazz song']
