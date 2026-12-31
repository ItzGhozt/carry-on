// Recognises a rough line, circle or polygon when the Pencil is held still at the end of a stroke.
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
export function simplify(P, tol) { if (P.length < 3) return P.slice(); let m = 0, x = 0; const a = P[0], b = P[P.length - 1]; for (let k = 1; k < P.length - 1; k++) { const d = segDist(P[k][0], P[k][1], ...a, ...b); if (d > m) { m = d; x = k; } } if (m <= tol) return [a, b]; return [...simplify(P.slice(0, x + 1), tol).slice(0, -1), ...simplify(P.slice(x), tol)]; }
function squareUp(c) { // nearly right-angled quads become true rectangles
  for (let k = 0; k < 4; k++) { const a = c[(k + 3) % 4], b = c[k], d = c[(k + 1) % 4], u = [a[0] - b[0], a[1] - b[1]], v = [d[0] - b[0], d[1] - b[1]]; if (Math.abs((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)) > .32) return c; }
  const cx = c.reduce((a, p) => a + p[0], 0) / 4, cy = c.reduce((a, p) => a + p[1], 0) / 4; let a = Math.atan2(c[1][1] - c[0][1] + c[2][1] - c[3][1], c[1][0] - c[0][0] + c[2][0] - c[3][0]); const q = Math.round(a / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(a - q) < .14) a = q;
  const w = (Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1])) / 4, h = (Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]) + Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1])) / 4, C = Math.cos(a), S = Math.sin(a);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [cx + x * C - y * S, cy + x * S + y * C]);
}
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
// Points along a recognised shape, evenly spaced. Open curves become one clean arc.
export function outline(S, step = 3) {
  const out = [], seg = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); };
  if (S.k === 'line') { seg(...S.pts); out.push(S.pts[1]); } else if (S.k === 'poly') { S.pts.forEach((p, k) => seg(p, S.pts[(k + 1) % S.pts.length])); out.push(S.pts[0]); }
  else if (S.k === 'arc') { const [a, c, b] = S.pts, L = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]), n = Math.max(4, Math.ceil(L / step)); for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } }
  else { const n = Math.max(24, Math.ceil(Math.PI * (S.rx + S.ry) / step)), c = Math.cos(S.r), s = Math.sin(S.r), o = S.a0 || 0; for (let k = 0; k <= n; k++) { const a = o + k / n * Math.PI * 2, x = Math.cos(a) * S.rx, y = Math.sin(a) * S.ry; out.push([S.cx + x * c - y * s, S.cy + x * s + y * c]); } } return out;
}
export function tidy(flat) {
  const S = recognise(flat); if (S && S.k !== 'arrow') { if (S.k === 'ellipse') S.a0 = Math.atan2(flat[1] - S.cy, flat[0] - S.cx) - S.r; return S; }
  const P = []; for (let k = 0; k < flat.length; k += 3) P.push([flat[k], flat[k + 1]]); if (P.length < 5) return null; const a = P[0], b = P[P.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 12) return null; let m = 0, side = 0, q = null; for (const p of P) { const d = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L; if (Math.abs(d) > Math.abs(m)) { m = d; q = p; } side = Math.sign(d) !== Math.sign(m) ? Math.max(side, Math.abs(d)) : side; }
  if (!q || side > Math.abs(m) * .3) return null; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; return { k: 'arc', pts: [a, [2 * q[0] - mx, 2 * q[1] - my], b] };
}
