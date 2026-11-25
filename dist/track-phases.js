import { API_BASE } from './config.js';

const IDLE = { phase: 'idle', strength: 0 };
const clamp = value => Math.max(0, Math.min(1, value));

export function phaseAt(segments, time) {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (segments[middle].start <= time) low = middle + 1;
    else high = middle;
  }
  const phase = segments[low - 1];
  if (!phase || time >= phase.end) return IDLE;
  const progress = (time - phase.start) / (phase.end - phase.start);
  const value = phase.valueStart + (phase.valueEnd - phase.valueStart) * progress;
  return { phase: phase.phase, strength: Math.abs(value) };
}

export function particleSpeed({ phase, strength }) {
  if (phase === 'build') return .42 + 2.5 * strength ** 1.5;
  if (phase === 'release') return -(.5 + 3.3 * strength);
  return 0;
}

function meanBetween(history, start, end) {
  const values = { level: 0, bass: 0, bright: 0, flux: 0 };
  let count = 0;
  for (const point of history) {
    if (point.time > end) break;
    if (point.time < start) continue;
    values.level += point.level;
    values.bass += point.bass;
    values.bright += point.bright;
    values.flux += point.flux;
    count++;
  }
  if (!count) return null;
  for (const key of Object.keys(values)) values[key] /= count;
  return values;
}

export function createLivePhaseDetector() {
  let history = [];
  let lastTime;
  let phase = IDLE;
  let lastDrop = -Infinity;
  let riseStart;

  return {
    observe(time, features) {
      if (lastTime !== undefined && (time < lastTime || time - lastTime > 1)) {
        history = [];
        phase = IDLE;
        lastDrop = -Infinity;
        riseStart = undefined;
      }
      if (!features || time - (lastTime ?? -Infinity) < .055) return phase;
      history.push({ time, ...features });
      lastTime = time;
      while (history[0].time < time - 12) history.shift();
      if (time - history[0].time < 1.1) return phase;

      const prior = meanBetween(history, time - .95, time - .45);
      const first = meanBetween(history, time - .32, time - .17);
      const second = meanBetween(history, time - .17, time);
      if (!prior || !first || !second) return phase;

      // Both halves must confirm the energy return, so a single transient does not flip the phase.
      const impact = [first, second].every(part =>
        part.level > prior.level + 2.7 ||
        (part.bass > prior.bass + 5 && part.level > prior.level + .6)
      );
      if (impact && prior.level > -90 && time - lastDrop > 2.5) {
        lastDrop = time;
        riseStart = undefined;
        phase = { phase: 'release', strength: 1 };
        return phase;
      }

      const current = meanBetween(history, time - 1.35, time);
      const baseline = meanBetween(history, Math.max(time - 6, lastDrop + .35), time - 2);
      if (baseline && time - lastDrop > 1.8) {
        const level = clamp((current.level - baseline.level - .6) / 3.2);
        const bright = clamp((current.bright - baseline.bright - .025) / .13);
        const rhythm = clamp((current.flux - baseline.flux - .012) / .09);
        const bassCut = current.bass < baseline.bass - 5 && current.level > baseline.level - 8;
        const trend = Math.max(level, .55 * bright + .45 * rhythm, bassCut ? .52 : 0);
        if (trend >= .39) riseStart ??= time;
        else riseStart = undefined;
        if (riseStart !== undefined && time - riseStart >= .65) {
          const accumulated = phase.phase === 'build' ? phase.strength : 0;
          const strength = .65 * trend + .35 * clamp((time - riseStart) / 8);
          phase = { phase: 'build', strength: Math.max(accumulated, strength) };
        }
      }
      if (phase.phase === 'release') {
        phase = { phase: 'release', strength: Math.max(.2, 1 - (time - lastDrop) / 5) };
      } else if (phase.phase === 'build' && riseStart === undefined) {
        // Hold a build through a short break or plateau immediately before impact.
        phase = { phase: 'build', strength: phase.strength * .978 };
        if (phase.strength < .1) phase = IDLE;
      }
      return phase;
    },
  };
}

export function createTrackPhaseReader() {
  const cache = new WeakMap();
  let track;
  let path;
  let request;
  let segments;
  let detector = createLivePhaseDetector();
  let sampleTime;
  let live = IDLE;
  let frequency;
  let previousSpectrum;

  function reset() {
    detector = createLivePhaseDetector();
    sampleTime = undefined;
    previousSpectrum = undefined;
    live = IDLE;
  }

  function select(next) {
    if (track === next && path === next?.audio_path) return;
    request?.abort();
    track = next;
    path = next?.audio_path;
    segments = next && cache.get(next);
    reset();
    if (!path || segments) return;
    const controller = new AbortController();
    request = controller;
    fetch(`${API_BASE}${path}/phases`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(52000)]),
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      if (!controller.signal.aborted && Array.isArray(result.segments)) {
        segments = result.segments.some(item => item.phase === 'build' || item.phase === 'release')
          ? result.segments : [];
        cache.set(next, segments);
      }
    }).catch(() => {});
  }

  function read(next, position, analyser, playing) {
    select(next);
    if (segments?.length) return phaseAt(segments, position);
    if (position < sampleTime || position - sampleTime > 1) reset();
    if (!playing || !analyser || position - (sampleTime ?? -Infinity) < .055) return live;

    if (frequency?.length !== analyser.frequencyBinCount) {
      frequency = new Float32Array(analyser.frequencyBinCount);
      previousSpectrum = undefined;
    }
    analyser.getFloatFrequencyData(frequency);
    previousSpectrum ??= new Float32Array(frequency.length);
    const binHz = analyser.context.sampleRate / analyser.fftSize;
    let total = 0;
    let bass = 0;
    let bright = 0;
    let flux = 0;
    for (let i = Math.ceil(40 / binHz); i < frequency.length && i * binHz <= 8000; i++) {
      const power = 10 ** (frequency[i] / 10);
      const amplitude = Math.sqrt(power);
      total += power;
      if (i * binHz < 250) bass += power;
      if (i * binHz >= 1600) bright += power;
      flux += Math.max(0, amplitude - previousSpectrum[i]);
      previousSpectrum[i] = amplitude;
    }
    sampleTime = position;
    live = detector.observe(position, {
      level: 10 * Math.log10(Math.max(total, 1e-12)),
      bass: 10 * Math.log10(Math.max(bass, 1e-12)),
      bright: bright / Math.max(total, 1e-12),
      flux: Math.min(1, flux / (8 * Math.sqrt(Math.max(total, 1e-12)))),
    });
    return live;
  }

  return { read, reset };
}
