import { artistCredits, artistKey } from './artists.js?v=2';
import { API_BASE } from './config.js';

const genreFamilies = [
  {name:'Hip-Hop', match:/\b(hip hop|rap|trap|drill)\b/, aliases:['hip hop rap', 'rap'],
    subgenres:['Old School Hip-Hop','Conscious Hip-Hop','Trap','Drill','Alternative Hip-Hop']},
  {name:'Rock', match:/\b(rock|metal|punk|grunge|shoegaze)\b|^(alternative|adult alternative)$/,
    subgenres:['Hard Rock','Pop Rock','Classic Rock','Indie Rock','Metal']},
  {name:'Electronic', match:/\b(electronic|dance|edm|house|techno|trance|dubstep|ambient|drum and bass)\b/,
    aliases:['dance', 'edm'], subgenres:['House','Techno','Trance','Drum and Bass','Ambient']},
  {name:'R&B & Soul', match:/\b(r b|rhythm and blues|soul|funk|motown)\b/,
    aliases:['r b soul', 'r b'], subgenres:['Contemporary R&B','Neo-Soul','Funk','Motown','Classic Soul']},
  {name:'Pop', match:/\bpop\b/, subgenres:['Dance Pop','Synth-Pop','Indie Pop','K-Pop','Teen Pop']},
  {name:'Jazz', match:/\b(jazz|bebop|swing|fusion)\b/,
    subgenres:['Bebop','Smooth Jazz','Swing','Jazz Fusion','Vocal Jazz']},
  {name:'Blues', match:/\bblues\b/, subgenres:['Delta Blues','Chicago Blues','Electric Blues','Acoustic Blues']},
  {name:'Classical', match:/\b(classical|baroque|chamber music|opera)\b/,
    subgenres:['Baroque','Romantic Classical','Chamber Music','Opera','Contemporary Classical']},
  {name:'Country', match:/\b(country|bluegrass|honky tonk)\b/,
    subgenres:['Classic Country','Country Pop','Bluegrass','Outlaw Country','Alt-Country']},
  {name:'Folk', match:/\b(folk|americana|celtic)\b/,
    subgenres:['Traditional Folk','Indie Folk','Americana','Celtic Folk']},
  {name:'Latin', match:/\b(latin|latino|reggaeton|salsa|bachata|merengue|regional mexicano)\b/,
    aliases:['latino'], subgenres:['Latin Pop','Reggaeton','Salsa','Bachata','Regional Mexican']},
  {name:'Reggae', match:/\b(reggae|dub|ska|dancehall)\b/,
    subgenres:['Roots Reggae','Dub','Ska','Dancehall']},
  {name:'World', match:/\b(world|african|afrobeats|brazilian|flamenco|samba|fado|bossa nova)\b/,
    subgenres:['Afrobeats','Bossa Nova','Samba','Flamenco','Fado']},
  {name:'Indian', match:/\b(indian|bollywood|punjabi|hindustani|carnatic)\b/,
    subgenres:['Bollywood','Punjabi Pop','Hindustani Classical','Carnatic Music']},
  {name:'Soundtracks', match:/\b(soundtrack|soundtracks|musicals|film score)\b/,
    aliases:['soundtrack'], subgenres:['Film Scores','Video Game Soundtracks','Broadway Musicals','TV Soundtracks']},
  {name:'Christian & Gospel', match:/\b(christian|gospel|worship)\b/,
    aliases:['christian', 'gospel'], subgenres:['Contemporary Christian','Christian Rock','Traditional Gospel','Worship']},
  {name:'New Age', match:/\b(new age|meditation|healing)\b/,
    subgenres:['Meditation Music','Nature Sounds','Relaxation Music','New Age Piano']}
];

const genreKey = name => artistKey(name).normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const knownGenres = new Map(genreFamilies.flatMap(family=>
  [family.name,...(family.aliases || []),...family.subgenres].map(name=>[genreKey(name),family])));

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
    const catalogGenre = catalog.get(artist.name);
    if (!catalogGenre) continue;
    const variantKey = genreKey(catalogGenre);
    const family = knownGenres.get(variantKey) || genreFamilies.find(({match})=>match.test(variantKey));
    const name = family?.name || catalogGenre;
    const key = genreKey(name);
    if (!genres.has(key)) genres.set(key, {name, score:0, variants:new Map(), family});
    const genre = genres.get(key);
    genre.score += artist.score;
    if (variantKey===key || family?.aliases?.includes(variantKey)) continue;
    const variant = genre.variants.get(variantKey);
    const variantName = family?.subgenres.find(name=>genreKey(name)===variantKey) || catalogGenre;
    genre.variants.set(variantKey, {name:variantName, score:(variant?.score || 0) + artist.score});
  }
  return [...genres.values()].sort((a,b) => b.score - a.score).slice(0,4).map(({name,score,variants,family})=>{
    const favorites = [...variants.values()].sort((a,b) => b.score - a.score).map(variant=>variant.name);
    const options = [...favorites,...(family?.subgenres || [])];
    const unique = new Map();
    for (const option of options) {
      const key = genreKey(option);
      if (!unique.has(key)) unique.set(key,option);
    }
    return {name, score, subgenres:[...unique.values()].slice(0,5)};
  });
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
const mainInner = 122;
const mainOuter = 194;
const mainMidpoint = (mainInner + mainOuter) / 2;
const subgenreInner = 201;
const subgenreOuter = subgenreInner + mainOuter - mainInner;
const subgenreMidpoint = (subgenreInner + subgenreOuter) / 2;
// Equal radial thickness and equal arc length through each sector's midpoint.
const subgenreWidth = sectorWidth * mainMidpoint / subgenreMidpoint;
const subgenreGap = .8;
const sectorCenter = index => 202.5 + (index + .5) * sectorWidth;
const point = (radius, angle) => {
  const radians = angle * Math.PI / 180;
  return [200 + radius * Math.sin(radians), 200 - radius * Math.cos(radians)];
};
const arcSector = (start, end, inner, outer) =>
  `M${point(outer,start)} A${outer} ${outer} 0 0 1 ${point(outer,end)} L${point(inner,end)} A${inner} ${inner} 0 0 0 ${point(inner,start)} Z`;

export const vibeWedges = Array.from({length:8}, (_,index) => {
  const angle = sectorCenter(index);
  const [x,y] = point(157, angle);
  return {
    x:x - 42, y:y - 23,
    path:arcSector(angle-sectorWidth/2,angle+sectorWidth/2,mainInner,mainOuter)
  };
});

export function subgenreWedges(genreIndex, count) {
  return Array.from({length:count}, (_,index) => {
    const angle = sectorCenter(genreIndex) + (index - (count - 1) / 2) * (subgenreWidth + subgenreGap);
    const [x,y] = point(subgenreMidpoint,angle);
    // Keep each label tangent to the ring with the text right side up.
    const rotation = (angle + 90) % 180 - 90;
    return {x,y,rotation,path:arcSector(angle-subgenreWidth/2,angle+subgenreWidth/2,subgenreInner,subgenreOuter)};
  });
}
