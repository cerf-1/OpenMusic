import assert from 'node:assert/strict';
import {test} from 'node:test';
import {discoverySeeds, diversifyByArtist, heardArtists, rankListening, recordListening} from '../dist/recommendations.js';

const track = (index, artist) => ({video_id:`T${String(index).padStart(10,'0')}`, title:`Track ${index}`, artist});
const [a, a2, b, c, d, e] = [track(1,'A'),track(2,'A'),track(3,'B'),track(4,'C'),track(5,'D'),track(6,'E')];
const today = new Date(2026,10,28,12).getTime();
const day = 86400000;

test('on-repeat counts real return visits higher than many plays in one day and expires old history', () => {
  let history = recordListening({},e,today-30*day);
  history = recordListening(history,a,today-day);
  for(let count=0;count<5;count++)history=recordListening(history,b,today);
  history = recordListening(history,a,today);
  assert.deepEqual(rankListening(history,today).map(({track,listens})=>[track.video_id,listens]),
    [[a.video_id,2],[b.video_id,2]]);
  assert.deepEqual([...heardArtists(rankListening(history,today),[c])], ['a','b','c']);
});

test('discovery rotates distinct seed artists and recovery spreads consecutive tracks across artists', () => {
  assert.deepEqual(discoverySeeds([a,a2,b,c,d,e],0),[a,b,c]);
  assert.deepEqual(discoverySeeds([a,a2,b,c,d,e],1),[b,c,d]);
  assert.deepEqual(diversifyByArtist([a,a2,b,c,d]),[a,b,c,d,a2]);
});
