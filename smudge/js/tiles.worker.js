import { pack } from './tiles.js';
onmessage = async e => { const { id, jobs } = e.data; try { const r = await pack(jobs); postMessage({ id, r }, r.put.map(p => p[1].z || p[1].r)); } catch (err) { postMessage({ id, err: String(err && err.message || err) }); } };
postMessage({ ready: true });
