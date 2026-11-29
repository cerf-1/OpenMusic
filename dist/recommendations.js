import { artistCredits, artistKey } from './artists.js?v=2';

const DAY = 86400000;
const HISTORY_DAYS = 30;
const MAX_HISTORY = 250;

function localDay(now) {
  return Math.floor((now - new Date(now).getTimezoneOffset() * 60000) / DAY);
}

export function rankListening(history, now = Date.now()) {
  const today = localDay(now);
  return Object.values(history).flatMap(entry => {
    if (!/^[\w-]{11}$/.test(entry?.track?.video_id || '') || typeof entry.track.title !== 'string') return [];
    const days = Object.entries(entry.days || {}).filter(([day, plays]) =>
      Number(day) <= today && Number(day) > today - HISTORY_DAYS && (plays === 1 || plays === 2));
    if (!days.length) return [];
    const listens = days.reduce((total, [, plays]) => total + plays, 0);
    const score = days.reduce((total, [day, plays]) =>
      total + (plays === 2 ? 1.4 : 1) / (1 + (today - Number(day)) / 7), 0);
    return [{track:entry.track, days:Object.fromEntries(days), lastPlayed:entry.lastPlayed, listens, score}];
  }).sort((a, b) => b.score - a.score || b.lastPlayed - a.lastPlayed);
}

export function recordListening(history, track, now = Date.now()) {
  const ranked = rankListening(history, now);
  const previous = ranked.find(entry => entry.track.video_id === track.video_id);
  const day = localDay(now);
  const days = {...previous?.days};
  days[day] = Math.min(2, (days[day] || 0) + 1);
  const entries = [{track, days, lastPlayed:now}, ...ranked.filter(entry => entry !== previous)
    .sort((a, b) => b.lastPlayed - a.lastPlayed)].slice(0, MAX_HISTORY);
  return Object.fromEntries(entries.map(({track, days, lastPlayed}) => [track.video_id, {track, days, lastPlayed}]));
}

export function primaryArtist(track) {
  return artistKey(artistCredits(track)[0]?.name);
}

export function discoverySeeds(candidates, rotation) {
  const byArtist = new Map();
  for (const track of candidates) {
    const key = primaryArtist(track) || track.video_id;
    if (!byArtist.has(key)) byArtist.set(key, track);
    if (byArtist.size === 8) break;
  }
  const pool = [...byArtist.values()];
  const offset = pool.length > 3 ? rotation % pool.length : 0;
  return [...pool.slice(offset), ...pool.slice(0, offset)].slice(0, 3);
}

export function heardArtists(ranked, seeds) {
  const listens = new Map();
  for (const entry of ranked) {
    for (const name of new Set(artistCredits(entry.track).map(credit => artistKey(credit.name)))) {
      listens.set(name, (listens.get(name) || 0) + entry.listens);
    }
  }
  const excluded = new Set([...listens].filter(([, count]) => count >= 2).map(([name]) => name));
  for (const seed of seeds) {
    for (const credit of artistCredits(seed)) excluded.add(artistKey(credit.name));
  }
  return excluded;
}

export function interleave(groups) {
  const count = Math.max(0, ...groups.map(group => group.length));
  return Array.from({length:count}, (_, index) =>
    groups.flatMap(group => index < group.length ? [group[index]] : [])).flat();
}

export function diversifyByArtist(items) {
  const groups = new Map();
  for (const item of items) {
    const key = primaryArtist(item) || item.video_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return interleave([...groups.values()]);
}
