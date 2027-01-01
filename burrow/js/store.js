// Where notes live. Rules this file keeps:
//  1. A page is written as soon as the pen lifts, in one transaction with everything that belongs to it.
//  2. Nothing is ever overwritten without a copy going to that page's history first.
//  3. Deleting only moves things to the trash. Only "Delete forever" removes data.
//  4. If two copies of a page disagree, both are kept.
import { DB, req } from '../../kit/db.js';
import { uid } from '../../kit/ui.js';
import { zip, unzip } from '../../kit/zip.js';
import { packItem, unpackItem } from './ink.js';
import { LEATHER } from './journal.js';

export const db = new DB('burrow', 1, d => {
  d.createObjectStore('books', { keyPath: 'id' }); d.createObjectStore('folders', { keyPath: 'id' });
  const p = d.createObjectStore('pages', { keyPath: 'id' }); p.createIndex('book', 'book'); p.createIndex('mod', 'mod'); p.createIndex('trashed', 'trashed');
  const h = d.createObjectStore('history', { keyPath: 'n', autoIncrement: true }); h.createIndex('page', 'page'); h.createIndex('book', 'book');
  const f = d.createObjectStore('files', { keyPath: 'id' }); f.createIndex('mod', 'mod'); f.createIndex('book', 'book');
  d.createObjectStore('thumbs', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'k' }); d.createObjectStore('sync', { keyPath: 'path' }); d.createObjectStore('gone', { keyPath: 'path' });
}, d => d.transaction(['meta'], 'readwrite').objectStore('meta').put({ k: 'opened', at: Date.now() }));
const HISTORY_GAP = 10 * 60e3, HISTORY_KEEP = 20;
const listeners = new Set(); export const onStatus = f => { listeners.add(f); return () => listeners.delete(f); };
export const status = { state: 'saved', error: null, at: 0 };
function setStatus(s, error = null) { status.state = s; status.error = error; if (s === 'saved') status.at = Date.now(); for (const f of listeners) f(status); }
export const stamp = prev => Math.max(Date.now(), (prev || 0) + 1);

// ---- library -------------------------------------------------------------------------------------
export const lib = { books: new Map(), folders: new Map() };
export async function loadLibrary() {
  const [b, f] = await db.tx(['books', 'folders'], 'readonly', st => Promise.all([req(st('books').getAll()), req(st('folders').getAll())]));
  lib.books = new Map(b.map(x => [x.id, x])); lib.folders = new Map(f.map(x => [x.id, x]));
}
export const COVERS = LEATHER;
export async function createBook({ title, kind = 'notes', folder = null, paper = { kind: 'ruled', tone: 'white' }, size = [595, 842], cover, pages, spread, grow }) {
  const now = Date.now(), id = uid(), list = pages || [{ w: size[0], h: size[1], paper, ...(grow ? { grow } : {}) }];
  const recs = list.map((p, n) => newPage({ book: id, ...p, mod: now + n }));
  const book = { id, title: title || 'Untitled', kind, folder, paper, size, cover: cover || { c: COVERS[Math.floor(Math.random() * COVERS.length)], s: 0 }, pages: recs.map(p => ({ id: p.id, w: p.w, h: p.h })), created: now, mod: now, opened: now, last: 0, ...(spread ? { spread } : {}), ...(grow ? { grow } : {}) };
  await db.tx(['books', 'pages'], 'readwrite', st => { st('books').put(book); for (const p of recs) st('pages').put(p); });
  lib.books.set(id, book); return book;
}
export const newPage = o => ({ id: uid(), items: [], paper: { kind: 'blank', tone: 'white' }, bg: null, text: '', mod: Date.now(), ...o });
export async function saveBook(book, { quiet } = {}) {
  if (!quiet) book.mod = stamp(book.mod); await db.put('books', plain(book)); lib.books.set(book.id, book); if (!quiet) changed();
}
export async function saveFolder(f) { f.mod = stamp(f.mod); await db.put('folders', f); lib.folders.set(f.id, f); changed(); }
const plain = o => JSON.parse(JSON.stringify(o));
const changeFns = new Set(); export const onChange = f => changeFns.add(f); const changed = () => { for (const f of changeFns) f(); };

