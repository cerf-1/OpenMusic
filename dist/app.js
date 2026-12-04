import { artistBrowseId, artistCredits, artistKey, artistLabel, artistProfile } from './artists.js?v=2';
import { API_BASE } from './config.js';
import { FavoritesClient, favoriteIdentity, favoriteMetadata } from './favorites.js?v=2';
import { createArtworkWave } from './artwork-wave.js?v=9';
import { AudioEngine, searchTracks, recommendTracks, discoverMusic } from './stream.js?v=13';
import { discoverySeeds, diversifyByArtist, heardArtists, interleave, rankListening, recordListening } from './recommendations.js';
import { requestVibe, similarVibeTracks, subgenreWedges, vibeArtists, vibeGenres, vibeWedges } from './my-vibe.js?v=3';
import { createFullscreenLayout } from './fullscreen.js?v=12';
import { createPlayerMaterial } from './liquid-glass.js?v=3';

let coverWave = null;
let fullscreenLayout = null;
let miniWave = null;
const playerMaterial = createPlayerMaterial(document.querySelector('.player'));

const paths = {
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  vibe:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5m0 8v5M3 12h5m8 0h5"/>',
  library:'<path d="M4 4v16M8 4v16M13 5l4-1 4 15-4 1-4-15Z"/>',
  heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  play:'<path d="m9 5 11 7-11 7V5Z" fill="currentColor" stroke="none"/>',
  pause:'<path d="M8 5h3v14H8zm6 0h3v14h-3z" fill="currentColor" stroke="none"/>',
  previous:'<path d="M17 6.5 9 12l8 5.5Z" fill="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M5 6v12" stroke-width="2.5"/>',
  next:'<path d="m7 6.5 8 5.5-8 5.5Z" fill="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M19 6v12" stroke-width="2.5"/>',
  shuffle:'<path d="M3 6h2c5 0 8 12 13 12h3m-4-4 4 4-4 4M3 18h2c1.7 0 3.4-1.5 5-4M14 9c1.3-2 2.6-3 4-3h3m-4-4 4 4-4 4"/>',
  repeat:'<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-3v4a3 3 0 0 1-3 3H3"/>',
  volume:'<path d="m10 5-5 4H2v6h3l5 4V5Zm5 3a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  muted:'<path d="m10 5-5 4H2v6h3l5 4V5Zm5 4 6 6m0-6-6 6"/>',
  queue:'<path d="M4 5h16M4 10h16M4 15h7m4-1 6 4-6 4v-8Z"/>',
  expand:'<path d="M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6"/>',
  left:'<path d="m14 5-7 7 7 7"/>',
  right:'<path d="m10 5 7 7-7 7"/>',
  arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  telegram:'<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M22 3.2 2.3 10.8c-1.3.5-1.3 1.3-.3 1.7l5.1 1.6 1.9 5.8c.2.6.5.8.9.8.5 0 .8-.2 1.1-.5l2.5-2.4 5 3.7c.9.5 1.6.2 1.8-.9l3.2-15.8c.3-1.3-.5-2-1.5-1.6ZM8 13.7l11.5-7.2c.5-.3 1-.1.6.2l-9.4 8.5-.4 3.8L8 13.7Z"/>',
  headphones:'<path d="M3 13v-1a9 9 0 0 1 18 0v1M3 12h3v8H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 1-2Zm18 0h-3v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-1-2Z"/>',
  person:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  dots:'<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  music:'<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  arrowup:'<path d="M7 17 17 7M7 7h10v10"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.music}</svg>`;
function hydrateIcons(root=document) { root.querySelectorAll('[data-icon]').forEach(el => el.innerHTML=icon(el.dataset.icon)); }
const esc = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tracks = [];
const placeholderArt = './assets/hero.png';
let station = null, homeRadio = null;
let listeningKey = 'openmusic-listening-v1:guest';
let listeningProfile = readSaved(listeningKey, {});
let listeningReady = false, discoveryRotation = null, activeListen = null;
const vibeCatalog = new Map();
const vibeLookedUp = new Set();
let vibeChoices = [], vibeLookup = null, vibeGenreError = false;
let vibeRequest = null, vibeActive = null, vibePlaybackStatus = '';

const engine = new AudioEngine(trackEnded, message => {
  sampleListening();
  state.loading=false;state.playing=false;updatePlayback();toast(message);
}, () => {
  state.loading=false;state.playing=true;
  resumeListening();
  updatePlayback();
}, () => {
  sampleListening();
  ++state.sessionPlay;state.position=engine.getCurrentTime();state.loading=false;state.playing=false;updatePlayback();
});
function readSaved(key, fallback) { try { const result=JSON.parse(localStorage.getItem(key)); return result ?? fallback; } catch { return fallback; } }
const savedLists=readSaved('openmusic-playlists',[]);
const state = {view:'home',current:null,loading:false,playing:false,position:0,volume:.65,previousVolume:.65,shuffle:false,repeat:false,queue:[],queuePosition:-1,manualQueue:new Set(),radioQueue:new Set(),playbackAlbum:null,likes:new Set(),user:null,authError:'',favoriteErrors:new Map(),favoritesBusy:false,authEpoch:0,playlists:[],overlay:null,returnFocus:null,sessionPlay:0};
state.playlists=Array.isArray(savedLists)?savedLists.filter(p=>typeof p?.name==='string'&&Array.isArray(p.tracks)).map(p=>({
  name:p.name,
  tracks:p.tracks.filter(t=>/^[A-Za-z0-9_-]{11}$/.test(t?.video_id || '')&&typeof t.title==='string').map(registerTrack)
})):[];
const content=document.querySelector('#content');
const overlayRoot=document.querySelector('#overlay-root');
const formatTime = n => `${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`;
function persist() {
  const playlists=state.playlists.map(p=>({name:p.name,tracks:p.tracks.map(id=>({
    video_id:tracks[id].video_id, ...favoriteMetadata(tracks[id])
  }))}));
  try { localStorage.setItem('openmusic-playlists',JSON.stringify(playlists)); } catch {}
}
function toast() {} // No floating notifications anywhere in the interface.
const playbackGlyph = document.querySelector('.main-play').innerHTML;
function artistHref(name, browseId) {
  const params = new URLSearchParams({artist: name});
  if (browseId) params.set('browse_id', browseId);
  return '#' + params;
}
function artistLinks(item, fallback = '') {
  return artistCredits(item).map(({name, browse_id}) =>
    `<a class="artist-link" data-action="open-artist" href="${esc(artistHref(name,browse_id))}">${esc(name)}</a>`
  ).join(', ') || fallback;
}
function updateArtistLinks(element, item, fallback = '') {
  const markup = artistLinks(item, fallback);
  if (element.dataset.artistLinks !== markup) {
    element.innerHTML = markup;
    element.dataset.artistLinks = markup;
  }
}
function artistLinkTarget(hash) {
  const params = new URLSearchParams(hash.slice(1));
  return {name:params.get('artist'), browseId:artistBrowseId(params.get('browse_id'))};
}
function setArtistLocation(artist) {
  const hash = artist ? artistHref(artist.name, artist.browseId) : '';
  if (location.hash !== hash) history.replaceState(history.state, '', location.pathname + location.search + hash);
}
function trackRow(id,index,{table=false,queue=false,queuePosition=null}={}) { const t=tracks[id], liked=state.likes.has(id),current=state.current===id; return `<div class="track-row ${current?'current':''}" data-track="${id}" data-action="play-track" data-id="${id}"${Number.isInteger(queuePosition)?` data-queue-position="${queuePosition}"`:""}><span class="track-number">${current&&state.playing?'<span class="equalizer"><i></i><i></i><i></i></span>':String(index+1).padStart(2,'0')}</span><button class="track-thumb" style="padding:0" data-action="play-track" data-id="${id}" aria-label="Play ${esc(t.title)}"><img class="track-thumb" src="${esc(t.cover || placeholderArt)}" alt="" loading="lazy" /></button><div class="track-details"><button class="track-text" data-action="play-track" data-id="${id}"><span class="track-title">${esc(t.title)}</span></button><span class="track-artist artist-byline">${artistLinks(t)}</span></div>${table?`<span class="track-album">${esc(t.album)}</span>`:''}<button class="icon-button ${liked?'liked':''}" data-action="like" data-id="${id}" aria-label="${liked?'Remove from Liked Songs':'Add to Liked Songs'}: ${esc(t.title)}" aria-pressed="${liked}">${icon('heart')}</button><time class="track-duration">${t.duration>0?formatTime(t.duration):'—:—'}</time><button class="icon-button" data-action="${queue?'remove-queue':'track-menu'}" data-id="${id}" aria-label="${queue?'Remove from queue':'Track options'} ${esc(t.title)}">${icon(queue?'close':'dots')}</button></div>`; }
function homeContent() {
  return `<div id="home-radio">${homeRadioContent()}</div>`;
}
function homeRadioContent() {
  return `<section id="home-repeat" class="section recent-section" aria-labelledby="home-repeat-heading">
    ${homeRepeatContent()}
  </section>
  <section id="home-tracks" class="section recent-section" aria-labelledby="home-tracks-heading">
    ${homeTracksContent()}
  </section>
  <div id="home-discovery">${homeDiscoveryContent()}</div>`;
}
function homeRepeatContent() {
  const repeated=listeningReady ? rankListening(listeningProfile.history || {})
    .filter(entry=>entry.listens>=2).slice(0,12).map(entry=>registerTrack(entry.track)) : [];
  return `<div class="section-heading"><h2 id="home-repeat-heading">On repeat</h2></div>
    ${repeated.length ? `<div class="recent-tracks">${repeated.map((id,i)=>trackRow(id,i)).join('')}</div>` :
      '<p class="search-meta">Songs you play again will appear here.</p>'}`;
}
function homeTracksContent() {
  const heading='<div class="section-heading"><h2 id="home-tracks-heading">For you</h2></div>';
  if(!homeRadio)return `${heading}<p class="search-meta">Listen to or like songs to get recommendations.</p>`;
  if(!homeRadio.trackIds)return `${heading}<p class="search-meta" role="status">Finding tracks…</p>`;
  const repeated=new Set(rankListening(listeningProfile.history || {})
    .filter(entry=>entry.listens>=2).map(entry=>entry.track.video_id));
  const ids=homeRadio.trackIds.filter(id=>!repeated.has(tracks[id].video_id)).slice(0,8);
  return `${heading}${ids.length ? `<div class="recent-tracks">${ids.map((id,i)=>trackRow(id,i)).join('')}</div>` :
    '<p class="search-meta">No track recommendations available yet.</p>'}`;
}
function homeDiscoveryContent() {
  const {albums,discovering,seeds}=homeRadio || {};
  const excluded=heardArtists(rankListening(listeningProfile.history || {}),seeds || []);
  const artists=[...(homeRadio?.artists.values() || [])].filter(artist=>!excluded.has(artistKey(artist.name)));
  if(discovering)return '<p class="search-meta" role="status">Finding albums and artists…</p>';
  return `
  ${artists.length?`<section class="section artists-section" aria-labelledby="home-artists-heading">
    <div class="section-heading"><h2 id="home-artists-heading">Artists to explore</h2></div>
    <div class="artist-grid">${artists.map(artistCard).join('')}</div>
  </section>`:''}
  ${homeRadio && !artists.length && !albums?.size ? '<p class="search-meta">No artist or album recommendations available yet.</p>' : ''}
  ${albums?.size?`<section class="section" aria-labelledby="home-albums-heading">
    <div class="section-heading"><h2 id="home-albums-heading">Made for you</h2></div>
    <div class="album-grid">${[...albums.values()].map(albumCard).join('')}</div>
  </section>`:''}
  ${!homeRadio ? '<button class="pill-button primary" data-action="focus-search">Search music</button>' : ''}`;
}
function artistCard(artist) {
  return `<button class="artist-card" data-action="open-artist" data-artist="${esc(artist.name)}" data-browse-id="${esc(artist.browse_id || '')}">
    <span class="artist-avatar" aria-hidden="true">${icon('person')}${artist.header_image?`<img src="${esc(artist.header_image)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`:''}</span>
    <strong>${esc(artist.name)}</strong><span>Artist</span></button>`;
}
function albumCard(album) {
  return `<article class="album-card"><div class="album-art"><img src="${esc(album.cover)}" alt="" loading="lazy" />
    <button class="album-open" data-action="open-album" data-id="${esc(album.id)}" aria-label="Open ${esc(album.title)}"></button>
    ${albumPlayButton(album,'card-play')}</div>
    <button class="album-name" data-action="open-album" data-id="${esc(album.id)}">${esc(album.title)}</button>
    <div class="album-artist">${artistLinks(album)}</div></article>`;
}
function albumPlayButton(album,className='') {
  const playing=state.playing&&albumIsCurrent(album);
  return `<button class="album-play ${className}" data-action="play-album" data-id="${esc(album.id)}" data-playing="${playing}" aria-label="${playing?'Pause':'Play'} ${esc(album.title)}">${playbackGlyph}</button>`;
}
function albumIsCurrent(album) {
  return state.playbackAlbum===album.id&&album.tracks.includes(state.current);
}
function radioAlbum(id) {
  const album=state.overlay?.album;
  return album?.id===id?album:homeRadio?.albums.get(id);
}
function syncAlbumPlayback() {
  document.querySelectorAll('[data-action="play-album"]').forEach(button=>{
    const album=radioAlbum(button.dataset.id);
    if(!album)return;
    const playing=state.playing&&albumIsCurrent(album);
    button.dataset.playing=String(playing);
    button.setAttribute('aria-label',`${playing?'Pause':'Play'} ${album.title}`);
  });
}
function renderHomeRadio() {
  const repeat=document.querySelector('#home-repeat');
  const recommended=document.querySelector('#home-tracks');
  const discovery=document.querySelector('#home-discovery');
  if(repeat)repeat.innerHTML=homeRepeatContent();
  if(recommended)recommended.innerHTML=homeTracksContent();
  if(discovery)discovery.innerHTML=homeDiscoveryContent();
  refreshFavoriteButtons();
}
function libraryContent() { return `<section class="library-page"><h1 class="page-title">Your Library</h1><div class="library-actions"><button class="tab active" data-action="navigate" data-view="liked">Liked Songs · ${state.likes.size}</button><button class="secondary-button" data-action="new-playlist">${icon('plus')}Create playlist</button></div><div class="section-heading"><h2>Playlists</h2></div>${state.playlists.map((p,i)=>`<button class="collection-item" data-action="custom-playlist" data-id="${i}"><span class="collection-cover">${icon('music')}</span><span>${esc(p.name)}<small>${p.tracks.length} ${trackWord(p.tracks.length)}</small></span>${icon('right')}</button>`).join('')}</section>`; }
function likedContent() { const ids=[...state.likes]; return `<section class="library-page"><div class="collection-heading"><div class="large-heart">${icon('heart')}</div><div><p class="modal-eyebrow">YOUR COLLECTION</p><h1>Liked Songs</h1><p>${ids.length} ${trackWord(ids.length)}${state.user?' · Saved for you':''}</p></div></div>${ids.length?`<div class="library-actions"><button class="pill-button primary" data-action="play-liked">${icon('play')}Play liked songs</button></div>${trackTable(ids)}`:`<div class="empty-state"><span>${icon('heart')}</span><h2>Your favorites live here.</h2><p>Like a track to keep it close.</p><button class="pill-button primary" data-action="navigate" data-view="home">Explore music ${icon('arrow')}</button></div>`}</section>`; }
function trackWord(n) { return n===1?'track':'tracks'; }
function trackTable(ids) { return `<div class="track-table"><div class="table-labels"><span>#</span><span>TITLE</span><span>TIME</span></div>${ids.map((id,i)=>trackRow(id,i,{table:true})).join('')}</div>`; }
function vibeSector({path,x,y},index) {
  const sector=`<label class="vibe-sector">
    <input type="radio" name="vibe-sector" data-action="play-vibe" data-index="${index}" disabled />
    <svg viewBox="0 0 400 400" aria-hidden="true">
      <path d="${path}" />
      <foreignObject x="${x}" y="${y}" width="84" height="46">
        <div class="vibe-label"><small></small><span></span></div>
      </foreignObject>
    </svg>
  </label>`;
  if(index>=4)return sector;
  return `<div class="vibe-genre" data-index="${index}" style="--vibe-x:${(x+42)/4}%;--vibe-y:${(y+23)/4}%">
    ${sector}
    <button class="vibe-subgenre-toggle" type="button" data-action="toggle-vibe-subgenres"
      aria-controls="vibe-subgenres" aria-expanded="false" hidden>${icon('down')}</button>
  </div>`;
}
function myVibeContent() {
  return `<section class="my-vibe" aria-label="My Vibe">
    <div class="vibe-wheel" role="group" aria-label="Vibe selection">
      <div class="vibe-main-ring">
        <label class="vibe-sector">
          <input type="radio" name="vibe-sector" aria-label="Sector 5" />
          <svg viewBox="0 0 400 400" aria-hidden="true">
            <path d="M128.9 19.5 A194 194 0 0 1 271.1 19.5 L244.7 86.5 A122 122 0 0 0 155.3 86.5 Z" transform="rotate(180 200 200)" />
          </svg>
        </label>
        ${vibeWedges.map(vibeSector).join('')}
      </div>
      <div class="vibe-outer-ring" id="vibe-subgenres" role="group" hidden></div>
    </div>
    <p class="vibe-status" role="status"></p>
  </section>`;
}
function stopVibeRequests() {
  vibeLookup?.abort();
  vibeRequest?.controller.abort();
  vibeLookup=null;
  vibeRequest=null;
  vibeLookedUp.clear();
  vibeGenreError=false;
  vibePlaybackStatus='';
}
function setVibeSubgenres(wheel, genre=null) {
  const ring=wheel.querySelector('.vibe-outer-ring');
  const previous=wheel.querySelector('.vibe-subgenre-toggle[aria-expanded="true"]');
  const toggle=genre?.querySelector('.vibe-subgenre-toggle');
  if(toggle?.hidden || toggle===previous)return;
  previous?.setAttribute('aria-expanded','false');
  if(ring.contains(document.activeElement))previous?.focus({preventScroll:true});
  ring.hidden=!genre;
  if(genre){
    toggle.setAttribute('aria-expanded','true');
    ring.dataset.index=genre.dataset.index;
    renderVibeOuterRing(wheel);
  }
}
function renderVibeOuterRing(wheel) {
  const ring=wheel.querySelector('.vibe-outer-ring');
  if(ring.hidden)return;
  const genreIndex=Number(ring.dataset.index);
  const choice=vibeChoices[genreIndex];
  if(!choice?.subgenres.length){
    setVibeSubgenres(wheel);
    return;
  }
  const names=choice.subgenres;
  const ringKey=JSON.stringify([genreIndex,choice.key,names]);
  if(ring.dataset.options!==ringKey){
    ring.dataset.options=ringKey;
    ring.setAttribute('aria-label',`${choice.name} subgenres`);
    ring.innerHTML=subgenreWedges(genreIndex,names.length).map(({x,y,rotation,path},index)=>`
      <button class="vibe-subgenre" type="button" data-action="play-vibe-subgenre"
        data-index="${index}" aria-label="${esc(names[index])}">
        <svg viewBox="-62 -62 524 524" aria-hidden="true">
          <path d="${path}" />
          <foreignObject x="${x-84}" y="${y-19}" width="168" height="38" transform="rotate(${rotation} ${x} ${y})">
            <div class="vibe-label"><span>${esc(names[index])}</span></div>
          </foreignObject>
        </svg>
      </button>`).join('');
  }
  const activeKey=vibeRequest?.key || vibeActive;
  [...ring.children].forEach((button,index)=>{
    button.setAttribute('aria-pressed',String(activeKey===vibeSubgenreKey(choice,names[index])));
  });
}
function vibeSubgenreKey(choice, name) {
  return `${choice.key}/${artistKey(name)}`;
}
function renderMyVibe() {
  if(state.view!=='my-vibe')return;
  const activeKey=vibeRequest?.key || vibeActive;
  const wheel=content.querySelector('.vibe-wheel');
  for(const input of wheel.querySelectorAll('[data-action="play-vibe"]')){
    const index=Number(input.dataset.index);
    const choice=vibeChoices[index];
    const type=index<4?'Genre':'Similar to';
    const label=input.nextElementSibling.querySelector('.vibe-label');
    input.disabled=!choice;
    input.checked=!!choice && (choice.key===activeKey || activeKey?.startsWith(choice.key+'/')) &&
      !wheel.querySelector('input:not([data-action]):checked');
    input.setAttribute('aria-label',choice ? (index<4 ? choice.name : `Similar to ${choice.name}`) : `${type} unavailable`);
    label.firstElementChild.textContent=type;
    label.lastElementChild.textContent=choice?.name || '';
    if(index<4){
      const toggle=input.closest('.vibe-genre').querySelector('.vibe-subgenre-toggle');
      toggle.hidden=!choice?.subgenres.length;
      if(choice)toggle.setAttribute('aria-label',`${choice.name} subgenres`);
    }
  }
  renderVibeOuterRing(wheel);
  const status=vibePlaybackStatus || (vibeLookup || !listeningReady ? 'Finding your stations…' :
    vibeGenreError ? 'Some genres are unavailable. Reopen My Vibe to retry.' :
    vibeChoices.filter(Boolean).length<8 ? 'Listen to or like more music to fill your wheel.' : '');
  const message=content.querySelector('.vibe-status');
  if(message.textContent!==status)message.textContent=status;
}
async function refreshMyVibe() {
  if(state.view!=='my-vibe')return;
  const artists=vibeArtists(rankListening(listeningProfile.history || {}),[...state.likes].map(id=>tracks[id]));
  const genres=vibeGenres(artists,vibeCatalog);
  vibeChoices=Array.from({length:8},(_,index)=>{
    const entry=index<4 ? genres[index] : artists[index-4];
    return entry && {...entry, key:(index<4?'genre:':'similar:')+artistKey(entry.name)};
  });
  const names=artists.slice(0,genres.length===4?12:24)
    .filter(({name})=>name.length<=300 && !vibeCatalog.has(name) && !vibeLookedUp.has(name))
    .slice(0,12).map(artist=>artist.name);
  if(!listeningReady || !names.length || vibeLookup){
    renderMyVibe();
    return;
  }
  for(const name of names)vibeLookedUp.add(name);
  const controller=new AbortController();
  vibeLookup=controller;
  renderMyVibe();
  try {
    const {genres}=await requestVibe('genres',{artists:names},controller.signal);
    if(controller.signal.aborted)return;
    for(const name of names){
      if(Object.hasOwn(genres,name))vibeCatalog.set(name,genres[name]);
      else vibeGenreError=true;
    }
  } catch {
    if(!controller.signal.aborted)vibeGenreError=true;
  } finally {
    if(vibeLookup===controller){
      vibeLookup=null;
      refreshMyVibe();
    }
  }
}
async function playVibe(choice) {
  if(!choice || vibeRequest?.key===choice.key)return;
  vibeRequest?.controller.abort();
  const controller=new AbortController();
  vibeRequest={key:choice.key,controller};
  vibePlaybackStatus='Loading station…';
  renderMyVibe();
  let items=[];
  try {
    if(choice.seed){
      const suggestions=await recommendTracks(choice.seed,controller.signal,{expanded:true});
      items=diversifyByArtist(similarVibeTracks(suggestions,choice));
    }else{
      const data=await requestVibe('radio',{genre:choice.name},controller.signal);
      if(Array.isArray(data.items))items=data.items;
    }
  } catch {}
  if(controller.signal.aborted)return;
  vibeRequest=null;
  const ids=[...new Set(items.map(registerTrack))];
  if(ids.length)playWithRadio(ids[0],ids,null,choice.key);
  vibePlaybackStatus=ids.length ? '' : 'No tracks available for this station. Try again.';
  renderMyVibe();
}
function navigate(view) { setArtistLocation(null);cancelArtistLoad();stopVibeRequests();artistHistory=[];closeQuickSearch();closeOverlay(false);state.view=view;const templates={home:homeContent,library:libraryContent,liked:likedContent,'my-vibe':myVibeContent}; content.innerHTML=(templates[view]||homeContent)();document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.toggle('active',el.dataset.view===(view==='liked'?'library':view)));const labels={home:'SEARCH',library:'LIBRARY',liked:'LIKED SONGS','my-vibe':'MY VIBE'};document.querySelector('#breadcrumb').innerHTML=`${labels[view]||'SEARCH'}`;window.scrollTo({top:0,behavior:'instant'});refreshFavoriteButtons();if(view==='home')loadHomeRadio();if(view==='my-vibe')refreshMyVibe(); }
function updateSidebar() { document.querySelector('#liked-count').textContent=`${state.likes.size} ${trackWord(state.likes.size)}`;document.querySelector('#custom-playlists').innerHTML=state.playlists.map((p,i)=>`<button class="collection-item" data-action="custom-playlist" data-id="${i}"><span class="collection-cover">${icon('music')}</span><span>${esc(p.name)}<small>${p.tracks.length} ${trackWord(p.tracks.length)}</small></span></button>`).join(''); }
let artistHistory=[], artistController=null, artistHeaderController=null;
const artistHeaders=new Map();
const artistPages=new Map();
function currentArtist() { return state.artist && artistProfile(state.artist.name,tracks,[],{browseId:state.artist.browseId,allowEmpty:true}); }
function cancelArtistLoad() { artistController?.abort();artistController=null;artistHeaderController?.abort();artistHeaderController=null; }
function artistIsCurrent(a) { return state.queue.length===a.tracks.length && a.tracks.every((id,i)=>state.queue[i]===id); }
function artistHeaderMarkup(a) {
  const profile=artistHeaders.get(a.key);
  const image=profile?.data?.header_image;
  const message=profile?.status==='error'?profile.message:profile?.data&&!image?'No YouTube Music banner is available for this artist.':profile?.status==='loaded'?'':'Loading YouTube Music profile…';
  return `${image?`<img class="artist-header-image" src="${esc(image)}" alt="" referrerpolicy="no-referrer" />`:''}<div class="artist-hero-shade"></div><button class="icon-button artist-back" data-action="artist-back" aria-label="Back">${icon('left')}</button><div class="artist-heading"><p class="hero-tag">ARTIST</p><h1 id="artist-title">${esc(profile?.data?.name || a.name)}</h1><p id="artist-track-count">${a.tracks.length} ${trackWord(a.tracks.length)} available</p><div class="artist-profile-status" role="status"><span>${esc(message)}</span>${profile?.status==='error'?'<button class="text-button" data-action="artist-header-retry">Retry</button>':''}</div></div>`;
}
async function loadArtistHeader() {
  const a=currentArtist();if(!a||artistHeaderController)return;
  if(artistHeaders.get(a.key)?.status==='loaded')return;
  const controller=new AbortController();artistHeaderController=controller;
  artistHeaders.set(a.key,{status:'loading'});
  document.querySelector('.artist-hero').innerHTML=artistHeaderMarkup(a);
  try {
    const response=await fetch(`${API_BASE}/api/v1/artist`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:a.name,...(a.browseId?{browse_id:a.browseId}:{})}),signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error?.message || 'Could not load the artist profile.');
    if(controller.signal.aborted)return;
    artistHeaders.set(a.key,{status:'loaded',data});
  } catch(error) {
    if(controller.signal.aborted)return;
    artistHeaders.set(a.key,{status:'error',message:error.message || 'Could not load the artist profile.'});
  } finally {
    if(artistHeaderController===controller){
      artistHeaderController=null;
      if(state.view==='artist'&&currentArtist()?.key===a.key)document.querySelector('.artist-hero').innerHTML=artistHeaderMarkup(currentArtist());
    }
  }
}
function artistContent() {
  const a=currentArtist();if(!a)return '';
  const page=artistPages.get(a.key);
  return `<article class="artist-page" aria-labelledby="artist-title"><header class="artist-hero">${artistHeaderMarkup(a)}</header><div class="artist-actions"><button class="album-play artist-play" data-action="play-artist" data-playing="${state.playing&&artistIsCurrent(a)}" aria-label="Play ${esc(a.name)}">${playbackGlyph}</button><button class="icon-button" data-action="shuffle-artist" aria-label="Shuffle artist tracks" aria-pressed="${state.shuffle}">${icon('shuffle')}</button><button class="icon-button" data-action="queue-artist" aria-label="Add artist tracks to queue">${icon('plus')}</button><span class="artist-action-label">Listen to ${esc(a.name)}</span></div><div class="artist-columns"><section class="artist-tracks"><div class="section-heading"><h2>Tracks</h2></div><div id="artist-track-list">${a.tracks.map((id,i)=>trackRow(id,i)).join('')}</div><div class="artist-load"><p id="artist-status" role="status">${page?.done?'All available tracks are shown.':'Explore more tracks by this artist.'}</p><button class="text-button" data-action="artist-more" ${page?.done?'hidden':''}>Load more ${icon('right')}</button></div></section></div></article>`;
}
function openArtist(name,browseId) {
  const a=artistProfile(name,tracks,[],{browseId,allowEmpty:true});if(!a)return;
  if(state.view==='artist'&&currentArtist()?.key===(a.browseId || a.key)){closeOverlay();return;}
  cancelArtistLoad();closeQuickSearch();
  stopVibeRequests();
  artistHistory.push({view:state.view,artist:state.artist,scroll:window.scrollY,breadcrumb:document.querySelector('#breadcrumb').textContent});
  closeOverlay(false);state.view='artist';state.artist={name:a.name,browseId:a.browseId};setArtistLocation(state.artist);
  content.innerHTML=artistContent();document.querySelector('#breadcrumb').textContent='ARTIST';
  document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.remove('active'));
  window.scrollTo({top:0,behavior:'instant'});content.focus({preventScroll:true});updatePlayback();
  loadArtistHeader();
  if(!artistPages.has(currentArtist().key))loadArtistTracks();
}
function backFromArtist() {
  cancelArtistLoad();const previous=artistHistory.pop();if(!previous){navigate('home');return;}
  closeOverlay(false);state.view=previous.view;state.artist=previous.artist;setArtistLocation(state.view==='artist'?state.artist:null);
  const templates={home:homeContent,library:libraryContent,liked:likedContent,artist:artistContent,'my-vibe':myVibeContent};
  content.innerHTML=templates[state.view]();
  document.querySelector('#breadcrumb').textContent=previous.breadcrumb;
  document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.toggle('active',el.dataset.view===(state.view==='liked'?'library':state.view)));
  updatePlayback();
  window.scrollTo({top:previous.scroll,behavior:'instant'});content.focus({preventScroll:true});
  if(state.view==='home')loadHomeRadio();
  if(state.view==='my-vibe')refreshMyVibe();
  if(state.view==='artist'){
    loadArtistHeader();
    if(!artistPages.has(currentArtist().key))loadArtistTracks();
  }
}
function syncArtistPlayback() {
  const a=state.view==='artist'?currentArtist():null;if(!a)return;
  const button=document.querySelector('.artist-play');if(!button)return;
  const active=artistIsCurrent(a);button.dataset.playing=String(active&&state.playing);
  button.setAttribute('aria-label',`${active&&state.playing?'Pause':'Play'} ${a.name}`);
  button.setAttribute('aria-busy',String(active&&state.loading));
  const shuffle=document.querySelector('[data-action="shuffle-artist"]');shuffle?.classList.toggle('active',state.shuffle);shuffle?.setAttribute('aria-pressed',String(state.shuffle));
}
async function loadArtistTracks() {
  const a=currentArtist();if(!a||artistController)return;
  const entry=artistPages.get(a.key);if(entry?.done)return;
  const controller=new AbortController();artistController=controller;
  const status=document.querySelector('#artist-status'),button=document.querySelector('[data-action="artist-more"]');
  status.textContent='Loading tracks…';button.disabled=true;
  try {
    const page=(entry?.page || 0)+1;
    const data=await loadSearchResults(a.name,page,controller.signal);
    if(controller.signal.aborted||state.view!=='artist'||currentArtist()?.key!==a.key)return;
    artistPages.set(a.key,{page,done:!data.has_more});
    document.querySelector('#artist-track-list').innerHTML=currentArtist().tracks.map((id,i)=>trackRow(id,i)).join('');
    document.querySelector('#artist-track-count').textContent=`${currentArtist().tracks.length} ${trackWord(currentArtist().tracks.length)} available`;
    status.textContent=data.has_more?'More results available.':'All available tracks are shown.';button.hidden=!data.has_more;updatePlayback();
  } catch(error) {if(!controller.signal.aborted){status.textContent=error.message || 'Couldn’t load tracks. Try again.';button.innerHTML=`Try again ${icon('right')}`;}}
  finally {if(artistController===controller){artistController=null;button.disabled=false;}}
}
const searchCache = new Map();
const queryKey = query => query.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
function searchCover(url) {
  return url?.replace(/^(https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/)hqdefault\.jpg$/, '$1mqdefault.jpg');
}
function registerTrack(item) {
  let track=tracks.find(t=>t.video_id===item.video_id);
  if(!track){
    track={id:tracks.length,video_id:item.video_id,title:item.title,artist:item.artist || '',
      album:'YouTube',cover:searchCover(item.cover_link || item.cover) || `https://i.ytimg.com/vi/${encodeURIComponent(item.video_id)}/mqdefault.jpg`,
      duration:item.duration_seconds || 0};
    tracks.push(track);
  }
  const credits=artistCredits(item);
  if(credits.length && (item.artist_credits?.length || item.artists?.length || item.artist_browse_id || !track.artist_credits?.length)){
    const previous=track.artist_credits || [];
    const knownIds=new Map(previous.filter(credit=>credit.browse_id).map(credit=>[artistKey(credit.name),credit]));
    track.artist_credits=credits.map(credit=>credit.browse_id ? credit : knownIds.get(artistKey(credit.name)) || credit);
    track.artist=artistLabel(track);
  }
  if(item.album)track.album=item.album.title;
  return track.id;
}
async function loadSearchResults(query, page, signal) {
  const key=queryKey(query);
  const cached=searchCache.get(key)?.get(page);
  if(cached)return cached;
  const data=await searchTracks({query,page},signal);
  if(signal.aborted)throw signal.reason;
  const ids=data.items.map(registerTrack);
  if(!searchCache.has(key))searchCache.set(key,new Map());
  const entry={ids,has_more:data.has_more};
  searchCache.get(key).set(page,entry);
  return entry;
}
const quickPanel=document.querySelector('#quick-search');
const quickForm=document.querySelector('#quick-search-form');
const quickInput=document.querySelector('#quick-search-input');
const quickClear=document.querySelector('#quick-search-clear');
const quickStatus=document.querySelector('#quick-search-status');
const quickResults=document.querySelector('#quick-search-results');
let quickRequest=null, quickIds=[], quickPage=1;

