// Turns raw pointer events into: pen strokes, pan/zoom/rotate gestures, multi-finger taps, long presses and hover.
// Once an Apple Pencil has touched the screen, fingers stop drawing and only move the page (palm rejection).
// While the Pencil is on or just above the glass, a hand resting there cannot move the page. With o.lock nothing but the app's own
// buttons moves it; finger taps (undo, redo) still work.
// o.one = false: only exactly two fingers move the page, never one, and never a hand touching in three or more places. o.turn: how far two fingers must twist, in radians, before the page turns.
const HALF = Math.PI / 2;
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
  // h: { start(pt), move(pts, predicted), end(pt), cancel(), panStart(), pan({dx,dy,scale,rot,cx,cy,n}), panEnd({vx,vy}), tap(n, pt), hold(pt) -> bool, holdMove(pt), holdEnd(pt), hover(pt|null), allow(pt) -> bool }
  constructor(el, h, opts = {}) {
    this.el = el; this.h = h; this.o = { finger: 'auto', penSeen: false, holdMs: 520, one: true, turn: 0, ...opts };
    this.pts = new Map(); this.mode = null; this.drawId = null; this.lastPen = -1e9; this.lastNear = -1e9; this.panning = false; this.rollSeen = false;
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
  lock(on) { this.o.lock = on; if (on && this.mode === 'pan') this.stopPan(); }
  release() {
    clearTimeout(this.holdT);
    if (this.mode === 'draw') this.h.end?.(this.last);
    else if (this.mode === 'hold') this.h.holdEnd?.(this.last);
    else if (this.mode === 'pan') this.stopPan();
    this.mode = null; this.drawId = null; this.pts.clear();
  }
  touches() { return [...this.pts.values()].filter(p => p.type === 'touch' && !p.dead); }
  settle(real, fresh) {
    const mine = [...this.pts.values()].filter(p => p.type === 'touch'); if (mine.length <= real.length) return;
    const gone = new Set(mine), r = this.el.getBoundingClientRect(); for (const t of real) { let best = null, d = 1e9; for (const p of gone) { const q = Math.hypot(t.clientX - r.left - p.x, t.clientY - r.top - p.y); if (q < d) { d = q; best = p; } } gone.delete(best); }
    for (const p of gone) this.pts.delete(p.id);
    if (this.mode === 'draw' && !this.pts.has(this.drawId)) { clearTimeout(this.holdT); this.mode = null; this.drawId = null; this.h.end?.(this.last); }
    const e = this.lastDown, left = mine.filter(p => !gone.has(p));
    if (fresh && left.length === 1 && e?.pointerId === left[0].id && this.mode !== 'draw') { if (this.mode === 'hold') this.h.holdEnd?.(this.last); this.stopPan(); this.mode = null; this.session = null; this.pts.delete(e.pointerId); this.down(e); return; }
    if (this.touches().length) { this.base = this.centre(); return; }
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
      if (e.pointerType === 'pen') { this.lastPen = this.lastNear = e.timeStamp; if (!this.o.penSeen) { this.o.penSeen = true; this.h.penSeen?.(); } }
      if (this.mode === 'draw' && this.drawId !== e.pointerId) this.h.cancel?.();
      if (this.mode === 'pan') this.stopPan();
      if (this.mode === 'hold') this.h.holdEnd?.(this.last);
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
      else { this.mode = 'maybe'; this.vel = { vx: 0, vy: 0, t: e.timeStamp }; this.armHold(s); }
    } else {
      clearTimeout(this.holdT);
      if (this.mode === 'draw') {
        if (e.timeStamp - this.session.t < 260 || this.travel < 14) { this.h.cancel?.(); this.mode = null; this.drawId = null; }
        else { P.dead = true; return; }
      }
      if (this.mode === 'hold') { P.dead = true; return; }
      if (this.session) this.session.n = Math.max(this.session.n, n);
      if (this.mode !== 'pan') { this.mode = 'pan'; this.vel = { vx: 0, vy: 0, t: e.timeStamp }; this.slack = true; this.twist = 0; this.turning = false; }
      this.base = this.centre();
    }
  }
  begin(e, s) { this.mode = 'draw'; this.drawId = e.pointerId; this.travel = 0; this.last = s; if (s.roll) this.rollSeen = true; this.h.hover?.(null); this.h.start?.(s); if (e.pointerType === 'touch') this.armHold(s, true); }
  armHold(s, drawing) {
    clearTimeout(this.holdT);
    this.holdT = setTimeout(() => {
      if (this.near(performance.now(), 600)) return; // a resting hand, not a deliberate press
      const t = this.touches(); if (t.length !== 1 || Math.hypot(t[0].x - s.x, t[0].y - s.y) > 9) return;
      if (drawing ? this.mode === 'draw' && this.travel < 9 : this.mode === 'maybe') {
        if (this.h.hold?.({ ...s, x: t[0].x, y: t[0].y })) { if (drawing) this.h.cancel?.(); this.mode = 'hold'; this.drawId = null; }
      }
    }, this.o.holdMs);
  }
  centre() {
    const t = this.touches(); if (!t.length) return null;
    const cx = t.reduce((a, p) => a + p.x, 0) / t.length, cy = t.reduce((a, p) => a + p.y, 0) / t.length;
    const d = t.length > 1 ? Math.hypot(t[1].x - t[0].x, t[1].y - t[0].y) : 0, a = t.length > 1 ? Math.atan2(t[1].y - t[0].y, t[1].x - t[0].x) : 0;
    return { cx, cy, d, a, n: t.length };
  }
  move(e) {
    const P = this.pts.get(e.pointerId);
    if (!P) { if (e.pointerType !== 'touch') { if (e.pointerType === 'pen') this.lastNear = e.timeStamp; const s = sample(e, this.el.getBoundingClientRect()); if (s.roll) this.rollSeen = true; this.h.hover?.(s); } return; }
    if (e.pointerType === 'pen') this.lastPen = this.lastNear = e.timeStamp;
    if (this.mode === 'draw' && e.pointerId === this.drawId) {
      let ev = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!ev || !ev.length) ev = [e];
      const pts = ev.map(x => sample(x, this.rect));
      for (const s of pts) { this.travel += Math.hypot(s.x - this.last.x, s.y - this.last.y); this.last = s; if (s.roll) this.rollSeen = true; }
      P.x = this.last.x; P.y = this.last.y;
      const pr = e.getPredictedEvents ? e.getPredictedEvents().slice(0, 3).map(x => sample(x, this.rect)) : [];
      this.h.move?.(pts, pr); return;
    }
    const s = sample(e, this.rect); P.x = s.x; P.y = s.y; if (P.dead) return;
    if (this.session && Math.hypot(P.x - P.sx, P.y - P.sy) > 12) this.session.moved = true;
    if (this.mode === 'hold') { this.last = s; this.h.holdMove?.(s); return; }
    const far = Math.hypot(P.x - P.sx, P.y - P.sy); if (far > 6) clearTimeout(this.holdT);
    if (this.mode !== 'maybe' && this.mode !== 'pan') return;
    if (this.o.lock || this.near(e.timeStamp)) { this.base = this.centre(); if (!this.o.lock && far > 12) { for (const p of this.touches()) p.dead = true; this.stopPan(); this.mode = null; } return; }
    if (this.mode === 'maybe') { if (far > 6 && this.o.one) { this.slack = false; this.mode = 'pan'; this.base = this.centre(); } return; }
    const b = this.base, c = this.centre(); if (!b || !c) return;
    if (b.n !== c.n) { this.base = c; if (!this.o.one) this.slack = true; return; }
    if (c.n !== 2 && !this.o.one) return;
    // two fingers have to mean it: a tap to undo, or a hand settling, must not nudge the page
    if (this.slack) { if (Math.hypot(c.cx - b.cx, c.cy - b.cy) < 12 && Math.abs(c.d - b.d) < 16) return; this.slack = false; this.base = c; return; }
    let rot = c.a - b.a; if (rot > Math.PI) rot -= 2 * Math.PI; if (rot < -Math.PI) rot += 2 * Math.PI;
    if (this.o.turn && !this.turning) { this.twist += rot; if (Math.abs(this.twist) > this.o.turn) this.turning = true; rot = 0; }
    const dx = c.cx - b.cx, dy = c.cy - b.cy, dt = Math.max(1, e.timeStamp - this.vel.t);
    const v = this.vel; v.dx = (v.dx || 0) + dx; v.dy = (v.dy || 0) + dy; // two fingers report one after the other, so add both up before working out the speed
    if (dt > 4) { const k = .35; this.vel = { vx: v.vx * (1 - k) + v.dx / dt * k, vy: v.vy * (1 - k) + v.dy / dt * k, t: e.timeStamp }; }
    if (!this.panning) { this.panning = true; this.h.panStart?.(); }
    this.base = c; this.h.pan?.({ dx, dy, scale: b.d > 20 && c.d > 20 ? c.d / b.d : 1, rot: b.d > 20 ? rot : 0, cx: c.cx, cy: c.cy, n: c.n });
  }
  up(e, cancelled) {
    const P = this.pts.get(e.pointerId); if (!P) return;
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
    if (this.mode === 'pan') { this.base = this.centre(); if (!left) { const old = e.timeStamp - this.vel.t > 60; this.mode = null; this.stopPan(old ? { vx: 0, vy: 0 } : { vx: this.vel.vx, vy: this.vel.vy }); } }
    if (this.mode === 'maybe' && !left) { clearTimeout(this.holdT); this.mode = null; }
    if (!left && this.session) {
      const S = this.session; this.session = null;
      if (!cancelled && !S.moved && e.timeStamp - S.t < 320) this.h.tap?.(S.n, { x: P.x, y: P.y });
    }
  }
}