// ---- pages ---------------------------------------------------------------------------------------
const dirty = new Map(); let flying = null; const base = new Map(); // page id -> { mod, ids } as last seen in the database
export const pageCache = new Map();
function remember(p) { base.set(p.id, { mod: p.mod, ids: new Set(p.items.map(i => i.id)) }); }
export async function getPage(id) {
  if (dirty.has(id)) return dirty.get(id); const c = pageCache.get(id); if (c) { pageCache.delete(id); pageCache.set(id, c); return c; }
  const p = await db.get('pages', id); if (!p) return null; const again = pageCache.get(id); if (again) return again;
  remember(p); pageCache.set(id, p);
  if (pageCache.size > 60) for (const k of pageCache.keys()) { if (pageCache.size <= 45) break; if (!dirty.has(k)) pageCache.delete(k); }
  return p;
}
// Call after changing page.items. Saving starts immediately; changes made while a save is running are saved right after it.
export function touch(page, { keep } = {}) { if (keep) page._keep = true; page.mod = stamp(page.mod); dirty.set(page.id, page); if (!flying) setStatus('saving'); flush(); }
let retryT = 0;
export function flush() {
  if (flying) return flying; if (!dirty.size) { unstash(); return Promise.resolve(true); }
  clearTimeout(retryT);
  flying = (async () => {
    try { while (dirty.size) { const batch = [...dirty.values()].map(p => ({ page: p, mod: p.mod, keep: p._keep })); await writePages(batch); for (const b of batch) { if (b.page.mod === b.mod) { dirty.delete(b.page.id); delete b.page._keep; } } } unstash(); setStatus('saved'); changed(); return true; }
    catch (e) { console.error('save failed', e); setStatus('error', e); retryT = setTimeout(flush, 4000); return false; }
    finally { flying = null; if (dirty.size && status.state !== 'error') flush(); }
  })();
  return flying;
}
// Last resort. If the app is closed before the database has confirmed a page, the browser may drop that write. So whatever is still on its
// way when the app closes is also put in localStorage, which is written at once, and the next start brings it into the database.
const NOTE = 'burrow.unsaved.', mine = NOTE + uid(); let noted = false;
export function stash() {
  if (!dirty.size) return unstash();
  const list = part => JSON.stringify([...dirty.values()].map(p => { const b = base.get(p.id), added = p.items.filter(i => !b?.ids.has(i.id)); return { base: b?.mod || 0, added: added.map(i => i.id), ...(part ? { part, page: { id: p.id, mod: p.mod, items: added } } : { page: clean(p) }) }; }));
  for (const part of [false, true]) try { localStorage.setItem(mine, list(part)); noted = true; return; } catch {} // a very full page may not fit, so then only what is new on it
}
function unstash() { if (noted) { noted = false; try { localStorage.removeItem(mine); } catch {} } }
export async function rescue() {
  let keys = [], n = 0; try { keys = Object.keys(localStorage).filter(k => k.startsWith(NOTE)); } catch {}
  for (const k of keys) {
    let list = []; try { list = JSON.parse(localStorage.getItem(k)) || []; } catch {}
    for (const e of list) {
      const cur = await db.get('pages', e.page.id); if (!cur || cur.mod === e.page.mod) continue; // erased on purpose, or it was saved after all
      const same = cur.mod === e.base && !e.part, have = new Set(cur.items.map(i => i.id)), add = e.page.items.filter(i => e.added.includes(i.id) && !have.has(i.id));
      if (!same && !add.length) continue; // changed since, by another window or device: then only add what is missing
      const page = same ? e.page : { ...cur, items: [...cur.items, ...add], mod: stamp(Math.max(cur.mod, e.page.mod)) };
      base.set(page.id, { mod: cur.mod, ids: have }); dirty.set(page.id, page); n++;
    }
    if (await flush()) try { localStorage.removeItem(k); } catch {}
  }
  return n;
}
export const hasUnsaved = () => dirty.size > 0;
export const unsavedPages = () => [...dirty.values()];
const clean = p => { const { _keep, ...o } = p; return o; };
async function writePages(batch) {
  const merged = await db.tx(['pages', 'history'], 'readwrite', async st => {
    const P = st('pages'), H = st('history'), res = [];
    for (const b of batch) {
      const cur = await req(P.get(b.page.id)), known = base.get(b.page.id); let extra = [];
      if (cur) {
        const conflict = known && cur.mod !== known.mod; if (conflict) extra = cur.items.filter(i => !known.ids.has(i.id) && !b.page.items.some(j => j.id === i.id));
        const last = await req(H.index('page').openCursor(IDBKeyRange.only(cur.id), 'prev')); const lastAt = last ? last.value.saved : 0;
        const lost = cur.items.length - b.page.items.length > 12;
        if (cur.items.length && (conflict || b.keep || lost || Date.now() - lastAt > HISTORY_GAP)) {
          H.add({ page: cur.id, book: cur.book, at: cur.mod, saved: Date.now(), items: cur.items, why: conflict ? 'other window' : b.keep ? 'before change' : '' });
          const keys = await req(H.index('page').getAllKeys(IDBKeyRange.only(cur.id))); for (const k of keys.slice(0, Math.max(0, keys.length - HISTORY_KEEP))) H.delete(k);
        }
      }
      const items = extra.length ? [...b.page.items, ...extra] : b.page.items; P.put({ ...clean(b.page), items, mod: b.mod }); res.push({ b, extra, items });
    }
    return res;
  });
  for (const { b, extra, items } of merged) { if (extra.length) b.page.items = [...b.page.items, ...extra]; base.set(b.page.id, { mod: b.mod, ids: new Set(items.map(i => i.id)) }); if (extra.length) onMerged?.(b.page); }
}
let onMerged = null; export const setMerged = f => { onMerged = f; };
export const history = id => db.tx(['history'], 'readonly', st => req(st('history').index('page').getAll(id))).then(a => a.reverse());

