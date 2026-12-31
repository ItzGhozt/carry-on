// The brush library. Every tip and paper texture is generated here, so the whole set is a few kilobytes and works offline.
export const N = 256;
export const rng = seed => { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
// Tileable value noise, 0..1
export function noise(seed, cells) { const r = rng(seed), g = new Float32Array(cells * cells).map(() => r()); return (x, y) => { x = (x % 1 + 1) % 1 * cells; y = (y % 1 + 1) % 1 * cells; const x0 = x | 0, y0 = y | 0, x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells; let u = x - x0, v = y - y0; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1]; return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }; }
export function fbm(seed, cells, oct = 4) { const n = []; for (let k = 0; k < oct; k++) n.push(noise(seed + k * 31, cells << k)); return (x, y) => { let s = 0, a = .5, t = 0; for (const f of n) { s += f(x, y) * a; t += a; a *= .5; } return s / t; }; }

const field = f => { const a = new Uint8ClampedArray(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) a[y * N + x] = 255 * f((x + .5) / N * 2 - 1, (y + .5) / N * 2 - 1); return a; };
const drawn = f => { const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true }); g.translate(N / 2, N / 2); g.scale(N / 2, N / 2); g.fillStyle = g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round'; f(g); const d = g.getImageData(0, 0, N, N).data, a = new Uint8ClampedArray(N * N); for (let k = 0; k < a.length; k++) a[k] = d[k * 4 + 3]; return a; };
const disc = (h, x, y) => 1 - smooth(h, .985, Math.hypot(x, y));
const dots = (seed, n, r0, r1, spread = .9, pow = .5) => drawn(g => { const r = rng(seed); for (let k = 0; k < n; k++) { const a = r() * 6.2832, d = Math.pow(r(), pow) * spread, q = r0 + (r1 - r0) * Math.pow(r(), 3); g.globalAlpha = .45 + r() * .55; g.beginPath(); g.ellipse(Math.cos(a) * d, Math.sin(a) * d, q, q * (.75 + r() * .25), a, 0, 7); g.fill(); } });
const TIP = {
  round: () => field((x, y) => disc(.955, x, y)), firm: () => field((x, y) => disc(.72, x, y)), medium: () => field((x, y) => disc(.3, x, y)), soft: () => field((x, y) => { const r = Math.min(1, Math.hypot(x, y)); return Math.pow(1 - r * r, 2.2); }), square: () => field(() => 1),
  graphite: () => { const f = noise(3, 90), q = fbm(9, 6, 3); return field((x, y) => disc(.35, x, y) * smooth(.28, .62, f(x / 2, y / 2) * .7 + q(x / 2, y / 2) * .5)); },
  charcoal: () => { const f = fbm(21, 24, 3), q = fbm(4, 5, 3); return field((x, y) => { const r = Math.hypot(x, y) + (q(x / 2 + .5, y / 2 + .5) - .5) * .55; return (1 - smooth(.6, .95, r)) * smooth(.4, .6, f(x / 2 + .5, y / 2 + .5)); }); },
  chalk: () => { const f = fbm(33, 40, 2), q = fbm(14, 6, 3); return field((x, y) => { const r = Math.max(Math.abs(x), Math.abs(y) * 1.05) + (q(x / 2 + .5, y / 2 + .5) - .5) * .3; return (1 - smooth(.78, .92, r)) * smooth(.3, .52, f(x / 2 + .5, y / 2 + .5)); }); },
  bristle: () => dots(7, 150, .015, .075, .86, .55),
  flat: () => { const f = noise(17, 48), q = noise(5, 7); return field((x, y) => { const ax = Math.abs(x), b = f(x / 2 + .5, .3) * .75 + q(x / 2 + .5, y / 2 + .5) * .35; return (1 - smooth(.9, .99, ax)) * (1 - smooth(.2, .3, Math.abs(y) + (f(x / 2 + .5, .7) - .5) * .12)) * smooth(.22, .5, b); }); },
  dry: () => { const f = noise(41, 64), q = fbm(6, 10, 2); return field((x, y) => (1 - smooth(.86, .98, Math.abs(x))) * (1 - smooth(.26, .4, Math.abs(y) + (f(x / 2 + .5, .2) - .5) * .25)) * smooth(.48, .66, f(x / 2 + .5, .5) * .8 + q(x / 2 + .5, y / 2 + .5) * .3)); },
  wash: () => { const q = fbm(12, 4, 4), f = fbm(8, 14, 3); return field((x, y) => { const r = Math.hypot(x, y) + (q(x / 2 + .5, y / 2 + .5) - .5) * .38; const e = smooth(.62, .8, r) * .35; return (1 - smooth(.8, .88, r)) * (.5 + e + (f(x / 2 + .5, y / 2 + .5) - .5) * .5); }); },
  gouache: () => { const q = fbm(19, 9, 3), f = noise(23, 70); return field((x, y) => { const r = Math.hypot(x, y) + (q(x / 2 + .5, y / 2 + .5) - .5) * .22; return (1 - smooth(.82, .93, r)) * (.72 + .28 * f(x / 2 + .5, y / 2 + .5)); }); },
  sponge: () => { const f = fbm(51, 13, 3), q = fbm(2, 5, 2); return field((x, y) => { const r = Math.hypot(x, y) + (q(x / 2 + .5, y / 2 + .5) - .5) * .5; return (1 - smooth(.68, .86, r)) * smooth(.46, .56, f(x / 2 + .5, y / 2 + .5)); }); },
  cloud: () => { const f = fbm(61, 5, 5); return field((x, y) => { const r = Math.min(1, Math.hypot(x, y)); return Math.pow(1 - r * r, 1.4) * smooth(.34, .74, f(x / 2 + .5, y / 2 + .5)); }); },
  spray: () => dots(27, 420, .006, .022, .95, .75), splat: () => dots(13, 46, .02, .34, .74, .9), stipple: () => dots(71, 9, .05, .13, .8, .6), drops: () => dots(88, 16, .03, .2, .85, .7),
  hatch: () => drawn(g => { const r = rng(4); g.lineWidth = .045; for (let k = -4; k <= 4; k++) { g.globalAlpha = .65 + r() * .35; const y = k * .2; const l = Math.sqrt(Math.max(0, .86 - y * y)); g.beginPath(); g.moveTo(-l + r() * .12, y + (r() - .5) * .04); g.quadraticCurveTo(0, y + (r() - .5) * .07, l - r() * .12, y + (r() - .5) * .04); g.stroke(); } }),
  hair: () => drawn(g => { const r = rng(15); for (let k = 0; k < 26; k++) { g.lineWidth = .012 + r() * .018; g.globalAlpha = .5 + r() * .5; const x = (r() - .5) * 1.7; g.beginPath(); g.moveTo(x, -.5 + r() * .3); g.lineTo(x + (r() - .5) * .08, .5 - r() * .3); g.stroke(); } }),
  leaf: () => drawn(g => { g.beginPath(); g.moveTo(0, -.94); g.bezierCurveTo(.62, -.5, .56, .4, 0, .94); g.bezierCurveTo(-.56, .4, -.62, -.5, 0, -.94); g.fill(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = .035; g.beginPath(); g.moveTo(0, -.7); g.lineTo(0, .8); for (let k = -.4; k < .6; k += .24) { g.moveTo(0, k + .16); g.lineTo(.3, k - .06); g.moveTo(0, k + .16); g.lineTo(-.3, k - .06); } g.stroke(); }),
  blade: () => drawn(g => { g.beginPath(); g.moveTo(-.09, .95); g.quadraticCurveTo(-.1, -.1, .34, -.95); g.quadraticCurveTo(.12, 0, .1, .95); g.fill(); }),
  petal: () => drawn(g => { for (let k = 0; k < 5; k++) { g.save(); g.rotate(k * 1.2566); g.beginPath(); g.ellipse(0, -.55, .27, .38, 0, 0, 7); g.fill(); g.restore(); } g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, .15, 0, 7); g.fill(); }),
  star: () => drawn(g => { g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * .62832 - 1.5708, r = k % 2 ? .4 : .95; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.lineWidth = .06; g.fill(); }),
  heart: () => drawn(g => { g.beginPath(); g.moveTo(0, .82); g.bezierCurveTo(-1.35, -.1, -.72, -1.05, 0, -.42); g.bezierCurveTo(.72, -1.05, 1.35, -.1, 0, .82); g.fill(); }),
  bubble: () => drawn(g => { g.lineWidth = .07; g.beginPath(); g.arc(0, 0, .86, 0, 7); g.stroke(); g.lineWidth = .09; g.beginPath(); g.arc(0, 0, .62, 3.6, 4.5); g.stroke(); }),
  snow: () => drawn(g => { g.lineWidth = .07; for (let k = 0; k < 6; k++) { g.save(); g.rotate(k * 1.0472); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -.9); g.moveTo(0, -.55); g.lineTo(.22, -.76); g.moveTo(0, -.55); g.lineTo(-.22, -.76); g.stroke(); g.restore(); } }),
};
const GRAIN = {
  paper: () => { const f = fbm(101, 32, 3), n = noise(7, 128); return (x, y) => smooth(.26, .68, f(x, y) * .7 + n(x, y) * .3); }, tooth: () => { const f = noise(11, 100), n = fbm(3, 12, 3); return (x, y) => smooth(.36, .56, f(x, y) * .75 + n(x, y) * .25); },
  rough: () => { const f = fbm(77, 14, 4); return (x, y) => smooth(.36, .6, f(x, y)); }, canvas: () => { const n = noise(5, 64); return (x, y) => { const a = Math.sin(x * 32 * 6.2832), b = Math.sin(y * 32 * 6.2832), w = (Math.floor(x * 32) + Math.floor(y * 32)) % 2; return clamp(.62 + (w ? a : b) * .3 + (n(x, y) - .5) * .4); }; },
  linen: () => { const n = noise(9, 128), m = noise(19, 128); return (x, y) => clamp(.35 + n(x, .13) * .45 + m(.4, y) * .45); }, cold: () => { const f = fbm(202, 20, 4); return (x, y) => .35 + .65 * smooth(.32, .62, f(x, y)); },
  wood: () => { const f = fbm(31, 4, 3), n = noise(8, 128); return (x, y) => clamp(.5 + .5 * Math.sin((x * 10 + f(x, y) * 3) * 6.2832) * .7 + (n(x, y) - .5) * .5); }, tone: () => (x, y) => { const u = x * 16 % 1 - .5, v = y * 16 % 1 - .5; return 1 - smooth(.27, .36, Math.hypot(u, v)); },
  lines: () => (x, y) => 1 - smooth(.22, .3, Math.abs(y * 24 % 1 - .5)), cross: () => (x, y) => Math.max(1 - smooth(.16, .24, Math.abs((x + y) * 16 % 1 - .5)), 1 - smooth(.16, .24, Math.abs(((x - y) * 16 % 1 + 1) % 1 - .5))), noise: () => { const r = rng(6), a = new Float32Array(N * N).map(() => r()); return (x, y) => a[((y * N | 0) % N) * N + (x * N | 0) % N]; },
};
export const TIPS = Object.keys(TIP), GRAINS = Object.keys(GRAIN);
export const NAMES = { round: 'Hard round', firm: 'Firm round', medium: 'Medium round', soft: 'Soft round', square: 'Square', graphite: 'Graphite', charcoal: 'Charcoal', chalk: 'Chalk', bristle: 'Bristles', flat: 'Flat bristles', dry: 'Dry bristles', wash: 'Wash', gouache: 'Gouache', sponge: 'Sponge', cloud: 'Cloud', spray: 'Spray', splat: 'Splatter', stipple: 'Stipple', drops: 'Drops', hatch: 'Hatching', hair: 'Hair', leaf: 'Leaf', blade: 'Grass', petal: 'Flower', star: 'Star', heart: 'Heart', bubble: 'Bubble', snow: 'Snow', paper: 'Paper', tooth: 'Drawing paper', rough: 'Rough', canvas: 'Canvas', linen: 'Linen', cold: 'Watercolour paper', wood: 'Wood', tone: 'Dots', lines: 'Lines', cross: 'Crosshatch', noise: 'Noise' };
const cache = new Map(); // id -> { a:Uint8, w, h }. Imported tips are added here by brushio.
export function shape(id) { let s = cache.get(id); if (s) return s; if (TIP[id]) s = { a: TIP[id](), w: N, h: N }; else if (id?.startsWith('g:') && GRAIN[id.slice(2)]) { const f = GRAIN[id.slice(2)](), a = new Uint8ClampedArray(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) a[y * N + x] = 255 * f((x + .5) / N, (y + .5) / N); s = { a, w: N, h: N }; } if (s) cache.set(id, s); return s; }
export const addShape = (id, s) => cache.set(id, s);
export const hasShape = id => !!shape(id);

