import { API_BASE } from './config.js';

async function fetchLyrics(videoId, signal) {
  const response = await fetch(`${API_BASE}/api/v1/lyrics`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({video_id: videoId}),
    signal,
  });
  if (!response.ok) throw new Error('Could not load lyrics');
  return response.json();
}

function cueAtOrBefore(cues, time) {
  let low = 0;
  let high = cues.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (cues[mid].start <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

export function createKaraoke(room, getPosition) {
  const toggle = room.querySelector('.karaoke-toggle');
  const panel = room.querySelector('.karaoke-panel');
  const viewport = panel.querySelector('.karaoke-viewport');
  const reel = panel.querySelector('.karaoke-reel');
  const status = panel.querySelector('.karaoke-status');
  const retry = panel.querySelector('.karaoke-retry');
  const source = panel.querySelector('.karaoke-source');
  let enabled = false;
  let playing = false;
  let videoId = null;
  let controller = null;
  let cues = null;
  let rows = [];
  let frame = 0;
  let anchor = -1;
  let highlighted = -1;

  function centerReel(animate = false) {
    const row = rows[anchor];
    if (!row) return;
    const offset = `${-row.offsetTop - row.offsetHeight / 2}px`;
    if (reel.style.getPropertyValue('--lyric-offset') === offset) return;
    reel.classList.toggle('is-rolling', animate);
    reel.style.setProperty('--lyric-offset', offset);
  }

  function renderPosition(seconds, animate = false) {
    if (!enabled || !cues?.length) return;
    const time = seconds * 1000;
    const index = cueAtOrBefore(cues, time);
    const active = index >= 0 && time < cues[index].end ? index : -1;
    const nextAnchor = Math.max(0, index);
    if (anchor === nextAnchor && highlighted === active) return;

    const roll = animate && anchor >= 0 && nextAnchor === anchor + 1;
    rows[highlighted]?.removeAttribute('aria-current');
    anchor = nextAnchor;
    highlighted = active;
    rows[highlighted]?.setAttribute('aria-current', 'true');
    rows.forEach((row, i) => {
      row.classList.toggle('is-near', Math.abs(i - anchor) === 1 || (active < 0 && i === anchor));
      row.classList.toggle('is-distant', Math.abs(i - anchor) === 2);
      row.classList.toggle('is-active', i === active);
    });
    centerReel(roll);
  }

  function syncClock() {
    if (enabled && playing && cues?.length) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  function tick() {
    frame = 0;
    renderPosition(getPosition(), true);
    syncClock();
  }

  function showStatus(message, canRetry = false) {
    status.textContent = message;
    retry.hidden = !canRetry;
    panel.classList.toggle('has-lyrics', !message);
  }

  function cancelRequest() {
    controller?.abort();
    controller = null;
  }

  async function load() {
    if (!videoId || controller || cues !== null) return;
    const request = new AbortController();
    controller = request;
    showStatus('Loading lyrics…');
    try {
      const result = await fetchLyrics(videoId, request.signal);
      if (request.signal.aborted) return;
      const lines = result?.lines;
      if (!Array.isArray(lines) || lines.some(line => typeof line?.text !== 'string' ||
          !Number.isFinite(line.start) || !Number.isFinite(line.end))) throw new Error('Invalid lyrics response');
      if (!lines.length) {
        cues = lines;
        showStatus('No synced lyrics for this track.');
        return;
      }
      rows = lines.map(({text}) => {
        const row = document.createElement('div');
        row.className = 'karaoke-line';
        row.dir = 'auto';
        row.textContent = text;
        return row;
      });
      cues = lines;
      reel.replaceChildren(...rows);
      source.textContent = typeof result.source === 'string' ? result.source : '';
      showStatus('');
      renderPosition(getPosition());
      syncClock();
    } catch {
      if (!request.signal.aborted) showStatus('Couldn’t load lyrics.', true);
    } finally {
      if (controller === request) controller = null;
    }
  }

  function seek(seconds) {
    reel.classList.remove('is-rolling');
    renderPosition(seconds);
  }

  function switchMode() {
    enabled = !enabled;
    toggle.setAttribute('aria-checked', String(enabled));
    room.classList.toggle('karaoke-enabled', enabled);
    panel.inert = !enabled;
    if (enabled) {
      load();
      seek(getPosition());
    } else {
      cancelRequest();
    }
    syncClock();
  }

  const observer = new ResizeObserver(() => centerReel());
  observer.observe(viewport);
  observer.observe(reel);
  toggle.addEventListener('click', switchMode);
  retry.addEventListener('click', () => {
    toggle.focus();
    load();
  });

  return {
    sync(trackId, isPlaying) {
      playing = isPlaying;
      if (videoId !== trackId) {
        cancelRequest();
        videoId = trackId;
        cues = null;
        rows = [];
        anchor = highlighted = -1;
        reel.classList.remove('is-rolling');
        reel.replaceChildren();
        source.textContent = '';
        if (enabled) load();
      }
      renderPosition(getPosition());
      syncClock();
    },
    seek,
    destroy() {
      enabled = false;
      syncClock();
      cancelRequest();
      observer.disconnect();
    },
  };
}
