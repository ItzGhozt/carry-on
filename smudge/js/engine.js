// Turns Pencil samples into paint. A stroke is built on its own see-through sheet (S), then laid onto the layer,
// so opacity, paper grain, selections and blend modes act on the stroke as a whole.
import { shape, rng } from './brushes.js';
const PI = Math.PI, HALF = PI / 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export const mk = (w, h, o) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', o); c.x = x; return c; };
export const hex = c => { const v = parseInt(c.slice(1, 7), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
export const toHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function toHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const m = Math.max(r, g, b), d = m - Math.min(r, g, b); let H = 0; if (d) H = m === r ? ((g - b) / d) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(H / 6 + 1) % 1, m ? d / m : 0, m]; }
export function fromHsv(h, s, v) { h = (h % 1 + 1) % 1 * 6; const f = n => { const k = (n + h) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255; }; return [f(5), f(3), f(1)]; }

// ---- rectangles: [x0, y0, x1, y1]
export const R = { empty: () => [1e9, 1e9, -1e9, -1e9], add: (r, x, y, p = 0) => { if (x - p < r[0]) r[0] = x - p; if (y - p < r[1]) r[1] = y - p; if (x + p > r[2]) r[2] = x + p; if (y + p > r[3]) r[3] = y + p; return r; }, join: (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], clip: (r, w, h) => { if (!r) return null; const q = [Math.max(0, Math.floor(r[0]) - 1), Math.max(0, Math.floor(r[1]) - 1), Math.min(w, Math.ceil(r[2]) + 1), Math.min(h, Math.ceil(r[3]) + 1)]; return q[2] > q[0] && q[3] > q[1] ? q : null; } };
export const copyRect = (g, src, r) => { const w = r[2] - r[0], h = r[3] - r[1]; g.drawImage(src, r[0], r[1], w, h, r[0], r[1], w, h); };

// ---- tinted tips, kept at several sizes so small brushes stay smooth
const tints = new Map(); let tintN = 0;
const mips = new Map();
function mip(id, lvl) { const k = id + '|' + lvl; let m = mips.get(k); if (m) return m; const s = shape(id) || shape('round'); if (!lvl) m = s; else { const p = mip(id, lvl - 1), w = Math.max(1, p.w >> 1), h = Math.max(1, p.h >> 1), a = new Uint8ClampedArray(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * p.w + x * 2, r = x * 2 + 1 < p.w ? 1 : 0, d = y * 2 + 1 < p.h ? p.w : 0; a[y * w + x] = (p.a[i] + p.a[i + r] + p.a[i + d] + p.a[i + d + r]) / 4; } m = { a, w, h }; } mips.set(k, m); return m; }
export const forgetTip = id => { for (const m of [mips, tints]) for (const k of [...m.keys()]) if (k.startsWith(id + '|')) m.delete(k); };
function tinted(id, px, rgb) {
  const s = shape(id) || shape('round'), big = Math.max(s.w, s.h); let lvl = 0; while (lvl < 7 && big >> (lvl + 1) >= px) lvl++;
  const q = (rgb[0] & 0xfc) << 16 | (rgb[1] & 0xfc) << 8 | rgb[2] & 0xfc, exact = Math.round(rgb[0]) << 16 | Math.round(rgb[1]) << 8 | Math.round(rgb[2]); const key = id + '|' + lvl + '|' + (tintN > 300 ? q : exact); let t = tints.get(key); if (t) return t;
  const m = mip(id, lvl), c = mk(m.w, m.h), d = c.x.createImageData(m.w, m.h), D = d.data; for (let k = 0; k < m.a.length; k++) { D[k * 4] = rgb[0]; D[k * 4 + 1] = rgb[1]; D[k * 4 + 2] = rgb[2]; D[k * 4 + 3] = m.a[k]; } c.x.putImageData(d, 0, 0);
  if (tints.size > 500) { tints.clear(); tintN = 0; } tints.set(key, c); tintN++; return c;
}
const grains = new Map();
export function grainPattern(ctx, b, k = 1) {
  const key = b.grain + '|' + Math.round((b.gdepth ?? 1) * 50) + '|' + !!b.ginv; let c = grains.get(key);
  if (!c) { const s = shape(b.grain.includes(':') ? b.grain : 'g:' + b.grain) || shape('g:paper'), d = b.gdepth ?? 1; c = mk(s.w, s.h); const m = c.x.createImageData(s.w, s.h); for (let i = 0; i < s.a.length; i++) m.data[i * 4 + 3] = 255 * (1 - d) + (b.ginv ? 255 - s.a[i] : s.a[i]) * d; c.x.putImageData(m, 0, 0); if (grains.size > 24) grains.clear(); grains.set(key, c); }
  const p = ctx.createPattern(c, 'repeat'), z = (b.gscale || 1) * k * 256 / Math.max(c.width, c.height); p.setTransform?.(new DOMMatrix([z, 0, 0, z, 0, 0])); return p;
}

