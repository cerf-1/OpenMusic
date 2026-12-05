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

const stationCount = 8;
// Repeat the stations around the dial to keep neighboring labels visible on a wide arc.
const sectorCount = stationCount * 2;
const sectorWidth = 360 / sectorCount;
const labelRadius = 182;
const point = (radius, angle) => {
  const radians = angle * Math.PI / 180;
  return [200 + radius * Math.sin(radians), 200 - radius * Math.cos(radians)];
};

export const vibeWedges = Array.from({length:sectorCount}, (_, index) => {
  const angle = index * sectorWidth;
  const start = angle - sectorWidth / 2;
  const end = angle + sectorWidth / 2;
  const [x,y] = point(labelRadius, angle);
  const path = `M${point(194,start)} A194 194 0 0 1 ${point(194,end)} L${point(122,end)} A122 122 0 0 0 ${point(122,start)} Z`;
  return {x:x / 4, y:y / 4, path, choiceIndex:index % stationCount};
});

const wrapIndex = step => ((step % sectorCount) + sectorCount) % sectorCount;

export function bindVibeWheel(section, onTurn, onPlay) {
  const viewport = section.querySelector('.vibe-window');
  const disc = viewport.querySelector('.vibe-disc');
  const labels = [...disc.querySelectorAll('.vibe-sector')];
  const paths = [...disc.querySelectorAll('path')];
  let step = 0, drag = null, suppressClick = false;

  function rotate(degrees) {
    disc.style.setProperty('--vibe-angle', `${degrees}deg`);
  }

  const distanceFrom = (index, center) =>
    wrapIndex(index - center + sectorCount / 2) - sectorCount / 2;

  function updateCenter() {
    const center = wrapIndex(step);
    for (const [index, label] of labels.entries()) {
      const distance = Math.abs(distanceFrom(index, center));
      label.tabIndex = distance === 0 && !label.disabled ? 0 : -1;
      label.setAttribute('aria-hidden', String(distance > 2));
      label.classList.toggle('is-centered', distance === 0);
      label.classList.toggle('is-near', distance === 1);
      paths[index].classList.toggle('is-centered', distance === 0);
    }
    viewport.tabIndex = labels[center].disabled ? 0 : -1;
  }

  function turn(next, focus = false) {
    const changed = step !== next;
    step = next;
    rotate(-step * sectorWidth);
    const index = wrapIndex(step);
    updateCenter();
    if (changed) onTurn(vibeWedges[index].choiceIndex);
    if (focus) (labels[index].disabled ? viewport : labels[index]).focus({preventScroll:true});
  }

  function advance(direction, focus = false) {
    for (let distance = 1; distance < stationCount; distance++) {
      const next = step + direction * distance;
      if (!labels[wrapIndex(next)].disabled) {
        turn(next, focus);
        return;
      }
    }
  }

  section.querySelector('.vibe-picker').addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    advance(event.key === 'ArrowLeft' ? -1 : 1, true);
  });

  viewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag || event.target.closest('.vibe-subgenre-toggle')) return;
    suppressClick = false;
    drag = {
      id:event.pointerId, x:event.clientX, moved:false, travel:0,
      pixelsPerSector:disc.offsetWidth * (labelRadius / 400) * (sectorWidth * Math.PI / 180)
    };
    event.target.setPointerCapture(event.pointerId);
  });

  viewport.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const distance = event.clientX - drag.x;
    if (!drag.moved && Math.abs(distance) < 7) return;
    drag.moved = true;
    drag.travel = distance / drag.pixelsPerSector;
    viewport.classList.add('is-dragging');
    rotate((drag.travel - step) * sectorWidth);
  });

  function stopDrag(event) {
    if (drag?.id !== event.pointerId) return;
    const {moved, travel} = drag;
    drag = null;
    if (!moved) return;
    viewport.classList.remove('is-dragging');
    suppressClick = true;
    const focus = document.activeElement === viewport || labels.includes(document.activeElement);
    const offset = Math.round(-travel);
    if (event.type !== 'pointerup' || Math.abs(travel) < .12) {
      turn(step);
    } else {
      const direction = -Math.sign(travel);
      const next = step + (offset || direction);
      if (labels[wrapIndex(next)].disabled) {
        advance(direction, focus);
        rotate(-step * sectorWidth);
      } else {
        turn(next, focus);
      }
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(event, stopDrag);
  }

  viewport.addEventListener('click', event => {
    if (suppressClick && event.detail) return;
    const target = event.target.closest('[data-vibe-index]');
    if (!target) return;
    const index = Number(target.dataset.vibeIndex);
    if (labels[index].disabled) return;
    turn(step + distanceFrom(index, step), true);
    onPlay(vibeWedges[index].choiceIndex);
  });

  return {
    get index() { return vibeWedges[wrapIndex(step)].choiceIndex; },
    update(choices, activeKey) {
      labels.forEach((label, index) => {
        const {choiceIndex} = vibeWedges[index];
        const choice = choices[choiceIndex];
        const type = choiceIndex < 4 ? 'Genre' : 'Similar to';
        const active = !!choice && (choice.key === activeKey || !!activeKey?.startsWith(choice.key + '/'));
        label.disabled = !choice;
        label.setAttribute('aria-label', choice ? (choiceIndex < 4 ? choice.name : `Similar to ${choice.name}`) : `${type} unavailable`);
        label.setAttribute('aria-pressed', String(active));
        label.querySelector('span').textContent = choice?.name || '';
        paths[index].classList.toggle('is-active', active);
        paths[index].classList.toggle('is-empty', !choice);
      });
      updateCenter();
    }
  };
}
