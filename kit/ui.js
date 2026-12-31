// Interface helpers: element builder, sheets, popovers, menus, toasts, and handing files to the iPad's share sheet.
export const $ = s => document.querySelector(s);
export function h(tag, props, ...kids) {
  const m = tag.split('.'), el = document.createElement(m[0] || 'div'); if (m.length > 1) el.className = m.slice(1).join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const k in props || {}) {
    const v = props[k]; if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') { for (const s in v) s.startsWith('--') ? el.style.setProperty(s, v[s]) : el.style[s] = v[s]; }
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && !['list', 'type', 'role'].includes(k)) el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(9)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
export const svg = (inner, vb = '0 0 24 24') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', vb); s.setAttribute('aria-hidden', 'true'); s.innerHTML = inner; return s; };

// What to call the thing in the person's hands.
export const DEVICE = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'device' : 'computer';

let layer = 40; const open = [];
const top = () => open[open.length - 1];
document.addEventListener('keydown', e => { if (e.key === 'Escape' && top()) { e.stopPropagation(); top().close(); } }, true);
function mount(el, back, onClose, anchorEl) {
  const o = { el, back, anchorEl, close(v) { const i = open.indexOf(o); if (i < 0) return; open.splice(i, 1); if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur(); el.remove(); back.remove(); onClose?.(v); } };
  back.style.zIndex = ++layer; el.style.zIndex = ++layer; document.body.append(back, el); open.push(o); return o;
}
export const closeAll = () => { while (top()) top().close(); };
export const anyOpen = () => open.length > 0;

