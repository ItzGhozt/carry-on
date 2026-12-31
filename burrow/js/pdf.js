// PDF in and out. pdf.js draws imported pages; pdf-lib writes exports with real vector ink, keeping original PDF pages intact.
import { getFile, getPage, addFile, createBook, addPages } from './store.js';
import { DEVICE } from '../../kit/ui.js';
import { drawItem, inkOn, outline, smoothCmds, isLineLike, dashOf, tint, shapeCmds, arrowHead, wrap, padOf, LEAD, rank, bbox } from './ink.js';
import { steps, drawPaper } from './paper.js';

let lib; const base = new URL('../lib/', import.meta.url).href;
async function pdfjs() { if (!lib) { lib = await import('../lib/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; } return lib; }
const opts = { cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/' };
const docs = new Map();
export async function openPdf(fileId) {
  if (docs.has(fileId)) { const d = docs.get(fileId); docs.delete(fileId); docs.set(fileId, d); return d; }
  const p = (async () => { const f = await getFile(fileId); if (!f) throw new Error(`The PDF for this page is not on this ${DEVICE} yet`); return (await pdfjs()).getDocument({ data: new Uint8Array(f.data.slice(0)), ...opts }).promise; })();
  docs.set(fileId, p); p.catch(() => docs.delete(fileId)); for (const k of docs.keys()) { if (docs.size <= 3) break; const old = docs.get(k); docs.delete(k); old.then(d => d.destroy?.() ?? d.loadingTask?.destroy(), () => {}); } return p;
}
export async function renderPdfPage(bg, w, h, scale) {
  const page = await (await openPdf(bg.f)).getPage(bg.n), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: scale * w / v1.width });
  const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale); const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: v, canvas: c, background: '#fff' }).promise; page.cleanup(); return c;
}
export async function linksOn(bg, w) {
  const doc = await openPdf(bg.f), page = await doc.getPage(bg.n), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: w / v1.width }), out = [];
  for (const a of await page.getAnnotations()) { if (a.subtype !== 'Link') continue; const q = (x, y) => [v.transform[0] * x + v.transform[2] * y + v.transform[4], v.transform[1] * x + v.transform[3] * y + v.transform[5]], r = [...q(a.rect[0], a.rect[1]), ...q(a.rect[2], a.rect[3])], box = { x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) }; if (a.url) out.push({ ...box, url: a.url }); else if (a.dest) { try { const d = typeof a.dest === 'string' ? await doc.getDestination(a.dest) : a.dest; if (d) out.push({ ...box, page: (typeof d[0] === 'object' ? await doc.getPageIndex(d[0]) : d[0]) + 1, f: bg.f }); } catch {} } }
  return out;
}
export async function importPdf(file, { book, at, folder, onStep = () => {} } = {}) {
  const data = await file.arrayBuffer(), L = await pdfjs(); let doc;
  try { doc = await L.getDocument({ data: new Uint8Array(data.slice(0)), ...opts }).promise; }
  catch (e) { throw new Error(e.name === 'PasswordException' ? 'This PDF is locked with a password. Remove the password first, then import it.' : 'This PDF could not be opened. It may be damaged.'); }
  const id = await addFile(data, 'application/pdf', file.name), pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n), v = p.getViewport({ scale: 1 }), k = Math.min(1, 2000 / Math.max(v.width, v.height)); let text = ''; try { text = (await p.getTextContent()).items.map(i => i.str + (i.hasEOL ? '\n' : '')).join(' ').replace(/[ \t]+/g, ' ').slice(0, 20000); } catch {}
    pages.push({ w: v.width * k, h: v.height * k, bg: { f: id, n }, text, paper: { kind: 'blank', tone: 'white' } }); p.cleanup(); onStep(n / doc.numPages);
  }
  let outlineList = []; try { const walk = async (list, d) => { for (const o of list || []) { if (outlineList.length > 300) return; let i = null; try { const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest; if (dest) i = typeof dest[0] === 'object' ? await doc.getPageIndex(dest[0]) : dest[0]; } catch {} if (i !== null) outlineList.push({ i, t: o.title, d }); if (d < 2) await walk(o.items, d + 1); } }; await walk(await doc.getOutline(), 0); } catch {}
  doc.loadingTask?.destroy(); const title = file.name.replace(/\.pdf$/i, '');
  if (book) { const recs = await addPages(book, at ?? book.pages.length, pages); return { book, recs }; }
  const b = await createBook({ title, folder, pages, paper: { kind: 'blank', tone: 'white' }, size: [pages[0].w, pages[0].h] }); b.outline = outlineList.map(o => ({ p: b.pages[o.i]?.id, t: o.t, d: o.d })).filter(o => o.p); b.pdf = true; const { saveBook } = await import('./store.js'); await saveBook(b); return { book: b };
}