export async function addPages(book, at, pages) { // pages: partial page records
  const near = book.pages[at - 1] || book.pages[at], sec = n => pages[n].sec !== undefined ? pages[n].sec : near?.sec; // new pages join the section they are put in
  const recs = pages.map(({ sec, ...p }) => newPage({ ...p, book: book.id, mod: stamp() })), next = { ...book, pages: [...book.pages] };
  next.pages.splice(at, 0, ...recs.map((p, n) => ({ id: p.id, w: p.w, h: p.h, ...(sec(n) ? { sec: sec(n) } : {}) }))); next.mod = stamp(book.mod);
  await db.tx(['books', 'pages'], 'readwrite', st => { st('books').put(plain(next)); for (const r of recs) st('pages').put(r); });
  Object.assign(book, next); changed(); return recs;
}
export async function trashPages(book, ids) {
  await flush(); const set = new Set(ids), where = new Map(book.pages.map((p, n) => [p.id, n])), refs = new Map(book.pages.map(p => [p.id, p])), next = { ...book, pages: book.pages.filter(p => !set.has(p.id)), mod: stamp(book.mod) }, now = Date.now();
  await db.tx(['books', 'pages'], 'readwrite', async st => { for (const id of ids) { const p = await req(st('pages').get(id)); if (p) st('pages').put({ ...p, trashed: now, was: where.get(id), ref: plain(refs.get(id) || {}), mod: stamp(p.mod) }); } st('books').put(plain(next)); });
  for (const id of ids) pageCache.delete(id); Object.assign(book, next); changed();
}
export async function restorePages(ids) {
  await db.tx(['books', 'pages'], 'readwrite', async st => {
    for (const id of ids) { const p = await req(st('pages').get(id)); if (!p || !p.trashed) continue; const b = await req(st('books').get(p.book)); if (!b) continue; const { trashed, was, ref, ...rest } = p;
      if (!b.pages.some(x => x.id === id)) { const at = Math.min(was ?? 1e9, b.pages.length), n = { ...ref, id, w: p.w, h: p.h }, L = b.pages[at - 1], R = b.pages[at]; if (!(b.secs || []).some(s => s.id === n.sec) || (L && R && L.sec === R.sec)) { const s = (L || R)?.sec; if (s) n.sec = s; else delete n.sec; } b.pages.splice(at, 0, n); } b.mod = stamp(b.mod); st('books').put(b); st('pages').put({ ...rest, mod: stamp(p.mod) }); }
  });
  for (const id of ids) pageCache.delete(id); await loadLibrary(); changed();
}
export const trashedPages = () => db.tx(['pages'], 'readonly', st => req(st('pages').index('trashed').getAll()));
export async function movePages(from, to, ids, copy) { // within or between notebooks
  await flush(); const set = new Set(ids), moving = from.pages.filter(p => set.has(p.id)), A = { ...from, pages: copy ? from.pages : from.pages.filter(p => !set.has(p.id)), mod: stamp(from.mod) }, B = { ...to, pages: [...to.pages], mod: stamp(to.mod) };
  await db.tx(['books', 'pages'], 'readwrite', async st => { for (const m of moving) { const p = await req(st('pages').get(m.id)); if (!p) continue; const id = copy ? uid() : p.id, { sec, ...ref } = m, s = to.pages.at(-1)?.sec; st('pages').put({ ...p, id, book: to.id, mod: stamp(p.mod) }); B.pages.push({ ...ref, id, ...(s ? { sec: s } : {}) }); } st('books').put(plain(A)); st('books').put(plain(B)); });
  for (const id of ids) pageCache.delete(id); Object.assign(from, A); Object.assign(to, B); changed();
}

