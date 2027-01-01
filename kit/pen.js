// Turns raw pointer events into: pen strokes, pan/zoom/rotate gestures, multi-finger taps, long presses and hover.
// Once an Apple Pencil has touched the screen, fingers stop drawing and only move the page (palm rejection).
// While the Pencil is on or just above the glass, a hand resting there cannot move the page. With o.lock nothing but the app's own
// buttons moves it; finger taps (undo, redo) still work.
// o.one = false: only exactly two fingers move the page, never one, and never a hand touching in three or more places. o.turn: how far two fingers must twist, in radians, before the page turns.
// Moving the page: every finger reports on its own and never quite steadily, so the page is moved once per frame, from all fingers together,
// through a filter that is strong while they are slow and out of the way while they are fast. Moving does not zoom, and zooming does not turn,
// until the fingers clearly do so.
// A hand that rests on the glass drifts; a finger that means to move the page sets off. Only setting off counts (see `need` and `lean`).
const HALF = Math.PI / 2, PALM = 100;
// The "one euro" filter (Casiez, Roussel, Vogel 2012). lo: steadiness when slow, in Hz. by: how quickly it lets go with speed.
class Calm {
  constructor(v, t, lo, by) { this.v = this.raw = v; this.t = t; this.d = 0; this.lo = lo; this.by = by; }
  to(v, t) { const dt = Math.min(.05, Math.max(.001, (t - this.t) / 1000)), a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt)); this.t = t; this.d += ((v - this.raw) / dt - this.d) * a(5); this.raw = v; this.v += (v - this.v) * a(this.lo + this.by * Math.abs(this.d)); return this.v; }
}
export function sample(e, rect) {
  let alt = e.altitudeAngle, az = e.azimuthAngle;
  if (alt === undefined || (e.pointerType === 'pen' && alt === 0 && !e.tiltX && !e.tiltY)) {
    const tx = (e.tiltX || 0) * Math.PI / 180, ty = (e.tiltY || 0) * Math.PI / 180;
    if (tx || ty) { const a = Math.tan(tx), b = Math.tan(ty); az = Math.atan2(b, a); alt = Math.atan(1 / Math.hypot(a, b)); } else { alt = HALF; az = 0; }
  }
  const pen = e.pointerType === 'pen';
  return { x: e.clientX - rect.left, y: e.clientY - rect.top, p: pen ? Math.min(1, e.pressure || 0) : .5, alt: pen ? alt : HALF, az: az || 0,
    roll: pen ? (((e.twist || 0) % 360) + 360) % 360 : 0, pen, t: e.timeStamp || performance.now() };
}
export class Pen {
  // h: { start(pt), move(pts, predicted), end(pt), cancel(), panStart(), pan({dx,dy,scale,rot,cx,cy,n}), panUndo(), panEnd({vx,vy}), tap(n, pt), hold(pt) -> bool, holdMove(pt), holdEnd(pt), holdCancel(), hover(pt|null), allow(pt) -> bool }
  constructor(el, h, opts = {}) {
    this.el = el; this.h = h; this.o = { finger: 'auto', penSeen: false, holdMs: 520, one: true, turn: 0, ...opts };
    this.pts = new Map(); this.g = null; this.raf = 0; this.mode = null; this.drawId = null; this.lastPen = -1e9; this.lastNear = -1e9; this.panning = false; this.rollSeen = false;
    const on = (n, f, o) => el.addEventListener(n, f, o);
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e));
    on('pointerup', e => this.up(e)); on('pointercancel', e => this.up(e, true));
    on('pointerleave', e => { if (!this.pts.has(e.pointerId)) h.hover?.(null); });
    on('contextmenu', e => e.preventDefault());
    for (const n of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange']) on(n, e => { if (e.cancelable) e.preventDefault(); if (e.touches) { if (n === 'touchstart') clearTimeout(this.endT); this.settle(real(e), n === 'touchstart'); } }, { passive: false });
    // The browser's own list of fingers on the glass is the truth. The end of a touch is not always reported to us (system gestures, a palm
    // that gets ignored), and a finger that is no longer there must not turn the next single finger into "two fingers".
    const real = e => [...e.touches].filter(t => t.touchType !== 'stylus' && el.contains(t.target));
    for (const n of ['touchend', 'touchcancel']) on(n, e => { const now = real(e); clearTimeout(this.endT); this.endT = setTimeout(() => this.settle(now), 80); });
    on('wheel', e => { e.preventDefault(); if (this.o.lock) return; const r = el.getBoundingClientRect(), z = e.ctrlKey || e.metaKey;
      h.panStart?.(); h.pan?.({ dx: z ? 0 : -e.deltaX, dy: z ? 0 : -e.deltaY, scale: z ? Math.exp(-e.deltaY * .01) : 1, rot: 0, cx: e.clientX - r.left, cy: e.clientY - r.top, n: 0 }); h.panEnd?.({ vx: 0, vy: 0 }); }, { passive: false });
    // If the app is hidden or loses focus mid-stroke, finish the stroke instead of losing it.
    const finish = () => this.release();
    window.addEventListener('blur', finish); document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
  }
  get fingerDraws() { return this.o.finger === 'on' || (this.o.finger === 'auto' && !this.o.penSeen); }
  near(t, ms = 400) { return this.o.penSeen && t - this.lastNear < ms; }
  stopPan(v = { vx: 0, vy: 0 }) { if (this.panning) { this.panning = false; this.h.panEnd?.(v); } }
  lock(on) { this.o.lock = on; if (on) this.stopPan(); }
  // The Pencil arrived while touches are still down that had only just begun to move the page: that was the hand. Put the page back.
  penNear(t) { const was = this.near(t); this.lastNear = t; const g = this.trip; if (!was && g && this.panning && t - g.t < 1500 && g.far < 90) { this.trip = null; for (const p of this.touches()) p.dead = true; this.panning = false; this.g = null; this.h.panUndo?.(); if (this.mode === 'pan' || this.mode === 'maybe') this.mode = null; } }
  release() {
    clearTimeout(this.holdT);
    if (this.mode === 'draw') this.h.end?.(this.last);
    else if (this.mode === 'hold') this.h.holdEnd?.(this.last);
    else if (this.mode === 'pan') this.stopPan();
    this.mode = null; this.drawId = null; this.g = null; this.pts.clear();
  }
  touches() { return [...this.pts.values()].filter(p => p.type === 'touch' && !p.dead); }
  settle(real, fresh) {
    const mine = [...this.pts.values()].filter(p => p.type === 'touch'); if (mine.length <= real.length) return;
    const gone = new Set(mine), r = this.el.getBoundingClientRect(); for (const t of real) { let best = null, d = 1e9; for (const p of gone) { const q = Math.hypot(t.clientX - r.left - p.x, t.clientY - r.top - p.y); if (q < d) { d = q; best = p; } } gone.delete(best); }
    for (const p of gone) this.pts.delete(p.id);
    if (this.mode === 'draw' && !this.pts.has(this.drawId)) { clearTimeout(this.holdT); this.mode = null; this.drawId = null; this.h.end?.(this.last); }
    const e = this.lastDown, left = mine.filter(p => !gone.has(p));
    if (fresh && left.length === 1 && e?.pointerId === left[0].id && this.mode !== 'draw') { if (this.mode === 'hold') this.h.holdEnd?.(this.last); this.stopPan(); this.mode = null; this.session = null; this.pts.delete(e.pointerId); this.down(e); return; }
    if (this.touches().length) { this.group(performance.now()); return; }
    clearTimeout(this.holdT); if (this.mode === 'hold') this.h.holdEnd?.(this.last); this.stopPan(); if (this.mode !== 'draw') this.mode = null; this.session = null;
  }
  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.lastDown = e;
    // A second "down" for a pointer that never reported "up" means events were lost; keep what was drawn and start clean.
    const was = this.mode === 'draw' ? this.pts.get(this.drawId)?.type : null; if (this.mode === 'draw' && (e.pointerId === this.drawId || (was === 'pen' && e.pointerType === 'pen'))) { clearTimeout(this.holdT); this.mode = null; this.drawId = null; this.h.end?.(this.last); }
    if (this.pts.has(e.pointerId)) this.pts.delete(e.pointerId);
    if (e.isPrimary && this.pts.size && e.pointerType === 'touch' && !this.touches().some(t => t.t > e.timeStamp - 4000)) { for (const [k, p] of this.pts) if (p.type === 'touch') this.pts.delete(k); if (this.mode !== 'draw') this.mode = null; }
    this.rect = this.el.getBoundingClientRect();
    const s = sample(e, this.rect), P = { id: e.pointerId, type: e.pointerType, x: s.x, y: s.y, sx: s.x, sy: s.y, t: e.timeStamp, size: Math.max(e.width || 0, e.height || 0) };
    try { this.el.setPointerCapture(e.pointerId); } catch {}
    if (e.pointerType !== 'touch') {
      if (e.pointerType === 'pen') { this.penNear(e.timeStamp); this.lastPen = e.timeStamp; if (!this.o.penSeen) { this.o.penSeen = true; this.h.penSeen?.(); } }
      if (this.mode === 'draw' && this.drawId !== e.pointerId) this.h.cancel?.();
      if (this.mode === 'pan') this.stopPan();
      if (this.mode === 'hold') (this.h.holdCancel || this.h.holdEnd)?.(this.last); // it was the hand, so nothing was chosen
      for (const p of this.pts.values()) p.dead = true; // resting palm
      this.pts.set(e.pointerId, P); this.begin(e, s); return;
    }
    this.pts.set(e.pointerId, P);
    const penActive = this.mode === 'draw' && this.pts.get(this.drawId)?.type !== 'touch';
    if (penActive || (this.o.penSeen && e.timeStamp - this.lastPen < 120)) { P.dead = true; return; }
    const n = this.touches().length;
    if (n === 1) {
      this.session = { n: 1, t: e.timeStamp, moved: false };
      this.last = s;
      if (this.fingerDraws && this.h.allow?.(s) !== false) this.begin(e, s);
      else { this.mode = 'maybe'; this.vel = { vx: 0, vy: 0, t: e.timeStamp }; this.group(e.timeStamp); this.armHold(s); }
    } else {
      clearTimeout(this.holdT);
      if (this.mode === 'draw') {
        if (e.timeStamp - this.session.t < 260 || this.travel < 14) { this.h.cancel?.(); this.mode = null; this.drawId = null; }
        else { P.dead = true; return; }
      }
      if (this.mode === 'hold') { P.dead = true; return; }
      if (this.session) this.session.n = Math.max(this.session.n, n);
      if (this.mode !== 'pan') { this.mode = 'pan'; this.vel = { vx: 0, vy: 0, t: e.timeStamp }; }
      this.group(e.timeStamp);
    }
  }
  begin(e, s) { this.mode = 'draw'; this.drawId = e.pointerId; this.travel = 0; this.last = s; if (s.roll) this.rollSeen = true; this.h.hover?.(null); this.h.start?.(s); if (e.pointerType === 'touch') this.armHold(s, true); }
  armHold(s, drawing, ms) {
    clearTimeout(this.holdT);
    this.holdT = setTimeout(() => {
      const late = this.near(performance.now(), 1600) ? this.lastNear + 1610 - performance.now() : 0; if (late > 0) { this.armHold(s, drawing, late); return; } // the Pencil was just here, so this may be a resting hand: ask for a longer press
      const t = this.touches(); if (t.length !== 1 || (this.o.penSeen && (t[0].size > PALM * .75 || this.session?.n > 1)) || Math.hypot(t[0].x - s.x, t[0].y - s.y) > 9) return;
      if (drawing ? this.mode === 'draw' && this.travel < 9 : this.mode === 'maybe') {
        if (this.h.hold?.({ ...s, x: t[0].x, y: t[0].y })) { if (drawing) this.h.cancel?.(); this.mode = 'hold'; this.drawId = null; }
      }
    }, ms ?? this.o.holdMs + (this.near(performance.now(), 20000) ? 350 : 0));
  }
  // the touches that may move the page: fingers, not the side of a hand
  movers() { return this.touches().filter(p => !this.o.penSeen || p.size < PALM); }
  centre() {
    const t = this.movers(); if (!t.length) return null;
    const cx = t.reduce((a, p) => a + p.x, 0) / t.length, cy = t.reduce((a, p) => a + p.y, 0) / t.length;
    const d = t.length > 1 ? Math.hypot(t[1].x - t[0].x, t[1].y - t[0].y) : 0, a = t.length > 1 ? Math.atan2(t[1].y - t[0].y, t[1].x - t[0].x) : 0;
    return { cx, cy, d, a, n: t.length, key: t.map(p => p.id).join() };
  }
  // A new set of fingers: remember where they are. Nothing moves until they set off from here.
  group(t) { const c = this.centre(); this.g = c && { ...c, t, go: false, zoom: false, turn: false, twist: 0, was: c.a }; }
  // How far fingers must travel before the page follows: further when the Pencil was here a moment ago, since a hand is then likely on its way.
  need(t) { if (!this.o.penSeen) return [6, 12, 16]; const ago = t - this.lastNear; return ago < 1100 ? [36, 36, 40] : ago < 20000 ? [18, 20, 24] : [12, 16, 18]; }
  step(t) {
    this.raf = 0; if (this.mode !== 'maybe' && this.mode !== 'pan') return; let g = this.g; const c = this.centre(); if (!c) return; if (!g || g.key !== c.key) { this.group(t); return; }
    if (this.o.lock || this.near(t)) { if (!this.o.lock && this.touches().some(p => Math.hypot(p.x - p.sx, p.y - p.sy) > 12)) { for (const p of this.touches()) p.dead = true; this.stopPan(); this.mode = null; } else this.group(t); return; }
    if (!this.o.one && c.n !== 2) return; // one finger, or a whole hand
    if (!g.go) {
      const far = Math.hypot(c.cx - g.cx, c.cy - g.cy), wide = Math.abs(c.d - g.d), [one, two, apart] = this.need(g.t); if (this.o.penSeen && c.n === 2 && c.d < 50) return; // closer together than two fingers can be
      if (c.n === 1 ? far < one : far < two && wide < apart) { if (this.o.penSeen && t - g.t > 350) { const k = Math.min(1, (t - (g.lean || t)) / 400); g.cx += (c.cx - g.cx) * k; g.cy += (c.cy - g.cy) * k; g.d += (c.d - g.d) * k; } g.lean = t; return; }
      Object.assign(g, c, { go: true, zoom: c.n > 1 && wide >= apart && wide > far * .5, was: c.a, x: new Calm(c.cx, t, 2.6, .08), y: new Calm(c.cy, t, 2.6, .08), s: new Calm(Math.log(Math.max(c.d, 20)), t, 1.6, 16), r: new Calm(0, t, 2.2, 9), d0: c.d, a: 0 });
      this.mode = 'pan'; clearTimeout(this.holdT); if (!this.panning) { this.panning = true; this.trip = { t: g.t, far: 0 }; this.h.panStart?.(); } return;
    }
    const ox = g.x.v, oy = g.y.v, os = g.s.v, or = g.r.v; let scale = 1, rot = 0; g.x.to(c.cx, t); g.y.to(c.cy, t);
    if (c.n > 1) {
      const d = Math.max(c.d, 20), close = Math.min(1, Math.max(0, (c.d - 55) / 90)); // fingers close together say little about the angle
      if (!g.zoom && Math.abs(c.d - g.d0) > 14 && Math.abs(Math.log(d / Math.max(g.d0, 20))) > .07) { g.zoom = true; g.s = new Calm(Math.log(d), t, 1.6, 16); } else if (g.zoom) { g.s.to(Math.log(d), t); scale = Math.exp(g.s.v - os); }
      let da = c.a - g.was; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; g.was = c.a; da *= close; g.twist += da;
      if (!g.turn) { if (Math.abs(g.twist) > this.o.turn * (g.zoom ? 1.6 : 1)) { g.turn = true; g.r = new Calm(0, t, 2.2, 9); g.a = 0; } } else { g.a += da; g.r.to(g.a, t); rot = g.r.v - or; }
    }
    const dx = g.x.v - ox, dy = g.y.v - oy, dt = Math.max(1, t - this.vel.t), k = .4, v = this.vel; this.vel = { vx: v.vx * (1 - k) + dx / dt * k, vy: v.vy * (1 - k) + dy / dt * k, t }; if (g.zoom) this.vel.vx = this.vel.vy = 0;
    if (this.trip) this.trip.far = Math.max(this.trip.far, Math.hypot(g.x.v - g.cx, g.y.v - g.cy) + Math.abs(c.d - g.d0));
    this.h.pan?.({ dx, dy, scale, rot, cx: g.x.v, cy: g.y.v, n: c.n });
    if (Math.abs(c.cx - g.x.v) + Math.abs(c.cy - g.y.v) > .2 || (g.zoom && Math.abs(Math.log(Math.max(c.d, 20)) - g.s.v) > .0005) || (g.turn && Math.abs(g.a - g.r.v) > .0005)) this.soon(); // settle the last bit
  }
  soon() { if (!this.raf) this.raf = requestAnimationFrame(() => this.step(performance.now())); }
  move(e) {
    const P = this.pts.get(e.pointerId);
    if (!P) { if (e.pointerType !== 'touch') { if (e.pointerType === 'pen') this.penNear(e.timeStamp); const s = sample(e, this.el.getBoundingClientRect()); if (s.roll) this.rollSeen = true; this.h.hover?.(s); } return; }
    if (e.pointerType === 'pen') this.lastPen = this.lastNear = e.timeStamp;
    if (this.mode === 'draw' && e.pointerId === this.drawId) {
      let ev = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!ev || !ev.length) ev = [e];
      const pts = ev.map(x => sample(x, this.rect));
      for (const s of pts) { this.travel += Math.hypot(s.x - this.last.x, s.y - this.last.y); this.last = s; if (s.roll) this.rollSeen = true; }
      P.x = this.last.x; P.y = this.last.y;
      const pr = e.getPredictedEvents ? e.getPredictedEvents().slice(0, 3).map(x => sample(x, this.rect)) : [];
      this.h.move?.(pts, pr); return;
    }
    const s = sample(e, this.rect); P.x = s.x; P.y = s.y; P.size = Math.max(P.size, e.width || 0, e.height || 0); if (P.dead) return;
    if (this.session && Math.hypot(P.x - P.sx, P.y - P.sy) > 12) this.session.moved = true;
    if (this.mode === 'hold') { this.last = s; this.h.holdMove?.(s); return; }
    const far = Math.hypot(P.x - P.sx, P.y - P.sy); if (far > 6) clearTimeout(this.holdT);
    if (this.mode === 'maybe' || this.mode === 'pan') this.soon();
  }
  up(e, cancelled) {
    const P = this.pts.get(e.pointerId); if (!P) return;
    if (this.raf && P.type === 'touch') { cancelAnimationFrame(this.raf); this.step(performance.now()); } // the last bit of movement
    this.pts.delete(e.pointerId);
    if (e.pointerType === 'pen') this.lastPen = this.lastNear = e.timeStamp;
    if (this.mode === 'draw' && e.pointerId === this.drawId) {
      clearTimeout(this.holdT); this.mode = null; this.drawId = null;
      const s = cancelled ? this.last : { ...sample(e, this.rect), p: this.last.p };
      // A cancelled finger stroke is usually a system gesture; a cancelled Pencil stroke is kept.
      if (cancelled && P.type === 'touch' && this.travel < 30) this.h.cancel?.(); else this.h.end?.(s);
      return;
    }
    if (P.dead) return;
    const left = this.touches().length;
    if (this.mode === 'hold') { if (!left) { this.mode = null; this.h.holdEnd?.(this.last); } return; }
    if (this.session && P.size >= PALM && this.o.penSeen) this.session.moved = true; // a hand that lifts off again is not a tap
    if (this.mode === 'pan') { if (left) this.group(e.timeStamp); else { const old = performance.now() - this.vel.t > 60; this.mode = null; this.g = null; this.stopPan(old ? { vx: 0, vy: 0 } : { vx: this.vel.vx, vy: this.vel.vy }); } }
    if (this.mode === 'maybe' && !left) { clearTimeout(this.holdT); this.mode = null; }
    if (!left && this.session) {
      const S = this.session; this.session = null;
      if (!cancelled && !S.moved && e.timeStamp - S.t < 320) this.h.tap?.(S.n, { x: P.x, y: P.y });
    }
  }
}