function cancelQuickSearch() {
  quickRequest?.abort();
  quickRequest=null;
  quickResults.removeAttribute('aria-busy');
}
function closeQuickSearch(restoreFocus=false) {
  if(quickPanel.hidden)return;
  cancelQuickSearch();
  quickPanel.hidden=true;
  if(restoreFocus)quickInput.focus({preventScroll:true});
}
function openQuickSearch() {
  if(state.overlay)return;
  quickInput.focus({preventScroll:true});
}
function renderQuickResults(ids, message, page=1, hasMore=false) {
  quickIds=ids;
  quickPage=page;
  quickStatus.textContent=message;
  quickResults.innerHTML=ids.map(id=>{
    const t=tracks[id];
    return `<div class="quick-search-track"><img src="${esc(t.cover || placeholderArt)}" alt="" loading="lazy" /><div><button type="button" class="quick-search-play" data-quick-track="${id}" aria-label="Play ${esc(t.title)} by ${esc(artistLabel(t) || 'YouTube')}"><strong>${esc(t.title)}</strong></button><small class="artist-byline">${artistLinks(t,'YouTube')}</small></div>${icon('play')}</div>`;
  }).join('')+(page>1 || hasMore ? `<nav class="quick-search-pages" aria-label="Quick search result pages"><button type="button" data-quick-page="${page-1}" ${page===1?'disabled':''}>← Previous</button><button type="button" data-quick-page="${page+1}" ${hasMore?'':'disabled'}>Next →</button></nav>`:'');
  quickResults.scrollTop=0;
}
function showQuickCatalog(entry, page) {
  renderQuickResults(entry.ids,entry.ids.length ? `YouTube results · Page ${page}` : 'No tracks found. Try another song or artist.',page,entry.has_more);
}
function refreshQuickSearch() {
  closeQuickSearch();
  quickClear.hidden=!quickInput.value;
}
async function runQuickSearch(page) {
  const query=quickInput.value.trim();
  if(!query || quickRequest)return;
  const controller=new AbortController();
  quickRequest=controller;
  if(document.activeElement!==quickInput)quickInput.focus({preventScroll:true});
  quickPanel.hidden=false;
  quickResults.setAttribute('aria-busy','true');
  if(page===1)renderQuickResults([],'Searching…');
  else quickStatus.textContent='Searching…';
  try {
    const entry=await loadSearchResults(query,page,controller.signal);
    if(quickRequest!==controller)return;
    showQuickCatalog(entry,page);
  } catch {
    if(quickRequest!==controller)return;
    quickStatus.textContent='Couldn’t reach YouTube. Try again.';
  } finally {
    if(quickRequest===controller){
      quickRequest=null;
      quickResults.removeAttribute('aria-busy');
    }
  }
}
quickForm.querySelector('kbd').textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
quickForm.addEventListener('click',event=>{
  if(!event.target.closest('button'))openQuickSearch();
});
quickInput.addEventListener('input',refreshQuickSearch);
quickClear.addEventListener('click',()=>{
  quickInput.value='';
  quickInput.focus();
  refreshQuickSearch();
});
quickForm.addEventListener('submit',event=>{event.preventDefault();runQuickSearch(1);});
quickResults.addEventListener('click',event=>{
  if(event.target.closest('.artist-link'))return;
  const track=event.target.closest('.quick-search-track')?.querySelector('[data-quick-track]');
  const page=Number(event.target.closest('[data-quick-page]')?.dataset.quickPage);
  if(track){closeQuickSearch(true);playWithRadio(Number(track.dataset.quickTrack));}
  else if(page>0 && Math.abs(page-quickPage)===1)runQuickSearch(page);
});
function outsideQuickSearch(target) {return !quickPanel.contains(target) && !quickForm.contains(target);}
document.addEventListener('pointerdown',event=>{if(outsideQuickSearch(event.target))closeQuickSearch();});
document.addEventListener('focusin',event=>{if(outsideQuickSearch(event.target))closeQuickSearch();});
function updatePlayback() { miniWave?.wake();coverWave?.wake();syncFullscreen(); syncAlbumPlayback(); if('mediaSession' in navigator)navigator.mediaSession.playbackState=state.playing?'playing':'paused'; syncArtistPlayback(); const t=tracks[state.current];document.querySelectorAll('.player [data-action=fullscreen], .player [data-action=like-current], .player [data-action=toggle-play]').forEach(el=>el.disabled=!t);document.querySelector('#player-art').src=t?.cover || placeholderArt;document.querySelector('#player-title').textContent=t?.title || 'No track selected';updateArtistLinks(document.querySelector('#player-artist'),t);document.querySelector('#duration').textContent=t?.duration>0?formatTime(t.duration):'—:—';document.querySelectorAll('[data-action="toggle-play"]').forEach(el=>{if(el.classList.contains('main-play'))el.dataset.playing=String(state.playing);else el.innerHTML=icon(state.playing?'pause':'play');el.setAttribute('aria-busy',String(state.loading));el.setAttribute('aria-label',state.loading?'Cancel loading':state.playing?'Pause':'Play');});document.querySelectorAll('[data-action="shuffle"]').forEach(el=>{el.classList.toggle('active',state.shuffle);el.setAttribute('aria-pressed',String(state.shuffle));});document.querySelectorAll('[data-action="repeat"]').forEach(el=>{el.classList.toggle('active',state.repeat);el.setAttribute('aria-pressed',String(state.repeat));});document.querySelectorAll('[data-action="like-current"]').forEach(el=>{el.classList.toggle('liked',state.likes.has(state.current));el.setAttribute('aria-pressed',String(state.likes.has(state.current)));el.setAttribute('aria-label',state.likes.has(state.current)?'Remove current track from Liked Songs':'Add current track to Liked Songs');});document.body.classList.toggle('is-playing',state.playing);document.querySelectorAll('.track-row').forEach(row=>{const current=Number(row.dataset.track)===state.current;row.classList.toggle('current',current);row.setAttribute('aria-busy',String(current&&state.loading));const rowTrack=tracks[Number(row.dataset.track)];row.querySelector('img').src=rowTrack.cover || placeholderArt;updateArtistLinks(row.querySelector('.track-artist'),rowTrack);row.querySelector('.track-duration').textContent=rowTrack.duration>0?formatTime(rowTrack.duration):'—:—';const num=row.querySelector('.track-number');if(!num.dataset.number)num.dataset.number=num.textContent||'01';num.innerHTML=current&&state.playing?'<span class="equalizer"><i></i><i></i><i></i></span>':num.dataset.number;});refreshFavoriteButtons();updatePosition(); }
function updatePosition() { const t=tracks[state.current] || {duration:0};const position=Math.min(state.position,t.duration);const elapsed=formatTime(position);const remaining=t.duration>0?`−${formatTime(t.duration-position)}`:'—:—';for(const id of ['progress','full-progress']){const el=document.getElementById(id);if(el){if(Number(el.max)!==t.duration)el.max=t.duration || 1;el.disabled=t.duration<=0;el.value=position;el.style.setProperty('--fill',`${t.duration>0?position/t.duration*100:0}%`);const ariaText=`${elapsed} of ${formatTime(t.duration)}`;if(el.getAttribute('aria-valuetext')!==ariaText)el.setAttribute('aria-valuetext',ariaText);}}const miniElapsed=document.querySelector('#elapsed');if(miniElapsed.textContent!==elapsed)miniElapsed.textContent=elapsed;const fullElapsed=document.querySelector('#full-elapsed');if(fullElapsed&&fullElapsed.textContent!==elapsed)fullElapsed.textContent=elapsed;const fullRemaining=document.querySelector('#full-remaining');if(fullRemaining&&fullRemaining.textContent!==remaining)fullRemaining.textContent=remaining; }
function saveListeningProfile() {
  try { localStorage.setItem(listeningKey,JSON.stringify(listeningProfile)); } catch {}
}
function selectListeningProfile(user) {
  const key='openmusic-listening-v1:'+(user ? 'account-'+user.id : 'guest');
  if(key===listeningKey)return;
  stopVibeRequests();
  vibeActive=null;
  listeningKey=key;
  listeningProfile=readSaved(key,{});
  discoveryRotation=null;
  homeRadio?.controller.abort();
  homeRadio=null;
  activeListen=null;
  if(state.playing)resumeListening();
  refreshMyVibe();
}
function resumeListening() {
  if(activeListen?.id!==state.current)activeListen={id:state.current,seconds:0,recorded:false,skipped:false};
  activeListen.position=engine.getCurrentTime();
  activeListen.sampledAt=performance.now();
  station?.played.add(state.current);
}
function sampleListening() {
  const listen=activeListen, track=tracks[listen?.id];
  if(!state.playing || !track || engine.track!==track)return;
  const now=performance.now(), position=engine.getCurrentTime();
  const delta=position-listen.position, elapsed=(now-listen.sampledAt)/1000;
  listen.position=position;
  listen.sampledAt=now;
  if(delta>0 && delta<=elapsed+.5)listen.seconds+=delta;
  const threshold=track.duration>0 ? Math.min(track.duration/2,60) : 60;
  if(listen.recorded || listen.seconds<threshold)return;
  listen.recorded=true;
  if(station){
    station.listened.delete(track.id);
    station.listened.add(track.id);
  }
  listeningProfile.history=recordListening(listeningProfile.history || {},{video_id:track.video_id,...favoriteMetadata(track)});
  saveListeningProfile();
  refreshMyVibe();
  renderHomeRadio();
  loadHomeRadio();
}
function confirmRadioTrack(id) {
  if(!station?.played.has(id))return;
  station.confirmed.delete(id);
  station.confirmed.add(id);
}
async function loadHomeRadio() {
  if(state.view!=='home' || !listeningReady)return;
  const history=rankListening(listeningProfile.history || {});
  const candidates=[...history.map(entry=>entry.track),...[...state.likes].map(id=>tracks[id])];
  if(!candidates.length){
    homeRadio?.controller.abort();
    homeRadio=null;
    renderHomeRadio();
    return;
  }
  if(discoveryRotation===null){
    discoveryRotation=Number.isSafeInteger(listeningProfile.rotation) && listeningProfile.rotation>=0 ? listeningProfile.rotation : 0;
    listeningProfile.rotation=discoveryRotation===Number.MAX_SAFE_INTEGER ? 0 : discoveryRotation+1;
    saveListeningProfile();
  }
  const seeds=discoverySeeds(candidates,discoveryRotation);
  const key=seeds.map(track=>track.video_id).join(',');
  if(homeRadio?.key===key)return;
  homeRadio?.controller.abort();
  const radio={key,seeds,controller:new AbortController(),trackIds:null,artists:new Map(),albums:new Map(),discovering:true};
  homeRadio=radio;
  renderHomeRadio();
  const signal=radio.controller.signal, batches=[];
  for(const seed of seeds){
    batches.push(await recommendTracks(seed.video_id,signal));
    if(signal.aborted)return;
  }
  const items=[...new Map(interleave(batches).map(item=>[item.video_id,item])).values()];
  const seedIds=new Set(seeds.map(track=>track.video_id));
  radio.trackIds=items.map(registerTrack).filter(id=>!seedIds.has(tracks[id].video_id));
  const recommended=document.querySelector('#home-tracks');
  if(recommended){
    recommended.innerHTML=homeTracksContent();
    refreshFavoriteButtons();
  }
  await loadHomeDiscovery(radio,items,signal);
}
async function loadHomeDiscovery(radio, items, signal) {
  const excluded=heardArtists(rankListening(listeningProfile.history || {}),radio.seeds);
  const credits=artistCredits({artist_credits:items.flatMap(artistCredits)}).filter(credit=>!excluded.has(artistKey(credit.name)));
  const knownNames=new Set(credits.filter(credit=>credit.browse_id).map(credit=>artistKey(credit.name)));
  const candidates=credits.filter(credit=>credit.browse_id || !knownNames.has(artistKey(credit.name)));
  const albumIds=[...new Set(items.flatMap(item=>item.album?.id?[item.album.id]:[]))].slice(0,12);
  const {artists,albums}=candidates.length||albumIds.length
    ? await discoverMusic(candidates.slice(0,24),albumIds,signal) : {artists:[],albums:[]};
  if(signal.aborted || homeRadio!==radio)return;

  const byId=new Map(artists.map(artist=>[artist.browse_id,artist]));
  const byName=new Map(artists.map(artist=>[artistKey(artist.name),artist]));
  for(const credit of candidates.slice(0,24)){
    const nameKey=artistKey(credit.name);
    const profile=credit.browse_id?byId.get(credit.browse_id):byName.get(nameKey);
    const artist=profile || credit;
    radio.artists.set(artist.browse_id || nameKey,artist);
  }
  for(const {id,title,cover_link,artist_credits,tracks:albumTracks} of albums){
    radio.albums.set(id,{id,title,cover:cover_link || placeholderArt,artist_credits,tracks:albumTracks.map(registerTrack)});
  }
  radio.discovering=false;
  const region=document.querySelector('#home-discovery');
  if(region)region.innerHTML=homeDiscoveryContent();
}
function discardUpcomingRadio() {
  const before=state.queue.slice(0,state.queuePosition+1);
  const upcoming=state.queue.slice(state.queuePosition+1).filter(id=>!state.radioQueue.has(id));
  state.queue=[...before,...upcoming];
  if(state.overlay?.type==='queue')renderQueue();
}
function startStation(seed) {
  station?.request?.abort();
  station={seed,tried:new Set([seed]),seen:new Set([seed]),played:new Set(),confirmed:new Set(),
    listened:new Set(),skipped:new Set(),skipStreak:0,batchSize:0,expanded:false,hasBatch:false,request:null,waiting:false};
  fetchStation(station);
}
async function fetchStation(radio, {expanded=false,recovery=false}={}) {
  radio.request?.abort();
  const request=new AbortController();
  radio.request=request;
  radio.expanded=expanded;
  const items=await recommendTracks(tracks[radio.seed].video_id,request.signal,{expanded});
  if(station!==radio || radio.request!==request)return;
  radio.request=null;
  const seen=new Set([...state.queue,...radio.seen]);
  const additions=[];
  for(const item of recovery ? diversifyByArtist(items) : items){
    const id=registerTrack(item);
    if(seen.has(id))continue;
    seen.add(id);
    additions.push(id);
    if(additions.length===12)break;
  }
  radio.batchSize=additions.length;
  radio.hasBatch ||= additions.length>0;
  state.queue.push(...additions);
  for(const id of additions){
    radio.seen.add(id);
    state.radioQueue.add(id);
  }
  if(state.overlay?.type==='queue')renderQueue();
  if(!additions.length && recovery && refillStation({recovery:true,rejectSeed:!expanded}))return;
  if(radio.waiting){
    radio.waiting=false;
    if(state.queuePosition+1<state.queue.length)nextTrack(1,true);
  }
}
function refillStation({recovery=false,rejectSeed=false}={}) {
  const radio=station;
  if(!radio)return false;
  if(radio.request && (!recovery || radio.expanded))return true;
  const eligible=id=>!radio.tried.has(id) && !radio.skipped.has(id);
  const canChange=radio.tried.size<3;
  const expanded=radio.expanded;
  let seed;
  if(canChange && (!recovery || expanded || rejectSeed)){
    seed=[...radio.confirmed].reverse().find(eligible);
    if(seed===undefined && recovery){
      const history=rankListening(listeningProfile.history || {}).sort((a,b)=>b.lastPlayed-a.lastPlayed);
      const repeated=history.filter(entry=>entry.listens>=2).map(entry=>registerTrack(entry.track));
      const recent=history.filter(entry=>entry.listens===1).map(entry=>registerTrack(entry.track));
      seed=[...[...radio.listened].reverse(),...repeated,...state.likes,...recent].find(eligible);
    }
  }
  if(seed!==undefined){
    if(recovery)discardUpcomingRadio();
    radio.seed=seed;
    radio.tried.add(seed);
    radio.skipStreak=0;
    radio.hasBatch=false;
    fetchStation(radio,{recovery});
    return true;
  }
  if(!expanded && (radio.hasBatch || recovery)){
    if(recovery)discardUpcomingRadio();
    radio.skipStreak=0;
    fetchStation(radio,{expanded:true,recovery});
    return true;
  }
  return false;
}
function trackEnded() {
  sampleListening();
  activeListen=null;
  if(state.repeat){
    seek(0);
    engine.play(tracks[state.current],0).catch(()=>toast('Tap Play to resume audio.'));
    return;
  }
  state.playing=false;
  nextTrack(1,true);
}
function playWithRadio(id, list=[id], albumId=null, vibeKey=null) {
  if(!tracks[id])return;
  vibeRequest?.controller.abort();
  vibeRequest=null;
  vibeActive=vibeKey;
  vibePlaybackStatus='';
  const manual=[...state.manualQueue].filter(track=>track!==id);
  const position=list.indexOf(id);
  const before=list.slice(0,position).filter(track=>!manual.includes(track));
  const after=list.slice(position+1).filter(track=>!manual.includes(track));
  state.playbackAlbum=albumId;
  if(vibeKey){
    station?.request?.abort();
    station=null;
  }
  playTrack(id,[...before,id,...manual,...after],before.length);
  state.manualQueue=new Set(manual);
  if(vibeKey){
    state.radioQueue=new Set(after);
  }else{
    startStation(id);
  }
  renderMyVibe();
}
async function playTrack(id,queue=null,queuePosition=null) {
  if(!tracks[id])return;
  sampleListening();
  activeListen=null;
  if(queue){
    state.queue=[...queue];
    state.manualQueue.clear();
    state.radioQueue.clear();
  }
  const request=++state.sessionPlay;
  state.current=id;
  state.position=0;
  if(state.queue[queuePosition]!==id)queuePosition=state.queue.indexOf(id);
  if(queuePosition<0)queuePosition=state.queue.push(id)-1;
  state.queuePosition=queuePosition;
  for(const played of state.queue.slice(0,queuePosition+1))state.manualQueue.delete(played);
  state.loading=true;
  state.playing=false;
  updatePlayback();
  if(state.overlay?.type==='queue')renderQueue();
  try {
    await engine.play(tracks[id],0);
    if(request===state.sessionPlay){
      state.playing=engine.isPlaying;
      if(state.playing && !activeListen)resumeListening();
    }
  } catch {
    if(request===state.sessionPlay)state.playing=false;
  } finally {
    if(request===state.sessionPlay){
      state.loading=false;
      updatePlayback();
      if(state.overlay?.type==='queue')renderQueue();
    }
  }
}
async function togglePlay() {
  if(state.current===null)return;
  const wasPlaying=state.playing;
  if(station)station.waiting=false;
  sampleListening();
  if(state.playing || state.loading){
    ++state.sessionPlay;if(!state.loading)state.position=engine.getCurrentTime();engine.pause();state.loading=false;state.playing=false;
  } else {
    const request=++state.sessionPlay;
    state.loading=true;updatePlayback();
    try {await engine.play(tracks[state.current],engine.audio.ended?0:state.position);if(request!==state.sessionPlay)return;state.playing=engine.isPlaying;if(state.playing && !activeListen)resumeListening();}
    catch {state.playing=false;}
    if(request!==state.sessionPlay)return;state.loading=false;
  }
  updatePlayback();if(state.playing!==wasPlaying)playerMaterial.ripple(state.playing);
}
function seek(seconds) {
  const duration = tracks[state.current]?.duration;
  if (!duration) return;
  sampleListening();
  state.position = Math.max(0, Math.min(seconds, duration - .05));
  engine.seek(state.position);
  if(activeListen){
    activeListen.position=engine.getCurrentTime();
    activeListen.sampledAt=performance.now();
  }
  fullscreenLayout?.karaoke.seek(state.position);
  updatePosition();
}
function nextTrack(direction=1, automatic=false) {
  if(state.current===null)return;
  if(direction<0 && state.position>3){
    confirmRadioTrack(state.current);
    seek(0);
    activeListen=null;
    if(state.playing)resumeListening();
    return;
  }
  sampleListening();
  if(station && direction>0){
    const listen=activeListen, id=state.current;
    if(automatic || (listen && listen.seconds>=10))station.skipStreak=0;
    if(!automatic && listen && !listen.skipped && listen.seconds<10 && (id===station.seed || state.radioQueue.has(id))){
      listen.skipped=true;
      station.skipped.add(id);
      station.skipStreak++;
      const rejectSeed=id===station.seed;
      const skipLimit=Math.min(3,station.batchSize || 3);
      if(rejectSeed || station.skipStreak>=skipLimit)refillStation({recovery:true,rejectSeed});
    }
  }
  let position=state.queuePosition+direction;
  if(direction>0&&state.manualQueue.size){
    const manualPosition=state.queue.findIndex((id,i)=>i>state.queuePosition&&state.manualQueue.has(id));
    if(manualPosition!==-1)position=manualPosition;
  }else if(direction>0&&state.shuffle&&position<state.queue.length){
    const radioPosition=state.queue.findIndex((id,i)=>i>=position&&state.radioQueue.has(id));
    const end=radioPosition<0?state.queue.length:radioPosition;
    if(end>position){
      const pick=position+Math.floor(Math.random()*(end-position));
      [state.queue[position],state.queue[pick]]=[state.queue[pick],state.queue[position]];
    }
  }
  if(state.queue[position]!==undefined){
    playTrack(state.queue[position],null,position);
    return;
  }
  if(direction<0)return;
  if(refillStation()){
    station.waiting=true;
    ++state.sessionPlay;
    engine.pause();
    state.playing=false;
    state.loading=false;
  }
  if(automatic)state.position=tracks[state.current].duration || 0;
  updatePlayback();
}
function enqueue(ids, first=false) {
  const current=state.queue.slice(0,state.queuePosition+1);
  const upcoming=state.queue.slice(state.queuePosition+1);
  const additions=[...new Set(ids)].filter(id=>tracks[id]&&state.current!==id);
  for(const id of additions)state.radioQueue.delete(id);
  const manual=[...state.manualQueue].filter(id=>!additions.includes(id));
  state.manualQueue=new Set(first?[...additions,...manual]:[...manual,...additions]);
  state.queue=[...current,...state.manualQueue,...upcoming.filter(id=>!state.manualQueue.has(id))];
}
function showOverlay(html,{type,id,album}={}) {closeQuickSearch();coverWave?.destroy();coverWave=null;fullscreenLayout?.destroy();fullscreenLayout=null;if(!state.overlay)state.returnFocus=document.activeElement;state.overlay={type,id,album};overlayRoot.innerHTML=html;document.body.classList.toggle('has-fullscreen',type==='fullscreen');document.body.style.overflow='hidden';hydrateIcons(overlayRoot);setTimeout(()=>overlayRoot.querySelector('input, .modal-close, button')?.focus(),50);}
function closeOverlay(restoreFocus=true) {coverWave?.destroy();coverWave=null;fullscreenLayout?.destroy();fullscreenLayout=null;if(!state.overlay)return;overlayRoot.innerHTML='';state.overlay=null;document.body.classList.remove('has-fullscreen');document.body.style.overflow='';document.querySelector('.queue-button').setAttribute('aria-expanded','false');if(restoreFocus)state.returnFocus?.focus?.();}
const closeButton = `<button class="icon-button modal-close" data-action="close-overlay" aria-label="Close">${icon('close')}</button>`;
function openRadioAlbum(album) {
  if(!album)return;
  showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="album-dialog-title">
    ${closeButton}<div class="modal-hero"><div class="modal-cover"><img src="${esc(album.cover)}" alt="" /></div>
    <div><span class="modal-eyebrow">ALBUM</span><h2 id="album-dialog-title">${esc(album.title)}</h2><div class="artist-byline">${artistLinks(album)}</div></div></div>
    <div class="modal-body"><div class="modal-actions">${albumPlayButton(album)}
    <button class="icon-button" data-action="queue-album" data-id="${esc(album.id)}" aria-label="Add album tracks to queue">${icon('plus')}</button></div>
    ${album.tracks.map((id,i)=>trackRow(id,i)).join('')}</div></section></div>`,{type:'album',album});
}
function renderQueue() {const current=tracks[state.current],upNext=state.queue.slice(state.queuePosition+1);showOverlay(`<div class="overlay-backdrop queue-backdrop" data-backdrop><section class="queue-panel" role="dialog" aria-modal="true" aria-labelledby="queue-heading">${closeButton}<h2 id="queue-heading">Queue</h2>${current?`<h3>Now playing</h3>${trackRow(current.id,0,{queuePosition:state.queuePosition})}`:''}<h3>Up next · ${upNext.length} tracks</h3><p class="queue-description">Your next tracks.</p>${upNext.length?upNext.map((id,i)=>trackRow(id,i,{queue:true,queuePosition:state.queuePosition+1+i})).join(''):'<p class="queue-empty">Your queue is empty.</p>'}</section></div>`,{type:'queue'});document.querySelector('.queue-button').setAttribute('aria-expanded','true');}
function syncFullscreen() {
  const root=document.querySelector('.listening-room');if(!root)return;
  const t=tracks[state.current],art=t.cover || placeholderArt;
  root.setAttribute('aria-label',`Now playing ${t.title}`);
  for(const img of root.querySelectorAll('[data-full-art]'))if(img.getAttribute('src')!==art)img.src=art;
  root.querySelector('#full-title').textContent=t.title;
  const artistByline=root.querySelector('#full-artist');
  updateArtistLinks(artistByline,t,'YouTube');
  root.querySelector('#full-title').title=t.title;
  artistByline.title=artistByline.textContent;
  root.querySelector('#full-context').textContent=t.album || 'YouTube';
  root.querySelector('.fullscreen-menu').dataset.id=String(state.current);
  fullscreenLayout?.karaoke.sync(t.video_id, state.playing);
}
function renderFullscreen() {
  if(state.current===null)return;
  if(state.overlay?.type==='fullscreen'){closeOverlay();return;}
  showOverlay(`<section class="fullscreen-player listening-room" role="dialog" aria-labelledby="full-title">
    <img class="fullscreen-bg" data-full-art alt="" />
    <header class="fullscreen-header">
      <button class="icon-button fullscreen-back" data-action="close-overlay" aria-label="Back" title="Back">${icon('down')}</button>
      <div class="fullscreen-context"><span>NOW PLAYING</span><strong id="full-context"></strong></div>
      <button class="karaoke-toggle" type="button" role="switch" aria-label="Karaoke" aria-checked="false" aria-controls="karaoke-panel">
        <span class="karaoke-cover-label" aria-hidden="true">Cover</span>
        <span class="karaoke-switch-track" aria-hidden="true"></span>
        <span class="karaoke-text-label" aria-hidden="true">Text</span>
      </button>
      <button class="icon-button fullscreen-menu" data-action="track-menu" aria-label="Current track options">${icon('dots')}</button>
    </header>
    <div class="listening-layout">
      <div class="listening-stage">
        <div class="listening-art-stage">
          <canvas class="cover-wave" aria-hidden="true"></canvas>
          <img class="listening-art" data-full-art alt="Current track artwork" />
        </div>
        <section class="karaoke-panel" id="karaoke-panel" aria-label="Synced lyrics" inert>
          <div class="karaoke-viewport"><div class="karaoke-reel"></div></div>
          <div class="karaoke-feedback">
            <p class="karaoke-status" role="status"></p>
            <button class="karaoke-retry" type="button" hidden>Try again</button>
          </div>
          <p class="karaoke-source"></p>
        </section>
      </div>
      <div class="listening-details"><div class="listening-track-copy"><h2 id="full-title"></h2><p id="full-artist" class="artist-byline"></p></div></div>
      <div class="listening-controls"></div><div class="listening-actions"></div>
    </div>
  </section>`,{type:'fullscreen'});
  fullscreenLayout = createFullscreenLayout(
    document.querySelector('.listening-room'), document.querySelector('.player'),
    () => state.playing ? engine.getCurrentTime() : state.position,
  );
  updatePlayback();
  coverWave=createArtworkWave(document.querySelector('.cover-wave'),()=>({playing:state.playing,analyser:engine.getAnalyser(),track:state.current,volume:state.volume}));
}
function smallModal(title,body,type='info') {showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="small-title">${closeButton}<h2 id="small-title">${title}</h2>${body}</section></div>`,{type});}
function newPlaylist() {smallModal('New playlist','<p>Name your playlist. The current track will be added.</p><form id="playlist-form"><input id="playlist-name" name="name" placeholder="Playlist name" required maxlength="50" autocomplete="off" aria-label="Playlist name" /><button type="submit" class="pill-button primary">Create playlist '+icon('plus')+'</button></form>','new-playlist');setTimeout(()=>document.querySelector('#playlist-name')?.focus(),60);}
function customPlaylist(id) {const p=state.playlists[id];if(!p)return;showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="custom-title">${closeButton}<div class="modal-hero"><div class="large-heart collection-cover" style="height:130px;width:130px;border-radius:18px;background:var(--accent)">${icon('music')}</div><div><p class="modal-eyebrow">MADE BY YOU</p><h2 id="custom-title">${esc(p.name)}</h2><p>${p.tracks.length} ${trackWord(p.tracks.length)}</p></div></div><div class="modal-body"><div class="modal-actions"><button class="pill-button" data-action="play-custom" data-id="${id}">${icon('play')}Play</button><button class="secondary-button" data-action="add-current-custom" data-id="${id}">${icon('plus')}Current track</button></div>${p.tracks.map((id,i)=>trackRow(id,i)).join('')}</div></section></div>`,{type:'custom',id});}
function trackMenu(id) {const t=tracks[id];smallModal(esc(t.title),`<p>${artistLinks(t)}${artistLabel(t)?' · ':''}${esc(t.album)}</p><div style="display:grid;gap:10px;margin-top:25px"><button class="secondary-button" data-action="queue-track" data-id="${id}">${icon('queue')}Play next</button><button class="secondary-button" data-action="like" data-id="${id}">${icon('heart')}${state.likes.has(id)?'Remove from Liked Songs':'Add to Liked Songs'}</button>${state.playlists.map((p,i)=>`<button class="secondary-button" data-action="add-track-custom" data-id="${i}" data-track="${id}">${icon('plus')}${esc(p.name)}</button>`).join('')}</div>`,'track-menu');}
function addToCustom(index,id) {if(!tracks[id])return;const p=state.playlists[index];if(p.tracks.includes(id)){toast('Already in this playlist');return;}p.tracks.push(id);persist();confirmRadioTrack(id);updateSidebar();toast(`Added to “${p.name}”`);if(state.overlay?.type==='custom')customPlaylist(index);}
function shuffleArtist() {
  const artist=currentArtist();
  if(!artist?.tracks.length)return;
  state.shuffle=!state.shuffle;
  if(!state.shuffle){updatePlayback();return;}
  const list=[...artist.tracks];
  const [id]=list.splice(Math.floor(Math.random()*list.length),1);
  playWithRadio(id,[id,...list]);
}
const actions={
  'play-vibe':input=>playVibe(vibeChoices[Number(input.dataset.index)]),
  'toggle-vibe-subgenres':button=>{
    const wheel=button.closest('.vibe-wheel');
    const open=button.getAttribute('aria-expanded')==='false';
    setVibeSubgenres(wheel,open ? button.closest('.vibe-genre') : null);
    if(open)wheel.querySelector('.vibe-subgenre')?.focus({preventScroll:true});
  },
  'play-vibe-subgenre':button=>{
    const ring=button.closest('.vibe-outer-ring');
    const choice=vibeChoices[Number(ring.dataset.index)];
    const name=choice?.subgenres[Number(button.dataset.index)];
    if(!name)return;
    setVibeSubgenres(ring.closest('.vibe-wheel'));
    playVibe({name,key:vibeSubgenreKey(choice,name)});
  },
  'open-artist':el=>{
    const {name,browseId}=el.tagName==='A' ? artistLinkTarget(el.hash) :
      {name:el.dataset.artist,browseId:artistBrowseId(el.dataset.browseId)};
    openArtist(name,browseId);
  },
  'artist-back':backFromArtist,
  'artist-header-retry':()=>loadArtistHeader(),
  'artist-more':()=>loadArtistTracks(),
  'play-artist':()=>{const a=currentArtist();if(a?.tracks.length){if(artistIsCurrent(a))togglePlay();else playWithRadio(a.tracks[0],a.tracks);}},
  'shuffle-artist':shuffleArtist,
  'queue-artist':()=>{const a=currentArtist();if(a){enqueue(a.tracks);const button=document.querySelector('[data-action="queue-artist"]');if(button){button.innerHTML=icon('check');button.setAttribute('aria-label','Artist tracks added to queue');button.disabled=true;}}},
  fullscreen:renderFullscreen,
  navigate: el=>navigate(el.dataset.view),
  'focus-search':openQuickSearch,
  'open-album':el=>openRadioAlbum(radioAlbum(el.dataset.id)),
  'play-album':el=>{
    const album=radioAlbum(el.dataset.id);
    if(!album)return;
    if(albumIsCurrent(album))togglePlay();
    else playWithRadio(album.tracks[0],album.tracks,album.id);
  },
  'queue-album':el=>{
    const album=radioAlbum(el.dataset.id);
    if(!album)return;
    enqueue(album.tracks);
    el.innerHTML=icon('check');
    el.setAttribute('aria-label','Album tracks added to queue');
    el.disabled=true;
  },
  'play-track':el=>{
    const id=Number(el.dataset.id), row=el.closest('[data-queue-position]');
    if(row){
      const sameTrack=state.current===id;
      if(sameTrack)confirmRadioTrack(id);
      playTrack(id,null,Number(row.dataset.queuePosition));
      if(!sameTrack){
        discardUpcomingRadio();
        startStation(id);
      }
      return;
    }
    const album=state.overlay?.album;
    if(album){playWithRadio(id,album.tracks,album.id);return;}
    let list;
    if(state.overlay?.type==='custom')list=state.playlists[state.overlay.id].tracks;
    else if(!state.overlay&&state.view==='liked')list=[...state.likes];
    else if(!state.overlay&&state.view==='artist')list=currentArtist()?.tracks;
    playWithRadio(id,list);
  },
  'toggle-play':togglePlay,
  next:()=>nextTrack(),previous:()=>nextTrack(-1),
  shuffle:()=>{state.shuffle=!state.shuffle;updatePlayback();},
  repeat:()=>{state.repeat=!state.repeat;if(state.repeat)confirmRadioTrack(state.current);updatePlayback();},
  like:el=>changeFavorite(Number(el.dataset.id)),
  'like-current':()=>changeFavorite(state.current),
  mute:()=>{if(state.volume>0){state.previousVolume=state.volume;state.volume=0;}else state.volume=state.previousVolume||.65;setVolume(state.volume);},
  queue:()=>state.overlay?.type==='queue'?closeOverlay():renderQueue(),
  'close-overlay':()=>closeOverlay(),
  'play-liked':()=>{const ids=[...state.likes];playWithRadio(ids[0],ids);},
  'remove-queue':el=>{const id=Number(el.dataset.id);const rowPosition=Number(el.closest('[data-queue-position]')?.dataset.queuePosition);const index=Number.isInteger(rowPosition)&&rowPosition>state.queuePosition&&state.queue[rowPosition]===id?rowPosition:state.queue.indexOf(id,state.queuePosition+1);if(index>=0){state.queue.splice(index,1);state.manualQueue.delete(id);}renderQueue();},
  'queue-track':el=>{enqueue([Number(el.dataset.id)],true);closeOverlay();},
  'track-menu':el=>trackMenu(Number(el.dataset.id)),
  'new-playlist':newPlaylist,
  'custom-playlist':el=>customPlaylist(Number(el.dataset.id)),
  'play-custom':el=>{const ids=state.playlists[Number(el.dataset.id)].tracks;playWithRadio(ids[0],ids);},
  'add-current-custom':el=>addToCustom(Number(el.dataset.id),state.current),
  'add-track-custom':el=>addToCustom(Number(el.dataset.id),Number(el.dataset.track)),
  profile:showProfile,
  login:()=>{window.location.href=`${API_BASE}/api/v1/auth/telegram/start`;},
  logout:logoutAccount,
  'retry-account':loadAccount,
  about:()=>smallModal('About OpenMusic',`<p>Search YouTube Music, save liked songs to your Telegram account, and create playlists on this device.</p>`)
};
function setVolume(value) {state.volume=value;engine.setVolume(value);for(const input of document.querySelectorAll('#volume,#full-volume')){input.value=value;input.style.setProperty('--fill',`${value*100}%`);}const button=document.querySelector('.volume-button');button.innerHTML=icon(value===0?'muted':'volume');button.setAttribute('aria-label',value===0?'Unmute':'Mute');miniWave?.wake();coverWave?.wake();syncFullscreen();}
document.addEventListener('click',event=>{const el=event.target.closest('[data-action]');if(el){const action=actions[el.dataset.action];if(action){if(el.tagName==='A'){if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();}action(el);}}else if(event.target.hasAttribute('data-backdrop'))closeOverlay();});
document.addEventListener('change',event=>{
  if(event.target.matches('[data-action="play-vibe"]:checked'))actions['play-vibe'](event.target);
});
content.addEventListener('pointerover',event=>{
  const genre=event.target.closest('.vibe-genre');
  if(event.pointerType!=='mouse' || !genre || genre.contains(event.relatedTarget))return;
  const wheel=genre.closest('.vibe-wheel');
  const ring=wheel.querySelector('.vibe-outer-ring');
  if(ring.hidden){
    setVibeSubgenres(wheel,genre);
  }else if(ring.dataset.index!==genre.dataset.index){
    // Let the pointer cross the main ring on its way to a subgenre.
    setTimeout(()=>{
      if(!ring.hidden && genre.matches(':hover'))setVibeSubgenres(wheel,genre);
    },160);
  }
});
content.addEventListener('pointerout',event=>{
  const wheel=event.target.closest('.vibe-wheel');
  if(event.pointerType==='mouse' && wheel && !wheel.contains(event.relatedTarget) &&
      !wheel.querySelector('.vibe-outer-ring').contains(document.activeElement))setVibeSubgenres(wheel);
});
content.addEventListener('focusout',event=>{
  const wheel=event.target.closest('.vibe-wheel');
  if(wheel && event.relatedTarget && !wheel.contains(event.relatedTarget) && !wheel.matches(':hover')){
    setVibeSubgenres(wheel);
  }
});
document.addEventListener('pointerdown',event=>{
  const wheel=content.querySelector('.vibe-wheel');
  if(wheel && !wheel.contains(event.target))setVibeSubgenres(wheel);
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape' || state.overlay || !quickPanel.hidden)return;
  const wheel=content.querySelector('.vibe-wheel');
  if(wheel)setVibeSubgenres(wheel);
});
document.addEventListener('input',event=>{const el=event.target;if(el.id==='progress'||el.id==='full-progress')seek(Number(el.value));if(el.id==='volume'||el.id==='full-volume')setVolume(Number(el.value));});
document.addEventListener('submit',event=>{if(event.target.id!=='playlist-form')return;event.preventDefault();const input=document.querySelector('#playlist-name');const name=input.value.trim();if(!name){input.focus();return;}state.playlists.push({name,tracks:state.current===null?[]:[state.current]});persist();confirmRadioTrack(state.current);updateSidebar();if(state.view==='library')content.innerHTML=libraryContent();customPlaylist(state.playlists.length-1);toast(`“${name}” created`);});
document.addEventListener('keydown',event=>{const editable=['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName);if(event.key==='Escape'){if(!quickPanel.hidden || quickForm.contains(event.target)){event.preventDefault();closeQuickSearch(true);return;}if(state.overlay)closeOverlay();else if(state.view==='artist')backFromArtist();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){if(!state.overlay){event.preventDefault();openQuickSearch();}return;}if(event.code==='Space'&&!editable&&!['BUTTON','A'].includes(event.target.tagName)){event.preventDefault();togglePlay();}if(event.altKey&&!editable&&event.key==='ArrowRight'){event.preventDefault();nextTrack();}if(event.altKey&&!editable&&event.key==='ArrowLeft'){event.preventDefault();nextTrack(-1);}if(event.key==='Tab'&&state.overlay){const scope=state.overlay.type==='fullscreen'?document:overlayRoot;const els=[...scope.querySelectorAll(state.overlay.type==='fullscreen'?'.listening-room button,.listening-room input,.listening-room a,.player button,.player input,.player a':'button,input,a,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');if(!els.length)return;const first=els[0],last=els[els.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
setInterval(()=>{if(state.playing){sampleListening();state.position=engine.getCurrentTime();updatePosition();}},250);
window.addEventListener('pagehide',()=>{sampleListening();++state.sessionPlay;state.loading=false;if(state.playing)state.position=engine.getCurrentTime();engine.pause();state.playing=false;updatePlayback();});
miniWave=createArtworkWave(document.querySelector('.mini-art-wave'),()=>({playing:state.playing,analyser:engine.getAnalyser(),track:state.current,volume:state.volume}));
const initialArtist=artistLinkTarget(location.hash);
hydrateIcons();navigate('home');updateSidebar();updatePlayback();setVolume(.65);

// Route headset/OS commands through the same state transitions as the visible controls.
if ('mediaSession' in navigator) {
  const handlers = {
    play: () => { if (!state.playing && !state.loading) togglePlay(); },
    pause: () => { if (state.playing || state.loading) togglePlay(); },
    stop: () => { if (state.playing || state.loading) togglePlay(); },
    previoustrack: () => nextTrack(-1),
    nexttrack: () => nextTrack(),
    seekto: details => { if (Number.isFinite(details.seekTime)) seek(details.seekTime); }
  };
  for (const [action, handler] of Object.entries(handlers)) {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
  }
}

// Music CDN artwork can be unavailable even when supplied by search.
document.addEventListener('error', event => {
  const image=event.target;
  if (!(image instanceof HTMLImageElement)) return;
  if(image.closest('.artist-avatar')){image.remove();return;}
  if(image.classList.contains('artist-header-image')){
    image.remove();const a=currentArtist();
    if(a){artistHeaders.set(a.key,{status:'error',message:'Could not load the artist profile image.'});document.querySelector('.artist-hero').innerHTML=artistHeaderMarkup(a);}
    return;
  }
  const row=image.closest('.track-row');
  const quickRow=image.closest('[data-quick-track]');
  const track=row ? tracks[Number(row.dataset.track)] : quickRow ? tracks[Number(quickRow.dataset.quickTrack)] : (image.id==='player-art'||image.hasAttribute('data-full-art')) ? tracks[state.current] : null;
  if (!track?.video_id) return;
  const fallback=`https://i.ytimg.com/vi/${encodeURIComponent(track.video_id)}/mqdefault.jpg`;
  if(image.src.endsWith('/assets/hero.png'))return;
  track.cover=image.src===fallback?placeholderArt:fallback;
  image.src=track.cover;
  document.querySelectorAll(`.track-row[data-track="${track.id}"] img`).forEach(img=>{
    if(img.getAttribute('src')!==track.cover)img.src=track.cover;
  });
  if(state.current===track.id){document.querySelector('#player-art').src=track.cover;syncFullscreen();}
}, true);

