import { API_BASE } from './config.js';
import { safeImage } from './account-library.js?v=2';

export class FavoritesClient {
  constructor(onUnauthorized = () => {}) {
    this.csrf = '';
    this.session = new AbortController();
    this.onUnauthorized = onUnauthorized;
  }
  reset() {
    this.session.abort();
    this.session = new AbortController();
    this.csrf = '';
  }
  async request(path, {method = 'GET', body} = {}) {
    const session = this.session;
    const token = path === '/auth/me' ? '' : this.csrf;
    let response;
    try {
      response = await fetch(`${API_BASE}/api/v1${path}`, {
        method, credentials: 'include', cache: 'no-store', signal: AbortSignal.any([session.signal, AbortSignal.timeout(15000)]),
        headers: { ...(body ? {'Content-Type': 'application/json'} : {}),
          ...(token || method !== 'GET' ? {'X-CSRF-Token': token} : {}) },
        ...(body ? {body: JSON.stringify(body)} : {})
      });
    } catch {
      throw new Error('Could not reach the server. Your change could not be confirmed.');
    }
    if (session.signal.aborted) throw new Error('Your session changed.');
    if (response.status === 401 && path !== '/auth/me') {
      this.reset();
      this.onUnauthorized();
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.error?.message || 'Could not save your change. Try again.');
      error.status = response.status;
      throw error;
    }
    const data = response.status === 204 ? null : await response.json();
    if (session.signal.aborted) throw new Error('Your session changed.');
    return data;
  }
  async me() {
    const data = await this.probeSession();
    this.csrf = data.csrf_token;
    return data.user;
  }
  async probeSession() {
    const session = this.session;
    const data = await this.request('/auth/me');
    if (session.signal.aborted) throw new Error('Your session changed.');
    return data;
  }
  list(type) { return this.listPages('/likes', {type}); }
  listFollows() { return this.listPages('/follows'); }
  async listPages(path, params = {}, limit = 100, offset = 0) {
    const items = [];
    let more = true;
    const session = this.session;
    while (more && !session.signal.aborted) {
      const query = new URLSearchParams({...params, limit, offset: offset + items.length});
      const page = await this.request(`${path}?${query}`);
      items.push(...page.items);
      more = page.has_more && page.items.length > 0;
    }
    return items;
  }
  save(type, source, id, metadata) {
    return this.request(`/likes/${type}/${source}/${encodeURIComponent(id)}`, {method: 'PUT', body: metadata});
  }
  remove(type, source, id) {
    return this.request(`/likes/${type}/${source}/${encodeURIComponent(id)}`, {method: 'DELETE'});
  }
  follow(id, metadata) {
    return this.request(`/follows/${encodeURIComponent(id)}`, {method: 'PUT', body: metadata});
  }
  unfollow(id) {
    return this.request(`/follows/${encodeURIComponent(id)}`, {method: 'DELETE'});
  }
  logout() { return this.request('/auth/logout', {method: 'POST'}); }
}

// Never infer a demo identity from a mutable catalog position during normal saves.
export function favoriteIdentity(item) {
  return item.video_id ? ['youtube', item.video_id] : ['demo', item.key];
}
export function favoriteMetadata(item) {
  return {title: item.title, artist: item.artist || '',
    ...(item.artist_credits?.length ? {artist_credits: item.artist_credits} : {}),
    cover: item.video_id ? (safeImage(item.cover) || `https://i.ytimg.com/vi/${item.video_id}/mqdefault.jpg`) : `./assets/${item.art}`,
    duration_seconds: item.duration > 0 ? Math.round(item.duration) : null};
}
export function legacyDemoKeys(value) {
  // Frozen mapping of the original localStorage format, including only recognized demos.
  const original = ['weightless','ocean-drive','midnight-city','in-bloom','slow-motion','somewhere-else',
    'first-light','saltwater','neon-memories','golden','warm-sand','between-the-trees'];
  return Array.isArray(value) ? [...new Set(value.filter(id => Number.isInteger(id) && id >= 0 && id < original.length).map(id => original[id]))] : [];
}
