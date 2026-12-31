// Animated PNG writer.
import { crc32 } from '../../kit/zip.js';
const u4 = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255], u2 = v => [v >> 8 & 255, v & 255];
const zlib = async u => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
function chunk(type, data) { const b = new Uint8Array(12 + data.length); b.set(u4(data.length)); for (let k = 0; k < 4; k++) b[4 + k] = type.charCodeAt(k); b.set(data, 8); b.set(u4(crc32(b.subarray(4, 8 + data.length))), 8 + data.length); return b; }
export async function packed(img) { // each row uses whichever filter leaves the smallest numbers
  const { width: w, height: h, data: d } = img, W = w * 4, o = new Uint8Array((W + 1) * h); const a = new Uint8Array(W), b = new Uint8Array(W); for (let y = 0; y < h; y++) { const p = y * W, q = p - W; let s0 = 0, s1 = 0; for (let x = 0; x < W; x++) { const v = d[p + x], l = v - (x >= 4 ? d[p + x - 4] : 0) & 255, u = v - (y ? d[q + x] : 0) & 255; a[x] = l; b[x] = u; s0 += l < 128 ? l : 256 - l; s1 += u < 128 ? u : 256 - u; } o[y * (W + 1)] = s0 <= s1 ? 1 : 2; o.set(s0 <= s1 ? a : b, y * (W + 1) + 1); } return zlib(o);
}
// frame(k) -> [ImageData, ticks, ticks per second]
export async function apng(w, h, n, loop, frame) {
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array([...u4(w), ...u4(h), 8, 6, 0, 0, 0])), chunk('acTL', new Uint8Array([...u4(n), ...u4(loop ? 0 : 1)]))]; let seq = 0; for (let k = 0; k < n; k++) { const [img, a, b] = await frame(k), z = await packed(img); parts.push(chunk('fcTL', new Uint8Array([...u4(seq++), ...u4(w), ...u4(h), ...u4(0), ...u4(0), ...u2(a), ...u2(b), 0, 0]))); if (!k) parts.push(chunk('IDAT', z)); else { const q = new Uint8Array(4 + z.length); q.set(u4(seq++)); q.set(z, 4); parts.push(chunk('fdAT', q)); } } parts.push(chunk('IEND', new Uint8Array())); return new Blob(parts, { type: 'image/png' });
}
