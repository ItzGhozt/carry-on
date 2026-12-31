// Minimal zip reader and writer (deflate through the browser's own CompressionStream, plain storage if it is missing).
const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(u8, crc = 0) { let c = ~crc >>> 0; for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const enc = new TextEncoder(), dec = new TextDecoder();
async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
export const deflate = u8 => pipe(u8, new CompressionStream('deflate-raw'));
export const inflate = u8 => pipe(u8, new DecompressionStream('deflate-raw'));
export const toBytes = d => typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d);

// entries: async iterable or array of { name, data, store? }. Returns a Blob, so big backups are not held twice in memory.
export async function zip(entries, type = 'application/zip', onItem) {
  const parts = [], dir = []; let off = 0, n = 0;
  const now = new Date(), time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1,
    date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  for await (const e of entries) {
    const raw = toBytes(e.data), name = enc.encode(e.name), crc = crc32(raw);
    let body = raw, method = 0;
    if (!e.store && raw.length > 64 && typeof CompressionStream === 'function') {
      try { const z = await deflate(raw); if (z.length < raw.length) { body = z; method = 8; } } catch {}
    }
    const head = (sig, central) => {
      const b = new DataView(new ArrayBuffer(central ? 46 : 30)); let p = 0;
      const u2 = v => { b.setUint16(p, v, true); p += 2; }, u4 = v => { b.setUint32(p, v, true); p += 4; };
      u4(sig); if (central) u2(20); u2(20); u2(0x0800); u2(method); u2(time); u2(date); u4(crc); u4(body.length); u4(raw.length); u2(name.length); u2(0);
      if (central) { u2(0); u2(0); u2(0); u4(0); u4(off); }
      return new Uint8Array(b.buffer);
    };
    dir.push(head(0x02014b50, true), name);
    const lh = head(0x04034b50, false);
    parts.push(new Blob([lh, name, body])); off += lh.length + name.length + body.length; n++;
    if (onItem) onItem(n);
  }
  const size = dir.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  if (n > 65535 || off > 0xFFFFFFFF) throw new Error('Backup is too large for one file');
  return new Blob([...parts, ...dir, new Uint8Array(end.buffer)], { type });
}

// Opens a zip Blob. Files are read on demand and checked against their checksum.
export async function unzip(blob) {
  const tailLen = Math.min(blob.size, 65557), tail = new Uint8Array(await blob.slice(blob.size - tailLen).arrayBuffer());
  const tv = new DataView(tail.buffer); let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This file is damaged or is not a backup');
  const n = tv.getUint16(e + 10, true), size = tv.getUint32(e + 12, true), off = tv.getUint32(e + 16, true);
  const cd = new Uint8Array(await blob.slice(off, off + size).arrayBuffer()), v = new DataView(cd.buffer), files = new Map();
  for (let i = 0, p = 0; i < n; i++) {
    if (p + 46 > cd.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('This file is damaged');
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const name = dec.decode(cd.subarray(p + 46, p + 46 + nl));
    files.set(name, { method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
    p += 46 + nl + xl + cl;
  }
  const read = async name => {
    const f = files.get(name); if (!f) throw new Error('Missing in backup: ' + name);
    const lh = new DataView(await blob.slice(f.at, f.at + 30).arrayBuffer());
    if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error('This file is damaged');
    const s = f.at + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    let d = new Uint8Array(await blob.slice(s, s + f.csize).arrayBuffer());
    if (f.method === 8) d = await inflate(d); else if (f.method) throw new Error('Unsupported zip');
    if (d.length !== f.size || crc32(d) !== f.crc) throw new Error('Damaged in backup: ' + name);
    return d;
  };
  return { names: [...files.keys()], has: x => files.has(x), read, text: async x => dec.decode(await read(x)), json: async x => JSON.parse(dec.decode(await read(x))) };
}
