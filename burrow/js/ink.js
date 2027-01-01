// Ink: how pen input becomes strokes, and how every item on a page is drawn, hit-tested and moved.
// All coordinates are in points (1/72 inch), the same unit PDFs use. Items are never edited in place;
// a change always makes a new object, so undo and page history can keep references safely.
import { uid } from '../../kit/ui.js';

export const PENS = {
  fountain: { name: 'Fountain', min: .42, gamma: .75, speed: .22 },
  ball: { name: 'Ballpoint', min: .82, gamma: .8, speed: 0 },
  brush: { name: 'Brush', min: .08, gamma: 1.15, speed: .12, max: 1.7 },
  nib: { name: 'Italic nib', min: .8, gamma: 1, speed: 0, nib: 1 },
  pencil: { name: 'Pencil', min: .55, gamma: .9, speed: 0, tilt: 1 },
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;

// Collects live input. Each stored point is x, y, r where r scales half the pen width.
export class Stroke {
  constructor(o) { this.o = o; this.pts = []; this.raw = []; this.sx = 0; this.sy = 0; this.sr = 0; this.len = 0; this.last = null; this.at = Date.now(); }
  radius(s, dist, dt) {
    const o = this.o; if (o.tool === 'hl') return 1;
    const P = PENS[o.style] || PENS.ball; if (!s.pen) { const v = dist / Math.max(1, dt); return P.speed ? clamp(1.05 - v * P.speed * 1.4, .6, 1.05) : 1; }
    const press = Math.pow(clamp(s.p * (o.feel || 1) * 1.5, 0, 1), P.gamma); let r = lerp(P.min, P.max || 1.12, press);
    if (P.speed) r *= clamp(1.06 - (dist / Math.max(1, dt)) * P.speed, .62, 1.06);
    if (P.tilt) { const lean = clamp((1.05 - s.alt) / .75, 0, 1); r *= 1 + lean * 6; }
    if (P.nib) { const a = Math.atan2(s.y - this.py, s.x - this.px), nib = -Math.PI / 4 + (s.roll || 0) * Math.PI / 180; const d = dist > .05 ? Math.abs(Math.sin(a - nib)) : this.nibD ?? .6; this.nibD = d; r *= .22 + .95 * d; }
    return r;
  }
  add(s) {
    if (!this.pts.length) { this.px = s.x; this.py = s.y; this.sx = s.x; this.sy = s.y; const r0 = this.radius(s, 0, 1); this.sr = this.o.style === 'brush' ? r0 * .5 : r0 * .85; this.pts.push(s.x, s.y, this.sr); this.last = s; return; }
    const px = this.px, py = this.py, d = Math.hypot(s.x - px, s.y - py), dt = s.t - this.last.t;
    // Steadied by time, not by number of reports, so a Pencil that reports often does not leave a shakier line. Strong while the tip is slow,
    // which is where a tremble shows, and nearly off in fast curves, so letters keep their shape.
    const sm = clamp(this.o.smooth ?? .35, 0, .92), sec = clamp(dt, 1, 40) / 1000, e = 1 - Math.exp(-sec / .035); this.vx = lerp(this.vx || 0, (s.x - px) / sec, e); this.vy = lerp(this.vy || 0, (s.y - py) / sec, e); const k = sm ? 1 - Math.exp(-sec * 2 * Math.PI * (.68 / (sm * sm + .04) + Math.hypot(this.vx, this.vy) * .036 / (sm + .12))) : 1;
    const r = this.radius(s, d, dt); this.px = s.x; this.py = s.y; this.last = s;
    this.sx = lerp(this.sx, s.x, k); this.sy = lerp(this.sy, s.y, k); this.sr = lerp(this.sr, r, 1 - Math.exp(-sec / .024));
    this.push(this.sx, this.sy, this.sr);
  }
  push(x, y, r) {
    const p = this.pts, n = p.length, d = Math.hypot(x - p[n - 3], y - p[n - 2]);
    if (d < .28) { if (r > p[n - 1]) p[n - 1] = r; return; }
    this.len += d; p.push(x, y, r);
  }
  finish(s) { if (s && this.last) { const r = this.sr; this.push(s.x, s.y, r * (this.o.style === 'brush' ? .4 : .92)); } return this; }
  item(extra) {
    const o = this.o; return { t: 's', id: uid(), tool: o.tool, st: o.style, c: o.color, w: o.width, d: o.dash || 0, at: this.at, dur: Date.now() - this.at, p: Float32Array.from(this.pts), ...extra };
  }
}
export function lineStroke(proto, pts) { // straight or shaped ink with evenly spaced points, so the eraser can cut it anywhere
  const out = [], r = 1; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1]; out.push(a[0], a[1], r); if (!b) break; const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4); for (let k = 1; k < n; k++) out.push(lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n), r); }
  return { ...proto, id: uid(), p: Float32Array.from(out) };
}

