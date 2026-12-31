// Keeps a copy of every notebook in the app's own Dropbox folder.
//   /data/...            one small file per notebook and page, so only what changed is uploaded
//   /Readable copies/    a normal PDF of each notebook, which opens without this app
import { Dropbox } from '../../kit/dropbox.js';
import { req } from '../../kit/db.js';
import { packItem, unpackItem } from './ink.js';
import * as S from './store.js';
import { local, setLocal } from '../../kit/ui.js';

// App key of the Dropbox app registered for this copy of Burrow. It is not a secret. Empty = entered in Settings.
export const BUILT_IN_KEY = '';
export const box = new Dropbox({ prefix: 'burrow', appKey: BUILT_IN_KEY });
export const state = { state: 'idle', error: null, last: local('burrow', 'lastSync', 0), left: 0 };
const fns = new Set(); export const onSync = f => fns.add(f); const emit = () => { for (const f of fns) f(state); };
const { db } = S; const enc = o => new TextEncoder().encode(JSON.stringify(o));
let makePdf = null; export const setPdfMaker = f => { makePdf = f; };
let busy = null, again = false, timer = 0, wait = 0;

export function soon(ms = 6000) { if (!box.connected) return; clearTimeout(timer); timer = setTimeout(sync, ms); }
export function sync() {
  if (!box.connected) return Promise.resolve(false); if (busy) { again = true; return busy; } clearTimeout(timer);
  busy = (async () => {
    state.state = 'syncing'; state.error = null; emit();
    try { await S.flush(); const bad = [await pull(), await push()].find(Boolean); if (bad) throw bad; state.last = Date.now(); setLocal('burrow', 'lastSync', state.last); state.state = 'ok'; wait = 0; return true; }
    catch (e) { state.error = e; state.state = e.kind === 'offline' || !navigator.onLine ? 'offline' : e.kind === 'signin' ? 'signin' : e.kind === 'full' ? 'full' : 'error'; if (state.state !== 'signin') { wait = Math.min(300000, (wait || 10000) * 2); soon(wait); } if (state.state === 'error') console.error('sync', e); return false; }
    finally { busy = null; state.left = 0; emit(); if (again) { again = false; soon(500); } }
  })();
  return busy;
}
const seen = path => db.get('sync', path), mark = (path, mod, rev) => db.put('sync', { path, mod, rev });

