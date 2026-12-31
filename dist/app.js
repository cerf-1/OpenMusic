import { accountTrack, legacyListening, legacyListeningKey, legacyPlaylistId, legacyPlaylistKey, legacyPlaylistOwner, legacyPlaylists, importBatchSize, safeImage } from './account-library.js?v=2';
import { artistBrowseId, artistCredits, artistKey, artistLabel, artistProfile } from './artists.js?v=2';
import { API_BASE } from './config.js';
import { FavoritesClient, favoriteIdentity, favoriteMetadata } from './favorites.js?v=6';
import { createArtworkWave } from './artwork-wave.js?v=9';
import { AudioEngine, searchTracks, recommendTracks, discoverMusic } from './stream.js?v=18';
import { discoverySeeds, diversifyByArtist, heardArtists, interleave, rankListening, recordListening } from './recommendations.js';
import { createFullscreenLayout } from './fullscreen.js?v=14';
import { createPlayerMaterial } from './liquid-glass.js?v=3';

let coverWave = null;
let fullscreenLayout = null;
let miniWave = null;
const playerMaterial = createPlayerMaterial(document.querySelector('.player'));

const paths = {
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  library:'<path d="M4 4v16M8 4v16M13 5l4-1 4 15-4 1-4-15Z"/>',
  heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevrons:'<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',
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
  share:'<path d="M12 15V3m-4 4 4-4 4 4M6 11H4v9h16v-9h-2"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  message:'<path d="M5 18 3 21l5-1a9 9 0 1 0-3-2Z"/><path d="M8 8c0 3 3 6 6 7l2-2-3-1-1 1-2-2 1-1-1-3Z"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  music:'<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  arrowup:'<path d="M7 17 17 7M7 7h10v10"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m9.5 3-.8 2.4-2.5 1.4-2.5-.5-2 3.4 1.7 1.9v2.8l-1.7 1.9 2 3.4 2.5-.5 2.5 1.4.8 2.4h4l.8-2.4 2.5-1.4 2.5.5 2-3.4-1.7-1.9v-2.8l1.7-1.9-2-3.4-2.5.5-2.5-1.4-.8-2.4z" transform="translate(1 0) scale(.92)"/>',
  logout:'<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m5-12 4 4-4 4m4-4H9"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.music}</svg>`;
function hydrateIcons(root=document) { root.querySelectorAll('[data-icon]').forEach(el => el.innerHTML=icon(el.dataset.icon)); }
const esc = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tracks = [];
const tracksByVideoId = new Map();
const accountTrackSnapshots = new Map();
const placeholderArt = './assets/hero.png';
let station = null, homeRadio = null, homeRadioRequest = null;
const guestHistoryKey = 'openmusic-guest-listening:v1';
const guestHomeRadioKey = 'openmusic-home-recommendations:v1:guest';
const homeRadioTTL = 15 * 60_000;
const homeRadioRetryDelay = 30_000;
let listeningProfile = {history:readSaved(guestHistoryKey, {}, true)};
let listeningAccount = null, listeningRequests = Promise.resolve();
let playlistBusy = false;
let listeningReady = false, discoveryRotation = null, activeListen = null;
let scrub = null;

const engine = new AudioEngine(trackEnded, message => {
  sampleListening();
  state.loading=false;state.playing=false;updatePlayback();toast(message);
}, () => {
  state.loading=false;state.playing=true;
  resumeListening();
  savePlayback();
  updatePlayback();
}, () => {
  sampleListening();
  ++state.sessionPlay;state.position=engine.getCurrentTime();state.loading=false;state.playing=false;
  savePlayback();
  updatePlayback();
});
function readSaved(key, fallback, session=false) {
  try { return JSON.parse((session ? sessionStorage : localStorage).getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeSaved(key, value, session=false) {
  try { (session ? sessionStorage : localStorage).setItem(key,JSON.stringify(value)); } catch {}
}
const playbackKey='openmusic:playback:v1';
function forgetPlayback() {
  try { localStorage.removeItem(playbackKey); } catch {}
}
function savePlayback() {
  const current=tracks[state.current];
  if(!current || !Number.isFinite(state.position))return;
  // Persist only the last track's display metadata. Audio URLs are short-lived.
  const track=accountTrack(current);
  if(!track)return;
  track.cover=current.catalogCover || track.cover;
  writeSaved(playbackKey,{owner:state.user?.id ?? null,track,album:current.album,position:state.position});
}
function restorePlayback() {
  // A shared link or a selection made while /auth/me was pending takes priority.
  if(state.current!==null){savePlayback();return;}
  const saved=readSaved(playbackKey,null);
  if(!saved)return;
  if(saved.owner!==(state.user?.id ?? null))return forgetPlayback();
  let track;
  try { track=accountTrack(saved.track); } catch { return forgetPlayback(); }
  if(!track || !Number.isFinite(saved.position) || saved.position<0)return forgetPlayback();
  if(typeof saved.album==='string')track.album={title:saved.album.slice(0,300)};
  const id=state.user ? registerAccountTrack(track) : registerTrack(track);
  state.current=id;
  state.position=track.duration_seconds && saved.position>=track.duration_seconds ? 0 : saved.position;
  state.queue=[id];
  state.queuePosition=0;
  updatePlayback();
}
const preferencesKey='openmusic:preferences';
const defaultVolume=.65;
const savedPreferences=readSaved(preferencesKey,{});
const preferences={
  autoplay:savedPreferences.autoplay!==false,
  visualEffects:savedPreferences.visualEffects!==false,
  searchMode:savedPreferences.searchMode==='videos'?'videos':'songs',
  volume:Number.isFinite(savedPreferences.volume) && savedPreferences.volume>=0 && savedPreferences.volume<=1
    ? savedPreferences.volume : defaultVolume,
  previousVolume:Number.isFinite(savedPreferences.previousVolume) && savedPreferences.previousVolume>0 && savedPreferences.previousVolume<=1
    ? savedPreferences.previousVolume : defaultVolume,
};
function savePreferences() {
  try { localStorage.setItem(preferencesKey,JSON.stringify(preferences)); } catch {}
}
const state = {view:'home',current:null,loading:false,playing:false,position:0,volume:preferences.volume,shuffle:false,repeat:false,queue:[],queuePosition:-1,manualQueue:new Set(),radioQueue:new Set(),playbackAlbum:null,playbackArtist:null,likes:new Set(),likedAlbums:new Map(),followedArtists:new Map(),user:null,authError:'',favoriteErrors:new Map(),favoritesBusy:false,authEpoch:0,playlists:[],overlay:null,returnFocus:null,sessionPlay:0};
const content=document.querySelector('#content');
const topbar=document.querySelector('.topbar');
const overlayRoot=document.querySelector('#overlay-root');
const accountMenu=document.querySelector('#account-menu');
const playerTrackOptions=document.querySelector('#player-track-options');
const playerTrackOptionsButton=document.querySelector('[aria-controls="player-track-options"]');
const shareDialog=document.querySelector('#share-dialog');
const shareUrlInput=shareDialog.querySelector('#share-url');
const shareStatus=shareDialog.querySelector('#share-status');
const rowTrackOptions=document.createElement('div');
rowTrackOptions.id='row-track-options';
rowTrackOptions.className='track-options-panel row-track-options';
rowTrackOptions.setAttribute('popover','manual');
const logoutButton=accountMenu.querySelector('[data-action="logout"]');
const settingsPath='/settings';
const isSettingsLocation=()=>location.pathname===settingsPath;
let accountMenuTrigger=null;
let downloadPending=false;
const downloadStatus='<p class="download-status" role="status"></p>';
const formatTime = n => `${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`;
function forgetSaved(key) { try { localStorage.removeItem(key); } catch {} }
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
function trackRow(id,index,{table=false,queue=false,queuePosition=null,quick=false,linkArtists=!quick}={}) {
  const t=tracks[id], liked=state.likes.has(id), current=state.current===id;
  const artist=linkArtists ? artistLinks(t) : esc(artistLabel(t) || (quick?'YouTube':''));
  return `<div class="track-row${quick?' quick-search-track':''}${current?' current':''}" data-track="${id}" data-action="play-track" data-id="${id}"${Number.isInteger(queuePosition)?` data-queue-position="${queuePosition}"`:''}>
    ${quick?'':`<span class="track-number">${current&&state.playing?'<span class="equalizer"><i></i><i></i><i></i></span>':String(index+1).padStart(2,'0')}</span>`}
    <button class="track-thumb" style="padding:0" data-action="play-track" data-id="${id}" aria-label="Play ${esc(t.title)}"><img class="track-thumb" src="${esc(t.cover || placeholderArt)}" alt="" loading="lazy" /></button>
    <div class="track-details">
      <button class="track-text${quick?' quick-search-play':''}" data-action="play-track" data-id="${id}"><span class="track-title">${esc(t.title)}</span></button>
      <span class="track-artist artist-byline"${linkArtists?'':` data-artist-text="${quick?'YouTube':''}"`}>${artist}</span>
    </div>
    ${table?`<span class="track-album">${esc(t.album)}</span>`:''}
    ${quick?'':`<button class="icon-button ${liked?'liked':''}" data-action="like" data-id="${id}" aria-label="${liked?'Remove from Liked Songs':'Add to Liked Songs'}: ${esc(t.title)}" aria-pressed="${liked}">${icon('heart')}</button><time class="track-duration">${t.duration>0?formatTime(t.duration):'—:—'}</time>`}
    <button class="icon-button" data-action="${queue?'remove-queue':'track-menu'}" data-id="${id}" aria-label="${queue?'Remove from queue':'Track options'} ${esc(t.title)}"${queue?'':' aria-expanded="false"'}>${icon(queue?'close':'dots')}</button>
  </div>`;
}
function homeContent() {
  return `<div id="home-radio">${homeRadioContent()}</div>`;
}
function homeRadioContent() {
  return `<section id="home-repeat" class="section recent-section" aria-labelledby="home-repeat-heading"${state.user?'':' hidden'}>
    ${homeRepeatContent()}
  </section>
  <section id="home-tracks" class="section recent-section" aria-labelledby="home-tracks-heading"${showHomeTracks()?'':' hidden'}>
    ${homeTracksContent()}
  </section>
  <div id="home-discovery">${homeDiscoveryContent()}</div>`;
}
function homeRepeatContent() {
  const repeated=(listeningProfile.on_repeat || []).map(registerTrack);
  const empty=listeningReady ? 'Songs you play again will appear here.' : 'Loading listening history…';
  return `<div class="section-heading"><h2 id="home-repeat-heading">On repeat</h2></div>
    ${repeated.length ? `<div class="recent-tracks">${repeated.map((id,i)=>trackRow(id,i,{linkArtists:false})).join('')}</div>` :
      `<p class="search-meta">${empty}</p>`}`;
}
function showHomeTracks() {
  return Boolean(homeRadio || homeRadioRequest || (state.user && listeningReady));
}
const homeTrackPreviewLimit=6;
const homeTrackLimit=16;
function recommendedTrackIds() {
  if(!homeRadio)return [];
  const repeated=new Set(rankListening(homeRadio.history || {})
    .filter(entry=>entry.listens>=2).map(entry=>entry.track.video_id));
  return homeRadio.trackIds.filter(id=>!repeated.has(tracks[id].video_id)).slice(0,homeTrackLimit);
}
function homeTracksContent() {
  const ids=recommendedTrackIds();
  const heading=`<div class="section-heading"><h2 id="home-tracks-heading">For you</h2>
    ${ids.length>homeTrackPreviewLimit?`<button class="text-button" data-action="open-for-you" aria-haspopup="dialog">See all ${icon('right')}</button>`:''}</div>`;
  if(!homeRadio)return homeRadioRequest
    ? `${heading}<p class="search-meta" role="status">Finding tracks…</p>`
    : `${heading}<p class="search-meta">Listen to or like songs to get recommendations.</p>`;
  return `${heading}${ids.length ? `<div class="recent-tracks">${ids.slice(0,homeTrackPreviewLimit).map((id,i)=>trackRow(id,i,{linkArtists:false})).join('')}</div>` :
    '<p class="search-meta">No track recommendations available yet.</p>'}`;
}
function homeDiscoveryContent() {
  if(!homeRadio && homeRadioRequest)return '<p class="search-meta" role="status">Finding albums and artists…</p>';
  const {albums,history,seeds}=homeRadio || {};
  const excluded=heardArtists(rankListening(history || {}),seeds || []);
  const artists=[...(homeRadio?.artists.values() || [])].filter(artist=>!excluded.has(artistKey(artist.name)));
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
  ${!state.user && !showHomeTracks() ? '<p class="search-empty-hint">Try searching for a song or artist.</p>' : ''}`;
}
function artistCard(artist) {
  return `<button class="artist-card" data-action="open-artist" data-artist="${esc(artist.name)}" data-browse-id="${esc(artist.browse_id || '')}">
    <span class="artist-avatar" aria-hidden="true">${icon('person')}${artist.header_image?`<img src="${esc(artist.header_image)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`:''}</span>
    <strong>${esc(artist.name)}</strong><span>Artist</span></button>`;
}
function albumCard(album) {
  return `<article class="album-card"><div class="album-art"><img src="${esc(album.cover)}" alt="" loading="lazy" />
    <button class="album-open" data-action="open-album" data-id="${esc(album.id)}" aria-label="Open ${esc(album.title)}"></button>
    ${album.tracks.length?albumPlayButton(album,'card-play'):''}</div>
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
  return album?.id===id?album:homeRadio?.albums.get(id) || state.likedAlbums.get(id) || (state.artist && artistPages.get(currentArtist()?.key)?.albums.find(item=>item.id===id));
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
function renderHomeRepeat() {
  const repeat=document.querySelector('#home-repeat');
  if(repeat){
    repeat.hidden=!state.user;
    repeat.innerHTML=homeRepeatContent();
  }
  refreshFavoriteButtons();
}
function renderHomeRecommendations() {
  const recommended=document.querySelector('#home-tracks');
  const discovery=document.querySelector('#home-discovery');
  if(recommended){
    recommended.hidden=!showHomeTracks();
    recommended.innerHTML=homeTracksContent();
  }
  if(discovery)discovery.innerHTML=homeDiscoveryContent();
  refreshFavoriteButtons();
}
const librarySections = [
  ['recent','Recently played','Recent'],
  ['songs','Liked songs','Songs'],
  ['albums','Liked albums','Albums'],
  ['artists','Followed artists','Artists'],
  ['playlists','Playlists','Playlists']
];
const library = {filter:'all', query:'', loadingAccount:false};
function libraryArt() {
  const covers=[...new Set(recentLibraryTracks().map(id=>tracks[id].cover)
    .concat([...state.likedAlbums.values()].map(album=>album.cover),
      [...state.likes].map(id=>tracks[id].cover)))].filter(cover=>cover!==placeholderArt).slice(0,3);
  return covers.length ? covers.map(cover=>`<img src="${esc(cover)}" alt="" />`).join('') : icon('library');
}
function libraryContent() {
  return `<section class="library-page library-hub" aria-labelledby="library-title">
    <header class="library-hero">
      <div class="library-intro">
        <h1 id="library-title">Your Library</h1>
        <button class="secondary-button" data-action="new-playlist">${icon('plus')} Create playlist</button>
      </div>
      <div class="library-art" aria-hidden="true">${libraryArt()}</div>
    </header>
    <div class="library-tools">
      <div class="library-filters" role="group" aria-label="Filter library">
        ${[['all','','All'],...librarySections].map(([key,,label])=>`<button type="button" class="library-filter"
          data-action="library-filter" data-filter="${key}" aria-pressed="${library.filter===key}">${label}</button>`).join('')}
      </div>
      <label class="library-search">${icon('search')}<input id="library-search" type="search" aria-label="Search your library"
        aria-controls="library-results" autocomplete="off" placeholder="Search your library" value="${esc(library.query)}" /></label>
    </div>
    <p id="library-status" class="library-status" role="status"></p>
    <div id="library-results">${libraryResults()}</div>
  </section>`;
}
function recentLibraryTracks() {
  return rankListening(listeningProfile.history || {}).sort((a,b)=>b.lastPlayed-a.lastPlayed)
    .map(entry=>state.user?registerAccountTrack(entry.track):registerTrack(entry.track));
}
function libraryResults() {
  const query=queryKey(library.query);
  const matches=(...fields)=>!query || fields.some(field=>queryKey(field || '').includes(query));
  const trackMatches=id=>matches(tracks[id].title,artistLabel(tracks[id]),tracks[id].album);
  const lists={
    recent:recentLibraryTracks().filter(trackMatches),
    songs:[...state.likes].filter(trackMatches),
    albums:[...state.likedAlbums.values()].filter(album=>matches(album.title,artistLabel(album))),
    artists:[...state.followedArtists.values()].filter(artist=>matches(artist.name)),
    playlists:state.playlists.filter(playlist=>matches(playlist.name))
  };
  const previews=library.filter==='all'&&!query;
  const empty={
    all:['library','Your library is empty','Listen to a song, save a favorite, or create a playlist.'],
    recent:['clock','Nothing played yet','Tracks you listen to will show up here.'],
    songs:['heart','No liked songs yet','Use the heart on a track to save it here.'],
    albums:['heart','No liked albums yet','Open an album and tap Like album to save it here.'],
    artists:['person','No followed artists yet','Open an artist profile and tap Follow to save it here.'],
    playlists:['music','No playlists yet','Create a playlist to keep tracks together.']
  };
  const sections=librarySections.filter(([key])=>(library.filter==='all'||library.filter===key)&&lists[key].length);
  const showAccount=['all','songs','albums','artists','playlists'].includes(library.filter);
  const accountStatus=showAccount && library.loadingAccount
    ? '<div class="library-sign-in" role="status"><p>Loading saved music…</p></div>' : '';
  const signIn=showAccount && !state.user && !library.loadingAccount && !query
    ? `<div class="library-sign-in"><p>Sign in to save favorites and playlists to your account.</p>
        <button class="secondary-button" data-action="login">Sign in</button></div>` : '';
  if(!sections.length){
    if(accountStatus)return accountStatus;
    const [symbol,title,message]=query ? ['search','No matches','Try a different title, artist, or playlist name.'] : empty[library.filter];
    return `${signIn}<div class="library-empty">${icon(symbol)}<h2>${title}</h2><p>${message}</p>
      ${query?'':library.filter==='playlists'?'<button class="secondary-button" data-action="new-playlist">Create playlist</button>':
        '<button class="secondary-button" data-action="navigate" data-view="home">Explore music</button>'}</div>`;
  }
  const cards={
    albums:album=>albumCard(album),
    artists:artist=>artistCard(artist),
    playlists:playlist=>`<button class="collection-item library-playlist" data-action="custom-playlist" data-id="${playlist.id}">
      <span class="collection-cover">${icon('music')}</span><span>${esc(playlist.name)}<small>${playlist.track_count} ${trackWord(playlist.track_count)}</small></span>${icon('right')}</button>`
  };
  return sections.map(([key,title])=>{
    const ids=lists[key], renderCard=cards[key], isTracks=!renderCard;
    const visible=previews ? ids.slice(0,isTracks?6:5) : ids;
    const grid={albums:'album-grid',artists:'artist-grid',playlists:'library-playlists'}[key] || 'recent-tracks';
    return `<section class="library-section" aria-labelledby="library-heading-${key}">
      <div class="section-heading">
        <h2 id="library-heading-${key}">${title} <span>${ids.length}</span></h2>
        ${visible.length<ids.length?`<button class="text-button" data-action="library-filter" data-filter="${key}" aria-label="See all ${title.toLowerCase()}">See all ${icon('right')}</button>`:''}
      </div>
      <div class="${grid}"${isTracks?` data-library-tracks="${key}"`:''}>${visible.map((item,index)=>
        isTracks ? trackRow(item,index) : renderCard(item)).join('')}</div>
    </section>`;
  }).join('')+accountStatus+signIn;
}
function refreshLibrary({announce=false}={}) {
  const results=document.querySelector('#library-results');
  if(!results)return;
  if(!announce){
    const art=content.querySelector('.library-art'), markup=libraryArt();
    if(art.dataset.markup!==markup){
      art.innerHTML=markup;
      art.dataset.markup=markup;
    }
  }
  const focused=results.contains(document.activeElement);
  const {action,id}=focused ? document.activeElement.dataset : {};
  results.innerHTML=libraryResults();
  for(const button of content.querySelectorAll('.library-filter')){
    button.setAttribute('aria-pressed',String(button.dataset.filter===library.filter));
  }
  if(announce){
    const count=results.querySelectorAll('.track-row,.album-card,.artist-card,.library-playlist').length;
    document.querySelector('#library-status').textContent=`${count} visible ${count===1?'result':'results'}`;
  }
  if(focused){
    const replacement=[...results.querySelectorAll('[data-action]')].find(el=>
      el.tagName==='BUTTON' && el.dataset.action===action && el.dataset.id===id);
    (replacement || content.querySelector('.library-filter[aria-pressed="true"]')).focus({preventScroll:true});
  }
  refreshFavoriteButtons();
}
function likedContent() { const ids=[...state.likes]; return `<section class="library-page"><div class="collection-heading"><div class="large-heart">${icon('heart')}</div><div><p class="modal-eyebrow">YOUR COLLECTION</p><h1>Liked Songs</h1><p>${ids.length} ${trackWord(ids.length)}${state.user?' · Saved for you':''}</p></div></div>${ids.length?`<div class="library-actions"><button class="pill-button primary" data-action="play-liked">${icon('play')}Play liked songs</button><button class="secondary-button" data-action="download-liked">${icon('download')}Download ZIP</button></div>${downloadStatus}${trackTable(ids)}`:`<div class="empty-state"><span>${icon('heart')}</span><h2>Your favorites live here.</h2><p>Like a track to keep it close.</p><button class="pill-button primary" data-action="navigate" data-view="home">Explore music ${icon('arrow')}</button></div>`}</section>`; }
function trackWord(n) { return n===1?'track':'tracks'; }
function trackTable(ids) { return `<div class="track-table"><div class="table-labels"><span>#</span><span>TITLE</span><span>TIME</span></div>${ids.map((id,i)=>trackRow(id,i,{table:true})).join('')}</div>`; }
function setView(view) {
  state.view=view;
  topbar.hidden=view!=='home';
}
function hasLegacyPlaylists() {
  const saved=readSaved(legacyPlaylistKey,null);
  return Array.isArray(saved) && saved.length>0;
}
function canImportPlaylists() {
  const owner=readSaved(legacyPlaylistOwner,null);
  return !!state.user && hasLegacyPlaylists() && (owner===null || owner===state.user.id);
}
function settingsContent() {
  return `<section class="settings-page" aria-labelledby="settings-title">
    <h1 id="settings-title">Settings</h1>
    <section class="settings-account" aria-labelledby="settings-account-title">
      <div>
        <h2 id="settings-account-title">Account</h2>
        <p id="settings-account-name">${esc(state.user?.name || 'Guest')}</p>
      </div>
      <button type="button" class="secondary-button" data-action="retry-account" ${state.user?'':'hidden'}>Refresh library</button>
      <button type="button" class="secondary-button" data-action="import-playlists" ${canImportPlaylists()?'':'hidden'}>Import playlists from this device</button>
      <button type="button" class="secondary-button" data-action="discard-playlists" ${hasLegacyPlaylists()?'':'hidden'}>Clear old device playlists</button>
      <button type="button" class="secondary-button" data-action="login" ${state.user?'hidden':''}>Sign in</button>
    </section>
    <p class="settings-device-note">Preferences are saved in this browser.</p>
    <section class="settings-group" aria-labelledby="settings-playback-title">
      <h2 id="settings-playback-title">Playback</h2>
      <label class="settings-row" for="settings-autoplay">
        <span><span id="settings-autoplay-label">Autoplay</span><small id="settings-autoplay-description">Keep playing similar tracks when your queue ends.</small></span>
        <input id="settings-autoplay" class="settings-switch" type="checkbox" role="switch" aria-labelledby="settings-autoplay-label" aria-describedby="settings-autoplay-description" ${preferences.autoplay?'checked':''} />
      </label>
    </section>
    <section class="settings-group" aria-labelledby="settings-search-title">
      <h2 id="settings-search-title">Search</h2>
      <div class="settings-row">
        <span><span id="settings-search-mode-label">Result type</span><small id="settings-search-mode-description">Choose what the search bar finds in YouTube Music.</small></span>
        <details class="settings-mode-menu">
          <summary aria-labelledby="settings-search-mode-label settings-mode-value" aria-describedby="settings-search-mode-description"><span id="settings-mode-value">${preferences.searchMode==='videos'?'Videos':'Songs'}</span></summary>
          <div class="settings-mode-options">
            <label><input type="radio" name="settings-search-mode" value="songs" ${preferences.searchMode==='songs'?'checked':''} /> <span>Songs</span></label>
            <label><input type="radio" name="settings-search-mode" value="videos" ${preferences.searchMode==='videos'?'checked':''} /> <span>Videos</span></label>
          </div>
        </details>
      </div>
    </section>
    <section class="settings-group" aria-labelledby="settings-appearance-title">
      <h2 id="settings-appearance-title">Appearance</h2>
      <label class="settings-row" for="settings-visual-effects">
        <span><span id="settings-visual-effects-label">Player visual effects</span><small id="settings-visual-effects-description">Show the artwork waveform and full-screen particles.</small></span>
        <input id="settings-visual-effects" class="settings-switch" type="checkbox" role="switch" aria-labelledby="settings-visual-effects-label" aria-describedby="settings-visual-effects-description" ${preferences.visualEffects?'checked':''} />
      </label>
    </section>
  </section>`;
}
function sharedTrackTarget() {
  const params=new URLSearchParams(location.hash.slice(1));
  const video_id=params.get('track');
  if(!/^[A-Za-z0-9_-]{11}$/.test(video_id || ''))return null;
  return {video_id,title:params.get('title')?.trim().slice(0,300) || 'Shared track',
    artist:params.get('artist')?.trim().slice(0,300) || ''};
}
const viewTemplates={home:homeContent,library:libraryContent,liked:likedContent,settings:settingsContent};
function navigate(view, {fromHistory=false,preserveHash=false}={}) {
  if(!fromHistory && isSettingsLocation()!==(view==='settings')){
    history.replaceState({...history.state,openMusicView:state.view},'');
    history.pushState({openMusicView:view},'',(view==='settings'?settingsPath:'/')+location.search);
  }
  if(!preserveHash)setArtistLocation(null);
  cancelArtistLoad();
  artistHistory=[];
  closeAccountMenu();
  closeQuickSearch();
  closeOverlay(false);
  setView(view);
  content.innerHTML=(viewTemplates[view]||homeContent)();
  document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.toggle('active',el.dataset.view===(view==='liked'?'library':view)));
  document.title=view==='settings'?'Settings — OpenMusic':'OpenMusic — Listen your way';
  window.scrollTo({top:0,behavior:'instant'});
  refreshFavoriteButtons();
  if(view==='home')loadHomeRadio();
}
function restoreSettingsHistory() {
  if(isSettingsLocation()){
    navigate('settings',{fromHistory:true});
  }else if(state.view==='settings'){
    if(sharedTrackTarget()){openContentLocation();return;}
    const {name,browseId}=artistLinkTarget(location.hash);
    const previous=history.state?.openMusicView;
    navigate(Object.hasOwn(viewTemplates,previous)?previous:'home',{fromHistory:true});
    if(name)openArtist(name,browseId);
  }
}
function updateSidebar() { document.querySelector('#liked-count').textContent=`${state.likes.size} ${trackWord(state.likes.size)}`;document.querySelector('#custom-playlists').innerHTML=state.playlists.map(p=>`<button class="collection-item" data-action="custom-playlist" data-id="${p.id}"><span class="collection-cover">${icon('music')}</span><span>${esc(p.name)}<small>${p.track_count} ${trackWord(p.track_count)}</small></span></button>`).join(''); }
let artistHistory=[], artistController=null, artistHeaderController=null, artistSection='tracks';
const artistHeaders=new Map();
const artistPages=new Map();
function currentArtist() {
  const profile=state.artist && artistProfile(state.artist.name,tracks,[],{browseId:state.artist.browseId,allowEmpty:true});
  if(profile && artistPages.has(profile.key))profile.tracks=artistPages.get(profile.key).tracks;
  return profile;
}
function cancelArtistLoad() { artistController?.abort();artistController=null;artistHeaderController?.abort();artistHeaderController=null; }
function artistIsCurrent(a) { return state.playbackArtist===a.key && a.tracks.includes(state.current); }
function artistTrackCount(a) {
  const count=a.tracks.length;
  return `${count} ${trackWord(count)} ${artistPages.get(a.key)?.hasMore?'loaded':'available'}`;
}
function artistHeaderMarkup(a) {
  const profile=artistHeaders.get(a.key);
  const image=profile?.data?.header_image;
  const message=profile?.status==='error'?profile.message:profile?.data&&!image?'No YouTube Music banner is available for this artist.':profile?.status==='loaded'?'':'Loading YouTube Music profile…';
  return `${image?`<img class="artist-header-image" src="${esc(image)}" alt="" referrerpolicy="no-referrer" />`:''}<div class="artist-hero-shade"></div><button class="icon-button artist-back" data-action="artist-back" aria-label="Back">${icon('left')}</button><div class="artist-heading"><p class="hero-tag">ARTIST</p><h1 id="artist-title">${esc(profile?.data?.name || a.name)}</h1><p id="artist-track-count">${artistTrackCount(a)}</p><div class="artist-profile-status" role="status"><span>${esc(message)}</span>${profile?.status==='error'?'<button class="text-button" data-action="artist-header-retry">Retry</button>':''}</div></div>`;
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
      if(state.view==='artist'&&currentArtist()?.key===a.key){
        document.querySelector('.artist-hero').innerHTML=artistHeaderMarkup(currentArtist());
        if(!document.querySelector('#artist-follow button'))refreshArtistFollow();
      }
    }
  }
}
function artistFollowButton(a) {
  const profile=artistHeaders.get(a.key)?.data;
  const id=artistBrowseId(profile?.browse_id) || a.browseId;
  if(!id)return '';
  return `<button class="secondary-button artist-follow" data-action="follow-artist" data-id="${id}" aria-pressed="false">Follow</button>`;
}
function refreshArtistFollow() {
  const region=document.querySelector('#artist-follow');
  if(!region)return;
  region.innerHTML=artistFollowButton(currentArtist());
  refreshFavoriteButtons();
}
function artistMoreMarkup(catalog) {
  if(!catalog.hasMore)return '';
  const status=artistController?'Loading more tracks…':catalog.moreError || '';
  return `<div class="artist-load"><button class="text-button" data-action="artist-more" aria-controls="artist-track-list" aria-disabled="${!!artistController}">Show more</button><span id="artist-more-status" role="status">${esc(status)}</span></div>`;
}
function artistCatalogMarkup(a) {
  const catalog=artistPages.get(a.key);
  if(!catalog)return '<p id="artist-status" role="status">Loading artist catalog…</p>';
  if(catalog.error)return `<div class="artist-load"><p id="artist-status" role="status">${esc(catalog.error)}</p><button class="text-button" data-action="artist-retry">Retry</button></div>`;
  if(artistSection==='albums')return catalog.albums.length ? `<div class="album-grid">${catalog.albums.map(albumCard).join('')}</div>` : '<p class="artist-empty">No albums available.</p>';
  return a.tracks.length ? `<div id="artist-track-list">${a.tracks.map((id,i)=>trackRow(id,i)).join('')}</div>${artistMoreMarkup(catalog)}` : '<p class="artist-empty">No popular tracks available.</p>';
}
function artistContent() {
  const a=currentArtist();if(!a)return '';
  return `<article class="artist-page" aria-labelledby="artist-title"><header class="artist-hero">${artistHeaderMarkup(a)}</header><div class="artist-actions"><button class="album-play artist-play" data-action="play-artist" data-playing="${state.playing&&artistIsCurrent(a)}" aria-label="Play ${esc(a.name)}">${playbackGlyph}</button><button class="icon-button" data-action="shuffle-artist" aria-label="Shuffle artist tracks" aria-pressed="${state.shuffle}">${icon('shuffle')}</button><button class="icon-button" data-action="queue-artist" aria-label="Add artist tracks to queue">${icon('plus')}</button><div id="artist-follow">${artistFollowButton(a)}</div></div><nav class="artist-section-tabs" aria-label="Artist catalog"><button data-action="artist-section" data-section="tracks" aria-pressed="${artistSection==='tracks'}">Tracks</button><button data-action="artist-section" data-section="albums" aria-pressed="${artistSection==='albums'}">Albums</button></nav><section class="artist-catalog" aria-label="${artistSection==='tracks'?'Popular tracks':'Albums'}">${artistCatalogMarkup(a)}</section></article>`;
}

function openArtist(name,browseId) {
  const a=artistProfile(name,tracks,[],{browseId,allowEmpty:true});if(!a)return;
  if(state.view==='artist'&&currentArtist()?.key===(a.browseId || a.key)){closeOverlay();return;}
  if(state.view==='settings')navigate('home');
  closeAccountMenu();
  cancelArtistLoad();closeQuickSearch();
  artistHistory.push({view:state.view,artist:state.artist,scroll:window.scrollY});
  closeOverlay(false);setView('artist');artistSection='tracks';state.artist={name:a.name,browseId:a.browseId};setArtistLocation(state.artist);
  content.innerHTML=artistContent();
  document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.remove('active'));
  window.scrollTo({top:0,behavior:'instant'});content.focus({preventScroll:true});updatePlayback();
  loadArtistHeader();
  if(!artistPages.has(currentArtist().key))loadArtistTracks();
}
function backFromArtist() {
  cancelArtistLoad();const previous=artistHistory.pop();if(!previous){navigate('home');return;}
  closeOverlay(false);setView(previous.view);state.artist=previous.artist;setArtistLocation(state.view==='artist'?state.artist:null);
  const templates={home:homeContent,library:libraryContent,liked:likedContent,artist:artistContent};
  content.innerHTML=templates[state.view]();
  document.querySelectorAll('.nav-item,.mobile-nav button').forEach(el=>el.classList.toggle('active',el.dataset.view===(state.view==='liked'?'library':state.view)));
  updatePlayback();
  window.scrollTo({top:previous.scroll,behavior:'instant'});content.focus({preventScroll:true});
  if(state.view==='home')loadHomeRadio();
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
async function loadArtistTracks(more=false) {
  const a=currentArtist();if(!a||artistController)return;
  const catalog=artistPages.get(a.key);
  if(more&&!catalog?.hasMore)return;
  const page=more?catalog.page+1:1;
  const browseId=catalog?.browseId || a.browseId;
  const controller=new AbortController();artistController=controller;
  const region=document.querySelector('.artist-catalog');
  if(more){
    region.querySelector('[data-action="artist-more"]').setAttribute('aria-disabled','true');
    region.querySelector('#artist-more-status').textContent='Loading more tracks…';
  }else{
    region.innerHTML='<p id="artist-status" role="status">Loading artist catalog…</p>';
  }
  try {
    const response=await fetch(`${API_BASE}/api/v1/artist/catalog`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:a.name,page,...(browseId?{browse_id:browseId}:{})}),signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error?.message || 'Could not load artist catalog.');
    if(controller.signal.aborted||state.view!=='artist'||currentArtist()?.key!==a.key)return;
    const ids=[...new Set([...(more?catalog.tracks:[]),...(data.tracks || []).map(registerTrack)])];
    const albums=more?catalog.albums:(data.albums || []).map(album=>({id:album.id,title:album.title,cover:album.cover_link || placeholderArt,artist_credits:album.artist_credits || [],tracks:[]}));
    artistPages.set(a.key,{tracks:ids,albums,page,hasMore:data.has_more===true,browseId:artistBrowseId(data.browse_id) || browseId});
  } catch(error) {
    if(!controller.signal.aborted){
      const message=error.message || 'Could not load artist catalog.';
      artistPages.set(a.key,more?{...catalog,moreError:message}:{tracks:[],albums:[],error:message});
    }
  } finally {
    if(artistController===controller){
      artistController=null;
      const active=currentArtist();
      if(state.view==='artist'&&active?.key===a.key){
        const list=more&&region.querySelector('#artist-track-list');
        if(list){
          const button=region.querySelector('[data-action="artist-more"]');
          const moreHadFocus=button===document.activeElement;
          const previousCount=catalog.tracks.length;
          const rows=active.tracks.slice(previousCount).map((id,i)=>trackRow(id,previousCount+i));
          list.insertAdjacentHTML('beforeend',rows.join(''));
          button.closest('.artist-load').outerHTML=artistMoreMarkup(artistPages.get(a.key));
          if(moreHadFocus){
            const firstAdded=list.querySelectorAll('.track-text')[previousCount];
            (firstAdded || region.querySelector('[data-action="artist-more"]'))?.focus();
          }
        }else if(!more){
          region.innerHTML=artistCatalogMarkup(active);
        }
        document.querySelector('#artist-track-count').textContent=artistTrackCount(active);
        updatePlayback();
      }
    }
  }
}

