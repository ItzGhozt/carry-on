// One artwork: layers x frames of drawings ("cels"), undo, and saving that survives crashes.
// Every finished stroke is written to the device within a fraction of a second, as changed tiles in a single all-or-nothing write.
import { DB, req } from '../../kit/db.js';
import { deflate, inflate } from '../../kit/zip.js';
import { uid, local, setLocal } from '../../kit/ui.js';
import { TILE, pack, unpack } from './tiles.js';
import { mk, R } from './engine.js';
export const db = new DB('smudge', 1, d => { d.createObjectStore('docs', { keyPath: 'id' }); for (const s of ['tiles', 'thumbs', 'lapse', 'kv']) d.createObjectStore(s); for (const s of ['shapes', 'brushes', 'palettes']) d.createObjectStore(s, { keyPath: 'id' }); }, d => d.transaction(['kv'], 'readwrite').objectStore('kv').put(Date.now(), 'opened'));
export const prefs = { get: (k, d) => local('smudge', k, d), set: (k, v) => setLocal('smudge', k, v) };
const range = p => IDBKeyRange.bound(p + '/', p + '0', false, true); // '0' follows '/'

// ---- compressing away from the drawing thread
let W, wid = 0; const waits = new Map();
function worker() { if (W !== undefined) return W; try { W = new Worker(new URL('./tiles.worker.js', import.meta.url), { type: 'module' }); W.onmessage = e => { const w = waits.get(e.data.id); if (!w) return; waits.delete(e.data.id); e.data.err ? w.no(new Error(e.data.err)) : w.ok(e.data.r); }; W.onerror = () => { W = null; for (const w of waits.values()) w.no(new Error('worker')); waits.clear(); }; } catch { W = null; } return W; }
async function packOff(jobs) { const w = worker(); if (!w) return pack(jobs); try { return await new Promise((ok, no) => { const id = ++wid; waits.set(id, { ok, no }); setTimeout(() => { if (waits.delete(id)) no(new Error('slow')); }, 15000); w.postMessage({ id, jobs }); }); } catch { return pack(jobs); } }

export const status = { state: 'saved', error: null, on: null }; const say = (s, e = null) => { status.state = s; status.error = e; status.on?.(); };
export const newLayer = o => ({ id: uid(), name: 'Layer', op: 1, blend: 'source-over', vis: true, clip: false, lock: false, alock: false, same: false, ref: false, ...o });
export const newFrame = o => ({ id: uid(), hold: 1, ...o });