async function pull() {
  const cur = (await db.get('meta', 'cursor'))?.v || null, { entries, cursor } = await box.list(cur); let touched = false;
  const files = entries.filter(e => e['.tag'] === 'file' && e.path_lower.startsWith('/data/')), order = p => p.startsWith('/data/files/') ? 0 : p.startsWith('/data/pages/') ? 1 : 2;
  files.sort((a, b) => order(a.path_lower) - order(b.path_lower));
  const gone = new Set((await db.all('gone')).map(g => g.path.toLowerCase()));
  let bad = null; for (const e of files) { const path = e.path_display || e.path_lower; if (gone.has(e.path_lower)) continue; const s = await seen(path); if (s && s.rev === e.rev) continue; try { await fetchOne(path); touched = true; } catch (x) { if (stop(x)) throw x; if (x.kind !== 'missing') { bad = x; console.error('sync', path, x); } } }
  if (!bad) await db.put('meta', { k: 'cursor', v: cursor }); // after a problem, the same changes are looked at again next time
  if (touched) { await S.loadLibrary(); await S.heal(); emit(); remote?.(); }
  return bad;
}
const stop = e => ['offline', 'signin', 'full'].includes(e.kind); // problems that affect everything; anything else only skips one file
let remote = null; export const onRemote = f => { remote = f; };
async function fetchOne(path) {
  const { meta, data } = await box.download(path); let m;
  if (path.startsWith('/data/files/')) { const id = path.slice(12), n = new DataView(data.buffer, data.byteOffset).getUint32(0), info = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + n))); m = info.mod; if (!await db.tx(['files'], 'readonly', st => req(st('files').getKey(id)))) await db.put('files', { ...info, data: data.slice(4 + n).buffer }); }
  else {
    const j = JSON.parse(new TextDecoder().decode(data)); m = j.mod;
    if (path.startsWith('/data/pages/')) await S.mergePage(S.unpackPage(j), 'cloud');
    else if (path.startsWith('/data/books/')) await S.mergeBook(j);
    else if (path === '/data/folders.json') for (const f of j.v) await S.mergeFolder(f);
    else if (path === '/data/stickers.json') await S.mergeStickers(j.v.map(s => ({ ...s, items: s.items.map(unpackItem) })));
  }
  await mark(path, m, meta.rev);
}
async function push() {
  const jobs = []; const scan = (store, dir, ext) => db.tx([store, 'sync'], 'readonly', async st => { const sy = new Map((await req(st('sync').getAll())).map(s => [s.path, s.mod])); await S.each(st(store).index('mod').openKeyCursor(), c => { const path = dir + c.primaryKey + ext; if (sy.get(path) !== c.key) jobs.push({ path, store, id: c.primaryKey, mod: c.key }); }); });
  await scan('files', '/data/files/', ''); await scan('pages', '/data/pages/', '.json');
  const have = async (path, mod) => (await seen(path))?.mod === mod;
  for (const b of await db.all('books')) { const path = `/data/books/${b.id}.json`; if (!await have(path, b.mod)) jobs.push({ path, store: 'books', id: b.id, mod: b.mod }); }
  const fo = await db.all('folders'), fm = fo.reduce((a, f) => Math.max(a, f.mod), 0); if (fm && !await have('/data/folders.json', fm)) jobs.push({ path: '/data/folders.json', make: async () => { const v = await db.all('folders'); return { mod: v.reduce((a, f) => Math.max(a, f.mod), 0), v }; } });
  const sk = await db.get('meta', 'stickers'); if (sk && !await have('/data/stickers.json', sk.mod)) jobs.push({ path: '/data/stickers.json', make: async () => { const k = await db.get('meta', 'stickers'); return { mod: k.mod, v: k.v.map(s => ({ ...s, items: s.items.map(packItem) })) }; } });
  state.left = jobs.length; emit();
  let bad = null; for (const j of jobs) { try { await pushOne(j); } catch (e) { if (stop(e)) throw e; bad = e; console.error('sync', j.path, e); } state.left--; if (state.left % 5 === 0) emit(); }
  for (const g of await db.all('gone')) { await box.remove(g.path); await db.del('sync', g.path); await db.del('gone', g.path); }
  if (local('burrow', 'pdfCopies', true) && makePdf) await copies();
  return bad;
}
async function pushOne(j, tries = 0) {
  let body, mod = j.mod;
  if (j.make) { const o = await j.make(); mod = o.mod; body = enc(o); }
  else { const r = await db.get(j.store, j.id); if (!r) return; mod = r.mod; if (j.store === 'files') { const { data, ...m } = r, head = enc(m), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, head.length); body = new Blob([n, head, data]); } else body = enc(j.store === 'pages' ? S.packPage(r) : r); }
  const s = await seen(j.path);
  try { const r = await box.upload(j.path, body, s?.rev); await mark(j.path, mod, r.rev); }
  catch (e) {
    // Someone else changed the cloud copy: bring it in (both versions are kept), then upload the result.
    if (e.kind === 'conflict' && tries < 3) { try { await fetchOne(j.path); } catch (x) { if (x.kind !== 'missing') throw x; await db.del('sync', j.path); return pushOne(j, tries + 1); } // it was deleted from the Dropbox folder: put it back
      const now = j.store && await db.get(j.store, j.id), t = await seen(j.path); if (j.store && now && t.mod === now.mod) return; return pushOne(j, tries + 1); }
    if (e.kind === 'missing' && tries < 3) { await db.del('sync', j.path); return pushOne(j, tries + 1); }
    throw e;
  }
}
async function copies() { // readable PDFs, refreshed once a notebook has been quiet for a few minutes
  const done = (await db.get('meta', 'copies'))?.v || {}; let n = 0;
  for (const b of S.lib.books.values()) {
    if (b.trashed) continue; let m = b.mod; for (const p of b.pages) { const k = (await db.tx(['pages'], 'readonly', st => req(st('pages').get(p.id))))?.mod || 0; if (k > m) m = k; }
    if (done[b.id]?.m === m || Date.now() - m < 120000 || n >= 3) continue; n++;
    try { const pdf = await makePdf(b); const name = `/Readable copies/${safe(b.title)} (${b.id.slice(-4)}).pdf`; await box.overwrite(name, pdf); if (done[b.id] && done[b.id].name !== name) await box.remove(done[b.id].name); done[b.id] = { m, name }; await db.put('meta', { k: 'copies', v: done }); }
    catch (e) { if (['offline', 'signin', 'full'].includes(e.kind)) throw e; console.error('pdf copy', b.title, e); done[b.id] = { ...done[b.id], m, name: done[b.id]?.name || '/none' }; }
  }
}
export const safe = s => (s || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
export async function forget() { await box.disconnect(); await db.tx(['sync', 'meta'], 'readwrite', st => { st('sync').clear(); st('meta').delete('cursor'); st('meta').delete('copies'); }); state.state = 'idle'; state.last = 0; setLocal('burrow', 'lastSync', 0); emit(); }
addEventListener('online', () => soon(800));
