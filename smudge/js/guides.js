// Drawing guides: grid, isometric, perspective and symmetry. They steer strokes and are never part of the picture.
const PI = Math.PI, ID = [1, 0, 0, 1, 0, 0], mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const about = (m, x, y) => mul(mul([1, 0, 0, 1, x, y], m), [1, 0, 0, 1, -x, -y]), rot = a => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0], flip = a => [Math.cos(2 * a), Math.sin(2 * a), Math.sin(2 * a), -Math.cos(2 * a), 0, 0];
export const KINDS = [['none', 'Off'], ['grid', 'Grid'], ['iso', 'Isometric'], ['persp', 'Perspective'], ['sym', 'Symmetry']];
export const SYM = [['v', 'Left and right'], ['h', 'Top and bottom'], ['q', 'Quarters'], ['r', 'Radial']];
export const fresh = (kind, w, h) => ({ kind, size: Math.round(Math.max(w, h) / 24), op: .45, assist: false, sym: 'v', n: 8, mirror: true, x: w / 2, y: h / 2, a: 0, vp: [[w * .15, h * .45], [w * .85, h * .45]] });
export function symmetry(g, w, h) {
  if (g?.kind !== 'sym') return [ID]; const c = [g.x ?? w / 2, g.y ?? h / 2], a = g.a || 0, A = m => about(m, ...c);
  if (g.sym === 'v') return [ID, A(flip(PI / 2 + a))]; if (g.sym === 'h') return [ID, A(flip(a))]; if (g.sym === 'q') return g.mirror ? [ID, A(flip(PI / 2 + a)), A(flip(a)), A(rot(PI))] : [ID, A(rot(PI / 2)), A(rot(PI)), A(rot(-PI / 2))];
  const n = Math.max(2, Math.min(24, g.n || 8)), out = []; for (let k = 0; k < n; k++) out.push(A(rot(k * 2 * PI / n))); if (g.mirror) for (let k = 0; k < n; k++) out.push(A(mul(rot(k * 2 * PI / n), flip(PI / 2 + a)))); return out;
}
// Keeps a stroke on the nearest guide direction. slack: how far to move before the direction is chosen.
export function assist(g, w, h, slack) {
  if (!g?.assist || !['grid', 'iso', 'persp'].includes(g.kind)) return null; let o = null, dir = null;
  return (x, y, first) => { if (first || !o) { o = [x, y]; dir = null; return o; } const dx = x - o[0], dy = y - o[1], L = Math.hypot(dx, dy); if (!dir) { if (L < slack) return o; const D = g.kind === 'grid' ? [0, PI / 2].map(a => a + (g.a || 0)) : g.kind === 'iso' ? [PI / 6, -PI / 6, PI / 2] : [...g.vp.map(p => Math.atan2(p[1] - o[1], p[0] - o[0])), PI / 2, ...(g.vp.length < 3 ? [0] : [])]; let best = -1; for (const a of D) { const q = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) / L; if (q > best) { best = q; dir = [Math.cos(a), Math.sin(a)]; } } } const t = dx * dir[0] + dy * dir[1]; return [o[0] + dir[0] * t, o[1] + dir[1] * t]; };
}
export function paint(S, g) {
  const G = S.doc.m.guide; if (!G || G.kind === 'none' || S.hideGuides) return; const { w, h } = S.doc, P = (x, y) => S.toScreen(x, y), line = (x, y, X, Y) => { g.moveTo(...P(x, y)); g.lineTo(...P(X, Y)); };
  g.save(); g.beginPath(); for (const [k, q] of [[0, 0], [w, 0], [w, h], [0, h]].entries()) k ? g.lineTo(...P(...q)) : g.moveTo(...P(...q)); g.closePath(); g.clip(); g.lineWidth = 1; g.strokeStyle = G.color || '#3d7fa6'; g.globalAlpha = G.op ?? .45; g.beginPath(); const z = Math.max(4, G.size), L = Math.hypot(w, h);
  if (G.kind === 'grid') { if (z * S.v.s > 3) { for (let x = w / 2 % z; x < w; x += z) line(x, 0, x, h); for (let y = h / 2 % z; y < h; y += z) line(0, y, w, y); } }
  else if (G.kind === 'iso') { if (z * S.v.s > 3) { for (let x = w / 2 % z; x < w; x += z) line(x, 0, x, h); const t = Math.tan(PI / 6), s = z / Math.cos(PI / 6) * Math.cos(PI / 6) * t * 2; for (let y = -w * t; y < h + w * t; y += s) { line(0, y, w, y + w * t); line(0, y, w, y - w * t); } } }
  else if (G.kind === 'persp') for (const [x, y] of G.vp) { const n = 48; for (let k = 0; k < n; k++) { const a = k / n * 2 * PI; line(x, y, x + Math.cos(a) * L * 3, y + Math.sin(a) * L * 3); } line(0, y, w, y); }
  else { const a = G.a || 0, x = G.x, y = G.y, D = G.sym === 'v' ? [PI / 2] : G.sym === 'h' ? [0] : G.sym === 'q' ? [0, PI / 2] : Array.from({ length: G.n }, (_, k) => k * PI / G.n * (G.n % 2 ? 2 : 1) + PI / 2); for (const q of D) { const c = Math.cos(q + a) * L, s = Math.sin(q + a) * L; if (G.sym === 'r' && G.n % 2) line(x, y, x + c, y + s); else line(x - c, y - s, x + c, y + s); } }
  g.stroke(); g.restore();
}
