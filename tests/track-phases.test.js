import assert from 'node:assert/strict';
import test from 'node:test';
import { createLivePhaseDetector, particleSpeed, phaseAt } from '../dist/track-phases.js';

test('the audio clock switches direction at the exact drop and after seeking', () => {
  const segments = [
    { phase: 'build', start: 7, end: 13, valueStart: 0, valueEnd: 1 },
    { phase: 'release', start: 13, end: 18, valueStart: -1, valueEnd: -.2 },
    { phase: 'build', start: 18, end: 23, valueStart: 0, valueEnd: 1 },
  ];
  const speedAt = time => particleSpeed(phaseAt(segments, time));
  assert.equal(speedAt(1), 0);
  assert.ok(speedAt(12.99) > speedAt(8));
  assert.ok(speedAt(13) < speedAt(16));
  assert.ok(speedAt(18) > 0);
  assert.ok(speedAt(17.99) < 0);
});

test('live analysis rejects a single hit and releases when the stronger section holds', () => {
  const detector = createLivePhaseDetector();
  const phases = [];
  for (let tick = 0; tick <= 300; tick++) {
    const time = tick * .06;
    const hit = tick === 35;
    const rise = Math.min(8, Math.max(0, time - 4));
    const drop = time >= 12;
    const phase = detector.observe(time, {
      level: -32 + (hit ? 12 : drop ? 12 : .6 * rise),
      bass: -44 + (hit ? 15 : drop ? 17 : 0),
      bright: .1 + (drop ? 0 : .025 * rise),
      flux: .05 + (drop ? 0 : .014 * rise),
    });
    phases.push({ time, ...phase });
  }

  assert.equal(phases[45].phase, 'idle');
  assert.equal(phases[165].phase, 'build');
  const release = phases.find(frame => frame.phase === 'release');
  assert.ok(release.time >= 12 && release.time < 12.5, release.time);
  assert.equal(phases.at(-1).phase, 'release');
  assert.equal(detector.observe(3, { level: -30, bass: -44, bright: .1, flux: .05 }).phase, 'idle');
});
