import { API_BASE } from './config.js';

export async function resolveTrack(body, signal) {
  const response = await fetch(`${API_BASE}/api/v1/resolve`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Could not find this track.');
  return data;
}

export async function searchTracks(body, signal) {
  const response = await fetch(`${API_BASE}/api/v1/search`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Search failed. Try again.');
  return data;
}

export async function recommendTracks(video_id, signal, {expanded = false} = {}) {
  try {
    const response = await fetch(`${API_BASE}/api/v1/recommendations`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(expanded ? {video_id, expanded} : {video_id}),
      signal:AbortSignal.any([signal, AbortSignal.timeout(12000)])
    });
    const data = response.ok ? await response.json() : null;
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function discoverMusic(artists, album_ids, signal) {
  try {
    const response = await fetch(`${API_BASE}/api/v1/discovery`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({artists,album_ids}),
      signal:AbortSignal.any([signal, AbortSignal.timeout(15000)])
    });
    const data = response.ok ? await response.json() : null;
    return {
      artists:Array.isArray(data?.artists) ? data.artists : [],
      albums:Array.isArray(data?.albums) ? data.albums : [],
      ok:data?.ok!==false && Array.isArray(data?.artists) && Array.isArray(data?.albums)
    };
  } catch {
    // The radio queue is available while discovery is loading or unavailable.
  }
  return {artists:[],albums:[],ok:false};
}

function audioSource(audio) {
  // The src property expands relative URLs, while the attribute retains the assigned URL.
  return audio.getAttribute?.('src') ?? audio.src;
}

function setStream(track, data) {
  track.audio_path=typeof data.audio_path==='string' && /^\/api\/v1\/audio\/[A-Za-z0-9_-]+$/.test(data.audio_path) ? data.audio_path : null;
  track.stream_url=track.audio_path ? `${API_BASE}${track.audio_path}` : data.stream_url;
  // Relay handles last one hour (backend/audio_relay.py). Allow for network delay.
  track.streamExpiresAt=track.audio_path ? Date.now()+59*60_000 : Infinity;
}

export class AudioEngine {
  constructor(onEnded, onError, onPlaying = () => {}, onPaused = () => {}) {
    this.audio = new Audio();
    this._streamContext = null;
    this._streamAnalyser = null;
    this._directAudio = this.audio;
    this._analysisAudio = null;
    this.audio.preload = 'metadata';
    this.audio.volume = .65;
    this.track = null;
    this.pending = new Map();
    this.generation = 0;
    this.refreshed = false;
    this.desiredPlaying = false;
    this.onError = onError;
    this._bindAudio = audio => {
    audio.addEventListener('playing', () => {
      if (audio === this.audio && this.track?.video_id && audioSource(audio) === this.track.stream_url && !audio.paused) {
        this.desiredPlaying = true;
        onPlaying();
      }
    });
    audio.addEventListener('pause', () => {
      // Ignore queued events from a previous source or an intentional engine pause.
      if (audio === this.audio && this.track?.video_id && audioSource(audio) === this.track.stream_url && audio.paused && this.desiredPlaying && !audio.ended) {
        this.desiredPlaying = false;
        onPaused();
      }
    });
    audio.addEventListener('ended', () => { if (audio === this.audio && this.desiredPlaying && audio.ended && audioSource(audio) === this.track?.stream_url) onEnded(); });
    audio.addEventListener('error', () => {if(audio === this.audio)this.refresh();});
    };
    this._bindAudio(this.audio);
  }
  get isPlaying() { return !!this.track && !this.audio.paused && !this.audio.ended; }
  getAnalyser() { return this.track?.audio_path && this.audio===this._analysisAudio ? this._streamAnalyser : null; }
  _initializeStreamAnalysis(track) {
    const Context=globalThis.AudioContext || globalThis.webkitAudioContext;
    if(!Context || !track.audio_path){
      if(this.audio!==this._directAudio){this.audio.pause();this.audio=this._directAudio;}
      return;
    }
    if(!this._streamContext){
      const context=new Context({latencyHint:'interactive'});
      const analyser=context.createAnalyser();
      analyser.fftSize=1024;analyser.smoothingTimeConstant=0;
      // CORS is set before src. A media element has exactly one source node.
      this._analysisAudio=new Audio();
      this._analysisAudio.preload='metadata';
      this._analysisAudio.volume=this._directAudio.volume;
      this._analysisAudio.muted=this._directAudio.muted;
      this._analysisAudio.crossOrigin='anonymous';
      this._bindAudio(this._analysisAudio);
      this.audio.pause();this.audio=this._analysisAudio;
      this._streamSource=context.createMediaElementSource(this.audio);
      this._streamSource.connect(analyser);analyser.connect(context.destination);
      this._streamContext=context;this._streamAnalyser=analyser;
    }
    if(this.audio!==this._analysisAudio){this.audio.pause();this.audio=this._analysisAudio;}
    if(this._streamContext.state==='suspended')this._streamContext.resume().catch(()=>{});
  }
  async play(track, position) {
    ++this.generation;
    if (this.track !== track) {
      this.desiredPlaying = false;
      this.audio.pause();
      this.track = track;
    }
    this.refreshed = false;
    this.desiredPlaying = true;
    const generation=this.generation;
    await this.prepare(track);
    if(generation!==this.generation || this.track!==track)return;
    if(!this.desiredPlaying)return;
    this._initializeStreamAnalysis(track);
    const newSource=audioSource(this.audio)!==track.stream_url || this.audio.error;
    if(newSource)this.audio.src=track.stream_url;
    if (Number.isFinite(position) && (newSource || this.audio.ended || Math.abs(this.audio.currentTime-position) > 1)) {
      try { this.audio.currentTime = position; } catch {}
    }
    return this.audio.play();
  }
  async prepare(track) {
    if (!track.video_id || (track.stream_url && (track.streamExpiresAt ?? Infinity)>Date.now())) return track;
    let pending=this.pending.get(track.video_id);
    if (!pending) {
      pending=resolveTrack({video_id:track.video_id});
      this.pending.set(track.video_id,pending);
      pending.finally(()=>{if(this.pending.get(track.video_id)===pending)this.pending.delete(track.video_id);}).catch(()=>{});
    }
    const data=await pending;
    setStream(track,data);
    if(data.duration_seconds>0)track.duration=data.duration_seconds;
    if(data.cover_link)track.cover=data.cover_link;
    if(data.artist && !track.artist)track.artist=data.artist;
    return track;
  }
  clearRemote() {
    if (this.track?.video_id) { ++this.generation; this.pause(); this.track = null; }
    this.pending.clear();
    for (const audio of [this._directAudio, this._analysisAudio]) {
      if (!audio) continue;
      audio.pause();
      if (audio.removeAttribute) audio.removeAttribute('src'); else audio.src = '';
      audio.load();
    }
  }
  pause() { this.desiredPlaying = false; this.audio.pause(); }
  seek(seconds) { if (this.track?.video_id) { try { this.audio.currentTime = seconds; } catch {} } }
  setScrubbing(muted) {
    this._directAudio.muted = muted;
    if (this._analysisAudio) this._analysisAudio.muted = muted;
  }
  setVolume(value) { this._directAudio.volume = value;if(this._analysisAudio)this._analysisAudio.volume=value; }
  getCurrentTime() { return this.track?.video_id ? this.audio.currentTime || 0 : 0; }
  async refresh() {
    if (!this.track?.video_id || audioSource(this.audio)!==this.track.stream_url) return;
    // A suspended player can lose its source. Resolve on Play, without touching the paused timeline.
    this.track.streamExpiresAt=0;
    if (!this.desiredPlaying) return;
    if (this.refreshed) { this.desiredPlaying = false; this.onError('Audio could not be loaded. Please search again.'); return; }
    this.refreshed = true;
    const track = this.track, generation = this.generation, position = this.getCurrentTime();
    try {
      const result = await resolveTrack({video_id:track.video_id});
      if (generation !== this.generation || this.track !== track) return;
      setStream(track,result);
      this._initializeStreamAnalysis(track);
      this.audio.src = track.stream_url;
      this.audio.addEventListener('loadedmetadata', async () => {
        if (generation !== this.generation || this.track !== track) return;
        try { this.audio.currentTime = Math.min(position, this.audio.duration || position); } catch {}
        if (this.desiredPlaying) { try { await this.audio.play(); } catch { this.onError('Tap Play to resume audio.'); } }
      }, {once:true});
      this.audio.load();
    } catch { if (generation === this.generation) { this.desiredPlaying = false; this.onError('Could not refresh audio. Please search again.'); } }
  }
}