export function sheet({ title, body, actions = [], wide, onClose, cls = '', sticky }) {
  const back = h('div.k-back'), el = h('div.k-sheet', { class: (wide ? 'wide ' : '') + cls, role: 'dialog', 'aria-label': title || '' });
  const o = mount(h('div.k-center', { onclick: e => { if (e.target === e.currentTarget && !sticky) o.close(); } }, el), back, onClose);
  const x = h('button.k-x', { 'aria-label': 'Close', onclick: () => o.close() }, svg('<path d="M6 6l12 12M18 6L6 18"/>'));
  const parts = [h('div.k-head', title ? h('h2', title) : null, sticky ? null : x), h('div.k-body', body), actions.length ? h('div.k-actions', actions.map(a => h('button.k-btn', { class: a.main ? 'main' : a.danger ? 'danger' : '', disabled: a.disabled, onclick: async ev => { const b = ev.currentTarget; b.disabled = true; try { if ((await a.on?.(o)) !== false) o.close(); } finally { b.disabled = false; } } }, a.label))) : null]; el.append(...parts.filter(Boolean));
  return o;
}
export function popover(anchor, content, { cls = '', onClose, side } = {}) {
  const prev = top(); if (prev && prev.anchorEl === anchor) { prev.close(); return null; }
  const back = h('div.k-pback', { onpointerdown: e => { e.preventDefault(); e.stopPropagation(); o.close(); } }), el = h('div.k-pop', { class: cls }, content), o = mount(el, back, onClose, anchor);
  o.place = () => {
    const a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, w = el.offsetWidth, ht = el.offsetHeight, W = innerWidth, H = innerHeight, m = 8;
    let x, y;
    if (side === 'right') { x = a.right + 10; y = a.top + a.height / 2 - ht / 2; } else if (side === 'left') { x = a.left - w - 10; y = a.top; }
    else { x = a.left + a.width / 2 - w / 2; y = a.bottom + 8; if (y + ht > H - m && a.top - ht - 8 > m) y = a.top - ht - 8; }
    el.style.left = Math.max(m, Math.min(W - w - m, x)) + 'px'; el.style.top = Math.max(m, Math.min(H - ht - m, y)) + 'px';
  };
  o.place(); requestAnimationFrame(o.place); return o;
}
// items: { label, icon, on, danger, checked, off, sep, note }
export function menu(anchor, items, opts) {
  let o; const el = h('div.k-menu', items.filter(Boolean).map(i => i.sep ? h('hr') : i.head ? h('div.k-mhead', i.head) :
    h('button', { class: (i.danger ? 'danger ' : '') + (i.checked ? 'on' : ''), disabled: i.off, onclick: () => { o.close(); i.on?.(); } }, i.icon ? svg(i.icon) : null, h('span', i.label, i.note ? h('small', i.note) : null), i.checked !== undefined ? svg(i.checked ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '') : null)));
  return o = popover(anchor, el, opts);
}
export function ask({ title, text, value = '', label = 'OK', placeholder = '', area }) {
  return new Promise(ok => {
    let out = null; const i = area ? h('textarea.k-in', { value, placeholder, rows: 5 }) : h('input.k-in', { value, placeholder, type: 'text', autocomplete: 'off', enterkeyhint: 'done', onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { out = i.value.trim(); o.close(); } } });
    const o = sheet({ title, body: h('div', text ? h('p.k-note', text) : null, i), cls: 'small', onClose: () => ok(out), actions: [{ label: 'Cancel' }, { label, main: true, on: () => { out = i.value.trim(); } }] });
    setTimeout(() => { i.focus(); i.select?.(); }, 60);
  });
}
export function confirm({ title, text, label = 'OK', danger, cancel = 'Cancel' }) {
  return new Promise(ok => { let v = false; sheet({ title, body: h('p.k-note', text), cls: 'small', onClose: () => ok(v), actions: [{ label: cancel }, { label, main: !danger, danger, on: () => { v = true; } }] }); });
}
let toastEl, toastT;
export function toast(msg, { action, on, ms = 3200 } = {}) {
  toastEl?.remove(); clearTimeout(toastT);
  toastEl = h('div.k-toast', { role: 'status' }, h('span', msg), action ? h('button', { onclick: () => { toastEl?.remove(); on(); } }, action) : null);
  document.body.append(toastEl); toastT = setTimeout(() => toastEl?.remove(), action ? Math.max(ms, 6000) : ms);
}
export function progress(title) {
  const bar = h('i'), txt = h('p.k-note', ''), o = sheet({ title, sticky: true, cls: 'small', body: h('div', h('div.k-prog', bar), txt) });
  return { set(f, t) { bar.style.width = Math.round(f * 100) + '%'; if (t !== undefined) txt.textContent = t; }, close: () => o.close() };
}
export function toggle(on, change) { const b = h('button.k-sw', { role: 'switch', 'aria-checked': String(!!on), onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); change(v); } }, h('i')); return b; }
export function slider({ min = 0, max = 1, step = .01, value, on, done, label, fmt = v => v }) {
  const out = h('output', fmt(value)), i = h('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: () => { out.textContent = fmt(+i.value); paint(); on?.(+i.value); }, onchange: () => done?.(+i.value) });
  const paint = () => i.style.setProperty('--f', ((+i.value - min) / (max - min) * 100) + '%'); paint();
  const el = h('label.k-slider', h('span', label), i, out); el.set = v => { i.value = v; out.textContent = fmt(+i.value); paint(); }; return el;
}
export function seg(options, value, on) {
  const el = h('div.k-seg', { role: 'radiogroup' }, options.map(([v, l]) => h('button', { role: 'radio', 'aria-checked': String(v === value), onclick: e => { for (const b of el.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); on(v); } }, l))); return el;
}
export const row = (title, note, ctl) => h('div.k-row', h('div', h('b', title), note ? h('small', note) : null), ctl);

// The iPad only opens the share sheet from a tap, so finished files wait behind a button.
export function offerFile(file, { title = 'Ready', note = '', onSaved } = {}) {
  const share = navigator.canShare?.({ files: [file] }) && (navigator.maxTouchPoints > 0);
  const size = file.size > 1e6 ? (file.size / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(file.size / 1e3)) + ' KB';
  return new Promise(ok => {
    let saved = false;
    sheet({ title, cls: 'small', onClose: () => ok(saved), body: h('div', h('p.k-file', file.name, h('small', size)), note ? h('p.k-note', note) : null),
      actions: [{ label: 'Cancel' }, { label: share ? 'Save or share' : 'Download', main: true, on: async () => {
        if (share) { try { await navigator.share({ files: [file] }); saved = true; } catch (e) { if (e.name === 'AbortError') return false; saved = download(file); } } else saved = download(file);
        if (saved) onSaved?.();
      } }] });
  });
}
export function download(file) { const u = URL.createObjectURL(file), a = h('a', { href: u, download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true; }
export function pick(accept, multiple) {
  return new Promise(ok => { const i = h('input', { type: 'file', accept, multiple, style: { position: 'fixed', left: '-99px', opacity: 0 }, onchange: () => { ok([...i.files]); i.remove(); }, oncancel: () => { ok([]); i.remove(); } }); document.body.append(i); i.click(); });
}
export const uid = () => Date.now().toString(36).slice(-7) + crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36).padStart(7, '0'), '').slice(0, 11);
export const ago = t => { const s = (Date.now() - t) / 1000; return s < 45 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' hr ago' : Math.round(s / 86400) + ' days ago'; };
export const bytes = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(0, Math.round(n / 1e3)) + ' KB';
export const local = (ns, k, d) => { try { const v = localStorage.getItem(ns + '.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
export const setLocal = (ns, k, v) => { try { localStorage.setItem(ns + '.' + k, JSON.stringify(v)); } catch {} };