// ---- files (pictures, PDFs, recordings) ------------------------------------------------------------
export async function addFile(data, type, name = '', book = null, id = uid()) { const buf = data instanceof ArrayBuffer ? data : data instanceof Uint8Array ? data.slice().buffer : await data.arrayBuffer(); await db.put('files', { id, type, name, book, size: buf.byteLength, data: buf, mod: Date.now() }); return id; }
export const getFile = id => db.get('files', id);

// ---- trash and permanent deletion --------------------------------------------------------------------
export async function trashBook(book) { book.trashed = Date.now(); await saveBook(book); }
export async function restoreBook(book) { delete book.trashed; if (book.folder && !lib.folders.has(book.folder)) book.folder = null; await saveBook(book); }
export async function destroyBook(book) {
  await flush(); await db.tx(['books', 'pages', 'history', 'files', 'thumbs', 'gone', 'meta'], 'readwrite', async st => {
    const P = st('pages'), ids = await req(P.index('book').getAllKeys(book.id)), mine = new Set(), used = new Set();
    await each(P.openCursor(), c => { const s = c.value.book === book.id ? mine : used; if (c.value.bg) s.add(c.value.bg.f); for (const i of c.value.items) if (i.t === 'img') s.add(i.f); });
    await each(st('books').openCursor(), c => { for (const r of c.value.recs || []) (c.value.id === book.id ? mine : used).add(r.f); });
    for (const s of (await req(st('meta').get('stickers')))?.v || []) for (const i of s.items) if (i.t === 'img') used.add(i.f);
    for (const id of ids) { P.delete(id); st('thumbs').delete(id); st('gone').put({ path: '/data/pages/' + id + '.json' }); }
    for (const f of mine) if (!used.has(f)) { st('files').delete(f); st('gone').put({ path: '/data/files/' + f }); }
    for (const k of await req(st('history').index('book').getAllKeys(book.id))) st('history').delete(k);
    st('books').delete(book.id); st('gone').put({ path: '/data/books/' + book.id + '.json' });
  });
  lib.books.delete(book.id); for (const [k, p] of pageCache) if (p.book === book.id) pageCache.delete(k); changed();
}
export const each = (r, f) => new Promise((ok, no) => { r.onerror = () => no(r.error); r.onsuccess = () => { const c = r.result; if (!c) return ok(); f(c); c.continue(); }; });

// Pages that exist but are in no notebook (for example after an interrupted restore) are put back.
export async function heal() {
  const byBook = new Map(); await db.tx(['pages'], 'readonly', st => each(st('pages').index('book').openKeyCursor(), c => { if (!byBook.has(c.key)) byBook.set(c.key, []); byBook.get(c.key).push(c.primaryKey); }));
  const trashed = new Set(await db.tx(['pages'], 'readonly', st => req(st('pages').index('trashed').getAllKeys()))); let n = 0;
  for (const [id, ids] of byBook) {
    let b = lib.books.get(id); const lost = ids.filter(p => !trashed.has(p) && !(b && b.pages.some(x => x.id === p))); if (!lost.length) continue; const ps = await Promise.all(lost.map(p => db.get('pages', p)));
    if (!b) { const now = Date.now(); b = { id, title: 'Recovered notes', kind: 'notes', folder: null, cover: { c: COVERS[5], s: 0 }, paper: ps[0].paper, size: [ps[0].w, ps[0].h], pages: [], created: now, mod: now, opened: now, last: 0 }; }
    b.pages.push(...ps.map(p => ({ id: p.id, w: p.w, h: p.h }))); n += lost.length; await saveBook(b);
  }
  return n;
}

