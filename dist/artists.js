// Search and playback can return the same artist with a YouTube channel suffix.
export function artistKey(name) {
  return String(name || '').normalize('NFKC').trim().replace(/\s+-\s+Topic$/i, '').replace(/\s+/g, ' ').toLocaleLowerCase();
}

const albumKey = name => String(name).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export function artistCatalog(tracks, name) {
  const key = artistKey(name);
  const songs = key ? tracks.filter(track => artistKey(track.artist) === key) : [];
  const albums = new Map();
  for (const track of songs) {
    // YouTube is a source label, not an album. Never infer a discography from it.
    if (!track.album || track.album === 'YouTube' || track.video_id) continue;
    const key = albumKey(track.album);
    if (!albums.has(key)) albums.set(key, {title: track.album, art: track.art, ids: []});
    albums.get(key).ids.push(track.id);
  }
  return {name: songs[0]?.artist || name, ids: songs.map(track => track.id), albums: [...albums.values()]};
}
