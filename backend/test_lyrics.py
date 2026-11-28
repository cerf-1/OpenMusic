import pytest
from fastapi.testclient import TestClient
from ytmusicapi.models.lyrics import LyricLine

import lyrics
from app import app


@pytest.mark.parametrize('availability', ['timed', 'untimed', 'missing'])
def test_loads_only_real_timed_cues(monkeypatch, availability):
    class Music:
        def __init__(self, requests_session):
            assert requests_session.request.keywords['timeout'] == 3

        def get_watch_playlist(self, **options):
            assert options == {'videoId': 'A1234567890', 'limit': 1}
            return {'lyrics': 'MPLYt_lyrics' if availability != 'missing' else None}

        def get_lyrics(self, browse_id, *, timestamps):
            assert availability != 'missing'
            assert browse_id == 'MPLYt_lyrics' and timestamps is True
            if availability == 'untimed':
                return {'hasTimestamps': False, 'lyrics': 'Plain text'}
            return {'hasTimestamps': True, 'source': 'Source: Test', 'lyrics': [
                LyricLine(' Later ', 900, 1500, 1),
                LyricLine('First', 0, 400, 2),
                LyricLine('Together', 0, 500, 3),
                LyricLine(' ', 500, 800, 4),
                LyricLine('Invalid', 2000, 1900, 5),
            ]}

    monkeypatch.setattr(lyrics, 'YTMusic', Music)
    expected = {'lines': [], 'source': None}
    if availability == 'timed':
        expected = {'lines': [
            {'text': 'First\nTogether', 'start': 0, 'end': 500},
            {'text': 'Later', 'start': 900, 'end': 1500},
        ], 'source': 'Source: Test'}
    assert lyrics.get_timed_lyrics('A1234567890') == expected


def test_lyrics_api_distinguishes_missing_lyrics_from_provider_failure(monkeypatch):
    def run(query, video_id, *, timeout, lyrics_video_id):
        assert query is video_id is None and timeout == 9
        if lyrics_video_id == 'A1234567890':
            return 'ok', {'lines': [], 'source': None}
        return 'error', ('RESOLVE_TIMEOUT', 'Upstream timeout')

    monkeypatch.setattr('app.run_resolve', run)
    with TestClient(app) as client:
        response = client.post('/api/v1/lyrics', json={'video_id': 'A1234567890'})
        assert response.status_code == 200
        assert response.json() == {'lines': [], 'source': None}
        assert response.headers['cache-control'] == 'no-store'
        failure = client.post('/api/v1/lyrics', json={'video_id': 'B1234567890'})
        assert failure.status_code == 504
        assert failure.json()['error']['code'] == 'LYRICS_UNAVAILABLE'
        assert client.post('/api/v1/lyrics', json={'video_id': 'invalid'}).status_code == 422