const searchCache = new Map();
const searchCacheSize = 64;
const queryKey = query => query.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
function searchCover(url) {
  return url?.replace(/^(https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/)hqdefault\.jpg$/, '$1mqdefault.jpg');
}
function registerTrack(item) { return registerTrackData(item,false); }
function registerAccountTrack(item) { return registerTrackData(item,true); }
function registerTrackData(item, personal) {
  let track=tracksByVideoId.get(item.video_id);
  const oldId=track?.id ?? tracks.length;
  if(personal && !accountTrackSnapshots.has(item.video_id)){
    accountTrackSnapshots.set(item.video_id,track ? {...track} : null);
  }else if(!personal && accountTrackSnapshots.has(item.video_id)){
    track=accountTrackSnapshots.get(item.video_id);
    accountTrackSnapshots.delete(item.video_id);
    if(track){tracks[track.id]=track;tracksByVideoId.set(item.video_id,track);}
  }
  const cover=searchCover(safeImage(item.cover_link || item.cover));
  if(!track){
    track={id:oldId,video_id:item.video_id,title:item.title,artist:item.artist || '',
      album:'YouTube',cover:cover || `https://i.ytimg.com/vi/${encodeURIComponent(item.video_id)}/mqdefault.jpg`,
      duration:item.duration_seconds || 0};
    tracks[oldId]=track;
    tracksByVideoId.set(item.video_id,track);
  }
  // Keep the square catalog image even if the stream resolves to a video thumbnail.
  if(cover && /[=-]w(\d+)-h\1(?:-|$)/.test(cover))track.catalogCover=cover;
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
async function loadSearchResults(query, page, signal, mode='songs') {
  const normalizedQuery=/^https?:\/\//i.test(query) ? query : queryKey(query);
  const key=JSON.stringify([mode,normalizedQuery,page]);
  const cached=searchCache.get(key);
  if(cached && cached.expiresAt>performance.now()){
    searchCache.delete(key);
    searchCache.set(key,cached);
    return cached;
  }
  const data=await searchTracks({query,page,mode},signal);
  if(signal.aborted)throw signal.reason;
  const catalog=mode==='artists'||mode==='albums';
  const ids=catalog ? [] : data.items.map(registerTrack);
  const items=catalog ? data.items : [];
  const entry={ids,items,has_more:data.has_more,expiresAt:performance.now()+((ids.length || items.length) ? 60_000 : 10_000)};
  searchCache.delete(key);
  searchCache.set(key,entry);
  if(searchCache.size>searchCacheSize)searchCache.delete(searchCache.keys().next().value);
  return entry;
}
const quickPanel=document.querySelector('#quick-search');
const quickSlot=quickPanel.parentElement;
const quickForm=document.querySelector('#quick-search-form');
const quickInput=document.querySelector('#quick-search-input');
const quickClear=document.querySelector('#quick-search-clear');
const quickStatus=document.querySelector('#quick-search-status');
const quickResults=document.querySelector('#quick-search-results');
let quickRequest=null, quickIds=[], quickPage=1, quickType='tracks', quickCatalog=[];

function cancelQuickSearch() {
  quickRequest?.abort();
  quickRequest=null;
  quickResults.removeAttribute('aria-busy');
}
function hideQuickResults() {
  if(quickPanel.hidden)return;
  cancelQuickSearch();
  quickPanel.hidden=true;
}
function activateQuickSearch() {
  quickSlot.setAttribute('data-active','');
}
function closeQuickSearch(restoreFocus=false) {
  hideQuickResults();
  if(restoreFocus)quickInput.focus({preventScroll:true});
  quickSlot.removeAttribute('data-active');
}
function openQuickSearch() {
  if(state.overlay)return;
  if(state.view!=='home')navigate('home');
  activateQuickSearch();
  quickInput.focus({preventScroll:true});
}
function renderQuickResults(ids, message, page=1, hasMore=false, items=[]) {
  quickIds=ids;
  quickCatalog=items;
  quickPage=page;
  quickStatus.textContent=message;
  const tabs=`<nav class="quick-search-tabs" aria-label="Search result type">${[['tracks','Tracks'],['artists','Artists'],['albums','Albums']].map(([type,label])=>`<button type="button" data-quick-type="${type}" aria-pressed="${quickType===type}">${label}</button>`).join('')}</nav>`;
  const catalog=items.map((item,index)=>`<button type="button" class="quick-search-catalog" data-quick-catalog="${index}"><img class="${quickType==='artists'?'artist-image':''}" src="${esc(item.cover_link || placeholderArt)}" alt="" /><span><strong>${esc(item.title)}</strong><small>${quickType==='artists'?'Artist':`Album${item.artist_credits?.length?' · '+esc(item.artist_credits.map(a=>a.name).join(', ')):''}`}</small></span></button>`).join('');
  quickResults.innerHTML=tabs+catalog+ids.map((id,index)=>trackRow(id,index,{quick:true})).join('')+
    (page>1 || hasMore ? `<nav class="quick-search-pages" aria-label="Quick search result pages"><button type="button" data-quick-page="${page-1}" ${page===1?'disabled':''}>← Previous</button><button type="button" data-quick-page="${page+1}" ${hasMore?'':'disabled'}>Next →</button></nav>`:'');
  quickResults.scrollTop=0;
}
function showQuickCatalog(entry, page) {
  const found=entry.ids.length || entry.items?.length;
  renderQuickResults(entry.ids,found ? '' : `No ${quickType} found. Try another query.`,page,entry.has_more,entry.items || []);
}
function refreshQuickSearch() {
  hideQuickResults();
  activateQuickSearch();
  quickClear.hidden=!quickInput.value;
}
async function runQuickSearch(page) {
  const query=quickInput.value.trim();
  if(!query || quickRequest)return;
  const controller=new AbortController();
  quickRequest=controller;
  activateQuickSearch();
  if(document.activeElement!==quickInput)quickInput.focus({preventScroll:true});
  quickPanel.hidden=false;
  quickResults.setAttribute('aria-busy','true');
  if(page===1)renderQuickResults([],'Searching…');
  else quickStatus.textContent='Searching…';
  try {
    const entry=await loadSearchResults(query,page,controller.signal,quickType==='tracks'?preferences.searchMode:quickType);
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
quickInput.addEventListener('focus',activateQuickSearch);
quickInput.addEventListener('input',refreshQuickSearch);
quickClear.addEventListener('click',()=>{
  quickInput.value='';
  quickInput.focus();
  refreshQuickSearch();
});
quickForm.addEventListener('submit',event=>{event.preventDefault();runQuickSearch(1);});
quickResults.addEventListener('click',event=>{
  const type=event.target.closest('[data-quick-type]')?.dataset.quickType;
  if(type){if(type!==quickType){cancelQuickSearch();quickType=type;runQuickSearch(1);}return;}
  const catalogButton=event.target.closest('[data-quick-catalog]');
  if(catalogButton){
    const item=quickCatalog[Number(catalogButton.dataset.quickCatalog)];
    if(!item)return;
    if(quickType==='artists')openArtist(item.title,item.id);
    else openRadioAlbum({id:item.id,title:item.title,cover:item.cover_link || placeholderArt,artist_credits:item.artist_credits || [],tracks:[]});
    return;
  }
  const page=Number(event.target.closest('[data-quick-page]')?.dataset.quickPage);
  if(page>0 && Math.abs(page-quickPage)===1)runQuickSearch(page);
});
function outsideQuickSearch(target) {return !shareDialog.open && !quickPanel.contains(target) && !quickForm.contains(target);}
document.addEventListener('pointerdown',event=>{if(outsideQuickSearch(event.target))closeQuickSearch();});
document.addEventListener('focusin',event=>{if(outsideQuickSearch(event.target))closeQuickSearch();});
function updateTrackRow(row) {
  const track=tracks[Number(row.dataset.track)];
  const current=track.id===state.current;
  row.classList.toggle('current',current);
  row.setAttribute('aria-busy',String(current&&state.loading));
  row.querySelector('img').src=track.cover || placeholderArt;
  const artist=row.querySelector('.track-artist');
  if(artist.hasAttribute('data-artist-text')){
    const name=artistLabel(track) || artist.dataset.artistText;
    if(artist.textContent!==name)artist.textContent=name;
  }else updateArtistLinks(artist,track);
  const duration=row.querySelector('.track-duration');
  if(duration)duration.textContent=track.duration>0?formatTime(track.duration):'—:—';
  const number=row.querySelector('.track-number');
  if(number){
    if(!number.dataset.number)number.dataset.number=number.textContent||'01';
    number.innerHTML=current&&state.playing?'<span class="equalizer"><i></i><i></i><i></i></span>':number.dataset.number;
  }
}
let mediaCoverSource=null;
function cropMediaThumbnail(session,metadata,src) {
  const image=new Image();
  image.crossOrigin='anonymous';
  image.onload=()=>{
    if(session.metadata!==metadata)return;
    const {naturalWidth:width,naturalHeight:height}=image;
    if(width<=height || !height)return;
    // Match Fullscreen's square object-fit: cover. Music thumbnails often
    // contain a square sleeve between two solid bars in a 16:9 video frame.
    const size=Math.min(height,768);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const context=canvas.getContext('2d');
    if(!context)return;
    context.drawImage(image,(width-height)/2,0,height,height,0,0,size,size);
    metadata.artwork=[{src:canvas.toDataURL('image/jpeg',.92),sizes:`${size}x${size}`,type:'image/jpeg'}];
  };
  // On CORS or network failure the initial artwork stays in the session.
  image.src=src;
}
function syncMediaMetadata(track) {
  const session=navigator.mediaSession;
  if(!session || !window.MediaMetadata)return;
  if(!track){
    mediaCoverSource=null;
    session.metadata=null;
    return;
  }
  const title=track.title, artist=artistLabel(track);
  const album=track.album==='YouTube'?'':track.album || '';
  const src=new URL(safeImage(track.cover) || placeholderArt,document.baseURI).href;
  // Resolving a stream or falling back from a broken cover can change the same track.
  const current=session.metadata;
  if(current && current.title===title && current.artist===artist && current.album===album && mediaCoverSource===src)return;
  mediaCoverSource=src;
  const thumbnail=src.startsWith('https://i.ytimg.com/');
  const initial=thumbnail && track.catalogCover || src;
  const metadata=new MediaMetadata({title,artist,album,artwork:[{src:initial}]});
  session.metadata=metadata;
  if(thumbnail)cropMediaThumbnail(session,metadata,src);
}
function syncMediaPosition(position) {
  const session=navigator.mediaSession;
  if(!session?.setPositionState)return;
  const duration=tracks[state.current]?.duration;
  // The system advances the clock between playback changes and committed seeks.
  if(!Number.isFinite(duration) || duration<=0 || !Number.isFinite(position)){
    session.setPositionState();
    return;
  }
  session.setPositionState({duration,position:Math.max(0,Math.min(position,duration)),playbackRate:1});
}
function syncMediaSession() {
  if(!navigator.mediaSession)return;
  const t=tracks[state.current];
  syncMediaMetadata(t);
  navigator.mediaSession.playbackState=!t?'none':state.playing?'playing':'paused';
  syncMediaPosition(state.playing?engine.getCurrentTime():state.position);
}
function updatePlayback() {
  miniWave?.wake();coverWave?.wake();syncFullscreen();syncAlbumPlayback();syncArtistPlayback();
  const t=tracks[state.current];
  syncMediaSession();
  document.querySelectorAll('.player [data-action=fullscreen], .player [data-action=like-current], .player [data-action=toggle-play], .player [data-action=player-track-options]').forEach(el=>el.disabled=!t);
  document.querySelector('#player-art').src=t?.cover || placeholderArt;
  document.querySelector('#player-title').textContent=t?.title || 'No track selected';
  updateArtistLinks(document.querySelector('#player-artist'),t);
  document.querySelector('#duration').textContent=t?.duration>0?formatTime(t.duration):'—:—';
  document.querySelectorAll('[data-action="toggle-play"]').forEach(el=>{
    if(el.classList.contains('main-play'))el.dataset.playing=String(state.playing);
    else el.innerHTML=icon(state.playing?'pause':'play');
    el.setAttribute('aria-busy',String(state.loading));
    el.setAttribute('aria-label',state.loading?'Cancel loading':state.playing?'Pause':'Play');
  });
  document.querySelectorAll('[data-action="shuffle"]').forEach(el=>{
    el.classList.toggle('active',state.shuffle);
    el.setAttribute('aria-pressed',String(state.shuffle));
  });
  document.querySelectorAll('[data-action="repeat"]').forEach(el=>{
    el.classList.toggle('active',state.repeat);
    el.setAttribute('aria-pressed',String(state.repeat));
  });
  document.querySelectorAll('[data-action="like-current"]').forEach(el=>{
    el.classList.toggle('liked',state.likes.has(state.current));
    el.setAttribute('aria-pressed',String(state.likes.has(state.current)));
    el.setAttribute('aria-label',state.likes.has(state.current)?'Remove current track from Liked Songs':'Add current track to Liked Songs');
  });
  document.body.classList.toggle('is-playing',state.playing);
  document.querySelectorAll('.track-row').forEach(updateTrackRow);
  refreshFavoriteButtons();
  updatePosition();
}
function updatePosition() {
  const duration=tracks[state.current]?.duration || 0;
  const preview=scrub?.track===state.current ? scrub.position : null;
  const position=Math.min(preview ?? state.position,duration);
  const elapsed=formatTime(position);
  const remaining=duration>0?`−${formatTime(duration-position)}`:'—:—';
  const fill=`${duration>0?position/duration*100:0}%`;
  const ariaText=`${elapsed} of ${formatTime(duration)}`;
  for(const id of ['progress','full-progress']){
    const el=document.getElementById(id);
    if(!el)continue;
    if(Number(el.max)!==duration)el.max=duration || 1;
    el.disabled=duration<=0;
    el.value=position;
    el.style.setProperty('--fill',fill);
    if(id==='progress')el.closest('.timeline')?.style.setProperty('--played',el.valueAsNumber/Number(el.max));
    if(el.getAttribute('aria-valuetext')!==ariaText)el.setAttribute('aria-valuetext',ariaText);
  }
  const miniElapsed=document.querySelector('#elapsed');
  if(miniElapsed.textContent!==elapsed)miniElapsed.textContent=elapsed;
  const fullElapsed=document.querySelector('#full-elapsed');
  if(fullElapsed&&fullElapsed.textContent!==elapsed)fullElapsed.textContent=elapsed;
  const fullRemaining=document.querySelector('#full-remaining');
  if(fullRemaining&&fullRemaining.textContent!==remaining)fullRemaining.textContent=remaining;
}
function selectListeningProfile(user) {
  const id=user?.id ?? null;
  if(id===listeningAccount)return;
  listeningAccount=id;
  listeningProfile=user ? {} : {history:readSaved(guestHistoryKey, {}, true)};
  listeningReady=!user;
  listeningRequests=Promise.resolve();
  discoveryRotation=null;
  homeRadioRequest?.controller.abort();
  homeRadioRequest=null;
  homeRadio=null;
  activeListen=null;
  if(state.playing)resumeListening();
}
function updateListening(data) {
  Object.assign(listeningProfile,data);
  refreshLibrary();
  renderHomeRepeat();
  loadHomeRadio();
}
function queueListening(epoch, request) {
  const pending=listeningRequests.then(async()=>{
    if(epoch!==state.authEpoch)return;
    const data=await request();
    if(epoch===state.authEpoch && data)updateListening(data);
  });
  listeningRequests=pending.catch(()=>{});
  return pending;
}
function readListening(epoch, user) {
  return queueListening(epoch,async()=>{
    const key=legacyListeningKey(user);
    const legacy=legacyListening(readSaved(key, {}));
    if(!legacy.length)return favorites.request('/listening');
    try {
      for(let start=0;start<legacy.length;start+=importBatchSize){
        if(epoch!==state.authEpoch)return;
        await favorites.request('/listening/import?include_history=false',{
          method:'POST',body:{items:legacy.slice(start,start+importBatchSize)}
        });
      }
      if(epoch!==state.authEpoch)return;
      forgetSaved(key);
      return favorites.request('/listening');
    } catch(error) {
      if(epoch===state.authEpoch){
        const data=await favorites.request('/listening');
        if(epoch===state.authEpoch)updateListening(data);
      }
      throw error;
    }
  });
}
function saveListen(track) {
  const entry=accountTrack(track);
  if(!entry)return;
  if(!state.user){
    const history=recordListening(listeningProfile.history || {},entry);
    writeSaved(guestHistoryKey,history,true);
    updateListening({history});
    return;
  }
  const epoch=state.authEpoch, body={id:crypto.randomUUID(),track:entry};
  queueListening(epoch,()=>favorites.request('/listening',{method:'POST',body})).catch(error=>{
    if(epoch===state.authEpoch){
      state.authError=error.message;
      renderAccount();
    }
  });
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
  saveListen(track);
}
function confirmRadioTrack(id) {
  if(!station?.played.has(id))return;
  station.confirmed.delete(id);
  station.confirmed.add(id);
}
async function loadHomeRadio() {
  if(state.view!=='home' || !listeningReady)return;
  const history=listeningProfile.history;
  const guest=!state.user;
  if(guest && !homeRadio && !homeRadioRequest){
    const saved=readSaved(guestHomeRadioKey,null,true);
    restoreHomeRadio(saved,saved?.savedAt);
  }
  if(homeRadio && homeRadio.history!==history){
    homeRadio.history=history;
    renderHomeRecommendations();
  }
  const ranked=rankListening(history || {});
  const candidates=[...ranked.map(entry=>entry.track),...[...state.likes].map(id=>tracks[id])];
  if(!candidates.length){
    if(homeRadioRequest){
      homeRadioRequest.controller.abort();
      homeRadioRequest=null;
      if(!homeRadio)renderHomeRecommendations();
    }
    return;
  }
  const day=Math.floor(Date.now()/86400000);
  if(discoveryRotation?.day!==day){
    const key='openmusic-discovery-rotation:guest';
    const saved=guest ? readSaved(key,0) : discoveryRotation;
    const value=saved?.value ?? saved;
    const rotation=Number.isSafeInteger(value) && value>=0 ? value : 0;
    const advance=Number.isInteger(saved?.day) && saved.day<day ? 1 : 0;
    discoveryRotation={day,value:guest || saved ? (rotation+advance)%Number.MAX_SAFE_INTEGER : day};
    if(guest)writeSaved(key,discoveryRotation);
  }
  const seeds=discoverySeeds(candidates,discoveryRotation.value);
  const key=seeds.map(track=>track.video_id).join(',');
  if(homeRadioRequest?.key===key)return;
  homeRadioRequest?.controller.abort();
  homeRadioRequest=null;
  if(homeRadio?.key===key && homeRadio.expiresAt>Date.now())return;
  const request={key,controller:new AbortController()};
  homeRadioRequest=request;
  if(!homeRadio)renderHomeRecommendations();
  const signal=request.controller.signal, batches=[];
  for(const seed of seeds){
    batches.push(await recommendTracks(seed.video_id,signal,{expanded:true}));
    if(signal.aborted)return;
  }
  const items=[...new Map(interleave(batches).map(item=>[item.video_id,item])).values()];
  const {artistCandidates,artists,albums,ok}=await loadHomeDiscovery(items,seeds,signal);
  if(signal.aborted || homeRadioRequest!==request)return;
  homeRadioRequest=null;
  const complete=items.length>0 && ok;
  if(!complete && (homeRadio?.complete || homeRadio?.trackIds.length))return;

  const snapshot={key,seeds:seeds.map(accountTrack),items,artistCandidates,artists,albums};
  const savedAt=Date.now();
  homeRadio=buildHomeRadio(snapshot,savedAt+(complete ? homeRadioTTL : homeRadioRetryDelay),complete);
  if(complete){
    if(guest)writeSaved(guestHomeRadioKey,{...snapshot,savedAt},true);
    else void favorites.request('/listening/home',{method:'PUT',body:snapshot}).catch(()=>{});
  }
  renderHomeRecommendations();
}
function restoreHomeRadio(snapshot, savedAt) {
  if(homeRadio || !validHomeRadioCache(snapshot))return;
  const expiresAt=Number.isFinite(savedAt) ? Math.min(savedAt,Date.now())+homeRadioTTL : 0;
  homeRadio=buildHomeRadio(snapshot,expiresAt,true);
  renderHomeRecommendations();
}
async function readAccountHomeRadio(epoch) {
  const saved=await favorites.request('/listening/home').catch(()=>null);
  if(epoch===state.authEpoch && saved)restoreHomeRadio(saved.snapshot,Date.now()-saved.age_ms);
}
function validHomeRadioCache(saved) {
  const validArtist=item=>typeof item?.name==='string' && (item.browse_id==null || typeof item.browse_id==='string');
  const validCredits=credits=>credits==null || (Array.isArray(credits) && credits.every(validArtist));
  const validTrack=item=>typeof item?.video_id==='string' && /^[A-Za-z0-9_-]{11}$/.test(item.video_id)
    && typeof item.title==='string' && (item.album==null || typeof item.album.title==='string')
    && (item.duration_seconds==null || Number.isFinite(item.duration_seconds))
    && (item.artist==null || typeof item.artist==='string') && validCredits(item.artist_credits)
    && (item.artists==null || (Array.isArray(item.artists) && item.artists.every(name=>typeof name==='string')));
  return typeof saved?.key==='string'
    && Array.isArray(saved.seeds) && saved.seeds.every(validTrack)
    && Array.isArray(saved.items) && saved.items.length>0 && saved.items.every(validTrack)
    && Array.isArray(saved.artistCandidates) && saved.artistCandidates.every(validArtist)
    && Array.isArray(saved.artists) && saved.artists.every(validArtist)
    && Array.isArray(saved.albums) && saved.albums.every(album=>typeof album?.id==='string'
      && typeof album.title==='string' && validCredits(album.artist_credits)
      && Array.isArray(album.tracks) && album.tracks.every(validTrack));
}
function buildHomeRadio({key,seeds,items,artistCandidates,artists,albums},expiresAt,complete) {
  const register=state.user ? registerAccountTrack : registerTrack;
  const seedIds=new Set(seeds.map(track=>track.video_id));
  const trackIds=items.map(register).filter(id=>!seedIds.has(tracks[id].video_id));
  const radio={key,seeds,history:listeningProfile.history,trackIds,expiresAt,complete,artists:new Map(),albums:new Map()};
  const byId=new Map(artists.map(artist=>[artist.browse_id,artist]));
  const byName=new Map(artists.map(artist=>[artistKey(artist.name),artist]));
  for(const credit of artistCandidates){
    const nameKey=artistKey(credit.name);
    const profile=credit.browse_id?byId.get(credit.browse_id):byName.get(nameKey);
    const artist=profile || credit;
    radio.artists.set(artist.browse_id || nameKey,{...artist,header_image:safeImage(artist.header_image)});
  }
  for(const {id,title,cover_link,artist_credits,tracks:albumTracks} of albums){
    radio.albums.set(id,{id,title,cover:safeImage(cover_link) || placeholderArt,artist_credits,tracks:albumTracks.map(register)});
  }
  return radio;
}
async function loadHomeDiscovery(items, seeds, signal) {
  const excluded=heardArtists(rankListening(listeningProfile.history || {}),seeds);
  const credits=artistCredits({artist_credits:items.flatMap(artistCredits)}).filter(credit=>!excluded.has(artistKey(credit.name)));
  const knownNames=new Set(credits.filter(credit=>credit.browse_id).map(credit=>artistKey(credit.name)));
  const artistCandidates=credits.filter(credit=>credit.browse_id || !knownNames.has(artistKey(credit.name))).slice(0,12);
  const albumIds=[...new Set(items.flatMap(item=>item.album?.id?[item.album.id]:[]))].slice(0,12);
  const discovery=artistCandidates.length||albumIds.length
    ? await discoverMusic(artistCandidates,albumIds,signal) : {artists:[],albums:[],ok:true};
  return {artistCandidates,...discovery};
}
function discardUpcomingRadio() {
  const before=state.queue.slice(0,state.queuePosition+1);
  const upcoming=state.queue.slice(state.queuePosition+1).filter(id=>!state.radioQueue.has(id));
  state.queue=[...before,...upcoming];
  if(state.overlay?.type==='queue')renderQueue();
}
function startStation(seed) {
  station?.request?.abort();
  if(!preferences.autoplay){station=null;return;}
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
      const repeated=history.filter(entry=>entry.listens>=2).map(entry=>state.user?registerAccountTrack(entry.track):registerTrack(entry.track));
      const recent=history.filter(entry=>entry.listens===1).map(entry=>state.user?registerAccountTrack(entry.track):registerTrack(entry.track));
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
  if(scrub?.track===state.current){
    scrub.ended=true;
    return;
  }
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
function playWithRadio(id, list=[id], albumId=null, artistId=null) {
  if(!tracks[id])return;
  const manual=[...state.manualQueue].filter(track=>track!==id);
  const position=list.indexOf(id);
  const before=list.slice(0,position).filter(track=>!manual.includes(track));
  const after=list.slice(position+1).filter(track=>!manual.includes(track));
  state.playbackAlbum=albumId;
  state.playbackArtist=artistId;
  playTrack(id,[...before,id,...manual,...after],before.length);
  state.manualQueue=new Set(manual);
  startStation(id);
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
    savePlayback();
  } else {
    const request=++state.sessionPlay;
    if(!station && preferences.autoplay)startStation(state.current);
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
  savePlayback();
  syncMediaPosition(state.position);
  if(activeListen){
    activeListen.position=engine.getCurrentTime();
    activeListen.sampledAt=performance.now();
  }
  fullscreenLayout?.karaoke.seek(state.position);
  updatePosition();
}
function nextTrack(direction=1, automatic=false, {restartCurrent=true}={}) {
  if(state.current===null)return;
  if(direction<0 && restartCurrent && state.position>3){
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
  if(automatic){
    state.position=tracks[state.current].duration || 0;
    savePlayback();
  }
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
function showOverlay(html,{type,id,album}={}) {closeAccountMenu();closeQuickSearch();state.overlay?.albumController?.abort();coverWave?.destroy();coverWave=null;fullscreenLayout?.destroy();fullscreenLayout=null;if(!state.overlay)state.returnFocus=document.activeElement;state.overlay={type,id,album};overlayRoot.innerHTML=html;document.body.classList.toggle('has-fullscreen',type==='fullscreen');document.body.style.overflow='hidden';hydrateIcons(overlayRoot);setTimeout(()=>overlayRoot.querySelector('input, .modal-close, button')?.focus(),50);}
function closeOverlay(restoreFocus=true) {coverWave?.destroy();coverWave=null;fullscreenLayout?.destroy();fullscreenLayout=null;if(!state.overlay)return;if(restoreFocus&&state.overlay.sharedHash===location.hash)setArtistLocation(null);state.overlay.albumController?.abort();overlayRoot.innerHTML='';state.overlay=null;document.body.classList.remove('has-fullscreen');document.body.style.overflow='';document.querySelector('.queue-button').setAttribute('aria-expanded','false');if(restoreFocus)state.returnFocus?.focus?.();}
const closeButton = `<button class="icon-button modal-close" data-action="close-overlay" aria-label="Close">${icon('close')}</button>`;
function openForYou() {
  const ids=recommendedTrackIds();
  if(ids.length<=homeTrackPreviewLimit)return;
  showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal for-you-dialog" role="dialog" aria-modal="true" aria-labelledby="for-you-title">
    ${closeButton}<div class="modal-body"><h2 id="for-you-title">For you</h2>
    ${ids.map((id,i)=>trackRow(id,i,{linkArtists:false})).join('')}</div>
  </section></div>`,{type:'for-you'});
  refreshFavoriteButtons();
}
function albumTracksMarkup(album) {
  return `<div class="modal-actions">${albumPlayButton(album)}
    <button class="icon-button" data-action="queue-album" data-id="${esc(album.id)}" aria-label="Add album tracks to queue">${icon('plus')}</button>
    <button class="secondary-button" data-action="download-album">${icon('download')}Download ZIP</button></div>${downloadStatus}
    ${album.tracks.map((id,i)=>trackRow(id,i)).join('')}`;
}
function openRadioAlbum(album) {
  if(!album)return;
  showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal" role="dialog" aria-modal="true" aria-labelledby="album-dialog-title">
    ${closeButton}<div class="modal-hero"><div class="modal-cover"><img src="${esc(album.cover)}" alt="" /></div>
    <div><span class="modal-eyebrow">ALBUM</span><h2 id="album-dialog-title">${esc(album.title)}</h2><div class="artist-byline">${artistLinks(album)}</div></div></div>
    <div class="modal-body"><div class="modal-actions album-favorite">
      <button class="secondary-button" data-action="like-album" data-id="${esc(album.id)}" aria-pressed="false">${icon('heart')}<span>Like album</span></button>
    </div><div id="album-tracks">${album.tracks.length?albumTracksMarkup(album):''}</div></div></section></div>`,{type:'album',album});
  refreshFavoriteButtons();
  if(!album.tracks.length)loadSavedAlbum();
}
async function loadSavedAlbum() {
  const overlay=state.overlay, album=overlay?.album;
  if(!album || overlay.albumController)return;
  const region=document.querySelector('#album-tracks');
  const controller=new AbortController();
  overlay.albumController=controller;
  region.innerHTML='<p class="album-track-status" role="status">Loading album tracks…</p>';
  const {albums}=await discoverMusic([], [album.id], controller.signal);
  if(controller.signal.aborted || state.overlay!==overlay)return;
  overlay.albumController=null;
  const resolved=albums.find(item=>item.id===album.id);
  if(resolved?.tracks.length){
    album.tracks=resolved.tracks.map(registerTrack);
    region.innerHTML=albumTracksMarkup(album);
    updatePlayback();
    refreshLibrary();
  }else{
    region.innerHTML='<p class="album-track-status" role="status">Could not load album tracks.</p><button class="secondary-button" data-action="retry-album">Retry</button>';
  }
}
function renderQueue() {const current=tracks[state.current],upNext=state.queue.slice(state.queuePosition+1);showOverlay(`<div class="overlay-backdrop queue-backdrop" data-backdrop><section class="queue-panel" role="dialog" aria-modal="true" aria-labelledby="queue-heading">${closeButton}<h2 id="queue-heading">Queue</h2>${current?`<h3>Now playing</h3>${trackRow(current.id,0,{queuePosition:state.queuePosition})}`:''}<h3>Up next · ${upNext.length} tracks</h3><p class="queue-description">Your next tracks.</p>${upNext.length?upNext.map((id,i)=>trackRow(id,i,{queue:true,queuePosition:state.queuePosition+1+i})).join(''):'<p class="queue-empty">Your queue is empty.</p>'}</section></div>`,{type:'queue'});document.querySelector('.queue-button').setAttribute('aria-expanded','true');}
function syncFullscreen() {
  const root=document.querySelector('.listening-room');if(!root)return;
  const t=tracks[state.current],art=t.cover || placeholderArt;
  root.setAttribute('aria-label',`Now playing ${t.title}`);
  for(const img of root.querySelectorAll('[data-full-art]'))if(img.getAttribute('src')!==art)img.src=art;
  root.querySelector('#full-title').textContent=t.title;
  const artistByline=root.querySelector('#full-artist');
  updateArtistLinks(artistByline,t);
  root.querySelector('#full-title').title=t.title;
  artistByline.title=artistByline.textContent;
  const menuButton=root.querySelector('.fullscreen-menu');
  if(menuButton.dataset.id!==String(state.current)){
    const dropdown=root.querySelector('#fullscreen-track-options');
    closeFullscreenTrackOptions(dropdown.contains(document.activeElement));
    menuButton.dataset.id=String(state.current);
  }
  fullscreenLayout?.karaoke.sync(t.video_id, state.playing);
}
function renderFullscreen() {
  if(state.current===null)return;
  if(state.overlay?.type==='fullscreen'){closeOverlay();return;}
  showOverlay(`<section class="fullscreen-player listening-room" role="dialog" aria-labelledby="full-title">
    <img class="fullscreen-bg" data-full-art alt="" />
    <header class="fullscreen-header">
      <button class="icon-button fullscreen-back" data-action="close-overlay" aria-label="Back" title="Back">${icon('down')}</button>
      <button class="karaoke-toggle" type="button" role="switch" aria-label="Karaoke" aria-checked="false" aria-controls="karaoke-panel">
        <span class="karaoke-cover-label" aria-hidden="true">Cover</span>
        <span class="karaoke-switch-track" aria-hidden="true"></span>
        <span class="karaoke-text-label" aria-hidden="true">Text</span>
      </button>
      <div class="fullscreen-menu-group">
        <button type="button" class="icon-button fullscreen-menu" data-action="fullscreen-track-options" aria-label="Current track options" aria-expanded="false" aria-controls="fullscreen-track-options">${icon('dots')}</button>
        <div class="fullscreen-track-options" id="fullscreen-track-options" hidden></div>
        ${downloadStatus}
      </div>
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
      <div class="listening-controls"></div>
    </div>
  </section>`,{type:'fullscreen'});
  fullscreenLayout = createFullscreenLayout(
    document.querySelector('.listening-room'), document.querySelector('.player'),
    () => (scrub?.track===state.current ? scrub.position : null) ?? (state.playing ? engine.getCurrentTime() : state.position),
    preferences.visualEffects,
  );
  updatePlayback();
  coverWave=createArtworkWave(document.querySelector('.cover-wave'),()=>({playing:state.playing,analyser:engine.getAnalyser(),track:state.current,volume:state.volume}));
}
function smallModal(title,body,type='info') {showOverlay(`<div class="overlay-backdrop" data-backdrop><section class="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="small-title">${closeButton}<h2 id="small-title">${title}</h2>${body}</section></div>`,{type});}
function newPlaylist() {if(!state.user){startTelegramLogin();return;}smallModal('New playlist','<p>Name your playlist. The current track will be added.</p><form id="playlist-form"><input id="playlist-name" name="name" placeholder="Playlist name" required maxlength="50" autocomplete="off" aria-label="Playlist name" /><button type="submit" class="pill-button primary">Create playlist '+icon('plus')+'</button><p class="playlist-error" role="alert"></p></form>','new-playlist');setTimeout(()=>document.querySelector('#playlist-name')?.focus(),60);}
async function customPlaylist(id) {
  const p=state.playlists.find(item=>item.id===id);
  if(!p)return;
  showOverlay(`<div class="overlay-backdrop" data-backdrop>
    <section class="modal" role="dialog" aria-modal="true" aria-labelledby="custom-title">
      ${closeButton}
      <div class="modal-hero">
        <div class="large-heart collection-cover" style="height:130px;width:130px;border-radius:18px;background:var(--accent)">${icon('music')}</div>
        <div><p class="modal-eyebrow">MADE BY YOU</p><h2 id="custom-title">${esc(p.name)}</h2><p>${p.track_count} ${trackWord(p.track_count)}</p></div>
      </div>
      <div class="modal-body">
        <div class="modal-actions playlist-actions">
          <button class="pill-button" data-action="play-custom" data-id="${id}" ${p.tracks_has_more?'disabled':''}>${icon('play')}Play</button>
          <button class="secondary-button" data-action="add-current-custom" data-id="${id}">${icon('plus')}Current track</button>
          <button class="secondary-button playlist-delete" data-action="delete-playlist" data-id="${id}">Delete playlist</button>
        </div>
        <p class="playlist-error" role="alert"></p>
        <div class="playlist-tracks">${p.tracks.map((trackId,i)=>trackRow(trackId,i)).join('')}</div>
        <p class="playlist-track-status" role="status"></p>
      </div>
    </section>
  </div>`,{type:'custom',id});
  if(!p.tracks_has_more)return;
  const epoch=state.authEpoch, overlay=state.overlay;
  const play=overlayRoot.querySelector('[data-action="play-custom"]');
  const status=overlayRoot.querySelector('.playlist-track-status');
  status.textContent='Loading all playlist tracks…';
  try {
    const next=await favorites.listPages(`/playlists/${id}/tracks`,{},20,p.tracks.length);
    if(epoch!==state.authEpoch || overlay!==state.overlay || !state.playlists.includes(p))return;
    p.tracks.push(...next.map(registerAccountTrack));
    p.tracks_has_more=false;
    overlayRoot.querySelector('.playlist-tracks').innerHTML=p.tracks.map((trackId,i)=>trackRow(trackId,i)).join('');
    play.disabled=false;
    status.textContent='';
  }catch(error){
    if(epoch===state.authEpoch && overlay===state.overlay)status.textContent=error.message;
  }
}
function trackMenuButtons(id) {
  return `<button class="secondary-button" data-action="queue-track" data-id="${id}">${icon('queue')}Play next</button>
    <button class="secondary-button" data-action="like" data-id="${id}">${icon('heart')}<span class="track-menu-like-label">${state.likes.has(id)?'Remove from Liked Songs':'Add to Liked Songs'}</span></button>
    <button class="secondary-button" data-action="download-track" data-id="${id}">${icon('download')}Download MP3</button>
    <button class="secondary-button" data-action="share-track" data-id="${id}" aria-haspopup="dialog">${icon('share')}Share</button>
    ${state.playlists.map(p=>`<button class="secondary-button" data-action="add-track-custom" data-id="${p.id}" data-track="${id}">${icon('plus')}${esc(p.name)}</button>`).join('')}`;
}
function closeRowTrackOptions(restoreFocus=false) {
  if(!rowTrackOptions.isConnected)return false;
  const button=rowTrackOptions.previousElementSibling;
  rowTrackOptions.hidePopover();
  rowTrackOptions.remove();
  button.setAttribute('aria-expanded','false');
  button.removeAttribute('aria-controls');
  if(restoreFocus)button.focus({preventScroll:true});
  return true;
}
function toggleRowTrackOptions(button) {
  const wasOpen=button.getAttribute('aria-expanded')==='true';
  closeRowTrackOptions();
  if(wasOpen)return;
  rowTrackOptions.style.removeProperty('--available-height');
  rowTrackOptions.innerHTML=trackMenuButtons(Number(button.dataset.id))+downloadStatus;
  button.after(rowTrackOptions);
  button.setAttribute('aria-expanded','true');
  button.setAttribute('aria-controls',rowTrackOptions.id);
  refreshFavoriteButtons();
  rowTrackOptions.showPopover();

  const anchor=button.getBoundingClientRect();
  const gap=6, inset=8;
  const height=document.documentElement.clientHeight;
  const spaceAbove=anchor.top-gap-inset;
  const spaceBelow=height-anchor.bottom-gap-inset;
  const openAbove=rowTrackOptions.offsetHeight>spaceBelow && spaceAbove>spaceBelow;
  rowTrackOptions.style.setProperty('--available-height',`${Math.max(0,openAbove?spaceAbove:spaceBelow)}px`);
  rowTrackOptions.style.left=`${Math.max(inset,anchor.right-rowTrackOptions.offsetWidth)}px`;
  rowTrackOptions.style.top=openAbove?'auto':`${anchor.bottom+gap}px`;
  rowTrackOptions.style.bottom=openAbove?`${height-anchor.top+gap}px`:'auto';
  rowTrackOptions.scrollTop=0;
}
window.addEventListener('resize',()=>closeRowTrackOptions());
document.addEventListener('focusin',event=>{
  if(rowTrackOptions.isConnected && event.target!==rowTrackOptions.previousElementSibling && !rowTrackOptions.contains(event.target))closeRowTrackOptions();
});
document.addEventListener('scroll',event=>{
  if(rowTrackOptions.isConnected && event.target!==rowTrackOptions && event.target.contains(rowTrackOptions))closeRowTrackOptions();
},{capture:true,passive:true});
function closeFullscreenTrackOptions(restoreFocus=false) {
  const dropdown=document.querySelector('#fullscreen-track-options');
  if(!dropdown || dropdown.hidden)return false;
  const button=dropdown.previousElementSibling;
  dropdown.hidden=true;
  button.setAttribute('aria-expanded','false');
  if(restoreFocus)button.focus();
  return true;
}
function toggleFullscreenTrackOptions(button) {
  if(closeFullscreenTrackOptions())return;
  const dropdown=document.getElementById(button.getAttribute('aria-controls'));
  dropdown.innerHTML=`<button type="button" class="secondary-button" data-action="queue" aria-haspopup="dialog">${icon('queue')}Queue</button>
    ${trackMenuButtons(Number(button.dataset.id))}`;
  refreshFavoriteButtons();
  dropdown.hidden=false;
  dropdown.scrollTop=0;
  button.setAttribute('aria-expanded','true');
}
function setPlayerTrackOptions(open, restoreFocus=false) {
  playerTrackOptions.hidden=!open;
  playerTrackOptionsButton.setAttribute('aria-expanded',String(open));
  if(restoreFocus)playerTrackOptionsButton.focus();
}
function showShareDialog(id) {
  const track=tracks[id];
  if(!track || shareDialog.open)return;
  const title=track.title;
  const artist=artistLabel(track);
  const text=artist?`${title} — ${artist}`:title;
  const url=new URL('/',location.href);
  url.hash=new URLSearchParams({track:track.video_id,title:title.slice(0,300),artist:artist.slice(0,300)});
  shareDialog.querySelector('#share-track').textContent=text;
  shareUrlInput.value=url.href;
  shareStatus.textContent='';
  shareDialog.querySelector('#share-telegram').href=`https://t.me/share/url?${new URLSearchParams({url:url.href,text})}`;
  shareDialog.querySelector('#share-whatsapp').href=`https://wa.me/?${new URLSearchParams({text:`${text}\n${url.href}`})}`;
  shareDialog.querySelector('#share-email').href=`mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(url.href)}`;
  shareDialog.querySelector('#share-native').hidden=typeof navigator.share!=='function';
  shareDialog.showModal();
}
async function copyShareLink() {
  const url=shareUrlInput.value;
  try {
    await navigator.clipboard.writeText(url);
    if(shareDialog.open && shareUrlInput.value===url)shareStatus.textContent='Link copied';
  } catch {
    if(!shareDialog.open || shareUrlInput.value!==url)return;
    shareUrlInput.select();
    shareStatus.textContent=document.execCommand('copy')?'Link copied':'Link selected. Copy it using your browser.';
  }
}
shareDialog.querySelector('#share-copy').addEventListener('click',copyShareLink);
shareDialog.querySelector('.modal-close').addEventListener('click',()=>shareDialog.close());
shareDialog.addEventListener('click',event=>{if(event.target===shareDialog)shareDialog.close();});
shareDialog.querySelector('#share-native').addEventListener('click',async()=>{
  const url=shareUrlInput.value;
  try {
    await navigator.share({title:shareDialog.querySelector('#share-track').textContent,url});
  } catch(error) {
    if(error.name!=='AbortError' && shareDialog.open && shareUrlInput.value===url)shareStatus.textContent='Sharing was unavailable. Choose a destination or copy the link.';
  }
});
const mobilePlayerLayout=window.matchMedia('(max-width: 720px)');
mobilePlayerLayout.addEventListener('change',()=>{
  setPlayerTrackOptions(false);
  closeFullscreenTrackOptions();
});
const downloadTitle=value=>Array.from(value.trim()).slice(0,300).join('') || 'OpenMusic';
function trackDownloadData(id) {
  const {video_id,title}=tracks[id];
  return {video_id,title:downloadTitle(title)};
}
async function downloadFile(button, body, archive=false) {
  const status=button.closest('.row-track-options,.player,.fullscreen-menu-group,.small-modal,#album-tracks,.library-page')
    .querySelector('.download-status');
  if(downloadPending)return;
  if(archive && body.tracks.length>24){status.textContent='ZIP downloads support up to 24 tracks. Download individual tracks for this album.';return;}
  downloadPending=true;
  const extension=archive?'zip':'mp3';
  button.setAttribute('aria-busy','true');
  status.textContent=`Preparing ${extension.toUpperCase()}…`;
  try {
    const response=await fetch(`${API_BASE}/api/v1/download/${archive?'archive':'track'}`,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    if(!response.ok){
      const payload=await response.json().catch(()=>null);
      throw new Error(payload?.error?.message || 'Could not prepare the download. Try again.');
    }
    const filename=response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const link=document.createElement('a');
    link.download=filename?decodeURIComponent(filename):`${body.title}.${extension}`;
    const url=URL.createObjectURL(await response.blob());
    link.href=url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30_000);
    status.textContent='';
  } catch(error) {
    status.textContent=error instanceof TypeError ? 'Download failed. Check your connection and try again.' : error.message;
  } finally {
    downloadPending=false;
    button.removeAttribute('aria-busy');
  }
}
function playlistError(message) {
  const target=overlayRoot.querySelector('.playlist-error');
  if(target)target.textContent=message;
  else {
    state.authError=message;
    renderAccount();
  }
}
async function changePlaylist(request) {
  if(!state.user || playlistBusy || library.loadingAccount)return;
  const epoch=state.authEpoch;
  playlistBusy=true;
  const alert=overlayRoot.querySelector('.playlist-error');
  if(alert)alert.textContent='';
  try { await request(epoch); }
  catch(error) { if(epoch===state.authEpoch)playlistError(error.message); }
  finally { if(epoch===state.authEpoch)playlistBusy=false; }
}
async function readPlaylists(epoch) {
  const items=await favorites.listPages('/playlists',{},10);
  if(epoch!==state.authEpoch)return;
  state.playlists=items.filter(p=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(p.id))
    .map(p=>({...p,track_count:p.track_count ?? p.tracks.length, tracks:p.tracks.map(registerAccountTrack)}));
  updateSidebar();
  refreshLibrary();
}
function addToCustom(playlistId,id) {
  const p=state.playlists.find(item=>item.id===playlistId), track=accountTrack(tracks[id]);
  if(!p || !track || p.tracks.includes(id))return;
  changePlaylist(async epoch=>{
    await favorites.request(`/playlists/${playlistId}/tracks`,{method:'PUT',body:track});
    await readPlaylists(epoch);
    if(epoch!==state.authEpoch)return;
    confirmRadioTrack(id);
    if(state.overlay?.type==='custom' && state.overlay.id===playlistId)customPlaylist(playlistId);
  });
}
function createPlaylist(form) {
  const name=form.elements.name.value.trim();
  if(!name){form.elements.name.focus();return;}
  const current=state.current, track=accountTrack(tracks[current]);
  changePlaylist(async epoch=>{
    const id=form.dataset.playlistId ||= crypto.randomUUID();
    form.querySelector('button').disabled=true;
    try {
      await favorites.request(`/playlists/${id}`,{method:'PUT',body:{name,tracks:track?[track]:[]}});
      await readPlaylists(epoch);
      if(epoch!==state.authEpoch)return;
      confirmRadioTrack(current);
      if(form.isConnected)customPlaylist(id);
    } finally { form.querySelector('button').disabled=false; }
  });
}
function deletePlaylist(button) {
  const id=button.dataset.id;
  const playlist=state.playlists.find(item=>item.id===id);
  if(!playlist || !state.user || playlistBusy || library.loadingAccount)return;
  if(!window.confirm(`Delete “${playlist.name}”?`))return;
  changePlaylist(async epoch=>{
    button.disabled=true;
    try {
      await favorites.request(`/playlists/${id}`,{method:'DELETE'});
      if(epoch!==state.authEpoch)return;
      state.playlists=state.playlists.filter(item=>item.id!==id);
      updateSidebar();
      refreshLibrary();
      if(state.overlay?.type==='custom' && state.overlay.id===id){
        closeOverlay(false);
        const filter=content.querySelector('.library-filter[aria-pressed="true"]');
        (filter || content).focus({preventScroll:true});
      }
    } finally { button.disabled=false; }
  });
}
function importPlaylists() {
  if(!canImportPlaylists())return;
  const user=state.user;
  const destination=user.username ? `${user.name} (@${user.username})` : user.name;
  if(!window.confirm(`Import the old playlists from this browser into ${destination}? These playlists have no account information. Continue only if they belong to you.`))return;
  changePlaylist(async epoch=>{
    if(!navigator.locks)throw new Error('This browser cannot safely lock the local playlists for import.');
    await navigator.locks.request(legacyPlaylistKey,async()=>{
      if(epoch!==state.authEpoch || !canImportPlaylists())return;
      const saved=legacyPlaylists(readSaved(legacyPlaylistKey,[]));
      if(!saved.length)return;
      // Keep the destination after partial failure. A different account can only clear the copy.
      localStorage.setItem(legacyPlaylistOwner,JSON.stringify(user.id));
      for(const playlist of saved){
        const id=await legacyPlaylistId(playlist);
        if(epoch!==state.authEpoch)return;
        await favorites.request(`/playlists/${id}`,{method:'PUT',body:{
          name:playlist.name,tracks:playlist.tracks.slice(0,importBatchSize)
        }});
        for(let start=importBatchSize;start<playlist.tracks.length;start+=importBatchSize){
          if(epoch!==state.authEpoch)return;
          await favorites.request(`/playlists/${id}/tracks`,{method:'POST',
            body:{tracks:playlist.tracks.slice(start,start+importBatchSize)}});
        }
      }
      if(epoch!==state.authEpoch)return;
      forgetSaved(legacyPlaylistKey);
      if(!hasLegacyPlaylists())forgetSaved(legacyPlaylistOwner);
      state.authError='';
      renderAccount();
      await readPlaylists(epoch);
    });
  });
}
async function discardPlaylists() {
  if(!hasLegacyPlaylists() || !window.confirm('Delete the old playlists from this browser? Copies already saved to an account will stay there.'))return;
  const discard=()=>{
    forgetSaved(legacyPlaylistKey);
    if(!hasLegacyPlaylists())forgetSaved(legacyPlaylistOwner);
    renderAccount();
  };
  if(navigator.locks)await navigator.locks.request(legacyPlaylistKey,discard);
  else discard();
}
function shuffleArtist() {
  const artist=currentArtist();
  if(!artist?.tracks.length)return;
  state.shuffle=!state.shuffle;
  if(!state.shuffle){updatePlayback();return;}
  const list=[...artist.tracks];
  const [id]=list.splice(Math.floor(Math.random()*list.length),1);
  playWithRadio(id,[id,...list],null,artist.key);
}
function closeAccountMenu(restoreFocus=false) {
  if(!accountMenuTrigger)return false;
  const trigger=accountMenuTrigger;
  accountMenuTrigger=null;
  accountMenu.hidden=true;
  trigger.setAttribute('aria-expanded','false');
  if(restoreFocus)trigger.focus({preventScroll:true});
  return true;
}
function toggleAccountMenu(trigger) {
  if(accountMenuTrigger===trigger){closeAccountMenu(true);return;}
  closeAccountMenu();
  closeQuickSearch();
  accountMenuTrigger=trigger;
  trigger.setAttribute('aria-expanded','true');
  accountMenu.hidden=false;
  const anchor=trigger.getBoundingClientRect();
  const menu=accountMenu.getBoundingClientRect();
  const desktop=trigger.classList.contains('user-profile');
  const left=desktop?anchor.left:anchor.right-menu.width;
  const top=desktop?anchor.top-menu.height-8:anchor.bottom+8;
  accountMenu.style.left=`${Math.max(8,Math.min(left,document.documentElement.clientWidth-menu.width-8))}px`;
  accountMenu.style.top=`${Math.max(8,Math.min(top,window.innerHeight-menu.height-8))}px`;
  accountMenu.querySelector('[role="menuitem"]').focus({preventScroll:true});
}
function handleAccountMenuKey(event) {
  if(event.key==='Escape' && closeAccountMenu(true)){
    event.preventDefault();
    return true;
  }
  if(event.key==='Tab' && accountMenuTrigger){
    closeAccountMenu(true);
    return true;
  }
  if(accountMenu.hidden || !accountMenu.contains(event.target))return false;
  if(event.key===' ' && event.target.tagName==='A'){
    event.preventDefault();
    event.target.click();
  }else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    const items=[...accountMenu.querySelectorAll('[role="menuitem"]')].filter(item=>item.getClientRects().length);
    const current=items.indexOf(event.target);
    const index=event.key==='Home'?0:event.key==='End'?items.length-1:
      (current+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
    items[index].focus();
    event.preventDefault();
  }
  return true;
}
window.addEventListener('resize',()=>closeAccountMenu(true));
window.addEventListener('scroll',()=>closeAccountMenu(true),{capture:true,passive:true});

const actions={
  'open-artist':el=>{
    const {name,browseId}=el.tagName==='A' ? artistLinkTarget(el.hash) :
      {name:el.dataset.artist,browseId:artistBrowseId(el.dataset.browseId)};
    openArtist(name,browseId);
  },
  'artist-back':backFromArtist,
  'artist-header-retry':()=>loadArtistHeader(),
  'artist-retry':()=>{artistPages.delete(currentArtist().key);loadArtistTracks();},
  'artist-more':()=>loadArtistTracks(true),
  'artist-section':el=>{artistSection=el.dataset.section;document.querySelectorAll('[data-action=artist-section]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.section===artistSection)));const region=document.querySelector('.artist-catalog');region.setAttribute('aria-label',artistSection==='tracks'?'Popular tracks':'Albums');region.innerHTML=artistCatalogMarkup(currentArtist());},
  'play-artist':()=>{const a=currentArtist();if(a?.tracks.length){if(artistIsCurrent(a))togglePlay();else playWithRadio(a.tracks[0],a.tracks,null,a.key);}},
  'shuffle-artist':shuffleArtist,
  'queue-artist':()=>{const a=currentArtist();if(a){enqueue(a.tracks);const button=document.querySelector('[data-action="queue-artist"]');if(button){button.innerHTML=icon('check');button.setAttribute('aria-label','Artist tracks added to queue');button.disabled=true;}}},
  fullscreen:renderFullscreen,
  navigate: el=>navigate(el.dataset.view),
  'open-for-you':openForYou,
  'library-filter':el=>{
    const fromSection=!el.classList.contains('library-filter');
    library.filter=el.dataset.filter;
    refreshLibrary({announce:true});
    if(fromSection)content.querySelector('.library-filter[aria-pressed="true"]').focus();
  },
  'retry-album':loadSavedAlbum,
  'like-album':el=>changeLibraryFavorite('album',el.dataset.id),
  'follow-artist':el=>changeLibraryFavorite('artist',el.dataset.id),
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
    if(quickResults.contains(el)){
      closeQuickSearch(true);
      playWithRadio(id);
      return;
    }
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
    if(state.overlay?.type==='custom')list=state.playlists.find(p=>p.id===state.overlay.id)?.tracks || [];
    else if(!state.overlay&&state.view==='liked')list=[...state.likes];
    else if(!state.overlay&&state.view==='artist'){
      const artist=currentArtist();
      playWithRadio(id,artist?.tracks,null,artist?.key);
      return;
    }
    else if(!state.overlay&&state.view==='library'){
      const rows=el.closest('[data-library-tracks]')?.querySelectorAll('.track-row');
      if(rows)list=[...rows].map(row=>Number(row.dataset.track));
    }
    playWithRadio(id,list);
  },
  'toggle-play':togglePlay,
  next:()=>nextTrack(),previous:()=>nextTrack(-1),
  shuffle:()=>{state.shuffle=!state.shuffle;updatePlayback();},
  repeat:()=>{state.repeat=!state.repeat;if(state.repeat)confirmRadioTrack(state.current);updatePlayback();},
  like:el=>changeFavorite(Number(el.dataset.id)),
  'like-current':()=>changeFavorite(state.current),
  mute:()=>setVolume(state.volume>0?0:preferences.previousVolume),
  queue:()=>state.overlay?.type==='queue'?closeOverlay():renderQueue(),
  'close-overlay':()=>closeOverlay(),
  'play-liked':()=>{const ids=[...state.likes];playWithRadio(ids[0],ids);},
  'player-track-options':()=>setPlayerTrackOptions(playerTrackOptions.hidden),
  'share-current':()=>{
    setPlayerTrackOptions(false,true);
    showShareDialog(state.current);
  },
  'share-track':el=>showShareDialog(Number(el.dataset.id)),
  'download-current':el=>{
    setPlayerTrackOptions(false,true);
    return downloadFile(el,trackDownloadData(state.current));
  },
  'download-track':el=>downloadFile(el,trackDownloadData(Number(el.dataset.id))),
  'download-album':el=>{
    const album=state.overlay.album;
    return downloadFile(el,{title:downloadTitle(album.title),tracks:album.tracks.map(trackDownloadData)},true);
  },
  'download-liked':el=>downloadFile(el,{title:'Liked Songs',tracks:[...state.likes].map(trackDownloadData)},true),
  'remove-queue':el=>{const id=Number(el.dataset.id);const rowPosition=Number(el.closest('[data-queue-position]')?.dataset.queuePosition);const index=Number.isInteger(rowPosition)&&rowPosition>state.queuePosition&&state.queue[rowPosition]===id?rowPosition:state.queue.indexOf(id,state.queuePosition+1);if(index>=0){state.queue.splice(index,1);state.manualQueue.delete(id);}renderQueue();},
  'queue-track':el=>enqueue([Number(el.dataset.id)],true),
  'track-menu':toggleRowTrackOptions,
  'fullscreen-track-options':toggleFullscreenTrackOptions,
  'new-playlist':newPlaylist,
  'custom-playlist':el=>customPlaylist(el.dataset.id),
  'play-custom':el=>{const ids=state.playlists.find(p=>p.id===el.dataset.id)?.tracks || [];playWithRadio(ids[0],ids);},
  'add-current-custom':el=>addToCustom(el.dataset.id,state.current),
  'add-track-custom':el=>addToCustom(el.dataset.id,Number(el.dataset.track)),
  'delete-playlist':deletePlaylist,
  'account-menu':toggleAccountMenu,
  settings:()=>{navigate('settings');content.focus({preventScroll:true});},
  login:startTelegramLogin,
  logout:logoutAccount,
  'retry-account':loadAccount,
  'import-playlists':importPlaylists,
  'discard-playlists':discardPlaylists
};
function setVolume(value) {
  state.volume=value;
  if(preferences.volume!==value){
    preferences.volume=value;
    if(value>0)preferences.previousVolume=value;
    savePreferences();
  }
  engine.setVolume(value);
  for(const input of document.querySelectorAll('#volume,#full-volume')){
    input.value=value;
    input.style.setProperty('--fill',`${value*100}%`);
  }
  const button=document.querySelector('.volume-button');
  button.innerHTML=icon(value===0?'muted':'volume');
  button.setAttribute('aria-label',value===0?'Unmute':'Mute');
  miniWave?.wake();coverWave?.wake();syncFullscreen();
}
function applyVisualEffects() {
  document.documentElement.toggleAttribute('data-static-player',!preferences.visualEffects);
}
document.addEventListener('click',event=>{
  const el=event.target.closest('[data-action]');
  if(rowTrackOptions.contains(event.target)){
    if(!rowTrackOptions.contains(el))return;
    if(el.dataset.action!=='download-track')closeRowTrackOptions(true);
  }else if(el?.dataset.action!=='track-menu')closeRowTrackOptions();
  if(!event.target.closest('#account-menu,[data-action="account-menu"]'))closeAccountMenu();
  if(!playerTrackOptions.hidden && !event.target.closest('.player-menu-group'))setPlayerTrackOptions(false);
  if(!event.target.closest('.fullscreen-menu-group'))closeFullscreenTrackOptions();
  else if(el?.closest('#fullscreen-track-options'))closeFullscreenTrackOptions(true);
  if(el){
    const action=actions[el.dataset.action];
    if(action){
      if(el.tagName==='A'){if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();}
      action(el);
    }
  }else if(event.target.hasAttribute('data-backdrop'))closeOverlay();
});
const reducePlayerMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
let playerSwipe=null;
let playerSwipeAnimations=[];
function swipeTrackFrame(swipe, offset) {
  return {translate:`${offset}px`,opacity:1-.32*Math.abs(offset)/swipe.travel};
}
function setPlayerSwipeOffset(swipe, offset) {
  if(offset===swipe.offset)return;
  for(const animation of playerSwipeAnimations)animation.cancel();
  playerSwipeAnimations=[];
  swipe.offset=offset;
  const {translate,opacity}=swipeTrackFrame(swipe,offset);
  for(const part of swipe.parts){
    part.style.translate=offset?translate:'';
    part.style.opacity=offset?opacity:'';
  }
}
function settlePlayerSwipe(swipe, changedTrack=false) {
  if(!swipe?.offset)return;
  const frame=swipeTrackFrame(swipe,swipe.offset);
  for(const part of swipe.parts){
    part.style.removeProperty('translate');
    part.style.removeProperty('opacity');
  }
  if(reducePlayerMotion.matches || !mobilePlayerLayout.matches)return;
  playerSwipeAnimations=swipe.parts.map(part=>part.animate(
    [frame,{translate:'0px',opacity:1}],
    {duration:changedTrack?260:180,easing:'cubic-bezier(.22,.75,.25,1)'},
  ));
}
function cancelPlayerSwipe() {
  settlePlayerSwipe(playerSwipe);
  playerSwipe=null;
}
document.addEventListener('touchstart',event=>{
  cancelPlayerSwipe();
  if(!mobilePlayerLayout.matches || event.touches.length!==1 ||
    event.target.closest('input[type="range"],.track-options-panel'))return;
  const surface=event.target.closest('.player,.listening-room');
  if(!surface)return;
  const fullscreen=surface.classList.contains('listening-room');
  const parts=[...surface.querySelectorAll(fullscreen?'.listening-stage,.listening-track-copy':'.now-playing')];
  const {identifier,clientX,clientY}=event.touches[0];
  playerSwipe={identifier,clientX,clientY,parts,travel:fullscreen?72:22,offset:0};
},{passive:true});
document.addEventListener('touchmove',event=>{
  const swipe=playerSwipe;
  if(!swipe || reducePlayerMotion.matches || !mobilePlayerLayout.matches)return;
  const touch=event.touches[0];
  if(touch?.identifier!==swipe.identifier)return;
  const dx=touch.clientX-swipe.clientX;
  const dy=touch.clientY-swipe.clientY;
  const distance=Math.abs(dx);
  if(distance<8 || distance<1.5*Math.abs(dy)){
    setPlayerSwipeOffset(swipe,0);
    return;
  }
  const offset=swipe.travel*(1-Math.exp(-(distance-8)/70));
  setPlayerSwipeOffset(swipe,Math.sign(dx)*offset);
},{passive:true});
document.addEventListener('touchcancel',cancelPlayerSwipe,{passive:true});
mobilePlayerLayout.addEventListener('change',cancelPlayerSwipe);
reducePlayerMotion.addEventListener('change',()=>{
  if(!reducePlayerMotion.matches)return;
  cancelPlayerSwipe();
  for(const animation of playerSwipeAnimations)animation.cancel();
  playerSwipeAnimations=[];
});
document.addEventListener('touchend',event=>{
  const swipe=playerSwipe;
  if(!swipe)return;
  playerSwipe=null;
  const touch=Array.from(event.changedTouches).find(touch=>touch.identifier===swipe.identifier);
  const previousTrack=state.current;
  const previousPosition=state.queuePosition;
  if(touch && mobilePlayerLayout.matches){
    const dx=touch.clientX-swipe.clientX;
    const dy=touch.clientY-swipe.clientY;
    if(Math.abs(dx)>=48 && Math.abs(dx)>=1.5*Math.abs(dy)){
      if(event.cancelable)event.preventDefault();
      nextTrack(dx>0?1:-1,false,{restartCurrent:false});
    }
  }
  settlePlayerSwipe(swipe,state.current!==previousTrack || state.queuePosition!==previousPosition);
},{passive:false});
function finishScrub(commit=false) {
  if(!scrub)return;
  const {input,track,position,changed,ended}=scrub;
  scrub=null;
  input.removeAttribute('data-scrubbing');
  const sameTrack=track===state.current;
  try {
    if(commit && sameTrack && changed){
      seek(position);
      if(ended && state.playing)resumeAfterScrub();
      return;
    }
    updatePosition();
    if(sameTrack)fullscreenLayout?.karaoke.seek(state.position);
    if(sameTrack && ended && state.playing)trackEnded();
  } finally {
    engine.setScrubbing(false);
  }
}
function resumeAfterScrub() {
  const request=state.sessionPlay;
  engine.play(tracks[state.current],state.position).catch(()=>{
    if(request!==state.sessionPlay)return;
    state.playing=false;
    updatePlayback();
    toast('Tap Play to resume audio.');
  });
}
document.addEventListener('pointerdown',event=>{
  if(!mobilePlayerLayout.matches || scrub || event.button!==0 || !event.isPrimary)return;
  const input=event.target;
  if(input.disabled || !input.matches?.('#progress, #full-progress'))return;
  scrub={input,pointerId:event.pointerId,track:state.current,position:input.valueAsNumber,changed:false,ended:false};
  input.setAttribute('data-scrubbing','');
  engine.setScrubbing(true);
});
for(const type of ['pointerup','pointercancel','lostpointercapture']){
  window.addEventListener(type,event=>{
    if(event.pointerId===scrub?.pointerId)finishScrub(type==='pointerup');
  });
}
window.addEventListener('blur',()=>finishScrub());
mobilePlayerLayout.addEventListener('change',()=>finishScrub());
document.addEventListener('input',event=>{
  const el=event.target;
  if(el.id==='library-search'){library.query=el.value;refreshLibrary({announce:true});}
  if(el.id==='progress'||el.id==='full-progress'){
    const position=el.valueAsNumber;
    if(scrub?.input===el){
      if(scrub.track!==state.current)return;
      scrub.position=position;
      scrub.changed=true;
      fullscreenLayout?.karaoke.seek(position);
      updatePosition();
    }else seek(position);
  }
  if(el.id==='volume'||el.id==='full-volume')setVolume(Number(el.value));
});
document.addEventListener('click',event=>{
  const menu=content.querySelector('.settings-mode-menu[open]');
  if(menu&&!menu.contains(event.target))menu.open=false;
});
content.addEventListener('change',event=>{
  const {id,checked,value}=event.target;
  if(id==='settings-autoplay'){
    preferences.autoplay=checked;
    if(!checked){
      station?.request?.abort();
      station=null;
      discardUpcomingRadio();
    }else if(state.current!==null)startStation(state.current);
  }else if(id==='settings-visual-effects'){
    preferences.visualEffects=checked;
    applyVisualEffects();
  }else if(event.target.name==='settings-search-mode'){
    preferences.searchMode=value==='videos'?'videos':'songs';
    content.querySelector('#settings-mode-value').textContent=preferences.searchMode==='videos'?'Videos':'Songs';
    event.target.closest('details').open=false;
  }else return;
  savePreferences();
});
document.addEventListener('submit',event=>{if(event.target.id!=='playlist-form')return;event.preventDefault();createPlaylist(event.target);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){const menu=content.querySelector('.settings-mode-menu[open]');if(menu){menu.open=false;menu.querySelector('summary').focus();return;}}if(shareDialog.open||handleAccountMenuKey(event))return;const editable=['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName);if(event.key==='Escape'){if(closeRowTrackOptions(true)){event.preventDefault();return;}if(!playerTrackOptions.hidden){setPlayerTrackOptions(false,true);event.preventDefault();return;}if(closeFullscreenTrackOptions(true)){event.preventDefault();return;}if(!quickPanel.hidden || quickForm.contains(event.target)){event.preventDefault();closeQuickSearch(true);return;}if(state.overlay)closeOverlay();else if(state.view==='artist')backFromArtist();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){if(!state.overlay){event.preventDefault();openQuickSearch();}return;}if(event.code==='Space'&&!editable&&!['BUTTON','A'].includes(event.target.tagName)){event.preventDefault();togglePlay();}if(event.altKey&&!editable&&event.key==='ArrowRight'){event.preventDefault();nextTrack();}if(event.altKey&&!editable&&event.key==='ArrowLeft'){event.preventDefault();nextTrack(-1);}if(event.key==='Tab'&&state.overlay){const scope=state.overlay.type==='fullscreen'?document:overlayRoot;const els=[...scope.querySelectorAll(state.overlay.type==='fullscreen'?'.listening-room button,.listening-room input,.listening-room a,.player button,.player input,.player a':'button,input,a,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');if(!els.length)return;const first=els[0],last=els[els.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
setInterval(()=>{if(state.playing){sampleListening();state.position=engine.getCurrentTime();updatePosition();}},250);
function checkpointPlayback() {
  if(!state.playing)return;
  state.position=engine.getCurrentTime();
  savePlayback();
}
setInterval(checkpointPlayback,10_000);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)checkpointPlayback();
  else syncMediaSession();
});
document.addEventListener('freeze',checkpointPlayback);
window.addEventListener('pagehide',()=>{
  sampleListening();
  checkpointPlayback();
  ++state.sessionPlay;
  state.loading=false;
  engine.pause();
  state.playing=false;
  finishScrub();
  updatePlayback();
});
applyVisualEffects();
miniWave=createArtworkWave(document.querySelector('.mini-art-wave'),()=>({playing:state.playing,analyser:engine.getAnalyser(),track:state.current,volume:state.volume}));
const initialTrack=sharedTrackTarget();
const initialArtist=initialTrack?null:artistLinkTarget(location.hash);
hydrateIcons();navigate(isSettingsLocation()?'settings':'home',{fromHistory:true,preserveHash:!!initialTrack&&!isSettingsLocation()});updateSidebar();updatePlayback();setVolume(state.volume);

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
  if(image.closest('.album-art,.modal-cover,.library-art')){
    if(!image.src.endsWith('/assets/hero.png'))image.src=placeholderArt;
    return;
  }
  if(image.closest('.artist-avatar')){image.remove();return;}
  if(image.classList.contains('artist-header-image')){
    image.remove();const a=currentArtist();
    if(a){artistHeaders.set(a.key,{status:'error',message:'Could not load the artist profile image.'});document.querySelector('.artist-hero').innerHTML=artistHeaderMarkup(a);}
    return;
  }
  const row=image.closest('.track-row');
  const track=row ? tracks[Number(row.dataset.track)] : (image.id==='player-art'||image.hasAttribute('data-full-art')) ? tracks[state.current] : null;
  if (!track?.video_id) return;
  const fallback=`https://i.ytimg.com/vi/${encodeURIComponent(track.video_id)}/mqdefault.jpg`;
  if(image.src.endsWith('/assets/hero.png'))return;
  if(image.src===track.catalogCover)delete track.catalogCover;
  track.cover=image.src===fallback?placeholderArt:fallback;
  image.src=track.cover;
  document.querySelectorAll(`.track-row[data-track="${track.id}"] img`).forEach(img=>{
    if(img.getAttribute('src')!==track.cover)img.src=track.cover;
  });
  if(state.current===track.id){
    document.querySelector('#player-art').src=track.cover;
    syncFullscreen();
    syncMediaMetadata(track);
  }
}, true);

// Account state never comes from localStorage. Each async read is scoped to a login epoch.
const favorites = new FavoritesClient(clearAccount);
const sessionSignal='openmusic:session-changed';
const sessionChannel=typeof BroadcastChannel==='function' ? new BroadcastChannel(sessionSignal) : null;
let sessionCheck=false;

function removeOldAccountCache() {
  try {
    for(let i=localStorage.length-1;i>=0;i--){
      const key=localStorage.key(i);
      if(key?.startsWith('openmusic-home-recommendations:v1:account-') ||
         key?.startsWith('openmusic-discovery-rotation:account-'))localStorage.removeItem(key);
    }
  } catch {}
}
function notifySessionChange() {
  if(sessionChannel)sessionChannel.postMessage('changed');
  else writeSaved(sessionSignal,crypto.randomUUID());
}
function clearAccount() {
  const hadAccount=!!state.user;
  if(hadAccount && readSaved(playbackKey,null)?.owner===state.user.id)forgetPlayback();
  ++state.authEpoch;
  favorites.reset();
  playlistBusy=false;
  state.favoritesBusy=false;
  library.loadingAccount=false;
  state.user=null;state.playlists=[];state.authError='';state.likes.clear();state.likedAlbums.clear();state.followedArtists.clear();state.favoriteErrors.clear();
  if(hadAccount){
    cancelArtistLoad();artistPages.clear();artistHeaders.clear();artistHistory=[];
    cancelQuickSearch();closeQuickSearch();searchCache.clear();
    quickResults.replaceChildren();quickStatus.textContent='';quickInput.value='';quickIds=[];quickPage=1;
    station?.request?.abort();station=null;
    ++state.sessionPlay;
    engine.clearRemote();
    state.current=null;state.position=0;state.loading=false;state.playing=false;
    state.queue=[];state.queuePosition=-1;state.manualQueue.clear();state.radioQueue.clear();state.playbackAlbum=null;state.playbackArtist=null;
    selectListeningProfile(null);
    if(shareDialog.open)shareDialog.close();
    shareUrlInput.value='';
    shareDialog.querySelector('#share-track').textContent='';
    for(const [videoId,original] of accountTrackSnapshots){
      const id=tracksByVideoId.get(videoId)?.id;
      if(original){tracks[id]=original;tracksByVideoId.set(videoId,original);}
      else{tracks[id]=null;tracksByVideoId.delete(videoId);}
    }
    accountTrackSnapshots.clear();
    renderHomeRepeat();
    renderHomeRecommendations();
    loadHomeRadio();
    if(state.view==='artist')navigate('home');
    closeAccountMenu(true);
  }
  if(hadAccount || !state.overlay?.sharedHash)closeOverlay(false);
  renderAccount();refreshFavoritesView();
}
function syncAccount() {
  clearAccount();
  void loadAccount();
}
async function checkSession() {
  if(sessionCheck || document.hidden)return;
  if(!state.user){
    if(state.authError)await loadAccount();
    return;
  }
  sessionCheck=true;
  const epoch=state.authEpoch;
  try {
    const {user,csrf_token}=await favorites.probeSession();
    if(epoch===state.authEpoch && (user.id!==state.user?.id || csrf_token!==favorites.csrf))syncAccount();
  } catch(error) {
    // Android may restore the page before the network is available.
    if(epoch===state.authEpoch && error.status===401)clearAccount();
  } finally {sessionCheck=false;}
}
function renderAccount() {
  const name=state.user?.name || 'Guest';
  const initial=[...name][0];
  const avatarUrl=safeImage(state.user?.avatar,false);
  const sidebarProfile=document.querySelector('.user-profile');
  const topbarAvatar=document.querySelector('.topbar .profile-avatar');
  document.querySelector('.topbar-auth').hidden=Boolean(state.user);
  for(const trigger of [sidebarProfile,topbarAvatar]){
    trigger.dataset.action=state.user?'account-menu':'login';
    if(state.user){
      trigger.setAttribute('aria-haspopup','menu');
      trigger.setAttribute('aria-expanded',String(accountMenuTrigger===trigger));
      trigger.setAttribute('aria-controls',accountMenu.id);
    }else{
      trigger.removeAttribute('aria-haspopup');
      trigger.removeAttribute('aria-expanded');
      trigger.removeAttribute('aria-controls');
    }
  }
  sidebarProfile.querySelector('.profile-name').textContent=name;
  for(const avatar of [sidebarProfile.querySelector('.profile-avatar'),topbarAvatar]){
    avatar.textContent=initial;
    if(avatarUrl){
      const photo=document.createElement('img');
      photo.alt='';
      photo.referrerPolicy='no-referrer';
      photo.addEventListener('error',()=>photo.replaceWith(initial),{once:true});
      photo.src=avatarUrl;
      avatar.replaceChildren(photo);
    }
  }
  topbarAvatar.setAttribute('aria-label',name);
  if(state.view==='settings'){
    content.querySelector('#settings-account-name').textContent=name;
    content.querySelector('[data-action="retry-account"]').hidden=!state.user;
    content.querySelector('[data-action="import-playlists"]').hidden=!canImportPlaylists();
    content.querySelector('[data-action="discard-playlists"]').hidden=!hasLegacyPlaylists();
    content.querySelector('[data-action="login"]').hidden=Boolean(state.user);
  }
  let status=document.querySelector('#account-status');
  if(!status){status=document.createElement('div');status.id='account-status';status.setAttribute('role','status');content.before(status);}
  status.textContent=state.authError;
}
function refreshFavoritesView() {
  updateSidebar();updatePlayback();
  if(state.view==='liked')content.innerHTML=likedContent();
  refreshLibrary();
  refreshFavoriteButtons();
}
function refreshFavoriteButtons() {
  logoutButton.setAttribute('aria-disabled',String(!state.user || state.favoritesBusy));
  const refreshButton=content.querySelector('[data-action="retry-account"]');
  if(refreshButton)refreshButton.disabled=state.favoritesBusy;
  document.querySelectorAll('[data-action="like"],[data-action="like-current"],[data-action="like-album"],[data-action="follow-artist"]').forEach(button=>{
    const action=button.dataset.action;
    const type=action==='like-album' ? 'album' : action==='follow-artist' ? 'artist' : 'track';
    const id=type==='track' ? (action==='like-current'?state.current:Number(button.dataset.id)) : button.dataset.id;
    const liked={track:state.likes,album:state.likedAlbums,artist:state.followedArtists}[type].has(id);
    button.classList.toggle('liked',liked);button.setAttribute('aria-pressed',String(liked));
    button.disabled=state.favoritesBusy || id===null;
    if(type==='artist')button.textContent=liked?'Following':'Follow';
    else if(type==='album')button.querySelector('span').textContent=liked?'Unlike album':'Like album';
    else{
      const label=button.querySelector('.track-menu-like-label');
      if(label)label.textContent=liked?'Remove from Liked Songs':'Add to Liked Songs';
      else button.setAttribute('aria-label',`${liked?'Unlike':'Like'} track`);
    }
    const old=button.nextElementSibling;
    if(old?.classList.contains('favorite-error'))old.remove();
    const message=state.favoriteErrors.get(`${type}:${id}`);
    if(message){const error=document.createElement('span');error.className='favorite-error';error.setAttribute('role','alert');error.textContent=message;button.after(error);}
  });
}
async function readFavorites(epoch) {
  const songs=await favorites.list('track');
  if(epoch!==state.authEpoch)return;
  state.likes=new Set(songs.filter(item=>item.source==='youtube').map(item=>registerAccountTrack({
    ...item,video_id:item.source_id
  })));
  refreshFavoritesView();
  loadHomeRadio();
}
async function readSavedAlbums(epoch) {
  const items=await favorites.list('album');
  if(epoch!==state.authEpoch)return;
  state.likedAlbums=new Map(items.filter(item=>item.source==='youtube' && /^MPRE[\w-]{3,100}$/.test(item.source_id))
    .map(item=>[item.source_id,{...item,id:item.source_id,cover:safeImage(item.cover) || placeholderArt,
      tracks:state.likedAlbums.get(item.source_id)?.tracks || []}]));
}
async function readFollowedArtists(epoch) {
  const items=await favorites.listFollows();
  if(epoch!==state.authEpoch)return;
  state.followedArtists=new Map(items.filter(item=>artistBrowseId(item.browse_id))
    .map(item=>[item.browse_id,{...item,header_image:safeImage(item.cover)}]));
}
async function changeLibraryFavorite(type,id) {
  if(!state.user){startTelegramLogin();return;}
  if(state.favoritesBusy)return;
  const album=type==='album' ? radioAlbum(id) : null;
  const artist=type==='artist' ? currentArtist() : null;
  if(!album && !artist)return;
  const profile=artist ? artistHeaders.get(artist.key)?.data : null;
  const item=album || {browse_id:id,name:profile?.name || artist.name,header_image:profile?.header_image};
  const items=album ? state.likedAlbums : state.followedArtists;
  const removing=items.has(id), epoch=state.authEpoch;
  state.favoritesBusy=true;state.favoriteErrors.delete(`${type}:${id}`);refreshFavoriteButtons();
  try {
    if(album){
      if(removing)await favorites.remove('album','youtube',id);
      else await favorites.save('album','youtube',id,{
        title:album.title,artist:artistLabel(album),artist_credits:artistCredits(album),cover:safeImage(album.cover)
      });
    }else{
      if(removing)await favorites.unfollow(id);
      else await favorites.follow(id,{name:item.name,cover:safeImage(item.header_image)});
    }
    if(epoch!==state.authEpoch)return;
    if(removing)items.delete(id);
    else{
      const ordered=new Map([[id,item],...items]);
      if(album)state.likedAlbums=ordered;
      else state.followedArtists=ordered;
    }
    refreshLibrary();
  }catch(error){
    if(epoch===state.authEpoch)state.favoriteErrors.set(`${type}:${id}`,error.message);
  }finally{if(epoch===state.authEpoch){state.favoritesBusy=false;refreshFavoriteButtons();}}
}
async function loadAccount() {
  if(state.favoritesBusy || playlistBusy)return;
  state.favoritesBusy=true;library.loadingAccount=true;refreshLibrary();refreshFavoriteButtons();
  let epoch=state.authEpoch;
  try {
    await listeningRequests;
    if(epoch!==state.authEpoch)return;
    const {user,csrf_token}=await favorites.probeSession();
    if(epoch!==state.authEpoch)return;
    if(state.user && (state.user.id!==user.id || favorites.csrf!==csrf_token)){
      clearAccount();
      epoch=state.authEpoch;
      state.favoritesBusy=true;library.loadingAccount=true;
    }
    favorites.csrf=csrf_token;
    state.user=user;state.authError='';selectListeningProfile(user);renderAccount();renderHomeRepeat();
    restorePlayback();
    renderHomeRecommendations();refreshLibrary();
    const likes=readFavorites(epoch), listening=readListening(epoch,user);
    void Promise.allSettled([likes,listening,homeRadio ? null : readAccountHomeRadio(epoch)]).then(()=>{
      if(epoch!==state.authEpoch)return;
      listeningReady=true;
      renderHomeRepeat();
      loadHomeRadio();
      if(!homeRadio && !homeRadioRequest)renderHomeRecommendations();
    });
    const results=await Promise.allSettled([likes,readSavedAlbums(epoch),readFollowedArtists(epoch),
      readPlaylists(epoch),listening]);
    if(epoch!==state.authEpoch)return;
    refreshFavoritesView();
    if(results.some(result=>result.status==='rejected')){
      state.authError='Some saved music could not be loaded. Open Settings to refresh your library.';
      renderAccount();
    }
  } catch(error) {
    if(epoch!==state.authEpoch)return;
    if(error.status===401){
      clearAccount();
      restorePlayback();
    }else{
      state.authError=error.message;renderAccount();
    }
    if(!state.user && !listeningReady){
      listeningReady=true;
      renderHomeRepeat();
      loadHomeRadio();
    }
  } finally {
    if(epoch===state.authEpoch){
      state.favoritesBusy=false;library.loadingAccount=false;refreshLibrary();refreshFavoriteButtons();
    }
  }
}
function startTelegramLogin() {
  window.location.href=`${API_BASE}/api/v1/auth/telegram/start`;
}
async function logoutAccount() {
  if(!state.user || state.favoritesBusy || playlistBusy)return;
  closeAccountMenu(true);
  state.favoritesBusy=true;refreshFavoriteButtons();
  const epoch=state.authEpoch;
  try {await listeningRequests;if(epoch!==state.authEpoch)return;await favorites.logout();clearAccount();notifySessionChange();}
  catch(error){if(epoch===state.authEpoch){state.authError=error.message;renderAccount();}}
  finally{if(epoch===state.authEpoch){state.favoritesBusy=false;refreshFavoriteButtons();}}
}
async function changeFavorite(id) {
  const type='track';
  if(!state.user){startTelegramLogin();return;}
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
  } finally {if(epoch===state.authEpoch){state.favoritesBusy=false;refreshFavoriteButtons();}}
}

function openContentLocation() {
  if(isSettingsLocation())return;
  const item=sharedTrackTarget();
  if(item){
    if(state.overlay?.sharedHash===location.hash)return;
    if(state.view!=='home')navigate('home',{fromHistory:true,preserveHash:true});
    else closeOverlay(false);
    const id=tracksByVideoId.get(item.video_id)?.id ?? registerTrack(item);
    playWithRadio(id);
    renderFullscreen();
    state.overlay.sharedHash=location.hash;
    return;
  }
  if(state.overlay?.sharedHash)closeOverlay(false);
  const {name,browseId}=artistLinkTarget(location.hash);
  if(name)openArtist(name,browseId);
  else if(state.view==='artist')backFromArtist();
}
window.addEventListener('popstate',restoreSettingsHistory);
window.addEventListener('hashchange',openContentLocation);
if(!isSettingsLocation()){
  if(initialTrack)openContentLocation();
  else if(initialArtist?.name)openArtist(initialArtist.name,initialArtist.browseId);
}
removeOldAccountCache();
if(sessionChannel)sessionChannel.addEventListener('message',syncAccount);
window.addEventListener('storage',event=>{
  if(event.key===sessionSignal)syncAccount();
  if([legacyPlaylistKey,legacyPlaylistOwner].includes(event.key) && state.view==='settings')renderAccount();
});
function refreshVisibleHome() {
  if(!document.hidden)loadHomeRadio();
}
window.addEventListener('focus',refreshVisibleHome);
window.addEventListener('focus',checkSession);
window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  syncMediaSession();
  if(state.user)checkSession();
  else void loadAccount();
  refreshVisibleHome();
});
window.addEventListener('online',checkSession);
window.addEventListener('online',refreshVisibleHome);
document.addEventListener('visibilitychange',checkSession);
document.addEventListener('visibilitychange',refreshVisibleHome);
setInterval(()=>{checkSession();refreshVisibleHome();},30_000);
const loginReturn=new URL(location.href);
if(loginReturn.searchParams.get('session')==='changed'){
  loginReturn.searchParams.delete('session');
  history.replaceState(history.state,'',loginReturn);
  notifySessionChange();
}
void loadAccount();