export class Doc {
  constructor(m) { this.m = m; this.cels = new Map(); this.undos = []; this.redos = []; this.dirtyMeta = false; this.onstroke = null; this.budget = 420e6; this.busy = Promise.resolve(); this.closed = false; }
  static make({ w, h, title = 'Untitled', bg = '#ffffff', anim = false, fps = 12, folder = null }) { const l = newLayer({ name: 'Layer 1' }), f = newFrame(), t = Date.now(); return { id: uid(), v: 1, title, w, h, bg, bgv: true, made: t, mod: t, layers: [l], frames: [f], fps, loop: 'loop', anim, cl: l.id, cf: 0, folder, strokes: 0, time: 0, onion: { on: anim, before: 2, after: 1, op: .35, tint: true }, guide: { kind: 'none' }, n: 1 }; }
  get w() { return this.m.w; } get h() { return this.m.h; } get layers() { return this.m.layers; } get frames() { return this.m.frames; } get layer() { return this.m.layers.find(l => l.id === this.m.cl) || this.m.layers[this.m.layers.length - 1]; } get frame() { return this.m.frames[this.m.cf] || this.m.frames[0]; }
  // How many layers fit in the memory the iPad allows one page.
  get maxLayers() { return Math.max(6, Math.min(80, Math.floor(this.budget / (this.w * this.h * 4)))); }
  key(l, f) { return this.m.id + '/' + l.id + ':' + (l.same ? '*' : f.id); }
  async open() {
    if (navigator.locks) { const got = await new Promise(ok => { navigator.locks.request('smudge-' + this.m.id, { ifAvailable: true }, l => { ok(!!l); return l ? new Promise(r => { this.unlock = r; }) : null; }).catch(() => ok(true)); }); if (!got) { const e = new Error('This artwork is open in another window.'); e.open = true; throw e; } }
    const keys = await db.tx(['tiles'], 'readonly', st => req(st('tiles').getAllKeys(range(this.m.id)))), L = new Set(this.layers.map(l => l.id)), F = new Set([...this.frames.map(f => f.id), '*']), old = [];
    for (const k of keys) { const i = k.lastIndexOf('/'), c = k.slice(0, i), [l, f] = c.slice(this.m.id.length + 1).split(':'); if (!L.has(l) || !F.has(f)) { old.push(k); continue; } this.rec(c).tiles.add(+k.slice(i + 1)); }
    if (old.length) db.tx(['tiles'], 'readwrite', st => { for (const k of old) st('tiles').delete(k); }).catch(() => {});
    for (const c of this.cels.values()) c.state = 'cold'; return this;
  }
  rec(key) { let c = this.cels.get(key); if (!c) { c = { key, c: null, state: 'blank', tiles: new Set(), dirty: new Set(), ver: 0, used: 0 }; this.cels.set(key, c); } return c; }
  cel(l = this.layer, f = this.frame) { return this.rec(this.key(l, f)); }
  blank(c) { return c.state === 'blank'; }
  // A canvas that is ready to paint on. Throws if the picture has not been read from storage yet.
  live(c) { if (c.state === 'cold' || c.state === 'loading') throw new Error('not loaded'); if (!c.c) { c.c = mk(this.w, this.h); c.state = 'live'; } c.used = performance.now(); return c.c; }
  async load(c) {
    if (c.state === 'blank' || c.state === 'live') { c.used = performance.now(); return c; } if (c.wait) return c.wait; c.state = 'loading';
    c.wait = (async () => { try {
      const recs = await db.tx(['tiles'], 'readonly', async st => { const [k, v] = await Promise.all([req(st('tiles').getAllKeys(range(c.key))), req(st('tiles').getAll(range(c.key)))]); return k.map((x, i) => [+x.slice(x.lastIndexOf('/') + 1), v[i]]); });
      const cv = mk(this.w, this.h), nx = Math.ceil(this.w / TILE); await Promise.all(recs.map(async ([n, r]) => { const x = n % nx * TILE, y = Math.floor(n / nx) * TILE; try { cv.x.putImageData(await unpack(r, Math.min(TILE, this.w - x), Math.min(TILE, this.h - y)), x, y); } catch (e) { console.error(e); this.damaged = true; } }));
      if (c.state === 'loading') { c.c = cv; c.state = 'live'; c.used = performance.now(); } this.trim(c); return c;
    } catch (e) { if (c.state === 'loading') c.state = 'cold'; throw e; } finally { c.wait = null; } })(); return c.wait;
  }
  // While a frame is being read none of its layers may be let go, or it would come out with parts missing.
  async loadFrame(i) { const f = this.frames[i]; if (!f) return; const cs = this.layers.map(l => this.cel(l, f)); for (const c of cs) c.keep = (c.keep || 0) + 1; try { await Promise.all(cs.map(c => this.load(c))); } finally { setTimeout(() => { for (const c of cs) c.keep--; }); } }
  ready(i) { const f = this.frames[i]; return !!f && this.layers.every(l => { const s = this.cel(l, f).state; return s === 'blank' || s === 'live'; }); }
  trim(keep) { const max = Math.max(6, Math.floor(this.budget / (this.w * this.h * 4))), now = new Set(this.layers.map(l => this.cel(l, this.frame))); let live = [...this.cels.values()].filter(c => c.state === 'live'); if (live.length <= max) return; live = live.filter(c => c !== keep && !now.has(c) && !c.dirty.size && !c.saving && !c.pin && !c.keep).sort((a, b) => a.used - b.used); let n = [...this.cels.values()].filter(c => c.state === 'live').length - max; for (const c of live) { if (n-- <= 0) break; this.cool(c); } }
  cool(c) { if (c.c) { c.c.width = c.c.height = 0; c.c = null; } c.state = c.tiles.size ? 'cold' : 'blank'; }