// ---- geometry ---------------------------------------------------------------------------------
const boxes = new WeakMap(), paths = new WeakMap();
export function corners(i) { const cx = i.x + i.w / 2, cy = i.y + i.h / 2, c = Math.cos(i.r || 0), s = Math.sin(i.r || 0); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * i.w / 2, y = b * i.h / 2; return [cx + x * c - y * s, cy + x * s + y * c]; }); }
export function outlinePts(i) {
  if (i.t === 'shape') { if (i.k === 'ellipse') { const o = [], c = Math.cos(i.r || 0), s = Math.sin(i.r || 0); for (let k = 0; k < 48; k++) { const a = k / 48 * 2 * Math.PI, x = Math.cos(a) * i.rx, y = Math.sin(a) * i.ry; o.push([i.cx + x * c - y * s, i.cy + x * s + y * c]); } return o; } return i.pts; }
  if (i.t === 'tape') return [i.a, i.b];
  return corners(i);
}
export function bbox(i) {
  let b = boxes.get(i); if (b) return b;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, pad = 1;
  if (i.t === 's') { const p = i.p; let mr = 0; for (let k = 0; k < p.length; k += 3) { const x = p[k], y = p[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (p[k + 2] > mr) mr = p[k + 2]; } pad = i.w / 2 * Math.max(1, mr) + 1; }
  else { for (const [x, y] of outlinePts(i)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } pad = i.t === 'tape' ? i.w / 2 + 1 : i.t === 'shape' ? i.w / 2 + (i.k === 'arrow' ? i.w * 3 + 6 : 1) : 2; }
  b = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 }; boxes.set(i, b); return b;
}
export const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const union = (a, b) => !a ? b : !b ? a : (x => ({ x, y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) }))(Math.min(a.x, b.x));
export const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
export const inPoly = (x, y, P) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r; } return r; };
export function hitItem(i, x, y, tol) {
  const b = bbox(i); if (x < b.x - tol || y < b.y - tol || x > b.x + b.w + tol || y > b.y + b.h + tol) return false;
  if (i.t === 's') { const p = i.p, w = i.w / 2; if (p.length === 3) return Math.hypot(x - p[0], y - p[1]) <= tol + w; for (let k = 3; k < p.length; k += 3) if (segDist(x, y, p[k - 3], p[k - 2], p[k], p[k + 1]) <= tol + w * p[k + 2]) return true; return false; }
  if (i.t === 'tape') return segDist(x, y, ...i.a, ...i.b) <= i.w / 2 + tol;
  if (i.t === 'shape') { const P = outlinePts(i), closed = i.k !== 'line' && i.k !== 'arrow'; if (closed && i.f && inPoly(x, y, P)) return true; for (let k = closed ? 0 : 1; k < P.length; k++) { const a = P[(k + P.length - 1) % P.length]; if (segDist(x, y, ...a, ...P[k]) <= tol + i.w / 2) return true; } return false; }
  return inPoly(x, y, corners(i));
}
export function inLasso(i, P) {
  if (i.t === 's') { const p = i.p; let n = 0, m = 0; const step = Math.max(1, Math.floor(p.length / 3 / 60)) * 3; for (let k = 0; k < p.length; k += step) { m++; if (inPoly(p[k], p[k + 1], P)) n++; } return n / m >= .55; }
  if (i.t === 'tape') return inPoly((i.a[0] + i.b[0]) / 2, (i.a[1] + i.b[1]) / 2, P);
  const O = outlinePts(i), cx = O.reduce((a, q) => a + q[0], 0) / O.length, cy = O.reduce((a, q) => a + q[1], 0) / O.length; return inPoly(cx, cy, P) || O.every(q => inPoly(q[0], q[1], P));
}
// m = { s: scale, a: angle, cx, cy: pivot, dx, dy }
export function moved(i, m, keepId = true) {
  const c = Math.cos(m.a || 0) * (m.s ?? 1), s = Math.sin(m.a || 0) * (m.s ?? 1), k = m.s ?? 1, cx = m.cx || 0, cy = m.cy || 0;
  const q = (x, y) => [cx + (x - cx) * c - (y - cy) * s + (m.dx || 0), cy + (x - cx) * s + (y - cy) * c + (m.dy || 0)];
  const o = { ...i, id: keepId ? i.id : uid() };
  if (i.t === 's') { const p = new Float32Array(i.p.length); for (let n = 0; n < p.length; n += 3) { const [x, y] = q(i.p[n], i.p[n + 1]); p[n] = x; p[n + 1] = y; p[n + 2] = i.p[n + 2]; } o.p = p; o.w = i.w * k; }
  else if (i.t === 'tape') { o.a = q(...i.a); o.b = q(...i.b); o.w = i.w * k; }
  else if (i.t === 'shape') { o.w = i.w * k; if (i.k === 'ellipse') { [o.cx, o.cy] = q(i.cx, i.cy); o.rx = i.rx * k; o.ry = i.ry * k; o.r = (i.r || 0) + (m.a || 0); } else o.pts = i.pts.map(p => q(...p)); }
  else { const [x, y] = q(i.x + i.w / 2, i.y + i.h / 2); o.w = i.w * k; o.h = i.h * k; o.x = x - o.w / 2; o.y = y - o.h / 2; o.r = (i.r || 0) + (m.a || 0); if (i.t === 'text') o.size = i.size * k; }
  return o;
}
// Precision eraser: removes only the part of a stroke under the eraser and keeps the rest as separate strokes.
export function cut(i, x, y, rad) {
  if (i.t !== 's') return null; const p = i.p, runs = []; let run = [], hit = false; const w = i.w / 2 * .6 + rad;
  if (!hitItem(i, x, y, rad)) return null;
  for (let k = 0; k < p.length; k += 3) {
    if (run.length || k) { const a = k - 3, d = Math.hypot(p[k] - p[a], p[k + 1] - p[a + 1]), n = Math.floor(d / 1.5); for (let q = 1; q < n; q++) { const t = q / n, X = lerp(p[a], p[k], t), Y = lerp(p[a + 1], p[k + 1], t); if (Math.hypot(X - x, Y - y) <= w) { hit = true; if (run.length) { runs.push(run); run = []; } } else run.push(X, Y, lerp(p[a + 2], p[k + 2], t)); } }
    if (Math.hypot(p[k] - x, p[k + 1] - y) <= w) { hit = true; if (run.length) { runs.push(run); run = []; } } else run.push(p[k], p[k + 1], p[k + 2]);
  }
  if (run.length) runs.push(run); if (!hit) return null;
  return runs.filter(r => r.length >= 6).map(r => ({ ...i, id: uid(), p: Float32Array.from(r) }));
}