// Pictures are re-encoded once on import: upright, and no larger than needed.
const bitmaps = new Map();
export async function importImage(file, max = 2200) {
  const bmp = await decode(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
  const alpha = !/jpe?g|heic|heif/i.test(file.type || file.name || ''), type = alpha ? 'image/png' : 'image/jpeg', blob = await new Promise(r => c.toBlob(r, type, .9)); const id = await addFile(blob, type, file.name || 'picture'); bitmaps.set(id, c); return { id, w: c.width, h: c.height };
}
export async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {}
  const u = URL.createObjectURL(blob); try { const i = new Image(); i.src = u; await i.decode(); i.width = i.naturalWidth; i.height = i.naturalHeight; return i; } catch { throw new Error('This picture could not be opened.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 20000); }
}
export const bitmapNow = id => bitmaps.get(id) || undefined;
export async function loadBitmaps(items) { let any = false; for (const i of items) if (i.t === 'img' && !bitmaps.has(i.f)) { any = true; const f = await getFile(i.f); try { bitmaps.set(i.f, f ? await decode(new Blob([f.data], { type: f.type })) : null); } catch { bitmaps.set(i.f, null); } if (bitmaps.size > 40) bitmaps.delete(bitmaps.keys().next().value); } return any; }

// ---- drawing a page to a canvas -------------------------------------------------------------------
export async function pageCanvas(p, scale, { ink = true, paper = true, only } = {}) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(p.w * scale)); c.height = Math.max(1, Math.round(p.h * scale)); const g = c.getContext('2d'); g.setTransform(c.width / p.w, 0, 0, c.height / p.h, 0, 0);
  if (paper) { if (p.bg) { try { const b = await renderPdfPage(p.bg, p.w, p.h, scale); g.drawImage(b, 0, 0, p.w, p.h); b.width = 0; } catch { g.fillStyle = '#fff'; g.fillRect(0, 0, p.w, p.h); } } else drawPaper(g, p.paper, p.w, p.h); }
  if (ink) { await loadBitmaps(p.items); const { drawItems } = await import('./ink.js'); drawItems(g, only || p.items, { images: bitmapNow, dark: p.paper?.tone === 'night' && !p.bg }); } return c;
}

