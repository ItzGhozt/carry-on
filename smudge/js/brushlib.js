// All brushes: the built-in ones, your edits, and imported ones.
import { LIBRARY, ERASERS, SETS, BASE, addShape } from './brushes.js';
import { forgetTip } from './engine.js';
import { db, prefs } from './doc.js';
import { uid } from '../../kit/ui.js';
const mine = new Map(); // id -> brush. A changed built-in keeps its id.
export let fav = new Set(prefs.get('fav', [])); export const recent = prefs.get('lastBrushes', []);
export const find = id => mine.get(id) || LIBRARY.find(b => b.id === id) || ERASERS.find(b => b.id === id) || null;
export const original = id => LIBRARY.find(b => b.id === id) || ERASERS.find(b => b.id === id) || null;
export const isMine = id => mine.has(id) && !original(id), isEdited = id => mine.has(id) && !!original(id);
export function sets() { const s = [...SETS]; for (const b of mine.values()) if (!s.includes(b.set) && b.set !== 'Eraser') s.push(b.set); return s; }
export const inSet = s => { const a = [...LIBRARY.filter(b => b.set === s).map(b => mine.get(b.id) || b), ...[...mine.values()].filter(b => b.set === s && !original(b.id))]; return a; };
export const erasers = () => ERASERS.map(b => mine.get(b.id) || b);
export async function load() { const [b, s] = await Promise.all([db.all('brushes'), db.all('shapes')]); for (const x of s) addShape(x.id, { a: new Uint8ClampedArray(x.a), w: x.w, h: x.h }); for (const x of b) mine.set(x.id, { ...BASE, ...x }); }
export async function save(b) { mine.set(b.id, b); await db.put('brushes', b); }
export async function add(brushes, shapes = []) { await db.tx(['brushes', 'shapes'], 'readwrite', st => { for (const s of shapes) st('shapes').put(s); for (const b of brushes) st('brushes').put(b); }); for (const s of shapes) { addShape(s.id, { a: new Uint8ClampedArray(s.a), w: s.w, h: s.h }); forgetTip(s.id); } for (const b of brushes) mine.set(b.id, { ...BASE, ...b }); }
export async function remove(id) { const b = mine.get(id); mine.delete(id); await db.del('brushes', id); if (b) for (const k of ['tip', 'grain']) if (b[k]?.startsWith?.('x:') && ![...mine.values()].some(o => o.tip === b[k] || o.grain === b[k])) await db.del('shapes', b[k]); }
export async function removeSet(s) { for (const b of [...mine.values()]) if (b.set === s && !original(b.id)) await remove(b.id); }
export const copyOf = async b => { const c = { ...b, id: uid(), name: b.name + ' copy' }; await save(c); return c; };
export function star(id) { fav.has(id) ? fav.delete(id) : fav.add(id); prefs.set('fav', [...fav]); return fav.has(id); }
export function used(id) { const i = recent.indexOf(id); if (i >= 0) recent.splice(i, 1); recent.unshift(id); recent.length = Math.min(recent.length, 12); prefs.set('lastBrushes', recent); }
export const everyMine = () => [...mine.values()];