// ---- convex hull of two outlines, for clean ink
function hull(P) { P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []; for (const p of P) { while (lo.length > 1 && c(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length > 1 && c(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } lo.pop(); up.pop(); return lo.concat(up); }
function blob(x, y, r, round, ang) { const n = clamp(Math.ceil(r * 1.1) + 8, 10, 40), out = [], c = Math.cos(ang), s = Math.sin(ang), ry = Math.max(.25, r * round); for (let k = 0; k < n; k++) { const a = k / n * 2 * PI, u = Math.cos(a) * r, v = Math.sin(a) * ry; out.push([x + u * c - v * s, y + u * s + v * c]); } return out; }

export class Stroke {
  // o: { size(px), op, color, seed, syms:[[a,b,c,d,e,f]], S:canvas, scale, pick(x,y)->[r,g,b,a]|null, assist(x,y,first)->[x,y] }
  constructor(b, o) { this.b = b; this.o = o; this.g = o.S.x; this.w = o.S.width; this.h = o.S.height; this.raw = []; this.reset(); this.all = null; }
  reset() { this.r = rng(this.o.seed || 1); this.q = null; this.path = []; this.dabs = []; this.hulls = []; this.cen = []; this.len = 0; this.acc = 0; this.ink = null; this.load = null; this.dirA = null; this.rgb = hex(this.o.color); this.fill = this.b.glow ? toHex(...this.rgb.map(v => v + (255 - v) * .78)) : this.o.color; this.hsv = toHsv(...this.rgb); this.n = 0; this.pix = null; }
  clear() { if (this.all) { const r = R.clip(this.all, this.w, this.h); if (r) this.g.clearRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); } }
  // Raw samples are kept, so a stroke can be replayed when it is straightened or tapered.
  add(pts, live = true) { let d = null; for (const s of pts) { if (live) this.raw.push(s); d = R.join(d, this.feed(s)); } return this.paint(d); }
  feed(s) {
    let x = s.x, y = s.y; /* steadying may trail the Pencil by a few points of the screen, never more, so fast curves are not cut short */ if (this.o.assist) [x, y] = this.o.assist(x, y, !this.q);
    const b = this.b, sm = this.o.smooth ?? b.smooth; const p = s.p;
    if (!this.q) { this.q = { x, y, p, alt: s.alt, az: s.az, roll: s.roll, t: s.t }; this.path = [{ ...this.q }]; this.start = { ...this.q }; return null; }
    const q = this.q, dt = clamp(s.t - q.t, 1, 40), lag = Math.hypot(x - q.x, y - q.y), far = (5 + sm * sm * 90) * (this.o.scale || 1), k = sm > 0 ? Math.max(1 - Math.exp(-dt / (sm * sm * 170 + .01)), lag > far ? 1 - far / lag : 0) : 1, kp = 1 - Math.exp(-dt / 9); q.x += (x - q.x) * k; q.y += (y - q.y) * k; q.p += (p - q.p) * kp; q.alt += (s.alt - q.alt) * kp; q.az = s.az; q.roll = s.roll; q.t = s.t; this.end = { ...q, x, y, p, alt: s.alt };
    return this.go({ ...q });
  }
  go(n) { // curve through midpoints, so corners stay round but lines stay true
    const P = this.path, a = P[P.length - 1]; if (Math.hypot(n.x - a.x, n.y - a.y) < .35 * (this.o.scale || 1)) { a.p = Math.max(a.p, n.p); return null; }
    P.push(n); const k = P.length; let d = null; if (k === 2) { const m = mid(P[0], n); d = this.line(P[0], P[0], m); this.m = m; } else { const m = mid(P[k - 2], n); d = this.line(this.m, P[k - 2], m); this.m = m; } return d;
  }
  line(a, c, e) { // quadratic a -> e, control c
    const L = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(e.x - c.x, e.y - c.y), n = Math.max(1, Math.ceil(L / 2)); let d = null, px = a.x, py = a.y, pp = a; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, x = u * u * a.x + 2 * u * t * c.x + t * t * e.x, y = u * u * a.y + 2 * u * t * c.y + t * t * e.y, q = { x, y, p: lerp(a.p, e.p, t), alt: lerp(a.alt, e.alt, t), az: e.az, roll: e.roll }; d = R.join(d, this.step(pp, q)); pp = q; } return d;
  }
  step(a, e) { // walk one short piece, dropping dabs at even distances
    const L = Math.hypot(e.x - a.x, e.y - a.y); let d = null; if (L < 1e-6) return this.n ? null : this.dab(e); const dir = Math.atan2(e.y - a.y, e.x - a.x); this.dirA = this.dirA === null ? dir : this.dirA + turn(dir - this.dirA) * Math.min(1, L / Math.max(3, this.o.size * .25));
    if (!this.n) d = this.dab(a); let at = 0; for (;;) { const need = this.gap - this.acc; if (at + need > L) { this.acc += L - at; break; } at += need; this.len += need; this.acc = 0; const t = at / L; d = R.join(d, this.dab({ x: lerp(a.x, e.x, t), y: lerp(a.y, e.y, t), p: lerp(a.p, e.p, t), alt: lerp(a.alt, e.alt, t), az: e.az, roll: e.roll })); } return d;
  }
  dab(s) {
    const b = this.b, o = this.o, first = !this.n++; let p = Math.pow(clamp(s.p, 0, 1), b.pcurve || 1); let z = o.size;
    if (b.psize) z *= lerp(1, .06 + 1.25 * p, b.psize); let fl = b.flow; if (b.pflow) fl *= lerp(1, clamp(p * 1.7, 0, 1), b.pflow);
    const tl = clamp((1.02 - s.alt) / .72, 0, 1); if (tl && b.tsize) { z *= 1 + b.tsize * 5 * tl * tl; } if (tl && b.tflow) fl *= 1 - b.tflow * tl;
    if (b.tin) z *= Math.max(.05, Math.pow(clamp(this.len / (b.tin * o.size * 9 + 1), 0, 1), .75)); z = Math.max(z, b.kind === 'ink' ? .5 : .8);
    let an = b.ang * PI / 180; if (b.follow === 'dir') an += this.dirA || 0; else if (b.follow === 'az') an += s.az; else if (b.follow === 'roll') an += o.roll ? s.roll * PI / 180 : b.rf === 'dir' ? this.dirA || 0 : 0;
    this.gap = b.kind === 'ink' ? clamp(z * .12, .7, 8) : b.kind === 'pixel' ? .5 : Math.max(.6, b.space * z * (b.round < .6 ? .6 : 1));
    const D = { x: s.x, y: s.y, z, an, fl, at: this.len, rgb: this.rgb };
    if (b.kind === 'ink') return this.inkDab(D, first); if (b.kind === 'pixel') return this.pixDab(D);
    let d = null; const cnt = Math.max(1, Math.round(b.count)); for (let k = 0; k < cnt; k++) {
      const r = this.r, q = { ...D }; if (b.jsize) q.z *= 1 - b.jsize * r(); if (b.jang) q.an += (r() - .5) * 2 * PI * b.jang; if (b.jflow) q.fl *= 1 - b.jflow * r(); if (b.scatter) { const a = r() * 2 * PI, l = Math.sqrt(r()) * b.scatter * o.size; q.x += Math.cos(a) * l; q.y += Math.sin(a) * l; }
      if (b.mix && o.pick) q.rgb = this.mixed(q); if (b.jh || b.js || b.jb) { const c = q.rgb === this.rgb ? this.hsv : toHsv(...q.rgb), n = v => (Math.round(r() * 6) / 3 - 1) * v; q.rgb = fromHsv(c[0] + n(b.jh || 0), clamp(c[1] + n(b.js || 0), 0, 1), clamp(c[2] + n(b.jb || 0), 0, 1)); }
      this.dabs.push(q); d = R.join(d, this.stamp(q));
    } return d;
  }
  mixed(q) { const c = this.o.pick(q.x, q.y); this.load ??= [...this.rgb]; const L = this.load, k = this.b.mix; if (c && c[3] > 8) { const f = c[3] / 255 * k * .16; for (let i = 0; i < 3; i++) L[i] += (c[i] - L[i]) * f; } const back = .02 * (1 - k * .8); for (let i = 0; i < 3; i++) L[i] += (this.rgb[i] - L[i]) * back; return [Math.round(L[0] / 3) * 3, Math.round(L[1] / 3) * 3, Math.round(L[2] / 3) * 3]; }
  stamp(q) {
    const g = this.g, b = this.b, t = tinted(b.tip, q.z, q.rgb), big = Math.max(t.width, t.height), w = q.z * t.width / big, h = q.z * t.height / big * b.round, pad = Math.hypot(w, h) / 2 + 1; let d = null; g.globalAlpha = clamp(q.fl, 0, 1); g.globalCompositeOperation = b.blend === 'lighter' ? 'lighter' : 'source-over';
    for (const m of this.o.syms) { const x = m[0] * q.x + m[2] * q.y + m[4], y = m[1] * q.x + m[3] * q.y + m[5]; if (x < -pad || y < -pad || x > this.w + pad || y > this.h + pad) continue; const c = Math.cos(q.an), s = Math.sin(q.an); g.setTransform(m[0] * c + m[2] * s, m[1] * c + m[3] * s, -m[0] * s + m[2] * c, -m[1] * s + m[3] * c, x, y); g.drawImage(t, -w / 2, -h / 2, w, h); d = R.add(d || R.empty(), x, y, pad); }
    g.setTransform(1, 0, 0, 1, 0, 0); return d;
  }
  pixDab(q) { const g = this.g, s = Math.max(1, Math.round(this.o.size)); let d = null; this.pix ??= new Set(); g.fillStyle = this.o.color; g.globalAlpha = 1; for (const m of this.o.syms) { const x = Math.floor(m[0] * q.x + m[2] * q.y + m[4] - (s - 1) / 2), y = Math.floor(m[1] * q.x + m[3] * q.y + m[5] - (s - 1) / 2), k = x + ',' + y; if (this.pix.has(k)) continue; this.pix.add(k); g.fillRect(x, y, s, s); d = R.join(d, [x, y, x + s, y + s]); } return d; }
  inkDab(q, first) {
    const b = this.b; let d = null; const now = this.o.syms.map(m => { const x = m[0] * q.x + m[2] * q.y + m[4], y = m[1] * q.x + m[3] * q.y + m[5], fx = m[0] * m[3] - m[1] * m[2] < 0, a = Math.atan2(m[1], m[0]); return [x, y, q.z / 2, (fx ? -q.an : q.an) + a]; });
    now.forEach((n, k) => { const c = blob(n[0], n[1], n[2], b.round, n[3]), pr = this.ink?.[k], P = hull(pr && !first ? [...pr, ...c] : [...c]), r = R.empty(); for (const v of P) R.add(r, v[0], v[1], 1); this.hulls.push({ P, r, at: q.at }); this.cen.push(n); d = R.join(d, r); now[k] = c; }); this.ink = now; return d;
  }
  // Ink is refilled as one shape inside the changed area, so overlaps never darken or roughen the edge.
  fillInk(r) { const g = this.g; r = R.clip(r, this.w, this.h); if (!r) return; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.beginPath(); g.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.clip(); g.clearRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.beginPath(); for (const H of this.hulls) { if (H.r[0] > r[2] || H.r[2] < r[0] || H.r[1] > r[3] || H.r[3] < r[1]) continue; const P = H.P; g.moveTo(P[0][0], P[0][1]); for (let k = 1; k < P.length; k++) g.lineTo(P[k][0], P[k][1]); g.closePath(); } g.fillStyle = this.fill; g.fill(); g.restore(); }
  paint(d) { if (!d) return null; if (this.b.kind === 'ink') this.fillInk(d); this.all = R.join(this.all, d); return R.clip(d, this.w, this.h); }
  // Finish: catch up with the Pencil, taper the end.
  finish() {
    let d = null; if (this.q && !this.n && this.path.length === 1) d = this.dab({ ...this.q, p: Math.max(this.q.p, .35) }); else if (this.end && this.m) { const e = this.end, P = this.path[this.path.length - 1]; d = this.line(this.m, P, e); }
    d = this.paint(d); const T = this.b.tout * this.o.size * 9; if (this.b.tout && this.len > this.o.size * .8) d = R.join(d, this.taper(Math.min(T, this.len * .5))); return d;
  }
  taper(T) {
    const f = at => Math.max(.04, Math.pow(clamp((this.len - at) / T, 0, 1), .75));
    if (this.b.kind === 'ink') { // rebuild the last pieces from thinner outlines
      const n = this.o.syms.length, H = this.hulls, k0 = H.findIndex(h => this.len - h.at < T); if (k0 < 0) return null; const s = k0 - k0 % n, one = (i, z) => { const c = this.cen[i]; return blob(c[0], c[1], c[2] * z, this.b.round, c[3]); };
      const pv = []; for (let k = 0; k < n; k++) pv[k] = s >= n ? one(s - n + k, 1) : null; let r = null;
      for (let i = s; i < H.length; i++) { r = R.join(r, H[i].r); const c = one(i, f(H[i].at)), p = pv[i % n]; H[i].P = hull(p ? [...p, ...c] : [...c]); pv[i % n] = c; }
      this.fillInk(r); return R.clip(r, this.w, this.h);
    }
    if (this.dabs.length > 6000) return null; this.clear(); for (const q of this.dabs) { if (this.len - q.at < T) q.z = Math.max(.6, q.z * f(q.at)); this.stamp(q); } return R.clip(this.all, this.w, this.h);
  }
  replay(samples) { this.clear(); const old = this.all; this.reset(); this.all = null; let d = null; for (const s of samples) d = R.join(d, this.feed(s)); d = this.paint(d); return R.clip(R.join(old, d), this.w, this.h); }
}
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2, alt: (a.alt + b.alt) / 2, az: b.az, roll: b.roll }), turn = a => { while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; };
