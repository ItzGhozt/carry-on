// Pictures are saved in 256-pixel tiles. Only tiles that changed are written, and empty ones are removed.
import { deflate, inflate } from '../../kit/zip.js';
export const TILE = 256;
// Instant packing for when there is no time to compress: repeated pixels become a count. Null when that would not make it smaller.
export function runs(t) {
  const o = new Uint32Array(t.length); let n = 0, i = 0; const L = t.length;
  while (i < L) { let e = i + 1; while (e < L && t[e] === t[i]) e++; if (e - i > 2) { if (n + 2 > L) return null; o[n++] = (e - i) * 2; o[n++] = t[i]; i = e; continue; }
    const s = i; i = e; while (i < L && !(i + 2 < L && t[i] === t[i + 1] && t[i] === t[i + 2])) i++; if (n + 1 + i - s > L) return null; o[n++] = (i - s) * 2 + 1; o.set(t.subarray(s, i), n); n += i - s; }
  return o.slice(0, n).buffer;
}
export function unruns(b, len) { const u = new Uint32Array(b), o = new Uint32Array(len); let i = 0, n = 0; while (i < u.length) { const c = u[i] >>> 1; if (!c || n + c > len || i + 1 + (u[i] & 1 ? c : 1) > u.length) throw new Error('This tile is damaged'); if (u[i++] & 1) { o.set(u.subarray(i, i + c), n); i += c; } else o.fill(u[i++], n, n + c); n += c; } if (n !== len) throw new Error('This tile is damaged'); return new Uint8Array(o.buffer); }
export async function pack(jobs, fast) { // jobs: { key, x, y, w, h, buf, W, H } where x,y,w,h follow tile edges. fast: no slow compression, for when the app is about to be closed
  const put = [], del = [];
  for (const j of jobs) { const src = new Uint32Array(j.buf), nx = Math.ceil(j.W / TILE); for (let ty = Math.floor(j.y / TILE); ty * TILE < j.y + j.h; ty++) for (let tx = Math.floor(j.x / TILE); tx * TILE < j.x + j.w; tx++) {
    const n = ty * nx + tx; if (j.only && !j.only.includes(n)) continue; const w = Math.min(TILE, j.W - tx * TILE), h = Math.min(TILE, j.H - ty * TILE), t = new Uint32Array(w * h), ox = tx * TILE - j.x, oy = ty * TILE - j.y; let any = 0;
    for (let y = 0; y < h; y++) { const o = (oy + y) * j.w + ox; for (let x = 0; x < w; x++) { const v = src[o + x]; if (v & 0xff000000) { t[y * w + x] = v; any = 1; } } }
    const k = j.key + '/' + n; if (!any) { del.push(k); continue; } const u = new Uint8Array(t.buffer); let z = null; if (!fast) try { z = await deflate(u); } catch {} put.push([k, z && z.length < u.length ? { z: z.buffer.byteLength === z.length ? z.buffer : z.slice().buffer } : (z = runs(t)) ? { q: z } : { r: t.buffer }]);
  } }
  return { put, del };
}
export async function unpack(rec, w, h) { const u = rec.z ? await inflate(new Uint8Array(rec.z)) : rec.q ? unruns(rec.q, w * h) : new Uint8Array(rec.r); if (u.length !== w * h * 4) throw new Error('This tile is damaged'); return new ImageData(new Uint8ClampedArray(u.buffer, u.byteOffset, u.length), w, h); }
