// Lays the layers of a frame on top of each other. Only the part of the picture that changed is redrawn.
import { mk, R, copyRect, grainPattern } from './engine.js';
const put = (g, src, r, op, blend) => { g.globalAlpha = op; g.globalCompositeOperation = blend; copyRect(g, src, r); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
const wipe = (g, r) => g.clearRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
export class Comp {
  constructor(doc) { this.doc = doc; this.C = mk(doc.w, doc.h); this.pool = {}; this.live = null; this.over = new Map(); this.onionSig = ''; }
  sheet(n) { return this.pool[n] ||= mk(this.doc.w, this.doc.h); } // S stroke, P stroke with grain, T live layer, G clip group, O onion skins, F flat frame
  free() { for (const k in this.pool) this.pool[k].width = 0; this.pool = {}; this.C.width = 0; }
  full() { return [0, 0, this.doc.w, this.doc.h]; }
  // Put the stroke in progress onto g, with grain, selection, opacity and blend mode.
  lay(g, r, s) {
    const b = s.brush; let src = s.S; if (b.glow) { g.save(); g.beginPath(); g.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.clip(); g.globalAlpha = s.op; g.globalCompositeOperation = s.erase ? 'destination-out' : s.alock ? 'source-atop' : 'source-over'; const a = R.clip(s.all, this.doc.w, this.doc.h); if (a) { let q = s.S; if (s.mask) { q = this.sheet('P'); q.x.save(); q.x.beginPath(); q.x.rect(a[0], a[1], a[2] - a[0], a[3] - a[1]); q.x.clip(); wipe(q.x, a); copyRect(q.x, s.S, a); q.x.globalCompositeOperation = 'destination-in'; copyRect(q.x, s.mask, a); q.x.restore(); } g.shadowColor = s.color; g.shadowBlur = s.size * 1.6; copyRect(g, q, a); g.shadowBlur = s.size * .7; copyRect(g, q, a); } g.restore(); return; }
    if (b.grain || s.mask) { const P = this.sheet('P'), p = P.x; p.save(); p.beginPath(); p.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); p.clip(); /* 'destination-in' reaches past what is drawn, so keep it to the changed area */ wipe(p, r); copyRect(p, s.S, r); p.globalCompositeOperation = 'destination-in'; if (b.grain) { p.fillStyle = grainPattern(p, b, s.k || 1); p.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); } if (s.mask) copyRect(p, s.mask, r); p.restore(); src = P; }
    put(g, src, r, s.op, s.erase ? 'destination-out' : s.alock ? 'source-atop' : b.blend || 'source-over');
  }
  source(l, f, r) {
    const o = this.over.get(l.id); if (o && o.f === f.id) return o.c; const c = this.doc.cel(l, f), s = this.live; if (!s || s.layer !== l.id || s.frame !== f.id) return c.state === 'live' ? c.c : null;
    const T = this.sheet('T'); wipe(T.x, r); if (c.state === 'live' && c.c) copyRect(T.x, c.c, r); this.lay(T.x, r, s); return T;
  }
  stack(g, f, r, { from = 0, to = this.doc.layers.length, noSame } = {}) {
    const L = this.doc.layers; for (let i = from; i < to; i++) {
      const b = L[i]; let j = i + 1; while (j < L.length && L[j].clip) j++; const clips = L.slice(i + 1, j).filter(c => c.vis && c.op > 0); i = j - 1; if (!b.vis || !b.op || (noSame && b.same)) continue; const src = this.source(b, f, r); if (!src) continue;
      if (!clips.length) { put(g, src, r, b.op, b.blend); continue; }
      const G = this.sheet('G'); wipe(G.x, r); copyRect(G.x, src, r); // source() may reuse sheet T, so copy the base first
      for (const c of clips) { const s = this.source(c, f, r); if (!s) continue; if (c.blend === 'source-over') put(G.x, s, r, c.op, 'source-atop'); else { const H = this.sheet('H'); H.x.save(); H.x.beginPath(); H.x.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); H.x.clip(); wipe(H.x, r); copyRect(H.x, s, r); put(H.x, G, r, 1, 'destination-in'); H.x.restore(); put(G.x, H, r, c.op, c.blend); } }
      put(g, G, r, b.op, b.blend);
    }
  }
  onions() { // drawn once per frame change, then reused
    const d = this.doc, o = d.m.onion, i = d.m.cf; if (!d.m.anim || !o?.on || this.playing) return null; const want = []; for (let k = 1; k <= Math.max(o.before, o.after); k++) { if (k <= o.after && d.frames[i + k]) want.unshift([i + k, k, 1]); if (k <= o.before && d.frames[i - k]) want.unshift([i - k, k, 0]); } if (!want.length) return null;
    const sig = want.map(([f]) => d.frames[f].id + (d.ready(f) ? 1 : 0) + d.layers.map(l => l.same ? '' : `${l.vis}${l.op}${l.blend}${l.clip}${d.cel(l, d.frames[f]).ver}`).join()).join('|') + JSON.stringify(o); const O = this.sheet('O'); if (sig === this.onionSig) return O; this.onionSig = sig;
    const r = this.full(); wipe(O.x, r); const F = this.sheet('F'); for (const [f, k, next] of want) { if (!d.ready(f)) { d.loadFrame(f).then(() => { this.onionSig = ''; this.redraw?.(); }).catch(() => {}); continue; } wipe(F.x, r); this.stack(F.x, d.frames[f], r, { noSame: true }); if (o.tint) { F.x.globalCompositeOperation = 'source-atop'; F.x.globalAlpha = .82; F.x.fillStyle = next ? '#3f8f7a' : '#d0603f'; F.x.fillRect(0, 0, d.w, d.h); F.x.globalAlpha = 1; F.x.globalCompositeOperation = 'source-over'; } put(O.x, F, r, o.op * (1 - (k - 1) / (next ? o.after : o.before) * .65), 'source-over'); } return O;
  }
  draw(r = this.full()) {
    const d = this.doc, g = this.C.x; r = R.clip(r, d.w, d.h); if (!r) return; wipe(g, r); if (d.m.bgv) { g.fillStyle = d.m.bg; g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); }
    const O = this.onions(); if (!O) { this.stack(g, d.frame, r); return; } let k = 0; while (k < d.layers.length && d.layers[k].same) k++; while (k < d.layers.length && d.layers[k].clip && k > 0) k++; this.stack(g, d.frame, r, { to: k }); copyRect(g, O, r); this.stack(g, d.frame, r, { from: k });
  }
  // A whole finished frame, as it will be exported.
  async flat(i, { bg = true, scale = 1, to, over } = {}) { const d = this.doc; await d.loadFrame(i); const r = this.full(), F = this.sheet('F'); wipe(F.x, r); if (bg && d.m.bgv) { F.x.fillStyle = d.m.bg; F.x.fillRect(0, 0, d.w, d.h); } this.stack(F.x, d.frames[i], r); const w = to?.w ?? Math.max(1, Math.round(d.w * scale)), h = to?.h ?? Math.max(1, Math.round(d.h * scale)), out = over || mk(w, h); if (over) out.x.clearRect(0, 0, out.width, out.height); shrink(out.x, F, w, h); this.onionSig = ''; return out; }
}
// Halve repeatedly for a clean small copy.
export function shrink(g, src, w, h) { let s = src, sw = src.width, sh = src.height; while (sw > w * 2.2 && sh > h * 2.2) { const nw = Math.max(w, Math.ceil(sw / 2)), nh = Math.max(h, Math.ceil(sh / 2)), c = mk(nw, nh); c.x.imageSmoothingQuality = 'high'; c.x.drawImage(s, 0, 0, sw, sh, 0, 0, nw, nh); if (s !== src) s.width = 0; s = c; sw = nw; sh = nh; } g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalCompositeOperation = 'source-over'; g.drawImage(s, 0, 0, sw, sh, 0, 0, w, h); if (s !== src) s.width = 0; }
