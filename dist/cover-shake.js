export function createCoverShake(stage) {
  let lastPeak = -Infinity;
  let animation;

  return (signal, now) => {
    if (!signal) {
      animation?.cancel();
      animation = undefined;
      lastPeak = -Infinity;
      return;
    }

    // A bass transient must also stand out against the track's typical loudness.
    const { level, bass, attack } = signal;
    if (level < .7 || bass < .74 || attack < .35 || now - lastPeak < 180) return;
    lastPeak = now;

    const distance = 1.2 + attack;
    const keyframes = [
      { translate: '0 0', offset: 0 },
      { translate: `0 -${distance}px`, offset: .2 },
      { translate: `0 ${distance * .4}px`, offset: .55 },
      { translate: '0 0', offset: 1 },
    ];
    animation = stage.animate(keyframes, { duration: 145 });
  };
}