// ---- outlines ---------------------------------------------------------------------------------
// Returns a list of path commands: ['M',x,y] ['L',x,y] ['Q',cx,cy,x,y] ['Z'] and round joints as [x,y,r].
export function outline(i) {
  const p = i.p, n = p.length / 3, hw = i.w / 2, dots = []; if (n === 1 || !hasLength(p)) return { cmds: null, dots: [[p[0], p[1], Math.max(.3, hw * Math.max(p[2], .75))]] };
  const L = [], R = []; let pa = null;
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1) * 3, b = Math.min(n - 1, k + 1) * 3, q = k * 3; let dx = p[b] - p[a], dy = p[b + 1] - p[a + 1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const r = Math.max(.12, hw * p[q + 2]); L.push([p[q] + dy * r, p[q + 1] - dx * r]); R.push([p[q] - dy * r, p[q + 1] + dx * r]);
    if (k) { const ang = Math.atan2(p[q + 1] - p[q - 2], p[q] - p[q - 3]); if (pa !== null) { let t = Math.abs(ang - pa); if (t > Math.PI) t = 2 * Math.PI - t; if (t > .6) dots.push([p[q - 3], p[q - 2], Math.max(.12, hw * p[q - 1])]); } pa = ang; }
  }
  dots.push([p[0], p[1], Math.max(.12, hw * p[2])], [p[p.length - 3], p[p.length - 2], Math.max(.12, hw * p[p.length - 1])]);
  const cmds = [['M', ...L[0]]]; const side = A => { for (let k = 1; k < A.length - 1; k++) cmds.push(['Q', ...A[k], (A[k][0] + A[k + 1][0]) / 2, (A[k][1] + A[k + 1][1]) / 2]); cmds.push(['L', ...A[A.length - 1]]); };
  side(L); R.reverse(); cmds.push(['L', ...R[0]]); side(R); cmds.push(['Z']); return { cmds, dots };
}
const hasLength = p => { for (let k = 3; k < p.length; k += 3) if (Math.abs(p[k] - p[0]) + Math.abs(p[k + 1] - p[1]) > .05) return true; return false; };
export const smoothCmds = p => { const c = [['M', p[0], p[1]]]; if (p.length === 3) { c.push(['L', p[0] + .01, p[1]]); return c; } for (let k = 3; k < p.length - 3; k += 3) c.push(['Q', p[k], p[k + 1], (p[k] + p[k + 3]) / 2, (p[k + 1] + p[k + 4]) / 2]); c.push(['L', p[p.length - 3], p[p.length - 2]]); return c; };
const toPath = cmds => { const P = new Path2D(); for (const c of cmds) c[0] === 'M' ? P.moveTo(c[1], c[2]) : c[0] === 'L' ? P.lineTo(c[1], c[2]) : c[0] === 'Q' ? P.quadraticCurveTo(c[1], c[2], c[3], c[4]) : P.closePath(); return P; };
export const isLineLike = i => i.tool === 'hl' || i.d;
function strokePath(i, live) {
  let P = live ? null : paths.get(i); if (P) return P;
  if (isLineLike(i)) P = { a: toPath(smoothCmds(i.p)) };
  else { const o = outline(i); P = { a: o.cmds && toPath(o.cmds), b: new Path2D() }; for (const [x, y, r] of o.dots) { P.b.moveTo(x + r, y); P.b.arc(x, y, r, 0, 7); } }
  if (!live) paths.set(i, P); return P;
}
let grain; function pencilGrain(ctx, color) {
  if (!grain) { grain = document.createElement('canvas'); grain.width = grain.height = 128; const g = grain.getContext('2d'), d = g.createImageData(128, 128); let s = 7; for (let k = 0; k < d.data.length; k += 4) { s = (s * 16807) % 2147483647; const v = s / 2147483647; d.data[k + 3] = v < .3 ? 60 : v < .55 ? 150 : 225; } g.putImageData(d, 0, 0); }
  pencilGrain.c ??= new Map(); let c = pencilGrain.c.get(color); if (!c) { c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 128, 128); g.globalCompositeOperation = 'destination-in'; g.drawImage(grain, 0, 0); pencilGrain.c.set(color, c); }
  const pt = ctx.createPattern(c, 'repeat'); pt.setTransform?.(new DOMMatrix([.42, 0, 0, .42, 0, 0])); return pt;
}
// Dark ink would vanish on night paper, so there it is shown in a light version of the same colour. The stored colour never changes.
const seen = new Map(); export function inkOn(c, dark) {
  if (!dark || !c || c[0] !== '#') return c; let q = seen.get(c); if (q) return q;
  const v = parseInt(c.slice(1), 16), r = (v >> 16 & 255) / 255, g = (v >> 8 & 255) / 255, b = (v & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, L = .2126 * r + .7152 * g + .0722 * b;
  if (L > .5) q = c; else { const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, H = !d ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; q = s < .2 || mx < .2 ? '#ece8dd' : (() => { const nl = .74, a = Math.min(.8, s) * (1 - Math.abs(2 * nl - 1)), f = n => { const k = (n + H * 2) % 12; return nl - a / 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); })(); }
  seen.set(c, q); return q;
}
export const dashOf = i => i.d === 1 ? [i.w * 3.2, i.w * 2.6] : i.d === 2 ? [.01, i.w * 2.2] : [];
export const HL_ALPHA = .42;
export function drawStroke(ctx, i, { live, dark } = {}) {
  const P = strokePath(i, live);
  if (isLineLike(i)) {
    ctx.save(); ctx.lineCap = i.tool === 'hl' && !i.round ? 'butt' : 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = i.w; ctx.strokeStyle = i.tool === 'hl' ? i.c : inkOn(i.c, dark); if (i.d) ctx.setLineDash(dashOf(i));
    if (i.tool === 'hl') { ctx.globalAlpha *= dark ? .38 : live ? HL_ALPHA : 1; if (!dark && !live) { ctx.globalCompositeOperation = 'multiply'; ctx.strokeStyle = tint(i.c); } if (i.p.length === 3) ctx.lineCap = 'round'; }
    ctx.stroke(P.a); ctx.restore(); return;
  }
  const c = inkOn(i.c, dark); ctx.fillStyle = i.st === 'pencil' ? pencilGrain(ctx, c) : c; if (P.a) ctx.fill(P.a); if (i.st !== 'pencil' || !P.a) ctx.fill(P.b);
}
// Highlighter colours are mixed towards white and multiplied, so text underneath stays fully dark.
export const tint = c => { const v = parseInt(c.slice(1), 16), k = HL_ALPHA + .1, f = x => Math.round(255 - (255 - x) * k); return `rgb(${f(v >> 16)},${f(v >> 8 & 255)},${f(v & 255)})`; };

// ---- shapes, text, tape -----------------------------------------------------------------------
export function shapeCmds(i) {
  if (i.k === 'ellipse') { const P = outlinePts(i), c = []; const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; c.push(['M', ...m(P[P.length - 1], P[0])]); P.forEach((q, k) => c.push(['Q', ...q, ...m(q, P[(k + 1) % P.length])])); c.push(['Z']); return c; }
  const c = i.pts.map((p, k) => [k ? 'L' : 'M', ...p]); if (i.k !== 'line' && i.k !== 'arrow') c.push(['Z']); return c;
}
export function arrowHead(i) { const [a, b] = i.pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]), l = Math.min(i.w * 3.4 + 5, Math.hypot(b[0] - a[0], b[1] - a[1]) * .6); return [-.48, .48].map(t => [['M', ...b], ['L', b[0] - Math.cos(ang + t) * l, b[1] - Math.sin(ang + t) * l]]).flat(); }
export const TEXT_FONT = '"Helvetica Neue",Helvetica,Arial,sans-serif', LEAD = 1.32;
export const fontOf = i => `${i.i ? 'italic ' : ''}${i.b ? '700' : '400'} ${i.size}px ${i.font === 'serif' ? 'Georgia,"Times New Roman",serif' : i.font === 'mono' ? 'Menlo,"Courier New",monospace' : TEXT_FONT}`;
let measureCtx; const wraps = new WeakMap();
export const padOf = i => i.bg ? i.size * .55 : 2;
export function wrap(i) {
  let o = wraps.get(i); if (o) return o; measureCtx ||= document.createElement('canvas').getContext('2d'); measureCtx.font = fontOf(i);
  const W = Math.max(8, i.w - padOf(i) * 2), lines = [], ms = s => measureCtx.measureText(s).width;
  for (const para of i.text.split('\n')) {
    let line = ''; for (const word of para.split(/(?<=\s)/)) {
      if (line && ms((line + word).trimEnd()) > W) { lines.push(line.trimEnd()); line = ''; }
      let w = word; while (ms(w.trimEnd()) > W && w.length > 1) { let n = w.length - 1; while (n > 1 && ms(w.slice(0, n)) > W) n--; lines.push(w.slice(0, n)); w = w.slice(n); }
      line += w;
    } lines.push(line.trimEnd());
  }
  wraps.set(i, lines); return lines;
}
export const textHeight = i => Math.max(1, wrap({ ...i }).length) * i.size * LEAD + padOf(i) * 2;
export const TAPES = ['solid', 'stripe', 'dots', 'grid'];
export function drawTape(ctx, i, faint) {
  const dx = i.b[0] - i.a[0], dy = i.b[1] - i.a[1], l = Math.hypot(dx, dy) || 1, w = i.w; ctx.save(); ctx.translate(...i.a); ctx.rotate(Math.atan2(dy, dx)); ctx.beginPath(); ctx.rect(0, -w / 2, l, w); if (i.open || faint) { ctx.globalAlpha *= .22; }
  ctx.fillStyle = i.c; ctx.fill(); if (!i.open) { ctx.clip(); ctx.fillStyle = ctx.strokeStyle = 'rgba(255,255,255,.38)'; ctx.lineWidth = w * .16;
    if (i.pat === 'stripe') { ctx.beginPath(); for (let x = -w; x < l + w; x += w * .5) { ctx.moveTo(x, w / 2); ctx.lineTo(x + w, -w / 2); } ctx.stroke(); }
    if (i.pat === 'dots') { ctx.beginPath(); for (let x = w * .25, k = 0; x < l; x += w * .33, k++) for (let y = -w * .33 + (k % 2) * w * .165; y < w / 2; y += w * .33) { ctx.moveTo(x + w * .06, y); ctx.arc(x, y, w * .06, 0, 7); } ctx.fill(); }
    if (i.pat === 'grid') { ctx.lineWidth = w * .05; ctx.beginPath(); for (let x = 0; x < l; x += w * .25) { ctx.moveTo(x, -w / 2); ctx.lineTo(x, w / 2); } for (let y = -w / 2; y < w / 2; y += w * .25) { ctx.moveTo(0, y); ctx.lineTo(l, y); } ctx.stroke(); } }
  ctx.restore();
}
// images: id -> ImageBitmap / canvas (or undefined while loading)
export function drawItem(ctx, i, o = {}) {
  if (i.t === 's') return drawStroke(ctx, i, o);
  if (i.t === 'tape') return drawTape(ctx, i, o.faintTape);
  if (i.t === 'shape') { ctx.save(); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = i.w; ctx.strokeStyle = inkOn(i.c, o.dark); const P = toPath(shapeCmds(i)); if (i.f) { ctx.fillStyle = inkOn(i.f, o.dark); ctx.globalAlpha *= .28; ctx.fill(P); ctx.globalAlpha /= .28; } ctx.setLineDash(dashOf(i)); ctx.stroke(P); if (i.k === 'arrow') { ctx.setLineDash([]); ctx.stroke(toPath(arrowHead(i))); } ctx.restore(); return; }
  ctx.save(); ctx.translate(i.x + i.w / 2, i.y + i.h / 2); ctx.rotate(i.r || 0); ctx.translate(-i.w / 2, -i.h / 2);
  if (i.t === 'img') { const im = o.images?.(i.f); if (im) { const c = i.crop || [0, 0, 1, 1]; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, c[0] * im.width, c[1] * im.height, c[2] * im.width, c[3] * im.height, 0, 0, i.w, i.h); } else { ctx.fillStyle = 'rgba(128,128,120,.15)'; ctx.fillRect(0, 0, i.w, i.h); } }
  if (i.t === 'text') {
    if (i.bg) { ctx.fillStyle = i.bg; ctx.beginPath(); const r = 3; ctx.moveTo(r, 0); ctx.arcTo(i.w, 0, i.w, i.h, r); ctx.arcTo(i.w, i.h, 0, i.h, r); ctx.arcTo(0, i.h, 0, 0, r); ctx.arcTo(0, 0, i.w, 0, r); ctx.closePath(); if (o.shadow !== false) { ctx.shadowColor = 'rgba(60,50,30,.22)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 1.5; } ctx.fill(); ctx.shadowColor = 'transparent'; }
    ctx.fillStyle = inkOn(i.c, o.dark && !i.bg); ctx.font = fontOf(i); ctx.textBaseline = 'alphabetic'; const pad = padOf(i), al = i.al || 'left'; ctx.textAlign = al; const x = al === 'left' ? pad : al === 'right' ? i.w - pad : i.w / 2;
    wrap(i).forEach((l, k) => { const y = pad + k * i.size * LEAD + i.size * 1.0; ctx.fillText(l, x, y); if (i.link && l) { const w = ctx.measureText(l).width; ctx.fillRect(al === 'left' ? x : al === 'right' ? x - w : x - w / 2, y + i.size * .12, w, Math.max(.5, i.size * .055)); } });
  }
  ctx.restore();
}
// Back to front: pictures, highlighter, everything else in the order it was added, tape on top.
export const rank = i => i.t === 'img' ? 0 : i.tool === 'hl' ? 1 : i.t === 'tape' ? 3 : 2;
export function drawItems(ctx, items, o = {}) { for (let r = 0; r < 4; r++) for (const i of items) if (rank(i) === r && (!o.clip || hits(bbox(i), o.clip)) && !(o.skip && o.skip.has(i.id))) { if (o.alpha) { const a = o.alpha(i); if (a <= 0) continue; ctx.globalAlpha = a; } drawItem(ctx, i, o); ctx.globalAlpha = 1; } }

// ---- shape recognition --------------------------------------------------------------------------
export function recognise(p, { strict } = {}) { // p: flat [x,y,r,...]
  const P = []; for (let k = 0; k < p.length; k += 3) P.push([p[k], p[k + 1]]); if (P.length < 3) return null;
  let len = 0; for (let k = 1; k < P.length; k++) len += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); if (len < 14) return null;
  const a = P[0], b = P[P.length - 1], gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let dev = 0; for (const q of P) dev = Math.max(dev, segDist(q[0], q[1], ...a, ...b));
  if (gap > len * .82 && dev < Math.max(2.5, gap * (strict ? .05 : .09))) { const an = Math.atan2(b[1] - a[1], b[0] - a[0]), q = Math.round(an / (Math.PI / 4)) * (Math.PI / 4); const e = Math.abs(an - q) < .07 ? [a[0] + Math.cos(q) * gap, a[1] + Math.sin(q) * gap] : b; return { k: 'line', pts: [a, e] }; }
  if (gap > len * .22) { // open: arrow drawn in one stroke, or a corner path
    const c = simplify(P, len * .035); if (c.length >= 4 && c.length <= 6) { const tip = c[1], L = Math.hypot(tip[0] - c[0][0], tip[1] - c[0][1]); if (L > len * .45 && c.slice(2).every(q => Math.hypot(q[0] - tip[0], q[1] - tip[1]) < L * .5)) return { k: 'arrow', pts: [c[0], tip] }; } return null;
  }
  const c = simplify([...P, a], len * .042); c.pop(); // closed
  if (c.length > 2) { const f = c[0], l = c[c.length - 1], n = c[1], cr = Math.abs((l[0] - f[0]) * (n[1] - f[1]) - (l[1] - f[1]) * (n[0] - f[0])) / (Math.hypot(l[0] - f[0], l[1] - f[1]) * Math.hypot(n[0] - f[0], n[1] - f[1]) || 1); if (cr < .35) c.shift(); }
  let mx = 0, my = 0, w = 0; for (let k = 1; k < P.length; k++) { const l = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); mx += P[k][0] * l; my += P[k][1] * l; w += l; } mx /= w; my /= w;
  let xx = 0, yy = 0, xy = 0; for (let k = 1; k < P.length; k++) { const l = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]), x = P[k][0] - mx, y = P[k][1] - my; xx += x * x * l; yy += y * y * l; xy += x * y * l; }
  let r = .5 * Math.atan2(2 * xy, xx - yy); const ext = r => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const co = Math.cos(-r), si = Math.sin(-r); for (const q of P) { const x = (q[0] - mx) * co - (q[1] - my) * si, y = (q[0] - mx) * si + (q[1] - my) * co; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, x1, y0, y1]; };
  let e = ext(r); if (Math.abs((e[1] - e[0]) / (e[3] - e[2]) - 1) < .18) { r = 0; e = ext(0); } if (Math.abs(r) < .12) { r = 0; e = ext(0); } if (Math.abs(Math.abs(r) - Math.PI / 2) < .12) { r = 0; e = ext(0); }
  let rx = (e[1] - e[0]) / 2, ry = (e[3] - e[2]) / 2; if (rx < 3 || ry < 3) return null; const ox = (e[0] + e[1]) / 2, oy = (e[2] + e[3]) / 2, cx = mx + ox * Math.cos(r) - oy * Math.sin(r), cy = my + ox * Math.sin(r) + oy * Math.cos(r);
  let err = 0; for (const q of P) { const x = (q[0] - cx) * Math.cos(-r) - (q[1] - cy) * Math.sin(-r), y = (q[0] - cx) * Math.sin(-r) + (q[1] - cy) * Math.cos(-r); err += Math.abs(Math.hypot(x / rx, y / ry) - 1); } err /= P.length;
  let perr = 0; for (const q of P) { let m = 1e9; for (let k = 0; k < c.length; k++) m = Math.min(m, segDist(q[0], q[1], ...c[k], ...c[(k + 1) % c.length])); perr += m; } perr /= P.length * Math.max(rx, ry);
  if (c.length >= 3 && c.length <= 6 && perr < .06 && perr < err * .75) { let Q = c; if (c.length === 4) Q = squareUp(c); return { k: 'poly', pts: Q }; }
  if (err < (strict ? .1 : .17)) { if (Math.abs(rx / ry - 1) < .15) { rx = ry = (rx + ry) / 2; r = 0; } return { k: 'ellipse', cx, cy, rx, ry, r }; }
  return null;
}
function squareUp(c) { // nearly right-angled quads become true rectangles
  for (let k = 0; k < 4; k++) { const a = c[(k + 3) % 4], b = c[k], d = c[(k + 1) % 4], u = [a[0] - b[0], a[1] - b[1]], v = [d[0] - b[0], d[1] - b[1]]; if (Math.abs((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)) > .32) return c; }
  const cx = c.reduce((a, p) => a + p[0], 0) / 4, cy = c.reduce((a, p) => a + p[1], 0) / 4; let a = Math.atan2(c[1][1] - c[0][1] + c[2][1] - c[3][1], c[1][0] - c[0][0] + c[2][0] - c[3][0]); const q = Math.round(a / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(a - q) < .14) a = q;
  const w = (Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1])) / 4, h = (Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]) + Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1])) / 4, C = Math.cos(a), S = Math.sin(a);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [cx + x * C - y * S, cy + x * S + y * C]);
}
export function simplify(P, tol) { if (P.length < 3) return P.slice(); let m = 0, x = 0; const a = P[0], b = P[P.length - 1]; for (let k = 1; k < P.length - 1; k++) { const d = segDist(P[k][0], P[k][1], ...a, ...b); if (d > m) { m = d; x = k; } } if (m <= tol) return [a, b]; return [...simplify(P.slice(0, x + 1), tol).slice(0, -1), ...simplify(P.slice(x), tol)]; }

// ---- saving items as text (backup files and cloud) ----------------------------------------------
const r2 = v => Math.round(v * 100) / 100;
export const packItem = i => i.t === 's' ? { ...i, p: Array.from(i.p, r2) } : i;
export const unpackItem = i => i.t === 's' ? { ...i, p: Float32Array.from(i.p) } : i;