// ---- backup files --------------------------------------------------------------------------------------
export const packPage = p => ({ ...clean(p), items: p.items.map(packItem) });
export const unpackPage = p => ({ ...p, items: (p.items || []).map(unpackItem) });
export async function makeBackup(bookIds, onStep = () => {}) {
  await flush(); const all = !bookIds, books = [...lib.books.values()].filter(b => all || bookIds.includes(b.id)), count = { books: books.length, pages: 0, files: 0 }, files = new Set();
  const ids = []; for (const b of books) { ids.push(...await db.tx(['pages'], 'readonly', st => req(st('pages').index('book').getAllKeys(b.id)))); for (const r of b.recs || []) files.add(r.f); }
  const total = ids.length + books.length + 1;
  async function* entries() {
    yield { name: 'READ ME.txt', data: 'This is a Burrow backup. In Burrow, open Settings, then "Restore from a file", and choose this zip.\nInside are your notebooks (books), pages, and the PDFs, pictures and recordings (files).\n' };
    yield { name: 'folders.json', data: JSON.stringify(all ? [...lib.folders.values()] : []) };
    if (all) yield { name: 'meta.json', data: JSON.stringify((await db.all('meta')).filter(m => m.k === 'stickers').map(m => ({ ...m, v: m.v.map(s => ({ ...s, items: s.items.map(packItem) })) }))) };
    for (const b of books) yield { name: `books/${b.id}.json`, data: JSON.stringify(b) };
    for (const id of ids) { const p = await db.get('pages', id); if (!p) continue; if (p.bg) files.add(p.bg.f); for (const i of p.items) if (i.t === 'img') files.add(i.f); count.pages++; yield { name: `pages/${id}.json`, data: JSON.stringify(packPage(p)) }; }
    for (const s of all ? (await db.get('meta', 'stickers'))?.v || [] : []) for (const i of s.items) if (i.t === 'img') files.add(i.f);
    for (const f of files) { const r = await getFile(f); if (!r) continue; const { data, ...m } = r; count.files++; yield { name: `files/${f}.json`, data: JSON.stringify(m) }; yield { name: `files/${f}`, data: new Uint8Array(data), store: /jpeg|png|audio|video/.test(r.type) }; }
    yield { name: 'manifest.json', data: JSON.stringify({ app: 'burrow', version: 1, at: Date.now(), ...count }) };
  }
  let n = 0; const blob = await zip(entries(), 'application/zip', () => onStep(Math.min(.8, ++n / total * .8)));
  // Read the finished file back before calling it a backup.
  const z = await unzip(blob); let k = 0; for (const name of z.names) { const d = await z.read(name); if (name.endsWith('.json')) JSON.parse(new TextDecoder().decode(d)); onStep(.8 + .2 * ++k / z.names.length); }
  const m = await z.json('manifest.json'); if (m.pages !== ids.length) throw new Error('The backup is missing pages. Please try again.');
  return { blob, count };
}
// Adds what the file contains. Never deletes, and never replaces a newer page: whichever copy is older goes to that page's history.
export async function restoreBackup(blob, onStep = () => {}) {
  const z = await unzip(blob); if (!z.has('manifest.json')) throw new Error('This is not a Burrow backup.'); const man = await z.json('manifest.json'); if (man.app !== 'burrow') throw new Error('This is a backup from a different app.');
  const res = { books: 0, pages: 0, kept: 0 }, pg = z.names.filter(n => n.startsWith('pages/')), fl = z.names.filter(n => /^files\/[^.]+$/.test(n)); let n = 0; const step = () => onStep(++n / (pg.length + fl.length + 1));
  for (const f of fl) { const id = f.slice(6), have = await db.tx(['files'], 'readonly', st => req(st('files').getKey(id))); if (!have) { const m = await z.json(f + '.json'), d = await z.read(f); await db.put('files', { ...m, data: d.buffer.byteLength === d.byteLength ? d.buffer : d.slice().buffer }); } step(); }
  for (const f of pg) { const r = await mergePage(unpackPage(await z.json(f)), 'backup'); res[r === 'kept' ? 'kept' : 'pages'] += r === 'same' ? 0 : 1; step(); }
  for (const f of await z.json('folders.json')) await mergeFolder(f);
  for (const f of z.names.filter(x => x.startsWith('books/'))) { await mergeBook(await z.json(f)); res.books++; }
  if (z.has('meta.json')) for (const m of await z.json('meta.json')) await mergeStickers(m.v.map(s => ({ ...s, items: s.items.map(unpackItem) })));
  await loadLibrary(); await heal(); onStep(1); changed(); return res;
}
export async function mergePage(inc, why) {
  let r = 'same'; await db.tx(['pages', 'history'], 'readwrite', async st => {
    const cur = await req(st('pages').get(inc.id)); if (!cur) { st('pages').put(inc); r = 'new'; return; } if (cur.mod === inc.mod) return;
    const [win, lose] = inc.mod > cur.mod ? [inc, cur] : [cur, inc]; r = win === inc ? 'newer' : 'kept'; if (win === inc) st('pages').put(inc);
    if (lose.items.length) { const seen = await req(st('history').index('page').getAll(inc.id)); if (!seen.some(h => h.at === lose.mod)) st('history').add({ page: lose.id, book: win.book, at: lose.mod, saved: Date.now(), items: lose.items, why }); }
  });
  if (r === 'newer') pageCache.delete(inc.id); return r; // an editor still holding the old copy is caught as a conflict when it saves
}
export async function mergeBook(inc) {
  await db.tx(['books'], 'readwrite', async st => { const cur = await req(st('books').get(inc.id)); if (!cur) { st('books').put(inc); return; } const [a, b] = inc.mod > cur.mod ? [inc, cur] : [cur, inc], ids = new Set(a.pages.map(p => p.id));
    const recs = [...(a.recs || [])]; for (const r of b.recs || []) if (!recs.some(x => x.id === r.id)) recs.push(r); const extra = b.pages.filter(p => !ids.has(p.id)); st('books').put({ ...a, recs, pages: a.pages, maybe: extra.map(p => p.id) }); });
  // Pages only one side knows about: keep the ones that still exist and are not in the trash.
  const b = await db.get('books', inc.id); if (b.maybe) { const add = []; for (const id of b.maybe) { const p = await db.get('pages', id); if (p && !p.trashed && p.book === b.id) add.push({ id, w: p.w, h: p.h }); } delete b.maybe; if (add.length) { b.pages.push(...add); b.mod = stamp(b.mod); } await db.put('books', b); lib.books.set(b.id, b); }
}
export async function mergeFolder(f) { const c = await db.get('folders', f.id); if (!c || c.mod < f.mod) { await db.put('folders', f); lib.folders.set(f.id, f); } }
export async function mergeStickers(list) { const cur = (await db.get('meta', 'stickers'))?.v || [], ids = new Set(cur.map(s => s.id)); const add = list.filter(s => !ids.has(s.id)); if (add.length) await db.put('meta', { k: 'stickers', v: [...cur, ...add], mod: Date.now() }); }

// Text search over titles, typed text, PDF text and outlines.
export async function search(q) {
  const s = q.trim().toLowerCase(); if (!s) return []; const out = [], where = new Map(); for (const b of lib.books.values()) if (!b.trashed) { b.pages.forEach((p, n) => where.set(p.id, [b, n])); if (b.title.toLowerCase().includes(s)) out.push({ book: b, title: true }); for (const o of b.outline || []) if (o.t.toLowerCase().includes(s)) { const n = b.pages.findIndex(p => p.id === o.p); if (n >= 0) out.push({ book: b, n, snip: o.t }); } }
  await db.tx(['pages'], 'readonly', st => each(st('pages').openCursor(), c => { const p = c.value, w = where.get(p.id); if (!w || out.length > 200) return; const t = [p.text, ...p.items.filter(i => i.t === 'text').map(i => i.text)].join(' \n'), k = t.toLowerCase().indexOf(s); if (k >= 0) out.push({ book: w[0], n: w[1], snip: (k > 28 ? '…' : '') + t.slice(Math.max(0, k - 28), k + s.length + 50).replace(/\s+/g, ' ') }); }));
  return out;
}
