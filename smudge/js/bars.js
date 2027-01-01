// Top bar, tool rail with the size and strength sliders.
import { h, svg, menu, toast } from '../../kit/ui.js';
import { I } from './icons.js';
import { status, prefs } from './doc.js';
import { colorPanel, brushPanel, layerPanel } from './panels.js';
import { adjustMenu } from './adjust.js';
import { actions, guideSheet } from './actions.js';
export function bars(S) {
  const T = S.T, b = (i, l, on, c = '') => h('button.tb', { 'aria-label': l, title: l, onclick: on, class: c }, svg(i));
  const undo = b(I.undo, 'Undo', () => S.undo()), redo = b(I.redo, 'Redo', () => S.redo()), swatch = h('button.sw', { 'aria-label': 'Colour', onclick: e => colorPanel(S, e.currentTarget) }), save = h('span.save'), title = h('button.ttl', { onclick: e => actions(S, e.currentTarget) }), zoom = h('button.zm', { 'aria-label': 'Fit to screen', onclick: () => S.fly(() => { S.v.r = 0; S.fit(); }) }), lock = b(I.unlock, 'Lock the canvas', () => S.setLock(!S.pen.o.lock));
  const film = b(I.film, 'Animation', () => S.tl.enable(!S.doc.m.anim)), layers = b(I.layers, 'Layers', e => layerPanel(S, e.currentTarget)), guide = b(I.guide, 'Guides', () => guideSheet(S));
  const top = h('header.top', b(I.back, 'Gallery', () => S.app.leave()), title, save, h('div.sp'), lock, zoom, b(I.adjust, 'Adjustments', e => adjustMenu(S, e.currentTarget)), guide, film, layers, swatch, b(I.more, 'More', e => actions(S, e.currentTarget)));
  const tools = [['brush', I.brush, 'Brush'], ['smudge', I.smudge, 'Smudge'], ['erase', I.eraser, 'Eraser'], ['fill', I.fill, 'Fill'], ['select', I.select, 'Select'], ['move', I.move, 'Move and resize']].map(([k, i, l]) => { const x = b(i, l, e => { if ((k === 'brush' || k === 'erase' || k === 'smudge') && T.tool === k) { brushPanel(S, e.currentTarget, k); return; } S.setTool(k); }); x.dataset.t = k; return x; });
  const tip = h('div.tip', { hidden: true }); let tt;
  const slider = (label, get, set, show) => { const f = h('i'), el = h('div.vs', { role: 'slider', 'aria-label': label, tabindex: 0 }, f); const at = v => { f.style.height = v * 100 + '%'; el.setAttribute('aria-valuenow', Math.round(v * 100)); }; let y0, v0, fine; el.style.touchAction = 'none';
    const say = v => { const r = el.getBoundingClientRect(); tip.hidden = false; tip.style.transform = `translate(${prefs.get('lefty') ? r.left - 104 : r.right + 10}px,${r.top + r.height / 2 - 48}px)`; tip.replaceChildren(...show(v)); clearTimeout(tt); tt = setTimeout(() => { tip.hidden = true; }, 900); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); y0 = e.clientY; const r = el.getBoundingClientRect(), v = 1 - (e.clientY - r.top) / r.height; v0 = get(); if (Math.abs(v - v0) > .12) { v0 = Math.max(0, Math.min(1, v)); set(v0); at(v0); } say(v0); el.onpointermove = m => { const dx = Math.abs(m.clientX - e.clientX), k = dx > 60 ? .25 : 1; const n = Math.max(0, Math.min(1, v0 + (y0 - m.clientY) / r.height * k)); if (k !== fine) { v0 = get(); y0 = m.clientY; fine = k; return; } set(n); at(n); say(n); }; }); const up = () => { el.onpointermove = null; fine = 1; S.keep(); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.draw = () => at(get()); el.say = () => say(get()); return el; };
  const brushish = () => T.tool === 'brush' || T.tool === 'erase', disc = v => { const p = S.px(S.brushOf(), v), d = Math.min(84, p * S.v.s); return [h('i', { style: { width: d + 'px', height: d + 'px' } }), h('b', (p < 10 ? p.toFixed(1) : Math.round(p)) + ' px')]; };
  const size = slider('Size', () => T.tool === 'smudge' ? T.sm.size : S.sizeT(), v => { if (T.tool === 'smudge') T.sm.size = v; else T.sizes[S.brushOf().id] = v; }, v => T.tool === 'smudge' ? [h('b', Math.round((4 + 380 * v * v) * S.k) + ' px')] : disc(v));
  const op = slider('Strength', () => T.tool === 'smudge' ? T.sm.amt : S.opT(), v => { v = Math.max(.01, v); if (T.tool === 'smudge') T.sm.amt = v; else T.ops[S.brushOf().id] = v; }, v => [h('i', { style: { width: '54px', height: '54px', opacity: v } }), h('b', Math.round(v * 100) + '%')]);
  const rail = h('nav.rail', h('div.tools', tools), h('div.sl', size, op), h('div.ur', undo, redo)); S.el.append(top, rail, tip);
  const o = {
    draw() { for (const t of tools) t.classList.toggle('on', t.dataset.t === T.tool); const on = brushish() || T.tool === 'smudge'; rail.querySelector('.sl').classList.toggle('off', !on); size.draw(); op.draw(); film.classList.toggle('on', !!S.doc.m.anim); guide.classList.toggle('lit', S.doc.m.guide?.kind && S.doc.m.guide.kind !== 'none'); title.textContent = S.doc.m.title; S.el.classList.toggle('lefty', !!prefs.get('lefty')); this.lock(); this.undo(); this.color(); this.status(); },
    lock() { const on = !!S.pen?.o.lock; lock.classList.toggle('on', on); lock.replaceChildren(svg(on ? I.lock : I.unlock)); lock.title = on ? 'Unlock the canvas' : 'Lock the canvas'; lock.setAttribute('aria-label', lock.title); },
    undo() { undo.disabled = !S.doc.undos.length && !S.tool?.undo; redo.disabled = !S.doc.redos.length; }, color() { swatch.style.setProperty('--c', T.color); },
    status() { const e = status.state === 'error'; save.className = 'save' + (e ? ' bad' : ''); save.textContent = e ? (status.error?.name === 'QuotaExceededError' ? 'Not saved: storage is full' : 'Not saved yet, trying again') : ''; },
    zoom() { const p = Math.round(S.v.s * 100 * (devicePixelRatio || 1) / 1); if (p !== this.shown) { this.shown = p; zoom.textContent = p + '%'; } }, nudge(d) { if (!brushish() && T.tool !== 'smudge') return; const g = T.tool === 'smudge' ? T.sm.size : S.sizeT(), v = Math.max(0, Math.min(1, g + d)); if (T.tool === 'smudge') T.sm.size = v; else T.sizes[S.brushOf().id] = v; size.draw(); size.say(); S.keep(); },
  }; return o;
}
