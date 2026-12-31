// Stickers: sticky notes and simple marks to start with, plus anything you save from your own pages.
import { h, svg, popover, toast, uid, confirm } from '../../kit/ui.js';
import { db } from './store.js';
import { I } from './icons.js';
import * as K from './ink.js';
import { loadBitmaps, bitmapNow } from './pdf.js';
const shape = (o, c, f) => ({ t: 'shape', c, f, w: 1.6, d: 0, ...o }), poly = (pts, c, f = c) => shape({ k: 'poly', pts }, c, f), line = (pts, c) => shape({ k: 'line', pts }, c, null);
const star = n => Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 9 : 21; return [24 + Math.cos(a) * r, 24 + Math.sin(a) * r]; });
const heart = Array.from({ length: 36 }, (_, k) => { const t = k / 36 * 2 * Math.PI; return [24 + 1.3 * 16 * Math.sin(t) ** 3, 22 - 1.3 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; });
const note = bg => ({ t: 'text', x: 0, y: 0, w: 130, h: 0, r: 0, text: 'Note', size: 13, c: '#3a382f', bg, al: 'left', font: 'sans' });
const BUILT = [
  ...['#ffe58a', '#cfe8c6', '#f9c9c3', '#cfe3f3'].map(c => [note(c)]), [poly(star(), '#d9a11e')], [poly(heart, '#c2473a')], [shape({ k: 'ellipse', cx: 24, cy: 24, rx: 20, ry: 20, r: 0 }, '#3f6b4a', '#3f6b4a'), shape({ k: 'line', pts: [[14, 25], [21, 32]] }, '#3f6b4a'), shape({ k: 'line', pts: [[21, 32], [34, 16]] }, '#3f6b4a')],
  [line([[10, 10], [38, 38]], '#a63d2f'), line([[38, 10], [10, 38]], '#a63d2f')], [shape({ k: 'arrow', pts: [[4, 24], [64, 24]] }, '#2a4b7c')], [poly([[4, 6], [96, 6], [96, 46], [34, 46], [22, 60], [22, 46], [4, 46]], '#5b605d', '#ffffff')], [line([[12, 4], [12, 50]], '#6b4530'), poly([[12, 6], [46, 15], [12, 25]], '#d9542b')], [poly([[4, 6], [40, 6], [40, 48], [22, 36], [4, 48]], '#2f7f7a')],
];
const boxOf = items => items.reduce((b, i) => K.union(b, K.bbox(i)), null), ready = items => items.map(i => i.t === 'text' ? { ...i, h: Math.max(i.h, K.textHeight(i), i.bg ? 58 : 0) } : i);
export const load = async () => (await db.get('meta', 'stickers'))?.v || [];
export async function saveSticker(items, box) { const v = await load(); v.unshift({ id: uid(), items: items.map(i => K.moved(i, { dx: -box.x, dy: -box.y })), w: box.w, h: box.h }); await db.put('meta', { k: 'stickers', v, mod: Date.now() }); toast('Saved to your stickers'); }
function preview(items) { const c = h('canvas'), b = boxOf(items), S = 128, k = Math.min(S / b.w, S / b.h, 4) * .92; c.width = c.height = S; const paint = () => { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.setTransform(k, 0, 0, k, (S - b.w * k) / 2 - b.x * k, (S - b.h * k) / 2 - b.y * k); K.drawItems(g, items, { images: bitmapNow }); }; paint(); loadBitmaps(items).then(a => a && paint()); return c; }
export async function stickerBox(ed, el) {
  const mine = await load(); let o; const use = items => { o?.close(); const at = ed.centre(); if (!at) return; const list = ready(items), b = boxOf(list), now = Date.now(); ed.put(at.pv, list.map(i => ({ ...K.moved(i, { dx: at.x - b.x - b.w / 2, dy: at.y - b.y - b.h / 2 }, false), at: now }))); };
  const cell = (items, del) => h('div.stk', h('button', { onclick: () => use(items), 'aria-label': 'Add sticker' }, preview(items)), del ? h('button.stx', { 'aria-label': 'Delete sticker', onclick: async e => { const w = e.currentTarget.parentNode; if (!await confirm({ title: 'Delete this sticker?', text: 'Pages that already use it keep it.', label: 'Delete', danger: true })) return; const v = (await load()).filter(s => s.id !== del); await db.put('meta', { k: 'stickers', v, mod: Date.now() }); w.remove(); } }, svg('<path d="M7 7l10 10M17 7L7 17"/>')) : null);
  o = popover(el, h('div.stickers', h('h3', 'Notes and marks'), h('div.stgrid', BUILT.map(b => cell(ready(b)))), h('h3', 'Yours'), mine.length ? h('div.stgrid', mine.map(s => cell(s.items, s.id))) : h('p.k-note', 'Select anything on a page, tap ⋯ and choose “Save as sticker”. It will appear here.')));
}
