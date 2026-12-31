// Dropbox "app folder" client: the app can only see its own folder (Apps/<name>) and nothing else in the account.
// Sign-in uses PKCE, so there is no secret in this code.
const API = 'https://api.dropboxapi.com/2/', CONTENT = 'https://content.dropboxapi.com/2/', TOKEN = 'https://api.dropboxapi.com/oauth2/token';
const b64 = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('Timed out'), { kind: 'offline' })), ms); })]).finally(() => clearTimeout(t)); };
// HTTP headers must be ASCII, so other characters are escaped.
const headerJson = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

export class Dropbox {
  constructor({ prefix, appKey = '', redirect }) {
    this.ns = prefix + '.dropbox.'; this.builtIn = appKey; this.redirect = redirect || location.origin + location.pathname.replace(/index\.html$/, '');
    this.refreshing = null; this.pauseUntil = 0;
  }
  get(k) { try { return JSON.parse(localStorage.getItem(this.ns + k)); } catch { return null; } }
  set(k, v) { v === null ? localStorage.removeItem(this.ns + k) : localStorage.setItem(this.ns + k, JSON.stringify(v)); }
  get appKey() { return this.get('key') || this.builtIn; }
  set appKey(v) { this.set('key', v || null); }
  get connected() { return !!this.get('tok')?.refresh; }
  async authUrl() {
    const verifier = rnd(48), state = rnd(12), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    this.set('pkce', { verifier, state, at: Date.now() });
    return 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: this.appKey, response_type: 'code', code_challenge: b64(hash), code_challenge_method: 'S256', token_access_type: 'offline', redirect_uri: this.redirect, state });
  }
  // Called at start-up. Returns null, 'connected', or { code } when the sign-in came back in a different browser window than it started in.
  async handleRedirect() {
    const u = new URL(location.href), code = u.searchParams.get('code'), err = u.searchParams.get('error'), state = u.searchParams.get('state');
    if (!code && !err) return null;
    history.replaceState(null, '', this.redirect);
    if (err) throw new Error(err === 'access_denied' ? 'Dropbox sign-in was cancelled.' : 'Dropbox said: ' + (u.searchParams.get('error_description') || err));
    const pk = this.get('pkce'); if (!pk) return { code };
    if (pk.state !== state) throw new Error('The sign-in check failed. Please connect again.');
    await this.exchange(code); return 'connected';
  }
  async exchange(code) {
    const pk = this.get('pkce'); if (!pk) throw new Error('Tap Connect first, then sign in.');
    const j = await this.token({ grant_type: 'authorization_code', code: code.trim(), code_verifier: pk.verifier, redirect_uri: this.redirect, client_id: this.appKey });
    this.set('tok', { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in - 120) * 1000 }); this.set('pkce', null);
  }
  async token(params) {
    let r; try { r = await within(fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) }), 15000); } catch (e) { throw Object.assign(new Error('Offline'), { kind: 'offline' }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || 'Dropbox sign-in failed'), { kind: j.error === 'invalid_grant' ? 'signin' : 'server' });
    return j;
  }
  async access() {
    const t = this.get('tok'); if (!t) throw Object.assign(new Error('Not connected'), { kind: 'signin' });
    if (Date.now() < t.exp) return t.access;
    if (!this.refreshing) {
      const mine = this.refreshing = this.token({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: this.appKey })
        .then(j => this.set('tok', { ...t, access: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 })).finally(() => { if (this.refreshing === mine) this.refreshing = null; });
    }
    await this.refreshing; return this.get('tok').access;
  }
  async call(url, { arg, body, content, blob } = {}, retry = 0) {
    if (Date.now() < this.pauseUntil) await new Promise(r => setTimeout(r, Math.min(30000, this.pauseUntil - Date.now())));
    const headers = { Authorization: 'Bearer ' + await this.access() };
    if (content) { headers['Dropbox-API-Arg'] = headerJson(arg); if (body !== undefined) headers['Content-Type'] = 'application/octet-stream'; }
    else if (arg !== undefined) headers['Content-Type'] = 'application/json';
    let r; const ms = 30000 + (body?.size || body?.byteLength || 0) / 40;
    try { r = await within(fetch(url, { method: 'POST', headers, body: content ? body : arg !== undefined ? JSON.stringify(arg) : undefined, cache: 'no-store' }), ms); }
    catch (e) { throw Object.assign(new Error('Offline'), { kind: 'offline' }); }
    if (r.status === 401 && retry < 1) { const t = this.get('tok'); if (t) this.set('tok', { ...t, exp: 0 }); return this.call(url, { arg, body, content, blob }, retry + 1); }
    if ((r.status === 429 || r.status >= 500) && retry < 4) {
      this.pauseUntil = Date.now() + (+r.headers.get('Retry-After') || 2 ** retry) * 1000; return this.call(url, { arg, body, content, blob }, retry + 1);
    }
    if (!r.ok) {
      const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
      const s = j.error_summary || text || String(r.status);
      throw Object.assign(new Error(s), { kind: r.status === 401 ? 'signin' : /conflict/.test(s) ? 'conflict' : /not_found/.test(s) ? 'missing' : /insufficient_space/.test(s) ? 'full' : 'server', status: r.status });
    }
    return blob ? { meta: JSON.parse(r.headers.get('Dropbox-API-Result') || '{}'), data: new Uint8Array(await r.arrayBuffer()) } : r.json();
  }
  // rev: the version we last saw. If the cloud copy changed since then, Dropbox refuses instead of overwriting it.
  async upload(path, data, rev) {
    const mode = rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }, body = data instanceof Blob ? data : new Blob([data]);
    const commit = { path, mode, autorename: false, mute: true, strict_conflict: !rev };
    const CH = 8 * 1024 * 1024;
    if (body.size <= 100 * 1024 * 1024) return this.call(CONTENT + 'files/upload', { content: true, arg: commit, body });
    const s = await this.call(CONTENT + 'files/upload_session/start', { content: true, arg: { close: false }, body: body.slice(0, CH) }); let off = CH;
    for (; body.size - off > CH; off += CH) await this.call(CONTENT + 'files/upload_session/append_v2', { content: true, arg: { cursor: { session_id: s.session_id, offset: off }, close: false }, body: body.slice(off, off + CH) }).catch(e => { throw e; });
    return this.call(CONTENT + 'files/upload_session/finish', { content: true, arg: { cursor: { session_id: s.session_id, offset: off }, commit }, body: body.slice(off) });
  }
  async overwrite(path, data) { return this.call(CONTENT + 'files/upload', { content: true, arg: { path, mode: { '.tag': 'overwrite' }, mute: true }, body: data instanceof Blob ? data : new Blob([data]) }); }
  download(path) { return this.call(CONTENT + 'files/download', { content: true, arg: { path }, blob: true }); }
  remove(path) { return this.call(API + 'files/delete_v2', { arg: { path } }).catch(e => { if (e.kind !== 'missing') throw e; }); }
  // Everything in the folder, or everything that changed since the saved cursor.
  async list(cursor) {
    const out = []; let r;
    try { r = cursor ? await this.call(API + 'files/list_folder/continue', { arg: { cursor } }) : await this.call(API + 'files/list_folder', { arg: { path: '', recursive: true, limit: 2000 } }); }
    catch (e) { if (cursor && /reset/.test(e.message)) return this.list(null); throw e; }
    out.push(...r.entries); while (r.has_more) { r = await this.call(API + 'files/list_folder/continue', { arg: { cursor: r.cursor } }); out.push(...r.entries); }
    return { entries: out, cursor: r.cursor, full: !cursor };
  }
  account() { return this.call(API + 'users/get_current_account', {}); }
  async disconnect() { try { await this.call(API + 'auth/token/revoke', {}); } catch {} this.set('tok', null); this.set('pkce', null); }
}
