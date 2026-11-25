#!/usr/bin/env python3
"""Print a signed animation curve with linear segments as JSON."""

import argparse
import json
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np


SAMPLE_RATE = 22050
HOP_SECONDS = 0.02
MAX_BUILD_SECONDS = 56
RELEASE_BURST_SECONDS = 4
MIN_DROP_SPACING = 7
EPS = 1e-12


def read_audio(path, max_seconds=None):
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
            ffmpeg = get_ffmpeg_exe()
        except (ImportError, RuntimeError):
            pass
    if ffmpeg:
        limit = ["-t", str(max_seconds + 1)] if max_seconds else []
        result = subprocess.run(
            [ffmpeg, "-v", "error", "-protocol_whitelist", "file,pipe",
             "-format_whitelist", "mov,matroska,ogg,mp3,wav,aac,flac",
             "-i", str(path), *limit, "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE),
             "-f", "f32le", "pipe:1"],
            capture_output=True, timeout=15,
        )
        if result.returncode:
            raise ValueError(result.stderr.decode(errors="replace").strip())
        return np.frombuffer(result.stdout, dtype="<f4"), SAMPLE_RATE

    with wave.open(str(path), "rb") as source:
        if source.getsampwidth() != 2:
            raise ValueError("Without ffmpeg, use a 16-bit PCM WAV file.")
        if max_seconds and source.getnframes() > max_seconds * source.getframerate():
            raise ValueError("The input exceeds the analysis duration limit.")
        pcm = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2")
        samples = pcm.reshape(-1, source.getnchannels()).mean(axis=1) / 32768
        return samples, source.getframerate()


