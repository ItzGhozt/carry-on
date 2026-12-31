// Colour helpers and a compact picker: palette on top, free choice below.
import { h } from './ui.js';
export const hexToRgb = c => { const v = parseInt(c.slice(1), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export function hsvToRgb(H, s, v) { const f = n => { const k = (n + H / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; }
export function rgbToHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const m = Math.max(r, g, b), d = m - Math.min(r, g, b); let H = 0; if (d) H = 60 * (m === r ? ((g - b) / d) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4); return [(H + 360) % 360, m ? d / m : 0, m]; }
export function dragArea(el, on) { // reports 0..1 positions while dragging
  let r; const go = e => on(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)), e.type);
  el.style.touchAction = 'none'; el.addEventListener('pointerdown', e => { r = el.getBoundingClientRect(); el.setPointerCapture(e.pointerId); go(e); el.onpointermove = go; e.preventDefault(); }); const end = e => { if (el.onpointermove) { el.onpointermove = null; go(e); } }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
export function picker(value, on, { palette, extra } = {}) {
  let [H, S, V] = rgbToHsv(...hexToRgb(value)); const dot = h('i.k-cdot'), sv = h('div.k-sv', dot), hd = h('i.k-hdot'), hue = h('div.k-hue', hd), hex = h('input.k-in.k-hex', { value: value.toUpperCase(), maxLength: 7, spellcheck: false, autocapitalize: 'characters', 'aria-label': 'Colour code', onchange: () => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim()); if (m) set('#' + m[1].toLowerCase()); else hex.value = cur().toUpperCase(); } }), now = h('span.k-now');
  const cur = () => rgbToHex(...hsvToRgb(H, S, V)), paint = () => { sv.style.setProperty('--h', `hsl(${H} 100% 50%)`); dot.style.left = S * 100 + '%'; dot.style.top = (1 - V) * 100 + '%'; hd.style.left = H / 360 * 100 + '%'; const c = cur(); now.style.background = c; hex.value = c.toUpperCase(); for (const b of pal.children) b.classList.toggle('on', b.dataset.c === c); };
  const set = c => { [H, S, V] = rgbToHsv(...hexToRgb(c)); paint(); on(c, true); };
  const pal = h('div.k-pal', (palette || []).map(c => h('button', { style: { background: c }, 'data-c': c, 'aria-label': c, onclick: () => set(c) })));
  dragArea(sv, (x, y, t) => { S = x; V = 1 - y; paint(); on(cur(), t !== 'pointermove' && t !== 'pointerdown'); }); dragArea(hue, (x, _, t) => { H = Math.min(359.9, x * 360); paint(); on(cur(), t !== 'pointermove' && t !== 'pointerdown'); });
  const el = h('div.k-picker', palette ? pal : null, sv, hue, h('div.k-crow', now, hex), extra); paint(); el.set = c => { [H, S, V] = rgbToHsv(...hexToRgb(c)); paint(); }; return el;
}
