import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {artistCatalog, artistKey} from '../dist/artists.js';

test('artist albums contain only their own tracks, even when album names overlap', () => {
  const tracks = [
    {id: 0, artist: 'Sora', album: 'Afterglow', art: 'a.jpg'},
    {id: 1, artist: 'Another artist', album: 'Afterglow'},
    {id: 2, artist: ' SORA ', album: 'Afterglow'},
    {id: 3, artist: 'Sora', album: 'First Light', art: 'b.jpg'}
  ];
  const catalog = artistCatalog(tracks, 'sora');
  assert.deepEqual(catalog.ids, [0, 2, 3]);
  assert.deepEqual(catalog.albums.map(album => album.ids), [[0, 2], [3]]);
});

test('YouTube tracks remain playable without inventing albums', () => {
  const tracks = [
    {id: 12, artist: 'Artist - Topic', album: 'YouTube', video_id: 'a'},
    {id: 13, artist: 'Artist', album: 'YouTube', video_id: 'b'},
    {id: 14, artist: 'Artist tribute', album: 'YouTube', video_id: 'c'}
  ];
  assert.deepEqual(artistCatalog(tracks, 'Artist').ids, [12, 13]);
  assert.deepEqual(artistCatalog(tracks, 'Artist').albums, []);
});

test('missing artists do not create an anonymous shared catalog', () => {
  assert.deepEqual(artistCatalog([{id: 0, artist: ''}], '').ids, []);
  assert.equal(artistKey('  Name   - Topic '), 'name');
  assert.deepEqual(artistCatalog([], 'Unknown').albums, []);
});
