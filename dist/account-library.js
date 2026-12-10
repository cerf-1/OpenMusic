import { artistCredits } from './artists.js?v=2';

export const legacyPlaylistKey = 'openmusic-playlists';
export const legacyListeningKey = user => `openmusic-listening-v1:account-${user.id}`;

export function accountTrack(item) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(item?.video_id || '') ||
      typeof item.title !== 'string' || !item.title.trim()) return null;

  const cover = item.cover || item.cover_link;
  let safeCover = null;
  if (typeof cover === 'string' && cover.length <= 2048) {
    const path = cover.startsWith('/assets/') ? '.' + cover : cover;
    if (/^\.\/assets\/[a-z0-9-]+\.(jpg|png)$/.test(path)) safeCover = path;
    else if (path.startsWith('https://') && !/\s/.test(path)) {
      try {
        const url = new URL(path);
        if (!url.username && url.hostname) safeCover = path;
      } catch {}
    }
  }

  const duration = Math.round(item.duration ?? item.duration_seconds);
  return {
    video_id: item.video_id, title: item.title.trim().slice(0, 300),
    artist: typeof item.artist === 'string' ? item.artist.slice(0, 300) : '',
    artist_credits: artistCredits(item).slice(0, 50).map(credit => ({
      name: credit.name.slice(0, 300), browse_id: credit.browse_id || null
    })),
    cover: safeCover,
    duration_seconds: duration > 0 && duration <= 604800 ? duration : null
  };
}

export function legacyPlaylists(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 50) : '';
    if (!name || !Array.isArray(item.tracks)) return [];
    return [{index, name, tracks: item.tracks.map(accountTrack).filter(Boolean)}];
  });
}

export async function legacyPlaylistId(playlist) {
  const identity = [playlist.index, playlist.name, playlist.tracks.map(track => track.video_id)];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(identity)));
  const hex = [...new Uint8Array(hash, 0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function legacyListening(value, now = Date.now()) {
  const today = Math.floor(now / 86400000);
  return Object.values(value?.history || {}).flatMap(entry => {
    const track = accountTrack(entry?.track);
    if (!track || !Number.isSafeInteger(entry.lastPlayed) || entry.lastPlayed < 0) return [];
    const days = {};
    for (const [day, count] of Object.entries(entry.days || {})) {
      const n = Number(day);
      if (!Number.isInteger(n) || n <= today - 30 || n > today + 1 || (count !== 1 && count !== 2)) continue;
      const key = Math.min(n, today);
      days[key] = Math.min(2, (days[key] || 0) + count);
    }
    return Object.keys(days).length ? [{track, days, lastPlayed: entry.lastPlayed}] : [];
  }).slice(0, 250);
}