  // ---- changes and undo
  snap(c, r) { r = r ? R.clip(r, this.w, this.h) : [0, 0, this.w, this.h]; if (!r) return null; const w = r[2] - r[0], h = r[3] - r[1]; let img = null; if (c.c) { img = mk(w, h); img.x.drawImage(c.c, -r[0], -r[1]); } return { c, r, img, bytes: w * h * 4 }; }
  meta() { const { layers, frames, bg, bgv, cl, cf, fps, loop } = this.m; return JSON.stringify({ layers, frames, bg, bgv, cl, cf, fps, loop }); }
  // Changes to many frames at once: what they looked like before is kept compressed, and finished frames are written out and let go.
  async settle(s, k) { this.touch(s.c, s.r); s.done = true; s.c.pin = false; if (k < 4) return; await this.squeeze(s); if (k % 6 === 5) { await this.save(); this.trim(); } }
  async squeeze(s) { if (!s.img) return; const w = s.img.width, h = s.img.height; try { const z = await deflate(new Uint8Array(s.img.x.getImageData(0, 0, w, h).data.buffer)); s.z = { z, w, h }; s.bytes = z.length; s.img.width = s.img.height = 0; s.img = null; } catch (e) { console.warn('kept uncompressed', e); } }
  async unsqueeze(s) { if (!s.z) return; const { z, w, h } = s.z, u = await inflate(z), c = mk(w, h); c.x.putImageData(new ImageData(new Uint8ClampedArray(u.buffer, u.byteOffset, u.length), w, h), 0, 0); s.img = c; s.z = null; s.bytes = w * h * 4; }
  touch(c, r) { r = r ? R.clip(r, this.w, this.h) : [0, 0, this.w, this.h]; if (!r) return; const nx = Math.ceil(this.w / TILE); for (let y = Math.floor(r[1] / TILE); y * TILE < r[3]; y++) for (let x = Math.floor(r[0] / TILE); x * TILE < r[2]; x++) c.dirty.add(y * nx + x); c.ver++; this.soon(); }
  // snaps: what the changed areas looked like before. metaBefore: from meta(), when layers or frames changed too.
  commit(label, snaps = [], metaBefore = null) {
    snaps = snaps.filter(Boolean); if (!metaBefore) for (const s of snaps) { const l = this.layers.find(l => l.text && s.c.key.includes('/' + l.id + ':')); if (l) { metaBefore ??= this.meta(); delete l.text; } } const after = metaBefore ? this.meta() : null; if (metaBefore === after) metaBefore = null; if (!snaps.length && !metaBefore) return;
    for (const s of snaps) s.done ? delete s.done : this.touch(s.c, s.r); if (metaBefore) this.dirtyMeta = true; for (const u of this.redos) this.free(u); this.redos = []; this.undos.push({ label, snaps, a: metaBefore, b: metaBefore ? after : null }); this.m.mod = Date.now(); this.dirtyMeta = true; this.soon();
    let n = this.undos.reduce((t, u) => t + u.snaps.reduce((q, s) => q + s.bytes, 0), 0); while (this.undos.length > 1 && (this.undos.length > 250 || n > 240e6)) { const u = this.undos.shift(); n -= u.snaps.reduce((q, s) => q + s.bytes, 0); this.free(u); } this.changed?.();
  }
  free(u) { for (const s of u.snaps) if (s.img) { s.img.width = s.img.height = 0; s.img = null; } else s.z = null; }
  step(from, to, key) { return this.busy = this.busy.catch(() => {}).then(async () => { const u = from.pop(); if (!u) return null; const long = u.snaps.length > 6; let area = null; if (!long) { for (const s of u.snaps) s.c.keep = (s.c.keep || 0) + 1; try { for (const s of u.snaps) { await this.load(s.c); await this.unsqueeze(s); } } catch (e) { from.push(u); throw e; } finally { setTimeout(() => { for (const s of u.snaps) s.c.keep--; }); } }
    if (u.a) { Object.assign(this.m, JSON.parse(key === 'undo' ? u.a : u.b)); this.dirtyMeta = true; }
    for (const [k, s] of u.snaps.entries()) { if (long) try { await this.load(s.c); await this.unsqueeze(s); } catch (e) { console.error(e); continue; } const cv = this.live(s.c), g = cv.x, [x, y, X, Y] = s.r, now = mk(X - x, Y - y); now.x.drawImage(cv, -x, -y); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(x, y, X - x, Y - y); if (s.img) g.drawImage(s.img, x, y); g.restore(); if (s.img) s.img.width = 0; s.img = now; this.touch(s.c, s.r); area = R.join(area, s.r); if (long) { await this.squeeze(s); if (k % 6 === 5) { await this.save(); this.trim(); } } }
    to.push(u); this.m.mod = Date.now(); this.dirtyMeta = true; this.soon(); return { label: u.label, area, meta: !!u.a }; }); }
  undo() { return this.step(this.undos, this.redos, 'undo'); } redo() { return this.step(this.redos, this.undos, 'redo'); }