def features(samples, rate):
    hop = round(HOP_SECONDS * rate)
    size = round(0.08 * rate)
    frames = np.lib.stride_tricks.sliding_window_view(
        np.pad(samples, (size // 2, size // 2)), size
    )[::hop][:len(samples) // hop + 1]
    frequencies = np.fft.rfftfreq(size, 1 / rate)
    edges = [40, 120, 250, 500, 1000, 2000, 4000, 8000]
    masks = [(frequencies >= lo) & (frequencies < hi)
             for lo, hi in zip(edges, edges[1:])]
    window = np.hanning(size)
    bands = []
    for batch in np.array_split(frames, (len(frames) + 511) // 512):
        power = np.abs(np.fft.rfft(batch * window, axis=1)) ** 2
        bands.append(np.column_stack([power[:, mask].sum(axis=1) for mask in masks]))
    bands = np.concatenate(bands)
    spectrum = bands / np.maximum(bands.sum(axis=1, keepdims=True), EPS)

    # Rising log-band energy gives a simple onset envelope. Find local peaks
    # using a threshold derived from the track.
    log_bands = np.log1p(bands / max(np.percentile(bands, 90), EPS))
    flux = np.maximum(np.diff(log_bands, axis=0, prepend=log_bands[:1]), 0).sum(axis=1)
    peaks = np.zeros(len(flux))
    floor = max(0.008, np.percentile(flux, 80))
    peaks[1:-1] = (flux[1:-1] > flux[:-2]) & (flux[1:-1] >= flux[2:]) & (flux[1:-1] > floor)
    return bands, spectrum, peaks, flux, hop / rate


def window_means(values, size):
    cumulative = np.concatenate([np.zeros_like(values[:1]), values.cumsum(axis=0)])
    return (cumulative[size:] - cumulative[:-size]) / size


def db(power):
    return 10 * np.log10(np.maximum(power, EPS))


def refine_bridge_start(cue, frame, floor, entry, step):
    # Compare sustained texture on both sides of the coarse bridge boundary.
    window = round(1.15 / step)
    radius = round(1.25 / step)
    first = max(floor + window, frame - radius)
    last = min(entry - window, frame + radius)
    if first > last:
        return frame
    means = window_means(cue[first - window:last + window], window)
    size = last - first + 1
    loss = means[:size] - means[window:window + size]
    return first + int(np.argmax(loss)) if loss.max() > 0 else frame


def find_build(entry, floor, step, level, bass, brightness, rhythm):
    # A build can grow in level, in rhythmic density, or in brightness with the bass held back.
    beat = round(1 / step)
    end = entry - round(.35 / step)
    count = min(MAX_BUILD_SECONDS, (end - floor) // beat)
    if count < 2:
        return None

    left = end - count * beat
    after = slice(entry, entry + 2 * beat)
    post_level = np.median(level[after])
    post_bass = np.median(bass[after])
    level_bins = np.median(level[left:end].reshape(count, beat), axis=1)
    bass_bins = np.median(bass[left:end].reshape(count, beat), axis=1)
    bright_bins = brightness[left:end].reshape(count, beat).mean(axis=1)
    rhythm_bins = rhythm[left:end].reshape(count, beat).sum(axis=1)
    cues = np.column_stack((level_bins / 2.5, bass_bins / 3.5, bright_bins / .10, rhythm_bins / 2.5))
    # Look for the opening of a restrained section that has recovered by the drop.
    # This captures long bridges even when mastering keeps their RMS level nearly constant.
    if count >= 14:
        late = np.median(cues[-9:-1], axis=0)
        entries = []
        for index in range(4, count - 9):
            preceding = np.median(cues[index - 4:index], axis=0)
            subdued = np.median(cues[index:index + 5], axis=0)
            loss = preceding - subdued
            recovery = late - subdued
            darker = loss[2] >= .8 and loss[3] >= .4
            quieter = loss[0] >= .8 and loss[1] >= .7
            if (darker or quieter) and np.count_nonzero(recovery >= .35) >= 2:
                entries.append((float(np.sum(np.maximum(loss, 0))), index, darker))
        if entries:
            _, index, darker = max(entries)
            cue = brightness if darker else level
            frame = refine_bridge_start(cue, left + index * beat, floor, entry, step)
            return frame * step

    # Compare thirds so a single fill, kick, or brief silence cannot create a ramp.
    for length in range(count, 2, -1):
        span = cues[-length:]
        third = max(1, length // 3)
        early = np.median(span[:third], axis=0)
        middle = np.median(span[third:-third], axis=0)
        late = np.median(span[-third:], axis=0)
        rising = (late - early >= 1) & (middle >= early - .25) & (late >= middle - .25)
        if np.count_nonzero(rising) >= 2 or np.any(rising & (late - early >= 2)):
            baseline = np.median(span[:min(3, third)], axis=0)
            changed = np.any(span[:, rising] >= baseline[rising] + .24, axis=1)
            sustained = np.flatnonzero(changed[:-1] & changed[1:])
            offset = max(0, int(sustained[0]) - 1) if sustained.size else 0
            return (end - (length - offset) * beat) * step

    # A bass cut followed by a return also creates tension, even at constant loudness.
    restrained = (bass_bins < post_bass - 4.5) | (level_bins < post_level - 3)
    if not np.all(restrained[-2:]):
        return None
    length = 2
    for candidate in range(3, count + 1):
        if not restrained[-candidate] and not restrained[-candidate + 1]:
            break
        if restrained[-candidate] and restrained[-candidate:].mean() >= .75:
            length = candidate
    return (end - length * beat) * step


def build_acceleration(start, entry, step, level, brightness, attacks):
    if start is None or entry * step - start < 12:
        return []

    first = round(start / step)
    stride = round(3 / step)
    stop = entry - round(.6 / step)
    centers = np.arange(first + stride, stop - stride // 2, stride)
    half = stride * 2 // 3
    cue = np.column_stack((level[first:entry], brightness[first:entry], attacks[first:entry] / step))
    baseline = cue[:stride * 2].mean(axis=0)
    smoothed = np.array([cue[offset - half:offset + half].mean(axis=0) for offset in centers - first])
    range_ = np.maximum(np.percentile(smoothed, 90, axis=0) - baseline, [1.2, .085, 1.4])
    gain = np.clip((smoothed - baseline) / range_, 0, 1) @ [.45, .23, .32]
    # Keep the momentum through short breaks while letting sustained changes shape the ramp.
    time_progress = (centers - first) / (entry - first)
    time_weight = 1 - .62 * gain.max()
    strength = time_weight * time_progress + .57 * np.maximum.accumulate(gain)
    return [(float(frame * step), round(float(value), 3)) for frame, value in zip(centers, strength)]


def detect(samples, rate):
    duration = len(samples) / rate
    if duration < 6 or not np.any(samples):
        return []

    bands, spectrum, attacks, flux, step = features(samples, rate)
    power = bands.sum(axis=1)
    bass_power = bands[:, :2].sum(axis=1)
    features_by_frame = np.column_stack((power, bass_power, spectrum, attacks))
    near = round(1.25 / step)
    far = round(3.2 / step)
    section = round(5.5 / step)
    points = np.arange(far, len(power) - far + 1)
    if not len(points):
        return []
    short = window_means(features_by_frame, near)
    long = window_means(features_by_frame, far)
    before = short[points - near]
    after = long[points]
    base = long[points - far]
    tail = short[points + far - near]
    wide = window_means(features_by_frame, min(section, len(power)))
    previous_section = wide[np.maximum(0, points - section)]
    next_section = wide[np.minimum(points, len(wide) - 1)]

    level_gain = db(after[:, 0]) - db(before[:, 0])
    bass_gain = db(after[:, 1]) - db(before[:, 1])
    bass_share = after[:, 2:4].sum(axis=1) - before[:, 2:4].sum(axis=1)
    texture = np.abs(after[:, 2:-1] - base[:, 2:-1]).sum(axis=1) / 2
    rhythm_gain = (after[:, -1] - base[:, -1]) / step
    drift = np.abs(after[:, 2:-1] - tail[:, 2:-1]).sum(axis=1) / 2
    # Require an audible section after the transition, once the first hit has passed.
    held = (db(tail[:, 0]) >= db(after[:, 0]) - 4) & (drift < .14 + .35 * texture)
    audible_before = db(base[:, 0]) > np.percentile(db(power), 70) - 20
    bass_return = (bass_gain >= 3.5) & (bass_share >= .12) & (db(tail[:, 1]) - db(before[:, 1]) >= 2.5)
    level_return = (level_gain >= 2.25) & (db(tail[:, 0]) - db(before[:, 0]) >= 1.25)
    rhythm_return = (
        (texture >= .22) & (rhythm_gain >= 1.25) & (level_gain >= -.5)
        & (db(after[:, 0]) > db(base[:, 0]) - .5)
        & (db(tail[:, 0]) > db(base[:, 0]) - .5)
    )
    section_change = np.abs(next_section[:, 2:-1] - previous_section[:, 2:-1]).sum(axis=1) / 2
    section_gain = db(next_section[:, 0]) - db(previous_section[:, 0])
    change = (section_change >= .10) | (section_gain >= 1.2)
    section_brightness = next_section[:, 5:-1].sum(axis=1) - previous_section[:, 5:-1].sum(axis=1)
    section_rhythm = (next_section[:, -1] - previous_section[:, -1]) / step
    entering_break = (section_brightness < -.08) & (section_rhythm < -.55) & (section_gain < 1.2)
    strong_return = (bass_share >= .23) & (bass_gain >= 8) & (level_gain >= 3)
    eligible = (
        held & audible_before & ~entering_break & (change | strong_return)
        & (bass_return | level_return | rhythm_return)
    )
    score = (
        np.clip(level_gain / 3, 0, 4)
        + np.clip(bass_gain / 6, 0, 4) * np.clip(bass_share / .15, 0, 2)
        + texture * 3
        + section_change * 4
        + np.clip(rhythm_gain / 2, 0, 2)
    )

    drops = []
    radius = round(.3 / step)
    for index in np.argsort(-score):
        if not eligible[index] or (score[index] < 2.8 and section_gain[index] < 2.5):
            continue
        entry = points[index]
        if any(abs(entry - other) * step < MIN_DROP_SPACING for other, _ in drops):
            continue

        # Choose an audible attack near the boundary, with an emphasis on the returning bass.
        nearby = np.arange(entry - radius, entry + radius + 1)
        bass_flux = np.maximum(db(bass_power[nearby]) - db(bass_power[nearby - 1]), 0)
        salience = flux[nearby] * (1 + np.minimum(bass_flux, 12) / 12)
        if np.any(salience):
            entry = int(nearby[np.argmax(salience)])
        drops.append((entry, float(score[index])))

    events = []
    floor = 0
    level = db(power)
    bass = db(bass_power)
    brightness = spectrum[:, 3:].sum(axis=1)
    for entry, strength in sorted(drops):
        build = find_build(entry, floor, step, level, bass, brightness, attacks)
        events.append({
            "drop": entry * step,
            "build": build,
            "score": round(strength, 2),
            "acceleration": build_acceleration(build, entry, step, level, brightness, attacks),
        })
        floor = entry + round(2 / step)
    return events


def timeline(events, duration):
    segments = []
    cursor = 0.0

    def add(phase, start, end, first, last):
        start, end = round(start, 3), round(end, 3)
        if end > start:
            segments.append({
                "phase": phase, "start": start, "end": end,
                "valueStart": first, "valueEnd": last,
            })

    for index, event in enumerate(events):
        build = event["build"]
        drop = event["drop"]
        if index == 0:
            start = drop if build is None else build
            add("idle", 0, start, 0, 0)
            cursor = start
        build_level = 0
        for time, strength in event.get("acceleration", ()):
            add("build", cursor, time, build_level, strength)
            cursor = time
            build_level = strength
        add("build", cursor, drop, build_level, 1)
        following = events[index + 1] if index + 1 < len(events) else None
        resume = duration if following is None else following["drop"]
        if following is not None and following["build"] is not None:
            resume = max(drop, following["build"])
        burst_end = min(drop + RELEASE_BURST_SECONDS, resume)
        add("release", drop, burst_end, -1, -.2)
        add("release", burst_end, resume, -.2, -.2)
        cursor = resume
    if not events:
        add("idle", 0, duration, 0, 0)
    return segments


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--max-seconds", type=int)
    args = parser.parse_args()
    try:
        samples, rate = read_audio(args.audio, args.max_seconds)
    except (OSError, ValueError, EOFError, wave.Error, subprocess.TimeoutExpired) as error:
        parser.exit(2, f"Could not read audio: {error}\n")
    if not len(samples):
        parser.exit(2, "The input has no audio samples.\n")
    if args.max_seconds and len(samples) > args.max_seconds * rate:
        parser.exit(2, "The input exceeds the analysis duration limit.\n")
    events = detect(samples, rate)
    print(json.dumps({
        "duration": round(len(samples) / rate, 3),
        "drops": [{
            "time": round(event["drop"], 3),
            "buildStart": round(event["build"], 3) if event["build"] is not None else None,
            "score": event["score"],
        } for event in events],
        "segments": timeline(events, len(samples) / rate),
    }, indent=2))


if __name__ == "__main__":
    main()
