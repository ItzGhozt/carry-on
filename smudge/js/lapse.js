// Time-lapse: a small picture is kept after every few strokes. When there are too many, every other one is let go.
import { req } from '../../kit/db.js';
import { db, prefs } from './doc.js';
import { mk } from './engine.js';
import { shrink } from './comp.js';
const range = p => IDBKeyRange.bound(p + '/', p + '0', false, true), MAX = 480, last = new Map();
export async function frames(id, countOnly) { return db.tx(['lapse'], 'readonly', st => req(countOnly ? st('lapse').count(range(id)) : st('lapse').getAll(range(id)))); }
export async function record(S) {
  if (!prefs.get('lapse', true) || S.dead || S.act || S.busyLapse) return; const d = S.doc, C = S.comp; if (d.m.anim || C.over.size || C.live) return; const n = d.m.strokes, was = last.get(d.m.id) ?? -99; if (n - was < 2) return; last.set(d.m.id, n); S.busyLapse = true;
  try { const z = Math.min(1, 1080 / Math.max(d.w, d.h)), m = mk(Math.max(2, Math.round(d.w * z)), Math.max(2, Math.round(d.h * z))), t = mk(m.width, m.height); shrink(t.x, C.C, m.width, m.height); m.x.fillStyle = '#fff'; m.x.fillRect(0, 0, m.width, m.height); m.x.drawImage(t, 0, 0); t.width = 0; const b = await new Promise(r => m.toBlob(r, 'image/jpeg', .8)); m.width = 0; if (!b) return; const buf = await b.arrayBuffer(); await db.tx(['lapse'], 'readwrite', async st => { const s = st('lapse'), keys = await req(s.getAllKeys(range(d.m.id))); const i = keys.length ? +keys[keys.length - 1].slice(-8) + 1 : 0; s.put({ b: buf, t: 'image/jpeg' }, d.m.id + '/' + String(i).padStart(8, '0')); if (keys.length >= MAX) keys.forEach((k, q) => { if (q % 2) s.delete(k); }); }); }
  catch (e) { console.warn('time-lapse', e); } finally { S.busyLapse = false; }
}
export const forget = id => db.tx(['lapse'], 'readwrite', st => { st('lapse').delete(range(id)); });
