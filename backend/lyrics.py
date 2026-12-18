"""Load lyric cues for the same YouTube Music video the player uses."""
from functools import partial

from requests import Session
from ytmusicapi import YTMusic


def get_timed_lyrics(video_id):
    with Session() as session:
        session.request = partial(session.request, timeout=3)
        music = YTMusic(requests_session=session)
        browse_id = music.get_watch_playlist(videoId=video_id, limit=1).get('lyrics')
        lyrics = music.get_lyrics(browse_id, timestamps=True) if browse_id else None

    if not lyrics or not lyrics.get('hasTimestamps'):
        return {'lines': [], 'source': None}

    lines = {}
    for cue in lyrics['lyrics']:
        text = cue.text.strip()
        if not text or not 0 <= cue.start_time < cue.end_time:
            continue
        if cue.start_time in lines:
            line = lines[cue.start_time]
            line['text'] += '\n' + text
            line['end'] = max(line['end'], cue.end_time)
        else:
            lines[cue.start_time] = {'text': text, 'start': cue.start_time, 'end': cue.end_time}

    return {'lines': [lines[start] for start in sorted(lines)], 'source': lyrics.get('source') if lines else None}
