import numpy as np

from track_phases import build_acceleration, detect, timeline

RATE = 8000


def test_two_buildups_and_drops():
    time = np.arange(60 * RATE) / RATE
    bed = .07 * np.sin(2 * np.pi * 330 * time)
    anticipation = np.sin(2 * np.pi * 1800 * time) * (.24 + .76 * np.exp(-18 * (time % .25)))
    release = .34 * np.sin(2 * np.pi * 65 * time) * (.3 + .7 * np.exp(-8 * (time % .5)))
    audio = bed.copy()
    for start, drop, end in [(6, 19, 30), (30, 43, 60)]:
        ramp = (time >= start) & (time < drop)
        loud = (time >= drop) & (time < end)
        audio[ramp] += anticipation[ramp] * (.02 + .13 * (time[ramp] - start) / (drop - start))
        audio[loud] += release[loud]

    events = detect(audio, RATE)
    assert len(events) == 2, events
    assert all(abs(event['drop'] - target) < .35 for event, target in zip(events, [19, 43]))
    assert all(event['drop'] - event['build'] > 8 for event in events)
    segments = timeline(events, len(time) / RATE)
    for position, expected in [(2, 'idle'), (15, 'build'), (24, 'release'),
                               (38, 'build'), (55, 'release')]:
        phase = next(segment for segment in segments if segment['start'] <= position < segment['end'])
        assert phase['phase'] == expected


def test_steady_groove_and_one_hit_do_not_create_drops():
    time = np.arange(24 * RATE) / RATE
    audio = .25 * np.sin(2 * np.pi * 330 * time) * (.35 + .65 * np.exp(-15 * (time % .5)))
    assert not detect(audio, RATE)
    hit = (time >= 11.5) & (time < 11.57)
    audio[hit] += .65 * np.sin(2 * np.pi * 65 * time[hit])
    assert not detect(audio, RATE)


def test_bass_heavy_bridge_can_build_without_an_initial_loudness_increase():
    time = np.arange(76 * RATE) / RATE
    low = np.sin(2 * np.pi * 80 * time)
    high = np.sin(2 * np.pi * 1900 * time) * (.25 + .75 * np.exp(-15 * (time % .25)))
    mix = np.where(time < 18, .75, .12 + .29 * np.clip((time - 23) / 33, 0, 1))
    bridge = (time >= 18) & (time < 60)
    audio = .22 * (np.sqrt(1 - mix ** 2) * low + mix * high)
    audio[bridge] *= .94 + .23 * np.clip((time[bridge] - 38) / 22, 0, 1)
    released = time >= 60
    audio[released] = .37 * low[released] + .21 * high[released]

    events = detect(audio, RATE)
    assert not any(15 < event['drop'] < 22 for event in events), events
    drop = min(events, key=lambda event: abs(event['drop'] - 60))
    assert abs(drop['drop'] - 60) < .4, events
    assert 15 <= drop['build'] <= 23, events



def test_long_buildup_accelerates_with_the_late_audio_change():
    step = .02
    time = np.arange(0, 45, step)
    intensity = np.clip((time - 27) / 6, 0, 1)
    points = build_acceleration(0, len(time) - 1, step, 2 * intensity, .13 * intensity, .12 * intensity)
    segments = timeline([{'drop': 44.98, 'build': 0, 'acceleration': points}], 45.5)
    build = [item for item in segments if item['phase'] == 'build']
    strengths = [item['valueEnd'] for item in build]
    assert strengths == sorted(strengths)
    assert build[0]['valueStart'] == 0 and strengths[-1] == 1
    assert all(first['valueEnd'] == second['valueStart'] for first, second in zip(build, build[1:]))
    before = next(item for item in build if item['end'] == 24)
    after = next(item for item in build if item['end'] == 33)
    assert before['valueEnd'] < .3 and after['valueEnd'] > .7
