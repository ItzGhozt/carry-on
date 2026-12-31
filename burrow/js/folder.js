// On a computer, Chrome and Edge let an app keep files in a folder you choose. Burrow puts a full backup and readable PDFs there.
// (iPadOS and Safari do not allow this, so it is only offered where it works.)
import { db, lib, makeBackup, onChange, flush } from './store.js';
import { req } from '../../kit/db.js';
import { local, setLocal } from '../../kit/ui.js';
import { exportPdf } from './pdf.js';
import { safe } from './sync.js';
export const supported = typeof showDirectoryPicker === 'function';
export const state = { on: false, name: '', last: local('burrow', 'folderLast', 0), need: false, error: '' };
let dir = null, t = 0, busy = null, dirty = false;
export async function start() { const r = await db.get('meta', 'folder').catch(() => null); if (!r?.v) return; dir = r.v; state.on = true; state.name = dir.name; state.need = await dir.queryPermission?.({ mode: 'readwrite' }) === 'prompt'; soon(); }
export async function choose(handle) { dir = handle || await showDirectoryPicker({ mode: 'readwrite', id: 'burrow' }); await db.put('meta', { k: 'folder', v: dir }); state.on = true; state.name = dir.name; state.need = false; return save(); }
export async function stop() { dir = null; state.on = false; await db.del('meta', 'folder'); await db.del('meta', 'folderPdf'); }
export async function allow() { state.need = await dir.requestPermission({ mode: 'readwrite' }) !== 'granted'; return state.need ? false : save(); }
export function soon(ms = 180000) { if (!dir) return; dirty = true; clearTimeout(t); t = setTimeout(save, ms); }
const put = async (where, name, blob) => { const f = await where.getFileHandle(name, { create: true }), w = await f.createWritable(); await w.write(blob); await w.close(); }; // the old file is only replaced once the new one is complete
export function save() {
  if (!dir) return Promise.resolve(false); if (busy) return busy; clearTimeout(t); return busy = (async () => {
    try {
      if (await dir.queryPermission?.({ mode: 'readwrite' }) === 'prompt') { state.need = true; return false; } dirty = false; await flush(); const { blob } = await makeBackup(); await put(dir, 'Burrow backup.zip', blob);
      const done = (await db.get('meta', 'folderPdf'))?.v || {}, pdfs = await dir.getDirectoryHandle('Readable copies', { create: true });
      for (const b of lib.books.values()) { if (b.trashed) continue; let m = b.mod; for (const p of b.pages) m = Math.max(m, (await db.get('pages', p.id))?.mod || 0); if (done[b.id]?.m === m) continue; const name = `${safe(b.title)} (${b.id.slice(-4)}).pdf`; await put(pdfs, name, new Blob([await exportPdf(b)])); if (done[b.id] && done[b.id].name !== name) await pdfs.removeEntry(done[b.id].name).catch(() => {}); done[b.id] = { m, name }; await db.put('meta', { k: 'folderPdf', v: done }); }
      state.last = Date.now(); state.error = ''; setLocal('burrow', 'folderLast', state.last); return true;
    } catch (e) { console.error('folder', e); state.error = e.name === 'NotFoundError' ? 'The folder was moved or deleted. Choose it again.' : e.message; soon(600000); return false; } finally { busy = null; if (dirty) soon(); }
  })();
}
onChange(() => soon());