// ---- export -----------------------------------------------------------------------------------------
const rgb = c => { const m = /^#(..)(..)(..)/.exec(c); return m ? m.slice(1, 4).map(x => parseInt(x, 16) / 255) : (/(\d+)\D+(\d+)\D+(\d+)/.exec(c) || [0, 0, 0, 0]).slice(1, 4).map(x => x / 255); };
export async function exportPdf(book, { ids, onStep = () => {}, tape = true } = {}) {
  const P = await import('../lib/pdf-lib.mjs'), out = await P.PDFDocument.create(), list = ids ? book.pages.filter(p => ids.includes(p.id)) : book.pages; out.setTitle(book.title); out.setCreator('Burrow'); out.setProducer('Burrow');
  const src = new Map(), fonts = {}, imgs = new Map(), font = async i => { const k = (i.font === 'serif' ? 'Times' : i.font === 'mono' ? 'Courier' : 'Helvetica') + (i.b ? 'B' : '') + (i.i ? 'I' : ''); const N = { Helvetica: 'Helvetica', HelveticaB: 'HelveticaBold', HelveticaI: 'HelveticaOblique', HelveticaBI: 'HelveticaBoldOblique', Times: 'TimesRoman', TimesB: 'TimesRomanBold', TimesI: 'TimesRomanItalic', TimesBI: 'TimesRomanBoldItalic', Courier: 'Courier', CourierB: 'CourierBold', CourierI: 'CourierOblique', CourierBI: 'CourierBoldOblique' }; return fonts[k] ||= await out.embedFont(P.StandardFonts[N[k]]); };
  let n = 0;
  for (const ref of list) {
    const p = await getPage(ref.id); if (!p) continue; let page, M = [1, 0, 0, -1, 0, p.h];
    if (p.bg) {
      try {
        if (!src.has(p.bg.f)) { const f = await getFile(p.bg.f); src.set(p.bg.f, await P.PDFDocument.load(f.data.slice(0), { updateMetadata: false })); }
        [page] = await out.copyPages(src.get(p.bg.f), [p.bg.n - 1]); out.addPage(page);
        const pg = await (await openPdf(p.bg.f)).getPage(p.bg.n), v1 = pg.getViewport({ scale: 1 }), t = pg.getViewport({ scale: p.w / v1.width }).transform, det = t[0] * t[3] - t[1] * t[2]; // page space -> PDF space
        M = [t[3] / det, -t[1] / det, -t[2] / det, t[0] / det, (t[2] * t[5] - t[3] * t[4]) / det, (t[1] * t[4] - t[0] * t[5]) / det];
      } catch (e) { // protected or unusual PDF: use a picture of the page instead
        page = out.addPage([p.w, p.h]); const c = await renderPdfPage(p.bg, p.w, p.h, 2).catch(() => null); if (c) { const im = await out.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .88))).arrayBuffer()); page.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h }); }
      }
    } else page = out.addPage([p.w, p.h]);
    const gs = new Map(), alpha = (a, multiply) => { const k = a + (multiply ? 'm' : ''); if (!gs.has(k)) gs.set(k, page.node.newExtGState('BG', out.context.obj({ Type: 'ExtGState', ca: a, CA: a, BM: multiply ? 'Multiply' : 'Normal' }))); return P.setGraphicsState(gs.get(k)); };
    const op = []; const cm = m => P.concatTransformationMatrix(...m); op.push(P.pushGraphicsState(), cm(M));
    const path = cmds => { let x = 0, y = 0; for (const c of cmds) { if (c[0] === 'M') op.push(P.moveTo(c[1], c[2])); else if (c[0] === 'L') op.push(P.lineTo(c[1], c[2])); else if (c[0] === 'Q') op.push(P.appendBezierCurve(x + (c[1] - x) * 2 / 3, y + (c[2] - y) * 2 / 3, c[3] + (c[1] - c[3]) * 2 / 3, c[4] + (c[2] - c[4]) * 2 / 3, c[3], c[4])); else op.push(P.closePath()); if (c[0] !== 'Z') { x = c[c.length - 2]; y = c[c.length - 1]; } } };
    const circle = (x, y, r) => { const k = r * .5523; op.push(P.moveTo(x + r, y), P.appendBezierCurve(x + r, y + k, x + k, y + r, x, y + r), P.appendBezierCurve(x - k, y + r, x - r, y + k, x - r, y), P.appendBezierCurve(x - r, y - k, x - k, y - r, x, y - r), P.appendBezierCurve(x + k, y - r, x + r, y - k, x + r, y), P.closePath()); };
    const pen = (c, w, cap = 1, dash = []) => op.push(P.setStrokingRgbColor(...rgb(c)), P.setLineWidth(w), P.setLineCap(cap), P.setLineJoin(1), P.setDashPattern(dash, 0)), ink = c => op.push(P.setFillingRgbColor(...rgb(c)));
    const words = (f, size, x, y, s, c) => { const key = page.node.newFontDictionary(f.name, f.ref); op.push(P.beginText(), P.setFillingRgbColor(...rgb(c)), P.setFontAndSize(key, size), P.setTextMatrix(1, 0, 0, -1, x, y), P.showText(f.encodeText(s)), P.endText()); };
    if (!p.bg) for (const s of steps(p.paper, p.w, p.h)) {
      if (s.k === 'line') { pen(s.c, s.w, 0); op.push(P.moveTo(s.x1, s.y1), P.lineTo(s.x2, s.y2), P.stroke()); } else if (s.k === 'dot') { ink(s.c); circle(s.x, s.y, s.r); op.push(P.fill()); }
      else if (s.k === 'rect') { op.push(P.rectangle ? P.rectangle(s.x, s.y, s.w, s.h) : P.moveTo(s.x, s.y)); if (!P.rectangle) op.push(P.lineTo(s.x + s.w, s.y), P.lineTo(s.x + s.w, s.y + s.h), P.lineTo(s.x, s.y + s.h), P.closePath()); if (s.fill) { ink(s.c); op.push(P.fill()); } else { pen(s.c, s.t); op.push(P.stroke()); } }
      else words(await font({ b: s.b }), s.size, s.x, s.y, s.s, s.c);
    }
    const dark = p.paper?.tone === 'night' && !p.bg, picture = async (c, x, y, w, h, r) => { const im = await out.embedPng(await (await new Promise(q => c.toBlob(q, 'image/png'))).arrayBuffer()), key = page.node.newXObject('BI', im.ref); const co = Math.cos(r || 0), si = Math.sin(r || 0); op.push(P.pushGraphicsState(), cm([1, 0, 0, 1, x + w / 2, y + h / 2]), cm([co, si, -si, co, 0, 0]), cm([w, 0, 0, -h, -w / 2, h / 2]), P.drawObject(key), P.popGraphicsState()); };
    for (let rk = 0; rk < 4; rk++) for (const i of p.items) {
      if (rank(i) !== rk) continue; op.push(P.pushGraphicsState());
      if (i.t === 's') {
        if (isLineLike(i)) { if (i.tool === 'hl') op.push(dark ? alpha(.38) : alpha(1, true)); pen(i.tool === 'hl' ? dark ? i.c : tint(i.c) : inkOn(i.c, dark), i.w, i.tool === 'hl' && i.p.length > 3 && !i.round ? 0 : 1, dashOf(i)); path(smoothCmds(i.p)); op.push(P.stroke()); }
        else { if (i.st === 'pencil') op.push(alpha(.72)); ink(inkOn(i.c, dark)); const o = outline(i); if (o.cmds) { path(o.cmds); op.push(P.fill()); } if (i.st !== 'pencil' || !o.cmds) for (const d of o.dots) { circle(...d); op.push(P.fill()); } }
      } else if (i.t === 'shape') {
        const c = shapeCmds(i); if (i.f) { op.push(P.pushGraphicsState(), alpha(.28)); ink(inkOn(i.f, dark)); path(c); op.push(P.fill(), P.popGraphicsState()); } pen(inkOn(i.c, dark), i.w, 1, dashOf(i)); path(c); op.push(P.stroke()); if (i.k === 'arrow') { pen(inkOn(i.c, dark), i.w); path(arrowHead(i)); op.push(P.stroke()); }
      } else if (i.t === 'img') {
        await loadBitmaps([i]); const im = bitmapNow(i.f); if (im) { const f = await getFile(i.f); if (f && !i.crop) { if (!imgs.has(i.f)) imgs.set(i.f, f.type === 'image/jpeg' ? await out.embedJpg(f.data.slice(0)) : await out.embedPng(f.data.slice(0))); const key = page.node.newXObject('BI', imgs.get(i.f).ref), co = Math.cos(i.r || 0), si = Math.sin(i.r || 0); op.push(cm([1, 0, 0, 1, i.x + i.w / 2, i.y + i.h / 2]), cm([co, si, -si, co, 0, 0]), cm([i.w, 0, 0, -i.h, -i.w / 2, i.h / 2]), P.drawObject(key)); } else await rasterItem(i, picture, dark); }
      } else if (i.t === 'text') {
        const f = await font(i); let ok = true; try { for (const l of wrap(i)) f.encodeText(l); } catch { ok = false; }
        if (!ok) await rasterItem(i, picture, dark);
        else {
          const co = Math.cos(i.r || 0), si = Math.sin(i.r || 0); op.push(cm([1, 0, 0, 1, i.x + i.w / 2, i.y + i.h / 2]), cm([co, si, -si, co, 0, 0]), cm([1, 0, 0, 1, -i.w / 2, -i.h / 2]));
          if (i.bg) { ink(i.bg); path([['M', 0, 0], ['L', i.w, 0], ['L', i.w, i.h], ['L', 0, i.h], ['Z']]); op.push(P.fill()); } const pad = padOf(i);
          wrap(i).forEach((l, k) => { if (!l) return; const w = f.widthOfTextAtSize(l, i.size), x = i.al === 'right' ? i.w - pad - w : i.al === 'center' ? (i.w - w) / 2 : pad; words(f, i.size, x, pad + k * i.size * LEAD + i.size, l, inkOn(i.c, dark && !i.bg)); });
        }
      } else if (i.t === 'tape' && tape) { if (i.open) op.push(alpha(.22)); const dx = i.b[0] - i.a[0], dy = i.b[1] - i.a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * i.w / 2, ny = dx / l * i.w / 2; ink(i.c); path([['M', i.a[0] + nx, i.a[1] + ny], ['L', i.b[0] + nx, i.b[1] + ny], ['L', i.b[0] - nx, i.b[1] - ny], ['L', i.a[0] - nx, i.a[1] - ny], ['Z']]); op.push(P.fill()); }
      op.push(P.popGraphicsState());
    }
    op.push(P.popGraphicsState()); page.pushOperators(...op); onStep(++n / list.length); if (n % 4 === 0) await new Promise(r => setTimeout(r));
  }
  if (!out.getPageCount()) throw new Error('There are no pages to export.');
  return new Blob([await out.save()], { type: 'application/pdf' });
}
async function rasterItem(i, picture, dark) { const b = bbox(i), k = 4, c = document.createElement('canvas'); c.width = Math.ceil(b.w * k); c.height = Math.ceil(b.h * k); const g = c.getContext('2d'); g.scale(k, k); g.translate(-b.x, -b.y); drawItem(g, i, { images: bitmapNow, shadow: false, dark }); await picture(c, b.x, b.y, b.w, b.h, 0); }
