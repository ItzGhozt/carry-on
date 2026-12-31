// Flashcards: pages in pairs (front, back) with spaced repetition. Cards you find hard come back sooner.
import { h, svg } from '../../kit/ui.js';
import { getPage, saveBook } from './store.js';
import { pageCanvas } from './pdf.js';
const DAY = 864e5;
export const pairs = b => { const o = []; for (let n = 0; n < b.pages.length; n += 2) o.push([b.pages[n], b.pages[n + 1]]); return o; };
export const due = b => pairs(b).filter(([f, back]) => back && (b.srs?.[f.id]?.due || 0) <= Date.now());
export function grade(s = {}, g, now = Date.now()) { // g: 0 again, 1 hard, 2 good, 3 easy
  let { ease = 2.4, ivl = 0, reps = 0 } = s; if (g === 0) return { ease: Math.max(1.3, ease - .2), ivl: 0, reps: 0, due: now + 6e5 };
  ease = Math.max(1.3, ease + [0, -.15, 0, .12][g]); ivl = reps === 0 ? [0, .5, 1, 4][g] : reps === 1 ? [0, 2, 3, 7][g] : ivl * [0, 1.2, ease, ease * 1.3][g]; ivl = Math.min(ivl, 365); return { ease, ivl, reps: reps + 1, due: now + ivl * DAY };
}
const inDays = v => v < 1 ? (v * 24 < 1 ? '10 min' : Math.round(v * 24) + ' hr') : v < 31 ? Math.round(v) + (Math.round(v) === 1 ? ' day' : ' days') : Math.round(v / 30) + ' mo';
export function study(book, done) {
  const all = pairs(book).filter(p => p[1]); let queue = due(book).filter(p => p[1]), extra = false, seen = 0, turn = 0; if (!queue.length) { extra = true; queue = all.slice().sort(() => Math.random() - .5); }
  const face = h('button.face', { 'aria-label': 'Turn the card over' }), foot = h('div.sfoot'), info = h('span'), el = h('div.study', h('div.shead', h('button.tb', { 'aria-label': 'Close', onclick: () => close() }, svg('<path d="M6 6l12 12M18 6L6 18"/>')), h('b', book.title), info), h('div.sface', face), foot); document.body.append(el);
  const close = () => { el.remove(); removeEventListener('keydown', keys); done?.(); }, show = async (ref, n) => { const me = ++turn, p = await getPage(ref.id); if (!p) return; const k = Math.min((innerWidth - 40) / p.w, (innerHeight - 190) / p.h), c = await pageCanvas(p, k * Math.min(2, devicePixelRatio || 1)); if (me !== turn) return; c.style.width = p.w * k + 'px'; c.style.height = p.h * k + 'px'; face.replaceChildren(c); face.dataset.side = n; };
  let cur, back = false; const next = () => { cur = queue.shift(); if (!cur) { face.replaceChildren(); foot.replaceChildren(h('p.sdone', all.length ? (extra ? 'That was every card.' : `Done for now. ${seen} ${seen === 1 ? 'card' : 'cards'} reviewed.`) : 'There are no cards yet.'), h('button.k-btn.main', { onclick: close }, 'Close')); info.textContent = ''; return; } back = false; info.textContent = queue.length + 1 + ' left'; show(cur[0], 'front'); foot.replaceChildren(h('button.k-btn.main', { onclick: flip }, 'Show answer')); };
  const flip = () => { if (!cur) return; back = !back; show(cur[back ? 1 : 0], back ? 'back' : 'front'); if (back) { const s = book.srs?.[cur[0].id]; foot.replaceChildren(...['Again', 'Hard', 'Good', 'Easy'].map((l, g) => h('button.k-btn', { class: g === 2 ? 'main' : '', onclick: () => rate(g) }, l, h('small', extra ? '' : inDays(g ? grade(s, g).ivl : .004))))); } };
  const rate = async g => { seen++; if (!extra) { book.srs = { ...book.srs, [cur[0].id]: grade(book.srs?.[cur[0].id], g) }; saveBook(book).catch(() => {}); } if (g === 0) queue.splice(Math.min(3, queue.length), 0, cur); next(); };
  const keys = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!cur) close(); else if (!back) flip(); } else if (back && /^[1-4]$/.test(e.key)) rate(+e.key - 1); else if (e.key === 'Escape') close(); }; addEventListener('keydown', keys); face.onclick = flip; next();
}
