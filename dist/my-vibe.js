import { artistCredits, artistKey } from './artists.js?v=2';
import { API_BASE } from './config.js';

export function vibeArtists(ranked, liked) {
  const songs = new Map(ranked.map(({track, score}) => [track.video_id, {track, score}]));
  for (const track of liked) {
    const previous = songs.get(track.video_id);
    songs.set(track.video_id, {track, score:(previous?.score || 0) + 1});
  }
  const artists = new Map();
  for (const {track, score} of songs.values()) {
    for (const credit of artistCredits(track)) {
      const key = artistKey(credit.name);
      const previous = artists.get(key);
      artists.set(key, {
        ...credit, browse_id:credit.browse_id || previous?.browse_id,
        score:score + (previous?.score || 0),
        seed:previous && previous.seedScore >= score ? previous.seed : track.video_id,
        seedScore:Math.max(score, previous?.seedScore || 0)
      });
    }
  }
  return [...artists.values()].sort((a,b) => b.score - a.score);
}

export function vibeGenres(artists, catalog) {
  const genres = new Map();
  for (const artist of artists) {
    const name = catalog.get(artist.name);
    if (!name) continue;
    const key = artistKey(name);
    genres.set(key, {name, score:artist.score + (genres.get(key)?.score || 0)});
  }
  return [...genres.values()].sort((a,b) => b.score - a.score).slice(0,4);
}

export function similarVibeTracks(items, artist) {
  const key = artistKey(artist.name);
  return items.filter(item => {
    const credits = artistCredits(item);
    return credits.length && !credits.some(credit => artistKey(credit.name) === key ||
      (artist.browse_id && credit.browse_id === artist.browse_id));
  });
}

export async function requestVibe(path, body, signal) {
  const response = await fetch(`${API_BASE}/api/v1/vibe/${path}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    signal:AbortSignal.any([signal, AbortSignal.timeout(13000)])
  });
  if (!response.ok) throw new Error('My Vibe is unavailable.');
  return response.json();
}

const sectorWidth = 315 / 8;
const point = (radius, angle) => {
  const radians = angle * Math.PI / 180;
  return [200 + radius * Math.sin(radians), 200 - radius * Math.cos(radians)];
};

export const vibeWedges = Array.from({length:8}, (_,index) => {
  const start = 202.5 + index * sectorWidth;
  const end = start + sectorWidth;
  const [x,y] = point(157, (start + end) / 2);
  return {
    x:x - 42, y:y - 23,
    path:`M${point(194,start)} A194 194 0 0 1 ${point(194,end)} L${point(122,end)} A122 122 0 0 0 ${point(122,start)} Z`
  };
});