  // ---- saving
  soon(ms = 260) { this.want = true; if (status.state === 'saved') say('saving'); const now = performance.now(); this.since ??= now; if (ms > 260 && this.due > now) return; /* a relaxed request never holds up one that is already waiting */ this.later(Math.max(0, Math.min(ms, this.since + 1500 - now))); } // quick strokes one after another must not put saving off for long
  later(ms) { clearTimeout(this.t); this.due = performance.now() + ms; this.t = setTimeout(() => { this.due = 0; if (this.hot?.() && performance.now() - this.since < 4000) this.later(60); else this.save(); }, ms); }
  // now: the app is being hidden or closed, so write at once and compress later.
  save(now) { clearTimeout(this.t); this.due = 0; if (now) this.hurry = true; if (this.saving) { this.again = true; if (now) { this.nudge?.(); this.sent?.then(() => { if (this.hurry) this.write(); }); } return this.saving; } this.saving = this.write().finally(() => { this.saving = null; if (this.again) { this.again = false; return this.save(); } }); return this.saving; }
  tidyUp() { const L = this.loose; this.loose = null; if (!L) return; for (const [c, only] of L) if (c.c) { for (const n of only) c.dirty.add(n); this.soon(1200); } }
  async write() {
    const cs = [...this.cels.values()].filter(c => c.dirty.size); if (!cs.length && !this.dirtyMeta) { this.since = null; this.want = false; say('saved'); return true; } say('saving'); const fast = this.hurry; this.hurry = false;
    if (!this.alive()) { await this.recover(); return false; } // never overwrite good tiles with a canvas the system has wiped
    const took = [], jobs = [], nx = Math.ceil(this.w / TILE), dm = this.dirtyMeta; this.dirtyMeta = false; let sent; this.sent = new Promise(r => { sent = r; });
    try {
      for (const c of cs) { const only = [...c.dirty]; c.dirty = new Set(); if (!c.c && c.state !== 'blank') { c.dirty.clear(); continue; } /* not in memory, so what is stored is right */ c.saving = true; took.push([c, only]); if (!c.c) { jobs.push({ key: c.key, gone: only }); continue; }
        // read back row by row, so far-apart changes do not pull in the whole picture
        const rows = new Map(); for (const n of only) { const y = Math.floor(n / nx), x = n % nx, r = rows.get(y) || [x, x]; r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); rows.set(y, r); }
        for (const [y, [a, b]] of rows) { const X = a * TILE, Y = y * TILE, w = Math.min(this.w, (b + 1) * TILE) - X, h = Math.min(this.h, Y + TILE) - Y, d = c.c.x.getImageData(X, Y, w, h); jobs.push({ key: c.key, x: X, y: Y, w, h, W: this.w, H: this.h, buf: d.data.buffer, only }); } }
      const meta = structuredClone(this.m), real = jobs.filter(j => j.buf), raw = () => { (this.loose ||= []).push(...took); return pack(real, true); }, out = await (fast ? raw() : Promise.race([packOff(real), new Promise(r => { this.nudge = r; }).then(raw)])); this.nudge = null; for (const j of jobs) if (j.gone) out.del.push(...j.gone.map(n => j.key + '/' + n));
      await db.tx(['docs', 'tiles'], 'readwrite', st => { sent(); const t = st('tiles'); for (const [k, v] of out.put) t.put(v, k); for (const k of out.del) t.delete(k); st('docs').put(meta); });
      for (const [k] of out.put) { const i = k.lastIndexOf('/'); this.cels.get(k.slice(0, i))?.tiles.add(+k.slice(i + 1)); } for (const k of out.del) { const i = k.lastIndexOf('/'); this.cels.get(k.slice(0, i))?.tiles.delete(+k.slice(i + 1)); }
      for (const [c] of took) c.saving = false; this.since = null; this.trim(); if ([...this.cels.values()].some(c => c.dirty.size) || this.dirtyMeta) this.soon(); else { this.want = false; say('saved'); this.saved?.(); } return true;
    } catch (e) { sent(); console.error(e); for (const [c, only] of took) { c.saving = false; for (const n of only) c.dirty.add(n); } this.dirtyMeta ||= dm; say('error', e); if (!this.closed) { clearTimeout(this.t); this.t = setTimeout(() => this.save(), 5000); } return false; }
  }
  // When iPadOS reclaims graphics memory, canvases silently turn blank. A marked canvas tells us if that happened.
  alive() { if (!Doc.mark) { const c = Doc.mark = mk(520, 520, {}); c.x.fillStyle = '#123456'; c.x.fillRect(0, 0, 520, 520); return true; } try { const d = Doc.mark.x.getImageData(260, 260, 1, 1).data; return d[3] === 255 && Math.abs(d[2] - 0x56) < 3; } catch { return true; } }
  async recover() { console.warn('graphics memory was reclaimed; reading the picture back'); Doc.mark = null; this.alive(); for (const u of [...this.undos, ...this.redos]) this.free(u); this.undos = []; this.redos = []; for (const c of this.cels.values()) { c.dirty.clear(); if (c.c) c.c.width = 0; c.c = null; c.state = c.tiles.size ? 'cold' : 'blank'; } await this.loadFrame(this.m.cf); this.lost?.(); }
  async close() { this.closed = true; await this.busy.catch(() => {}); let ok = await this.save(); for (let k = 0; k < 3 && !ok; k++) { await new Promise(r => setTimeout(r, 400)); ok = await this.save(); } clearTimeout(this.t); if (ok) this.drop(); return ok; }
  drop() { for (const u of [...this.undos, ...this.redos]) this.free(u); this.undos = []; this.redos = []; for (const c of this.cels.values()) if (c.c) { c.c.width = c.c.height = 0; c.c = null; } this.cels.clear(); this.unlock?.(); this.unlock = null; }
}

// ---- the gallery's own operations
export const list = async () => (await db.all('docs')).sort((a, b) => b.mod - a.mod);
export async function destroy(id) { await db.tx(['docs', 'tiles', 'thumbs', 'lapse', 'kv'], 'readwrite', st => { st('kv').delete('ref/' + id); st('docs').delete(id); st('tiles').delete(range(id)); st('lapse').delete(range(id)); st('thumbs').delete(id); }); }
export async function duplicate(id) { const n = uid(); await db.tx(['docs', 'tiles', 'thumbs'], 'readwrite', async st => { const m = await req(st('docs').get(id)), keys = await req(st('tiles').getAllKeys(range(id))); const t = await req(st('thumbs').get(id)); for (const k of keys) { const v = await req(st('tiles').get(k)); st('tiles').put(v, n + k.slice(id.length)); } const c = { ...m, id: n, title: m.title + ' copy', mod: Date.now(), made: Date.now() }; st('docs').put(c); if (t) st('thumbs').put(t, n); }); return n; }
export const putMeta = m => db.put('docs', m);
