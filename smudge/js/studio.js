// The drawing screen: canvas, gestures, painting. Panels, the timeline and special tools live in their own files.
import { h, svg, toast, popover, menu, closeAll, anyOpen } from '../../kit/ui.js';
import { Pen } from '../../kit/pen.js';
import { I } from './icons.js';
import { Stroke, R, mk, toHex, hex } from './engine.js';
import { Comp } from './comp.js';
import { status, prefs } from './doc.js';
import { sizeOf, rng } from './brushes.js';
import { find } from './brushlib.js';
import { tidy, outline } from './shapes.js';
import * as G from './guides.js';
import { TOOLS } from './tools.js';
import { bars } from './bars.js';
import { Timeline } from './timeline.js';
const DPR = Math.min(2, Math.max(1, devicePixelRatio || 1)), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const START = { tool: 'brush', brush: 'hb', smudge: 'airmed', erase: 'e-hard', color: '#2f4034', recent: [], sizes: {}, ops: {}, fill: { tol: .12, gap: 0, all: true }, select: { mode: 'lasso', op: 'new', tol: .15 }, move: { mode: 'uniform', snap: true }, liq: { mode: 'push', size: .45, amt: .5 }, sm: { size: .3, amt: .7 } };
export class Studio {
  constructor(root, doc, app) {
    this.root = root; this.doc = doc; this.app = app; const t = prefs.get('tools', {}); this.T = { ...structuredClone(START), ...t }; for (const k of ['fill', 'select', 'move', 'liq', 'sm']) this.T[k] = { ...START[k], ...t[k] }; if (['liquify', 'move', 'select'].includes(this.T.tool)) this.T.tool = 'brush';
    this.k = clamp(Math.max(doc.w, doc.h) / 2048, .35, 2.5); this.v = { x: 0, y: 0, s: 1, r: 0, f: 1 }; this.sel = null; this.act = null; this.dirty = null;
    this.comp = new Comp(doc); this.comp.redraw = () => this.redraw(); doc.hot = () => !!this.act; doc.changed = () => { this.bars?.undo(); this.tl?.soon(); }; doc.lost = () => { this.sel = null; this.comp.free(); this.comp.C = this.swap(mk(doc.w, doc.h)); this.comp.onionSig = ''; this.redraw(); }; doc.saved = () => { this.thumbSoon(); this.lapse(); }; status.on = () => this.bars?.status();
    this.build(); this.fit(); this.onsize = () => { const f = this.fitted; this.land(); this.sizeOv(); if (f) this.fit(); else this.place(); this.tl?.draw(); }; addEventListener('resize', this.onsize); this.keys = e => this.key(e); this.keysUp = e => this.keyUp(e); addEventListener('keydown', this.keys); addEventListener('keyup', this.keysUp);
    this.vis = () => { if (document.hidden) { this.doc.save(true); this.thumb(); } else if (!this.doc.alive()) this.doc.recover(); else this.doc.tidyUp(); }; document.addEventListener('visibilitychange', this.vis); this.hide = () => this.doc.save(true); addEventListener('pagehide', this.hide);
    this.opened = this.show(doc.m.cf, true);
  }
  build() {
    const d = this.doc; this.comp.C.className = 'cv'; this.paper = h('div.paper', { style: { width: d.w + 'px', height: d.h + 'px' } }, this.comp.C); this.ov = h('canvas.ov'); this.og = this.ov.getContext('2d'); this.cur = h('div.cur'); this.desk = h('div.desk', this.paper, this.ov, this.cur); this.pick = h('div.loupe', { hidden: true }, h('i'), h('b'));
    this.root.replaceChildren(this.el = h('div.st', this.desk, this.pick)); this.sizeOv(); this.bars = bars(this); this.tl = new Timeline(this);
    const pen = this.pen = new Pen(this.desk, { start: p => this.down(p), move: (p, pr) => this.drag(p, pr), end: p => this.up(p), cancel: () => this.cancel(), allow: () => true, penSeen: () => { prefs.set('pen', true); toast('Apple Pencil found. Fingers now move the canvas, and the Pencil draws.'); this.bars.draw(); },
      panStart: () => { this.land(); this.fitted = false; this.turns = prefs.get('rotate', true); this.pan0 = { s: this.v.s, t: performance.now() }; this.from = { ...this.v }; }, panUndo: () => { Object.assign(this.v, this.from); this.place(); }, pan: g => this.zoomBy(g), panEnd: e => this.panEnd(e), tap: (n, p) => this.taps(n, p), hold: p => this.dropper(p), holdMove: p => this.dropper(p), holdEnd: () => this.dropEnd(), holdCancel: () => { this.pick.hidden = true; this.drop = null; }, hover: p => this.hover(p) }, { finger: prefs.get('finger', 'auto'), penSeen: prefs.get('pen', false), holdMs: 480, lock: prefs.get('lock', false), one: false, turn: .22 });
    if (!d.m.bgv) this.paper.classList.add('clear');
  }
  swap(c) { c.className = 'cv'; this.paper.querySelector('.cv')?.replaceWith(c); return c; }
  sizeOv() { const r = this.root.getBoundingClientRect(); this.W = r.width; this.H = r.height; this.ov.width = r.width * DPR; this.ov.height = r.height * DPR; }
  // ---- view
  inset() { const portrait = this.W < this.H; return { l: 66, t: 58, r: 14, b: this.doc.m.anim ? 104 : 14, portrait }; }
  fit() { this.land(); const n = this.inset(), d = this.doc, w = this.W - n.l - n.r, ht = this.H - n.t - n.b, c = Math.abs(Math.cos(this.v.r)), s = Math.abs(Math.sin(this.v.r)), bw = d.w * c + d.h * s, bh = d.w * s + d.h * c; this.v.s = Math.min(w / bw, ht / bh); this.centre(n.l + w / 2, n.t + ht / 2); this.fitted = true; this.place(); }
  // Goes to a new view in one smooth movement instead of a jump. set() puts the view where it should end.
  fly(set) {
    this.land(); const v = this.v, a = { ...v }; set(); const b = { ...v }, was = this.fitted, mid = () => this.toScreen(this.doc.w / 2, this.doc.h / 2), B = mid(); Object.assign(v, a); const A = mid();
    const turn = Math.atan2(Math.sin(b.r - a.r), Math.cos(b.r - a.r)), end = () => { this.air = 0; Object.assign(v, b); this.fitted = was; this.place(true); };
    if (Math.hypot(A[0] - B[0], A[1] - B[1]) < 1 && Math.abs(Math.log(b.s / a.s)) < .004 && Math.abs(turn) < .002) { end(); return; }
    const t0 = performance.now(), go = () => { if (this.dead) return; const u = (performance.now() - t0) / 230; if (u >= 1) { end(); return; } const e = 1 - (1 - u) ** 3; v.s = a.s * (b.s / a.s) ** e; v.r = a.r + turn * e; this.centre(A[0] + (B[0] - A[0]) * e, A[1] + (B[1] - A[1]) * e); this.loose = true; this.place(true); this.loose = false; this.air = requestAnimationFrame(go); };
    this.place(); this.air = requestAnimationFrame(go);
  }
  land() { if (this.air) { cancelAnimationFrame(this.air); this.air = 0; this.fitted = false; } } // a finger or the Pencil came down on the way: stay right here
  centre(x, y) { const [cx, cy] = this.vec(this.doc.w / 2, this.doc.h / 2); this.v.x = x - cx; this.v.y = y - cy; }
  vec(x, y) { const v = this.v, c = Math.cos(v.r) * v.s, s = Math.sin(v.r) * v.s; x *= v.f; return [x * c - y * s, x * s + y * c]; }
  toScreen(x, y) { const q = this.vec(x, y); return [q[0] + this.v.x, q[1] + this.v.y]; }
  toDoc(X, Y) { const v = this.v, x = X - v.x, y = Y - v.y, c = Math.cos(-v.r) / v.s, s = Math.sin(-v.r) / v.s; return [(x * c - y * s) * v.f, x * s + y * c]; }
  place(now) { const v = this.v, px = n => this.loose ? n : Math.round(n * DPR) / DPR; /* on whole pixels, so thin lines do not shimmer as it slides */ this.paper.style.transform = `translate(${px(v.x)}px,${px(v.y)}px) rotate(${v.r}rad) scale(${v.s * v.f},${v.s})`; this.paper.classList.toggle('big', v.s * DPR >= 3.2); { const c = [[0, 0], [this.doc.w, 0], [0, this.doc.h], [this.doc.w, this.doc.h]].map(q => this.toScreen(...q)); this.el?.classList.toggle('under', Math.min(...c.map(q => q[1])) < 50); } this.paintOv(now); this.bars?.zoom(); }
  setLock(on) { this.pen.lock(on); prefs.set('lock', on); this.bars.lock(); toast(on ? 'Canvas locked. It stays exactly here until you tap the lock again.' : 'Canvas unlocked. Fingers move and zoom it again.'); }
  zoomBy(g) { if (this.air) this.land(); const v = this.v, k = clamp(v.s * g.scale, .03, 40) / v.s, c = Math.cos(g.rot), s = Math.sin(g.rot), x = (v.x - (g.cx - g.dx)) * k, y = (v.y - (g.cy - g.dy)) * k; v.x = g.cx + x * c - y * s; v.y = g.cy + x * s + y * c; v.s *= k; if (this.turns) v.r += g.rot; else if (g.rot) { v.x = g.cx + x; v.y = g.cy + y; } this.loose = k !== 1 || !!g.rot; this.place(!!g.n); this.loose = false; }
  panEnd() {
    const v = this.v, p = this.pan0; if (p && v.s < p.s * .62 && performance.now() - p.t < 260) { this.fly(() => { v.r = 0; this.fit(); }); return; } // a quick pinch fits the canvas to the screen
    v.r = Math.atan2(Math.sin(v.r), Math.cos(v.r)); const q = Math.round(v.r / (Math.PI / 2)) * Math.PI / 2; // nearly straight becomes straight
    if (Math.abs(v.r - q) < .055 && v.r !== q) this.fly(() => { const c = this.toDoc(this.W / 2, this.H / 2), s = (v.r = q, this.vec(...c)); v.x = this.W / 2 - s[0]; v.y = this.H / 2 - s[1]; }); else this.place();
  }
  taps(n) { if (this.locked) return; if (n === 2) this.undo(); else if (n === 3) this.redo(); else if (n === 4) this.clean(); else if (n === 1) this.tool?.tapFinger?.(); }
  clean(v = !this.el.classList.contains('bare')) { this.el.classList.toggle('bare', v); if (v) toast('Tap with four fingers to bring the tools back'); }
  // ---- redraw, at most once per screen refresh
  redraw(r = this.comp.full()) { this.dirty = R.join(this.dirty, r); if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; const q = this.dirty; this.dirty = null; if (q && !this.dead) this.comp.draw(q); }); }
  // ---- painting
  get layer() { return this.doc.layer; }
  brushOf(t = this.T.tool) { return find(this.T[t]) || find({ brush: 'hb', smudge: 'airmed', erase: 'e-hard' }[t] || 'hb'); }
  sizeT(b = this.brushOf()) { return this.T.sizes[b.id] ?? b.size; } opT(b = this.brushOf()) { return this.T.ops[b.id] ?? b.op; }
  px(b = this.brushOf(), t = this.sizeT(b)) { return b.kind === 'pixel' ? Math.max(1, Math.round(sizeOf(b, t))) : Math.max(.6, sizeOf(b, t) * this.k); }
  pt(s) { const [x, y] = this.toDoc(s.x, s.y), f = prefs.get('feel', 1); return { ...s, x, y, p: s.pen ? Math.pow(s.p, f) : .5, az: this.v.f < 0 ? Math.PI - s.az + this.v.r : s.az - this.v.r, roll: this.v.f < 0 ? -s.roll : s.roll - this.v.r * 180 / Math.PI }; }
  usable(quiet) { const l = this.layer, say = m => { if (!quiet) toast(m); return false; }; if (!l.vis) return say(`“${l.name}” is hidden. Show it or pick another layer.`); if (l.lock) return say(`“${l.name}” is locked.`); const c = this.doc.cel(); if (c.state === 'cold' || c.state === 'loading') { this.doc.load(c).then(() => this.redraw()); return say('One moment, opening this frame'); } return true; }
  down(s) {
    this.land();
    if (this.locked || this.dead) return; closeAll(); if (this.picking) { this.act = { tool: { move: (q, ss) => this.dropper(ss[ss.length - 1]), end: () => { this.picking = false; this.desk.classList.remove('pick'); this.dropEnd(); }, cancel: () => { this.pick.hidden = true; this.drop = null; } } }; this.dropper(s); return; } if (this.tl.playing) { this.tl.stop(); this.skip = true; return; } const p = this.pt(s), k = this.T.tool; this.t0 = performance.now();
    if (k !== 'brush' && k !== 'erase') { this.act = { tool: this.tool }; if (this.tool?.start?.(p, s) === false) this.act = null; return; } if (!this.usable()) { this.skip = true; return; } this.begin(p, s);
  }
  begin(p, s) {
    const b = this.brushOf(), erase = this.T.tool === 'erase', l = this.layer, size = this.px(b), S = this.comp.sheet('S'), c = this.doc.cel(), g = this.doc.m.guide;
    const live = { S, brush: b, op: this.opT(b), erase, mask: this.sel?.c || null, alock: l.alock && !erase, layer: l.id, frame: this.doc.frame.id, color: this.T.color, size, k: this.k, all: null };
    const st = new Stroke(b, { S, size, color: erase ? '#000000' : live.color, seed: Math.random() * 1e9, syms: G.symmetry(g, this.doc.w, this.doc.h), scale: 1 / this.v.s, roll: this.pen.rollSeen, smooth: Math.max(b.smooth, prefs.get('steady', 0)), pick: b.mix && !erase ? this.sampler(c) : null, assist: G.assist(g, this.doc.w, this.doc.h, 7 / this.v.s) });
    this.act = { paint: true, st, live, cel: c, pts: [], b }; this.comp.live = live; this.feed([p]); this.arm(s);
  }
  // A small copy of the layer tells wet brushes which colour they are touching.
  sampler(c) { if (!c.c) return null; const q = .125, w = Math.max(1, Math.round(this.doc.w * q)), ht = Math.max(1, Math.round(this.doc.h * q)), t = mk(w, ht); t.x.drawImage(c.c, 0, 0, w, ht); const D = t.x.getImageData(0, 0, w, ht).data; t.width = 0; return (x, y) => { x = x * q | 0; y = y * q | 0; if (x < 0 || y < 0 || x >= w || y >= ht) return null; const i = (y * w + x) * 4; return D.subarray(i, i + 4); }; }
  feed(ps) { const A = this.act, n = ps.length, t0 = A.lt ?? ps[0].t, t1 = ps[n - 1].t; A.lt = t1; if (n > 1 && t1 - ps[0].t < (n - 1) * .5) ps.forEach((p, k) => { p.t = t0 + (Math.max(t1 - t0, n) * (k + 1)) / n; }); /* some systems give grouped points one shared time */ const r = A.st.add(ps); this.show2(r); for (const p of ps) A.pts.push(p.x, p.y, p.p); }
  show2(r) { const A = this.act; A.live.all = A.st.all; if (r) this.redraw(A.b.glow ? this.pad(r, A) : r); }
  pad(r, A) { const p = A.live.size * 4.5; return R.clip([r[0] - p, r[1] - p, r[2] + p, r[3] + p], this.doc.w, this.doc.h) || r; }
  drag(ps, pr) { const A = this.act; if (!A || this.skip) return; const q = ps.map(s => this.pt(s)); if (!A.paint) { A.tool.move?.(q, ps); return; } if (A.shape) { this.bend(q[q.length - 1]); return; } this.feed(q); this.arm(ps[ps.length - 1]); }
  arm(s) { const A = this.act; if (A.b.kind === 'pixel' || !prefs.get('snap', true)) return; if (A.hx !== undefined && Math.hypot(s.x - A.hx, s.y - A.hy) < 5) return; A.hx = s.x; A.hy = s.y; clearTimeout(A.ht); A.ht = setTimeout(() => this.straighten(), 560); }
  straighten() {
    const A = this.act; if (!A?.paint || A.shape) return; const S = tidy(A.pts); if (!S) return; const n = A.pts.length / 3; let pm = 0, c = 0; for (let k = Math.floor(n * .1); k < n * .85; k++) { pm += A.pts[k * 3 + 2]; c++; } A.press = c ? pm / c : .5; A.shape = S; A.grip = [A.pts[A.pts.length - 3], A.pts[A.pts.length - 2]]; A.base = structuredClone(S); this.redo2(S); this.desk.classList.add('snap'); setTimeout(() => this.desk.classList.remove('snap'), 200);
  }
  redo2(S) { const A = this.act, L = outline(S, Math.max(1.5, A.live.size * .08)), raw = A.st.raw[0], n = L.length; const pts = L.map(([x, y], k) => ({ ...raw, x, y, p: raw.pen ? A.press : .5, alt: raw.alt, t: raw.t + k * 40 })); const sm = A.st.o.smooth, as = A.st.o.assist; A.st.o.smooth = 0; A.st.o.assist = null; const r = A.st.replay(pts); A.st.o.smooth = sm; A.st.o.assist = as; this.show2(r); }
  bend(p) { const A = this.act, B = A.base, g = A.grip; let S; if (B.k === 'line' || B.k === 'arc') { S = structuredClone(B); const n = S.pts.length - 1, o = B.pts[n], a = B.pts[0]; let e = [p.x + o[0] - g[0], p.y + o[1] - g[1]]; if (B.k === 'line') { const an = Math.atan2(e[1] - a[1], e[0] - a[0]), q = Math.round(an / (Math.PI / 12)) * Math.PI / 12, L = Math.hypot(e[0] - a[0], e[1] - a[1]); if (Math.abs(an - q) < .035) e = [a[0] + Math.cos(q) * L, a[1] + Math.sin(q) * L]; } S.pts[n] = e; } else { const c = B.k === 'ellipse' ? [B.cx, B.cy] : [B.pts.reduce((t, q) => t + q[0], 0) / B.pts.length, B.pts.reduce((t, q) => t + q[1], 0) / B.pts.length], z = clamp(Math.hypot(p.x - c[0], p.y - c[1]) / Math.max(4, Math.hypot(g[0] - c[0], g[1] - c[1])), .1, 12); let r = Math.atan2(p.y - c[1], p.x - c[0]) - Math.atan2(g[1] - c[1], g[0] - c[0]); if (Math.abs(r) < .06) r = 0; if (B.k === 'ellipse') S = { ...B, rx: B.rx * z, ry: B.ry * z, r: B.r + (B.rx === B.ry ? 0 : r) }; else S = { k: 'poly', pts: B.pts.map(q => { const x = (q[0] - c[0]) * z, y = (q[1] - c[1]) * z; return [c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)]; }) }; } if (A.bendR) { A.bendTo = S; return; } A.bendTo = S; A.bendR = requestAnimationFrame(() => { A.bendR = 0; if (this.act === A) this.redo2(A.bendTo); }); }
  up(s) { const A = this.act; if (this.skip) { this.skip = false; this.act = null; return; } if (!A) return; if (!A.paint) { A.tool.end?.(s && this.pt(s), s); this.act = null; this.doc.m.time += Math.min(60000, performance.now() - this.t0); return; } clearTimeout(A.ht); if (A.bendR) { cancelAnimationFrame(A.bendR); this.redo2(A.bendTo); } this.lay(A); }
  lay(A) { // the stroke joins the layer
    const r0 = A.shape ? null : A.st.finish(), all = R.clip(A.st.all && (A.b.glow ? this.pad(A.st.all, A) : A.st.all), this.doc.w, this.doc.h); A.live.all = A.st.all; this.act = null; this.comp.live = null; if (all) { const l = this.doc.layers.find(q => q.id === A.live.layer), mb = l?.text ? this.doc.meta() : null, sn = this.doc.snap(A.cel, all); if (l?.text) delete l.text; this.comp.lay(this.doc.live(A.cel).x, all, A.live); this.doc.m.strokes++; this.doc.m.time += Math.min(60000, performance.now() - this.t0); this.doc.commit(A.live.erase ? 'Erase' : 'Stroke', [sn], mb); this.redraw(all); if (!A.live.erase) this.usedColor(); }
    A.st.clear(); if (r0 && !all) this.redraw(r0);
  }
  cancel() { const A = this.act; this.act = null; this.skip = false; if (!A) return; if (!A.paint) { A.tool.cancel?.(); return; } clearTimeout(A.ht); cancelAnimationFrame(A.bendR); const r = A.st.all; A.st.clear(); this.comp.live = null; if (r) this.redraw(A.b.glow ? this.pad(r, A) : r); }
  usedColor(c = this.T.color) { const r = this.T.recent; if (r[0] === c) return; this.T.recent = [c, ...r.filter(x => x !== c)].slice(0, 16); this.keep(); }
  keep() { clearTimeout(this.keepT); this.keepT = setTimeout(() => prefs.set('tools', this.T), 200); }
  setColor(c, used) { this.T.color = c; if (used) this.usedColor(c); this.bars.color(); this.keep(); if (this.T.tool === 'erase' || this.T.tool === 'smudge') this.setTool('brush'); }
  // ---- tools
  setTool(k, opt) { if (this.act) this.cancel(); if (this.tool?.close?.() === false) return; this.tool = null; this.T.tool = k; if (TOOLS[k]) this.tool = new TOOLS[k](this, opt); this.bars.draw(); this.paintOv(); this.keep(); this.cur.style.display = 'none'; }
  async undo() { if (this.act || this.locked) return; if (this.tool?.undo?.()) return; const r = await this.slow(this.doc.undos, () => this.doc.undo()); if (!r) { toast('Nothing to undo'); return; } this.after(r); }
  async redo() { if (this.act || this.locked) return; if (this.tool?.redo?.()) return; const r = await this.slow(this.doc.redos, () => this.doc.redo()); if (!r) { toast('Nothing to redo'); return; } this.after(r); }
  async slow(L, f) { if (!(L[L.length - 1]?.snaps.length > 6)) return f().catch(() => null); const p = h('div.busy', 'Working'); this.locked = true; this.el.append(p); try { return await f().catch(() => null); } finally { this.locked = false; p.remove(); } }
  async after(r) { if (r.meta) { await this.doc.loadFrame(this.doc.m.cf); this.comp.onionSig = ''; this.paper.classList.toggle('clear', !this.doc.m.bgv); this.redraw(); } else this.redraw(r.area); this.bars.draw(); this.tl.draw(); this.panel?.(); }
  // ---- eyedropper
  armPick() { this.picking = true; this.desk.classList.add('pick'); toast('Tap or drag on the picture to pick a colour'); }
  dropper(p) { if (this.locked) return false; if (!this.drop) { if (this.act?.paint && this.act.st.len > 6) return false; this.drop = { from: this.T.color, img: null }; } const [x, y] = this.toDoc(p.x, p.y), c = this.colorAt(x, y); if (c) this.drop.c = c; const L = this.pick; L.hidden = false; L.style.transform = `translate(${clamp(p.x - 48, 4, this.W - 100)}px,${p.y - 128 < 4 ? p.y + 32 : p.y - 128}px)`; L.style.setProperty('--n', this.drop.c || this.drop.from); L.style.setProperty('--o', this.drop.from); return true; }
  dropEnd() { this.pick.hidden = true; if (this.drop?.c) this.setColor(this.drop.c, true); this.drop = null; }
  colorAt(x, y) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.doc.w || y >= this.doc.h) return null; const d = this.comp.C.x.getImageData(x, y, 1, 1).data; return d[3] < 8 ? null : toHex(d[0], d[1], d[2]); }
  // ---- hover (Pencil held just above the screen) and mouse cursor
  hover(p) { const c = this.cur; if (!p || this.locked || this.act || prefs.get('cursor', true) === false) { c.style.display = 'none'; return; } const k = this.T.tool; let d = 0, b = null; if (k === 'brush' || k === 'erase') { b = this.brushOf(); d = this.px(b) * this.v.s; } else if (this.tool?.cursor) d = this.tool.cursor() * this.v.s; if (!d) { c.style.display = 'none'; return; } const q = this.pt(p); let ro = 0, w = d, ht = d; if (b && b.round < .9) { ht = Math.max(3, d * b.round); ro = b.ang * Math.PI / 180 + (b.follow === 'roll' && this.pen.rollSeen ? q.roll * Math.PI / 180 : 0) + this.v.r; } w = Math.max(5, w); ht = Math.max(5, ht); c.style.cssText = `display:block;width:${w}px;height:${ht}px;transform:translate(${p.x - w / 2}px,${p.y - ht / 2}px) rotate(${ro}rad)`; }
  // ---- overlay: guides, selection outlines, handles. Drawn in screen pixels so lines stay thin at any zoom.
  paintOv(now) { if (now) { cancelAnimationFrame(this.ovR); this.ovR = 0; this.drawOv(); } else if (!this.ovR) this.ovR = requestAnimationFrame(() => { this.ovR = 0; this.drawOv(); }); } // now: together with the canvas, so guides do not trail behind it
  drawOv() { if (this.dead) return; const g = this.og, busy = this.tool?.paint || (this.doc.m.guide && this.doc.m.guide.kind !== 'none' && !this.hideGuides); if (!busy && this.ovClean) return; this.ovClean = !busy; g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, this.W, this.H); G.paint(this, g); this.tool?.paint?.(g); }
  // ---- frames
  async show(i, first) { const d = this.doc; i = clamp(i, 0, d.frames.length - 1); if (this.act) this.cancel(); if (this.tool?.frame) this.tool.frame(); d.m.cf = i; if (!first) { d.dirtyMeta = true; d.soon(900); } if (!d.ready(i)) { try { await d.loadFrame(i); } catch (e) { toast('This frame could not be read. Try again.'); console.error(e); return; } if (d.m.cf !== i || this.dead) return; } this.comp.onionSig = ''; this.redraw(); this.tl?.mark(); this.panel?.(); this.bars?.undo(); if (d.damaged && !this.told) { this.told = true; toast('Part of this artwork was damaged on the device and could not be read.', { ms: 8000 }); } for (const k of [i + 1, i - 1]) if (d.frames[k] && !d.ready(k)) d.loadFrame(k).catch(() => {}); }
  // ---- small picture for the gallery, and the time-lapse
  thumbSoon() { clearTimeout(this.tt); this.tt = setTimeout(() => this.thumb(), 1800); }
  async thumb() { if (this.dead || this.act) return; const d = this.doc, z = Math.min(1, 520 / Math.max(d.w, d.h)); const m = mk(Math.max(1, Math.round(d.w * z)), Math.max(1, Math.round(d.h * z))), C = this.comp; if (C.over.size || C.live || d.m.anim && d.m.onion?.on) { await C.flat(d.m.cf, { over: m, to: { w: m.width, h: m.height } }); } else { const { shrink } = await import('./comp.js'); shrink(m.x, C.C, m.width, m.height); } await this.app.saveThumb(d.m.id, m); }
  lapse() { this.app.lapse?.(this); }
  // ---- keyboard, for desktop use
  key(e) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || this.locked) return; const c = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), go = f => { e.preventDefault(); f(); }; if (anyOpen()) return;
    if (c && k === 'z') return go(() => e.shiftKey ? this.redo() : this.undo()); if (c && k === 'y') return go(() => this.redo()); if (c && k === 's') return go(() => { this.doc.save(); toast('Saved'); }); if (c && k === '0') return go(() => this.fly(() => { this.v.r = 0; this.fit(); })); if (c && (k === '=' || k === '+' || k === '-')) return go(() => this.zoomBy({ dx: 0, dy: 0, scale: k === '-' ? .8 : 1.25, rot: 0, cx: this.W / 2, cy: this.H / 2 }));
    if (c && k === 'a') return go(() => { this.setTool('select'); this.tool.all(); }); if (c && k === 'd') return go(() => { this.T.tool === 'select' ? this.tool.none() : this.clearSel(); }); if (c && 'cxv'.includes(k)) return go(() => this.clip(k)); if (c) return; if (this.tool?.key?.(e)) { e.preventDefault(); return; }
    const m = { b: 'brush', s: 'smudge', e: 'erase', g: 'fill', l: 'select', v: 'move' }; if (m[k]) return go(() => this.setTool(m[k])); if (k === '[' || k === ']') return go(() => this.bars.nudge(k === '[' ? -.03 : .03)); if (k === 'tab') return go(() => this.clean()); if (e.key === 'ArrowRight' && this.doc.m.anim) return go(() => this.tl.step(1)); if (e.key === 'ArrowLeft' && this.doc.m.anim) return go(() => this.tl.step(-1)); if (k === 'enter' && this.doc.m.anim) return go(() => this.tl.toggle()); if (k === 'f') return go(() => this.flip()); if ((k === 'delete' || k === 'backspace')) return go(() => this.wipe());
  }
  keyUp() {}
  flip() { this.land(); const c = this.toDoc(this.W / 2, this.H / 2); this.v.f *= -1; this.v.r *= -1; const s = this.vec(...c); this.v.x = this.W / 2 - s[0]; this.v.y = this.H / 2 - s[1]; this.place(); }
  // ---- selection helpers used by several tools
  clearSel() { if (!this.sel) return; this.sel.c.width = 0; this.sel = null; this.hatch(); }
  hatch() { // everything outside the selection is veiled
    let q = this.paper.querySelector('.veil'); if (!this.sel) { q?.remove(); this.bars?.selection?.(); return; } if (!q) { q = mk(this.doc.w, this.doc.h); q.className = 'veil'; this.paper.append(q); } const g = q.x, { w, h: H } = this.doc; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, H); if (!Studio.pat) { const p = mk(16, 16); p.x.strokeStyle = 'rgba(255,255,255,.5)'; p.x.lineWidth = 3; p.x.beginPath(); for (const o of [-16, 0, 16]) { p.x.moveTo(o - 2, 18); p.x.lineTo(o + 18, -2); } p.x.stroke(); Studio.pat = p; } g.fillStyle = 'rgba(52,60,54,.38)'; g.fillRect(0, 0, w, H); const p = g.createPattern(Studio.pat, 'repeat'), z = Math.max(1, .6 / this.v.s); p.setTransform?.(new DOMMatrix([z, 0, 0, z, 0, 0])); g.fillStyle = p; g.fillRect(0, 0, w, H); g.globalCompositeOperation = 'destination-out'; g.drawImage(this.sel.c, 0, 0); this.bars?.selection?.();
  }
  // Wipes the layer, or just the selected part.
  wipe() { if (!this.usable()) return; const c = this.doc.cel(); if (!c.c) return; const r = this.sel ? this.sel.r : null, sn = this.doc.snap(c, r), g = this.doc.live(c).x; if (this.sel) { g.globalCompositeOperation = 'destination-out'; g.drawImage(this.sel.c, 0, 0); g.globalCompositeOperation = 'source-over'; } else g.clearRect(0, 0, this.doc.w, this.doc.h); this.doc.commit('Clear', [sn]); this.redraw(sn.r); }
  // Copy, cut and paste work inside the app, across artworks.
  async clip(k) { const app = this.app; if (k === 'v') { if (!app.clipboard) { app.pasteImage?.(this); return; } this.placeImage(app.clipboard, 'Pasted', true); return; } const c = this.doc.cel(); if (!c.c) { toast('This layer is empty'); return; } const m = mk(this.doc.w, this.doc.h); m.x.drawImage(c.c, 0, 0); if (this.sel) { m.x.globalCompositeOperation = 'destination-in'; m.x.drawImage(this.sel.c, 0, 0); } app.clipboard = m; if (k === 'x') this.wipe(); toast(k === 'x' ? 'Cut' : 'Copied'); }
  // Puts a picture on a new layer and lets it be moved into place.
  placeImage(img, name = 'Picture', keep) { if (!this.room()) return; const d = this.doc, w = img.width, ht = img.height, mb = d.meta(), l = this.newLayer({ name }), c = d.cel(l), g = d.live(c).x, z = keep && w === d.w && ht === d.h ? 1 : Math.min(1, d.w / w, d.h / ht); g.imageSmoothingQuality = 'high'; g.drawImage(img, (d.w - w * z) / 2, (d.h - ht * z) / 2, w * z, ht * z); d.commit('Add picture', [{ c, r: [0, 0, d.w, d.h], img: null, bytes: 0 }], mb); this.redraw(); this.bars.draw(); this.setTool('move'); }
  room() { const n = this.doc.maxLayers; if (this.doc.layers.length < n) return true; toast(`${n} layers is the most an artwork this size can hold. Merge or delete one first.`, { ms: 6000 }); return false; }
  newLayer(o = {}) { const d = this.doc, i = d.layers.indexOf(this.layer), l = { ...this.app.newLayer({ name: 'Layer ' + (++d.m.n) }), ...o }; d.layers.splice(i + 1, 0, l); d.m.cl = l.id; return l; }
  async close() { if (this.dead) return true; if (this.act) this.up(this.pen.last); this.tool?.close?.(); this.tl.stop(); clearTimeout(this.tt); await this.thumb().catch(() => {}); const ok = await this.doc.close(); if (!ok) return false; this.destroy(); return true; }
  destroy() { this.dead = true; removeEventListener('resize', this.onsize); removeEventListener('keydown', this.keys); removeEventListener('keyup', this.keysUp); document.removeEventListener('visibilitychange', this.vis); removeEventListener('pagehide', this.hide); cancelAnimationFrame(this.raf); clearTimeout(this.tt); this.comp.free(); this.tl.destroy(); status.on = null; closeAll(); this.root.replaceChildren(); }
}
