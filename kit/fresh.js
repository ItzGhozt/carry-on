// Puts a new version of the app to use by itself. The new files arrive in the background and are stored for offline use; the page then
// reloads at a quiet moment: never mid-stroke, never with a sheet open, never while there is something to undo, and only once everything is
// saved. If there is no such moment, a message offers the update instead. Nothing here needs the internet, and nothing happens without it.
import { toast, local, setLocal } from './ui.js';
const QUIET = 2500, AGAIN = 30000;
// busy(): true while a reload would interrupt something. save(): stores everything, false if it could not.
export function keepFresh(name, version, { busy, save }) {
  const sw = navigator.serviceWorker, ns = name.toLowerCase(), was = local(ns, 'version', null); setLocal(ns, 'version', version);
  if (!sw) return;
  let had = !!sw.controller, ready = false, going = false, told = false, asked = 0, last = performance.now(), reg = null;
  if (had && was !== version) setTimeout(() => toast(`${name} was updated to version ${version}`), 900);
  for (const n of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input']) addEventListener(n, () => { last = performance.now(); }, { capture: true, passive: true });
  const go = async () => { if (going) return; going = true; try { if (await save() === false) { toast('Your last changes are not saved yet, so the update is waiting.'); return; } setLocal(ns, 'freshAt', Date.now()); location.reload(); await new Promise(r => setTimeout(r, 8000)); } catch (e) { console.error(e); } finally { going = false; } };
  const look = () => {
    if (!ready || going || document.hidden || performance.now() - last < QUIET) return;
    const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
    if (!typing && !busy() && Date.now() - local(ns, 'freshAt', 0) > AGAIN) { go(); return; }
    if (!told) { told = true; toast(`A new version of ${name} is ready.`, { action: 'Update now', on: go, ms: 9000 }); }
  };
  sw.addEventListener('controllerchange', () => { if (!had) { had = true; return; } ready = true; last = Math.max(last, performance.now() - QUIET + 700); });
  setInterval(look, 500);
  const ask = () => { if (!reg || performance.now() - asked < 20000) return; asked = performance.now(); reg.update().catch(() => {}); };
  sw.register('sw.js').then(r => { reg = r; asked = performance.now(); setInterval(ask, 36e5); }).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); ask(); } });
}