// kind ink = a clean outline; stamp = a textured tip repeated along the line.
export const BASE = { kind: 'stamp', tip: 'round', grain: null, gscale: 1, gdepth: 1, min: 1, max: 120, size: .3, op: 1, flow: 1, space: .08, scatter: 0, count: 1, jsize: 0, jang: 0, jflow: 0, ang: 0, round: 1, follow: 'none', psize: .5, pflow: 0, pcurve: 1, tsize: 0, tflow: 0, smooth: .25, tin: 0, tout: 0, jh: 0, js: 0, jb: 0, mix: 0, blend: 'source-over' };
const B = (set, id, name, o) => ({ ...BASE, id, name, set, ...o });
export const SETS = ['Sketch', 'Ink', 'Paint', 'Dry', 'Air', 'Marker', 'Texture', 'Stamps', 'Light'];
export const LIBRARY = [
  B('Sketch', 'hb', 'Everyday Pencil', { gscale: .5, tip: 'graphite', grain: 'tooth', gdepth: .6, min: 2, max: 60, size: .24, flow: .7, space: .14, psize: .35, pflow: .85, tsize: 1, tflow: .55, jang: 1, smooth: .12 }),
  B('Sketch', 'softpencil', 'Soft Pencil', { gscale: .65, tip: 'graphite', grain: 'paper', gdepth: .72, min: 3, max: 90, size: .2, flow: .7, space: .12, psize: .5, pflow: .8, tsize: 1.2, tflow: .5, jang: 1, smooth: .12 }),
  B('Sketch', 'mech', 'Fine Lead', { gscale: .45, tip: 'medium', grain: 'tooth', gdepth: .4, min: 1, max: 14, size: .36, flow: .75, space: .18, psize: .15, pflow: .7, smooth: .2 }),
  B('Sketch', 'blue', 'Animator’s Pencil', { tip: 'graphite', grain: 'paper', gdepth: .6, min: 2, max: 40, size: .24, flow: .65, space: .1, psize: .6, pflow: .55, tsize: .6, tflow: .4, jang: 1, smooth: .3, tin: .25, tout: .35 }),
  B('Sketch', 'crayon', 'Wax Crayon', { gscale: .42, tip: 'chalk', grain: 'rough', gdepth: .85, min: 5, max: 110, size: .26, flow: .75, space: .1, psize: .25, pflow: .6, jang: 1, tsize: .5, smooth: .1 }),
  B('Sketch', 'coloured', 'Coloured Pencil', { gscale: .6, tip: 'graphite', grain: 'paper', gdepth: .85, min: 3, max: 70, size: .22, flow: .6, space: .1, psize: .3, pflow: .9, tsize: 1, tflow: .3, jang: 1, jb: .05, smooth: .12 }),
  B('Ink', 'studio', 'Studio Pen', { kind: 'ink', min: 1, max: 80, size: .26, psize: .85, smooth: .4, tin: .3, tout: .5 }),
  B('Ink', 'fineliner', 'Fineliner', { kind: 'ink', min: 1, max: 30, size: .26, psize: 0, smooth: .3 }),
  B('Ink', 'brushpen', 'Brush Pen', { kind: 'ink', min: 2, max: 160, size: .3, psize: 1, pcurve: 1.5, smooth: .45, tin: .6, tout: .9 }),
  B('Ink', 'nib', 'Broad Nib', { kind: 'ink', min: 3, max: 120, size: .3, psize: .12, round: .16, ang: -40, follow: 'roll', smooth: .35 }),
  B('Ink', 'dryink', 'Dry Ink', { tip: 'firm', grain: 'rough', gdepth: .7, gscale: .32, min: 2, max: 120, size: .26, space: .05, psize: .85, smooth: .35, tin: .3, tout: .6 }),
  B('Ink', 'bleed', 'Bleeding Ink', { tip: 'gouache', min: 2, max: 90, size: .26, space: .05, psize: .8, jsize: .25, jang: 1, smooth: .3, tout: .3 }),
  B('Ink', 'pixel', 'Pixel', { kind: 'pixel', min: 1, max: 32, size: .02, psize: 0, smooth: 0 }),
  B('Paint', 'gouache', 'Gouache', { gscale: .7, tip: 'gouache', grain: 'cold', gdepth: .3, min: 6, max: 320, size: .32, flow: .85, space: .05, psize: .5, pflow: .3, jang: 1, jb: .03, mix: .15, smooth: .2 }),
  B('Paint', 'oil', 'Oil', { tip: 'bristle', min: 8, max: 340, size: .32, flow: .8, space: .035, psize: .4, pflow: .35, follow: 'dir', jb: .06, js: .04, mix: .55, smooth: .25 }),
  B('Paint', 'flat', 'Flat Brush', { tip: 'flat', ang: 90, rf: 'dir', min: 8, max: 340, size: .34, flow: .7, space: .03, psize: .3, pflow: .4, follow: 'roll', jb: .05, mix: .35, smooth: .25 }),
  B('Paint', 'drybrush', 'Dry Brush', { tip: 'dry', ang: 90, grain: 'paper', gdepth: .55, min: 10, max: 380, size: .34, flow: .75, space: .03, psize: .3, pflow: .5, follow: 'dir', jb: .06, smooth: .2 }),
  B('Paint', 'water', 'Watercolour', { tip: 'wash', grain: 'cold', gdepth: .55, min: 12, max: 420, size: .36, op: .75, flow: .16, space: .07, psize: .6, pflow: .4, jang: 1, jsize: .15, blend: 'multiply', smooth: .25 }),
  B('Paint', 'wash', 'Wet Wash', { tip: 'wash', grain: 'cold', gdepth: .4, min: 30, max: 700, size: .4, op: .6, flow: .1, space: .1, scatter: .12, count: 2, psize: .3, pflow: .5, jang: 1, jsize: .3, blend: 'multiply', smooth: .2 }),
  B('Paint', 'round', 'Round Brush', { tip: 'firm', grain: 'cold', gscale: .5, gdepth: .22, min: 3, max: 260, size: .3, flow: .9, space: .05, psize: .85, mix: .25, smooth: .25, tout: .3 }),
  B('Dry', 'charcoal', 'Willow Charcoal', { tip: 'charcoal', grain: 'paper', gdepth: .9, min: 6, max: 260, size: .28, flow: .55, space: .08, psize: .3, pflow: .75, tsize: .9, tflow: .3, jang: 1, smooth: .1 }),
  B('Dry', 'compressed', 'Dark Charcoal', { gscale: .45, tip: 'charcoal', grain: 'rough', gdepth: .6, min: 4, max: 160, size: .26, flow: .9, space: .07, psize: .4, pflow: .5, jang: 1, smooth: .1 }),
  B('Dry', 'chalk', 'Chalk', { tip: 'chalk', grain: 'rough', gdepth: .95, gscale: .5, min: 8, max: 280, size: .28, flow: .7, space: .07, psize: .2, pflow: .6, jang: .15, follow: 'az', smooth: .1 }),
  B('Dry', 'pastel', 'Soft Pastel', { tip: 'chalk', grain: 'paper', gdepth: .7, min: 10, max: 320, size: .3, flow: .6, space: .06, psize: .3, pflow: .6, jang: 1, jb: .04, mix: .2, smooth: .1 }),
  B('Dry', 'conte', 'Conté Stick', { tip: 'square', ang: 90, rf: 'dir', grain: 'tooth', gdepth: .9, min: 4, max: 160, size: .24, round: .4, flow: .65, space: .05, psize: .2, pflow: .7, follow: 'roll', smooth: .1 }),
  B('Air', 'airsoft', 'Soft Air', { tip: 'soft', min: 10, max: 900, size: .36, flow: .12, space: .06, psize: .2, pflow: 1, smooth: .1 }),
  B('Air', 'airmed', 'Medium Air', { tip: 'medium', min: 6, max: 700, size: .3, flow: .25, space: .05, psize: .3, pflow: 1, smooth: .15 }),
  B('Air', 'airhard', 'Hard Air', { tip: 'firm', min: 4, max: 600, size: .28, flow: .5, space: .04, psize: .3, pflow: .9, smooth: .15 }),
  B('Air', 'speckle', 'Speckle Air', { tip: 'spray', min: 14, max: 700, size: .34, flow: .5, space: .12, psize: .4, pflow: .8, jang: 1, jsize: .3, smooth: .05 }),
  B('Air', 'grainy', 'Grainy Shade', { tip: 'soft', grain: 'noise', gdepth: 1, min: 10, max: 700, size: .34, flow: .3, space: .06, psize: .2, pflow: 1, smooth: .1 }),
  B('Marker', 'marker', 'Felt Marker', { tip: 'square', min: 6, max: 180, size: .3, op: .7, round: .42, ang: -35, flow: 1, space: .03, psize: 0, blend: 'multiply', smooth: .3 }),
  B('Marker', 'bullet', 'Bullet Marker', { kind: 'ink', min: 4, max: 160, size: .3, op: .65, psize: .1, blend: 'multiply', smooth: .3 }),
  B('Marker', 'hilite', 'Highlighter', { tip: 'square', min: 10, max: 160, size: .36, op: .45, round: .3, ang: 90, flow: 1, space: .03, psize: 0, blend: 'multiply', smooth: .5 }),
  B('Marker', 'drymarker', 'Worn Marker', { tip: 'dry', ang: 90, grain: 'paper', gdepth: .5, min: 8, max: 220, size: .32, flow: .8, space: .03, psize: .1, pflow: .4, follow: 'dir', smooth: .3 }),
  B('Texture', 'halftone', 'Dot Screen', { tip: 'firm', grain: 'tone', min: 14, max: 600, size: .34, space: .06, psize: .4, smooth: .15 }),
  B('Texture', 'lines', 'Line Screen', { tip: 'firm', grain: 'lines', min: 14, max: 600, size: .34, space: .06, psize: .4, smooth: .15 }),
  B('Texture', 'crossh', 'Crosshatch', { tip: 'medium', grain: 'cross', min: 14, max: 600, size: .34, space: .06, flow: .7, psize: .3, pflow: .6, smooth: .15 }),
  B('Texture', 'hatch', 'Hatching', { tip: 'hatch', min: 14, max: 260, size: .34, space: .34, flow: .8, psize: .15, pflow: .5, ang: -45, smooth: .1 }),
  B('Texture', 'spongeb', 'Sponge', { tip: 'sponge', min: 20, max: 500, size: .34, space: .22, flow: .6, jang: 1, psize: .2, pflow: .6, smooth: .05 }),
  B('Texture', 'splat', 'Splatter', { tip: 'splat', min: 16, max: 500, size: .3, space: .6, scatter: .9, jsize: .7, jang: 1, psize: .5, smooth: 0 }),
  B('Texture', 'stipple', 'Stipple', { tip: 'stipple', min: 10, max: 300, size: .3, space: .45, scatter: .3, jsize: .2, jang: 1, psize: .3, smooth: .05 }),
  B('Texture', 'hair', 'Hair', { tip: 'hair', min: 10, max: 260, size: .32, space: .03, flow: .8, psize: .5, follow: 'dir', ang: 90, jb: .05, smooth: .45, tin: .4, tout: .7 }),
  B('Stamps', 'leaves', 'Leaves', { tip: 'leaf', min: 14, max: 300, size: .3, space: .55, scatter: .7, jsize: .5, jang: 1, jb: .18, jh: .04, psize: .4, smooth: 0 }),
  B('Stamps', 'grass', 'Grass', { tip: 'blade', min: 20, max: 340, size: .34, space: .12, scatter: .12, jsize: .5, jang: .09, jb: .22, jh: .03, psize: .4, smooth: 0 }),
  B('Stamps', 'flowers', 'Flowers', { tip: 'petal', min: 14, max: 260, size: .3, space: 1.05, scatter: .7, jsize: .6, jang: 1, jh: .06, jb: .1, psize: .3, smooth: 0 }),
  B('Stamps', 'clouds', 'Clouds', { tip: 'cloud', min: 60, max: 900, size: .4, space: .12, scatter: .35, flow: .28, jsize: .4, jang: 1, psize: .4, pflow: .7, smooth: 0 }),
  B('Stamps', 'stars', 'Stars', { tip: 'star', min: 8, max: 160, size: .28, space: 1.4, scatter: 1.4, jsize: .85, jang: 1, psize: .3, smooth: 0 }),
  B('Stamps', 'hearts', 'Hearts', { tip: 'heart', min: 10, max: 200, size: .3, space: 1.2, scatter: .6, jsize: .5, jang: .06, psize: .3, smooth: 0 }),
  B('Stamps', 'bubbles', 'Bubbles', { tip: 'bubble', min: 10, max: 260, size: .32, space: 1, scatter: 1, jsize: .8, jang: 0, psize: .3, smooth: 0 }),
  B('Stamps', 'snow', 'Snow', { tip: 'snow', min: 10, max: 160, size: .3, space: 1.6, scatter: 1.7, jsize: .7, jang: 1, psize: .3, smooth: 0 }),
  B('Light', 'glow', 'Glow', { tip: 'soft', min: 10, max: 600, size: .32, flow: .22, space: .05, psize: .5, pflow: .6, blend: 'lighter', smooth: .3 }),
  B('Light', 'neon', 'Neon Tube', { kind: 'ink', glow: 1, min: 3, max: 60, size: .28, psize: .15, blend: 'source-over', smooth: .5 }),
  B('Light', 'sparkle', 'Sparkle', { tip: 'spray', min: 14, max: 400, size: .3, space: .3, scatter: .6, jsize: .6, jang: 1, jb: .3, psize: .4, blend: 'lighter', smooth: .05 }),
];
export const ERASERS = [B('Eraser', 'e-hard', 'Clean eraser', { kind: 'ink', min: 2, max: 400, size: .3, psize: .15, smooth: .1 }), B('Eraser', 'e-soft', 'Soft eraser', { tip: 'soft', min: 10, max: 700, size: .34, flow: .35, space: .05, psize: .3, pflow: .8, smooth: .1 }), B('Eraser', 'e-knead', 'Kneaded eraser', { tip: 'charcoal', grain: 'paper', gdepth: .5, min: 8, max: 300, size: .3, flow: .5, space: .07, jang: 1, psize: .3, pflow: .8, smooth: .1 })];
export const sizeOf = (b, t) => b.min + (b.max - b.min) * Math.pow(t, 2.2);
export const sizeInv = (b, px) => Math.pow(clamp((px - b.min) / (b.max - b.min)), 1 / 2.2);