// Account state never comes from localStorage. Each async read is scoped to a login epoch.
const favorites = new FavoritesClient(clearAccount);
function clearAccount() {
  const hadAccount=!!state.user;
  ++state.authEpoch;
  state.user=null;state.authError='';state.likes.clear();state.favoriteErrors.clear();
  if(hadAccount){
    cancelArtistLoad();artistPages.clear();artistHeaders.clear();artistHistory=[];
    cancelQuickSearch();closeQuickSearch();searchCache.clear();
    quickResults.replaceChildren();quickStatus.textContent='';quickInput.value='';quickIds=[];quickPage=1;
    sampleListening();
    station?.request?.abort();station=null;
    ++state.sessionPlay;
    engine.clearRemote();
    state.current=null;state.position=0;state.loading=false;state.playing=false;
    state.queue=[];state.queuePosition=-1;state.manualQueue.clear();state.radioQueue.clear();state.playbackAlbum=null;
    selectListeningProfile(null);
    renderHomeRadio();
    loadHomeRadio();
    if(state.view==='artist')navigate('home');
  }
  favorites.csrf='';
  if(hadAccount||state.overlay?.type!=='sign-in')closeOverlay(false);
  renderAccount();refreshFavoritesView();
}
function renderAccount() {
  const name=state.user?.name || 'Guest';
  const avatar=document.querySelector('.profile-avatar');
  document.querySelector('.topbar-auth').hidden=Boolean(state.user);
  avatar.textContent=[...name][0];
  avatar.setAttribute('aria-label',name);
  let status=document.querySelector('#account-status');
  if(!status){status=document.createElement('div');status.id='account-status';status.setAttribute('role','status');content.before(status);}
  status.textContent=state.authError;
}
function refreshFavoritesView() {
  updateSidebar();updatePlayback();
  if(state.view==='liked')content.innerHTML=likedContent();
  if(state.view==='library')content.innerHTML=libraryContent();
  refreshMyVibe();
  refreshFavoriteButtons();
}
function refreshFavoriteButtons() {
  document.querySelectorAll('[data-action="like"],[data-action="like-current"]').forEach(button=>{
    const type='track';
    const id=button.dataset.action==='like-current'?state.current:Number(button.dataset.id);
    const liked=state.likes.has(id);
    button.classList.toggle('liked',liked);button.setAttribute('aria-pressed',String(liked));
    button.disabled=state.favoritesBusy || id===null;
    button.setAttribute('aria-label',`${liked?'Unlike':'Like'} ${type}`);
    const old=button.nextElementSibling;
    if(old?.classList.contains('favorite-error'))old.remove();
    const message=state.favoriteErrors.get(`${type}:${id}`);
    if(message){const error=document.createElement('span');error.className='favorite-error';error.setAttribute('role','alert');error.textContent=message;button.after(error);}
  });
}
async function readFavorites(epoch) {
  const songs=await favorites.list('track');
  if(epoch!==state.authEpoch)return;
  state.likes=new Set(songs.filter(item=>item.source==='youtube').map(item=>registerTrack({
    ...item,video_id:item.source_id
  })));
  refreshFavoritesView();
  loadHomeRadio();
}
async function loadAccount() {
  if(state.favoritesBusy)return;
  state.favoritesBusy=true;refreshFavoriteButtons();
  const epoch=++state.authEpoch;
  try {
    const user=await favorites.me();
    if(epoch!==state.authEpoch)return;
    state.user=user;state.authError='';selectListeningProfile(user);renderAccount();
    if(state.overlay?.type==='sign-in')showProfile();
    await readFavorites(epoch);
    if(epoch!==state.authEpoch)return;
    if(state.overlay?.type==='profile')showProfile();
  } catch(error) {
    // An absent/expired session has already cleared account state in the client.
    if(epoch!==state.authEpoch)return;
    state.authError=error.message;renderAccount();
  } finally {state.favoritesBusy=false;refreshFavoriteButtons();}
}
function showProfile() {
  if(!state.user){
    showOverlay(`<div class="overlay-backdrop sign-in-backdrop" data-backdrop>
      <section class="modal sign-in-modal" role="dialog" aria-modal="true" aria-label="Sign in">
        ${closeButton}
        <button type="button" class="pill-button telegram-sign-in" data-action="login">${icon('telegram')}Sign in with Telegram</button>
      </section>
    </div>`,{type:'sign-in'});
    return;
  }
  smallModal(esc(state.user.name),`<p>${state.user.username?'@'+esc(state.user.username):'Telegram'}</p><p>${state.likes.size} liked ${state.likes.size===1?'song':'songs'}</p><div class="account-actions"><button class="secondary-button" data-action="retry-account">Refresh likes</button><button class="secondary-button" data-action="logout">Sign out</button></div><p id="profile-error" role="alert"></p>`,'profile');
}
async function logoutAccount() {
  if(state.favoritesBusy)return;
  state.favoritesBusy=true;refreshFavoriteButtons();
  try {await favorites.logout();clearAccount();state.authError='';renderAccount();}
  catch(error){const target=document.querySelector('#profile-error');if(target)target.textContent=error.message;}
  finally{state.favoritesBusy=false;refreshFavoriteButtons();}
}
async function changeFavorite(id) {
  const type='track';
  if(!state.user){showProfile();return;}
  if(state.favoritesBusy)return;
  const item=tracks[id];if(!item)return;
  const set=state.likes;
  const [source,key]=favoriteIdentity(item),epoch=state.authEpoch;
  state.favoritesBusy=true;state.favoriteErrors.delete(`${type}:${id}`);refreshFavoriteButtons();
  try {
    if(set.has(id))await favorites.remove(type,source,key);
    else {
      await favorites.save(type,source,key,favoriteMetadata(item));
      if(epoch===state.authEpoch)confirmRadioTrack(id);
    }
    await readFavorites(epoch);
  } catch(error) {
    if(epoch===state.authEpoch)state.favoriteErrors.set(`${type}:${id}`,error.message);
  } finally {state.favoritesBusy=false;refreshFavoriteButtons();}
}

function openArtistLocation() {
  const {name,browseId}=artistLinkTarget(location.hash);
  if(name)openArtist(name,browseId);
  else if(state.view==='artist')backFromArtist();
}
window.addEventListener('hashchange',openArtistLocation);
if(initialArtist.name)openArtist(initialArtist.name,initialArtist.browseId);
loadAccount().then(()=>{listeningReady=true;renderHomeRadio();loadHomeRadio();refreshMyVibe();});
