// Spin for your Home Screen: the album you are playing on Spotify, as a record.
// Runs in Scriptable, a free app. In Spin, open Settings, then Home Screen widget, and follow the steps there.
// Spotify sign-in stays in this iPad's keychain. The widget talks only to Spotify.
const CLIENT_ID = '';
const HOME = 'https://itzghozt.github.io/carry-on/spin/';

const ACCOUNTS = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1', SCOPES = 'user-read-currently-playing user-read-playback-state';
const fm = FileManager.local(), dir = fm.joinPath(fm.libraryDirectory(), 'spin-widget'), at = f => fm.joinPath(dir, f);
if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
const load = k => { try { return Keychain.contains('spin.' + k) ? JSON.parse(Keychain.get('spin.' + k)) : null; } catch { return null; } };
const save = (k, v) => Keychain.set('spin.' + k, JSON.stringify(v));
const drop = k => { if (Keychain.contains('spin.' + k)) Keychain.remove('spin.' + k); };
const wait = ms => new Promise(r => Timer.schedule(ms, false, () => r()));

// ---- Spotify
const form = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
async function ask(method, url, headers, body) {
  const r = new Request(url); r.method = method; r.headers = headers; if (body) r.body = body; r.timeoutInterval = 12; let s = '';
  try { s = await r.loadString(); } catch (e) { if (!r.response?.statusCode) throw e; } // "nothing playing" has an empty answer
  let j = null; try { j = JSON.parse(s); } catch {} return { code: r.response?.statusCode || 0, j };
}
const SIGNED_OUT = new Error('signed out');
function keep(j, old) { const t = { access: j.access_token, refresh: j.refresh_token || old, exp: Date.now() + ((j.expires_in || 3600) - 90) * 1000 }; save('tokens', t); return t.access; }
async function token(again) {
  const t = load('tokens'); if (!t) throw SIGNED_OUT; if (!again && Date.now() < t.exp) return t.access;
  const { code, j } = await ask('POST', ACCOUNTS + '/api/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: CLIENT_ID }));
  if (code === 200 && j?.access_token) return keep(j, t.refresh);
  if (j?.error !== 'invalid_grant') throw new Error('Spotify did not answer');
  // Two widgets can wake up together, and Spotify accepts each refresh token once. If the other one was first, use what it got.
  for (let k = 0; k < 2; k++) { const n = load('tokens'); if (n && n.refresh !== t.refresh) return n.access; await wait(1500); }
  drop('tokens'); throw SIGNED_OUT;
}
async function playing() {
  const go = async again => ask('GET', API + '/me/player/currently-playing?additional_types=track,episode', { Authorization: 'Bearer ' + await token(again) });
  let r = await go(); if (r.code === 401) r = await go(true); if (r.code === 401) throw SIGNED_OUT; if (r.code !== 200 && r.code !== 204) throw new Error('Spotify answered ' + r.code);
  const i = r.code === 200 && r.j?.item; if (!i) return null;
  const pod = i.type === 'episode', pics = [...((pod ? i.images?.length ? i.images : i.show?.images : i.album?.images) || [])].sort((a, b) => a.width - b.width);
  return { title: i.name, artist: pod ? i.show?.name : (i.artists || []).map(a => a.name).join(', '), uri: i.uri, art: (pics.find(p => p.width >= 300) || pics[pics.length - 1])?.url || '', on: !!r.j.is_playing, left: Math.max(0, (i.duration_ms || 0) - (r.j.progress_ms || 0)) };
}
// What to show: what is playing now, or else the last record, which also works with no internet.
async function look() {
  let last = null; try { last = JSON.parse(fm.readString(at('last.json'))); } catch {}
  let now = null, off = false; try { now = await playing(); } catch (e) { if (e === SIGNED_OUT) throw e; off = true; }
  const s = now || (last ? { ...last, on: false } : { title: '', artist: '', art: '', on: false }); let pic = null;
  if (s.art && last?.saved === s.art && fm.fileExists(at('cover.jpg'))) { try { pic = fm.readImage(at('cover.jpg')); } catch {} }
  if (s.art && !pic) { try { pic = await new Request(s.art).loadImage(); fm.writeImage(at('cover.jpg'), pic); s.saved = s.art; } catch { pic = null; } } else if (pic) s.saved = s.art;
  if (now) try { fm.writeString(at('last.json'), JSON.stringify(s)); } catch {}
  return { ...s, pic, off };
}

// ---- the record. Everything is measured in sleeve widths, like the turntable in Spin.
const ctx = (w, h, sharp = true) => { const c = new DrawContext(); c.size = new Size(w, h); c.opaque = false; c.respectScreenScale = sharp; return c; };
const ring = (c, x, y, r) => new Rect(x - r, y - r, r * 2, r * 2);
function shape(c, pts, fill) { const p = new Path(); p.move(new Point(...pts[0])); for (const q of pts.slice(1)) p.addLine(new Point(...q)); p.closeSubpath(); c.addPath(p); c.setFillColor(fill); c.fillPath(); }
function record(W, s) { // s.pic, s.on, s.sleeve
  const box = s.sleeve ? [-.02, -.09, 1.77, 1.17] : [.545, -.09, 1.2, 1.12], k = W / box[2], c = ctx(W, W * box[3] / box[2]), X = x => (x - box[0]) * k, Y = y => (y - box[1]) * k, cx = X(1.06), cy = Y(.5), R = .48 * k, L = (s.sleeve ? .16 : .2) * k;
  const arc = (a, b, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const t = a + (b - a) * i / n; return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
  for (let i = 6; i > 0; i--) { c.setFillColor(new Color('#000000', .05)); c.fillEllipse(ring(c, cx, cy + .012 * k, R + i * .006 * k)); } // soft shadow
  c.setFillColor(new Color('#121212')); c.fillEllipse(ring(c, cx, cy, R));
  if (s.pic) { c.drawImageInRect(s.pic, ring(c, cx, cy, L)); c.setStrokeColor(new Color('#121212')); c.setLineWidth(L * .46); c.strokeEllipse(ring(c, cx, cy, L * 1.23)); } // the cover, trimmed to a round label
  else { c.setFillColor(new Color('#a7bea2')); c.fillEllipse(ring(c, cx, cy, L)); c.setStrokeColor(new Color('#16201a', .35)); c.setLineWidth(1); c.strokeEllipse(ring(c, cx, cy, L * .88)); }
  c.setLineWidth(Math.max(.5, k * .004)); for (let r = L * 1.1; r < R * .97; r += k * .0115) { c.setStrokeColor(new Color('#ffffff', Math.round(r * 7) % 5 ? .055 : .02)); c.strokeEllipse(ring(c, cx, cy, r)); }
  for (const a of [-2.25, .9]) for (let i = 1; i <= 5; i++) shape(c, [...arc(a - i * .055, a + i * .055, R * .985), ...arc(a - i * .055, a + i * .055, L * 1.03).reverse()], new Color('#ffffff', .016)); // light on the grooves
  c.setFillColor(new Color('#0d0d0d')); c.fillEllipse(ring(c, cx, cy, L * .07));
  if (s.sleeve) { for (let i = 5; i > 0; i--) { c.setFillColor(new Color('#000000', .05)); c.fillRect(new Rect(X(0) - i * .003 * k, Y(.008) - i * .002 * k, k + i * .009 * k, k + i * .008 * k)); } if (s.pic) c.drawImageInRect(s.pic, new Rect(X(0), Y(0), k, k)); else { c.setFillColor(new Color('#3e5440')); c.fillRect(new Rect(X(0), Y(0), k, k)); } }
  // tone arm, resting beside the record or playing on it
  const u = .0025 * k, t = (s.on ? 20 : -2) * Math.PI / 180, P = (x, y) => [X(1.63) + ((x - 84) * Math.cos(t) - (y - 48) * Math.sin(t)) * u, Y(.06) + ((x - 84) * Math.sin(t) + (y - 48) * Math.cos(t)) * u];
  const dot = (x, y, r, col) => { c.setFillColor(col); c.fillEllipse(ring(c, ...P(x, y), r * u)); }, tube = (w, col) => { const p = new Path(); p.move(new Point(...P(84, 52))); p.addLine(new Point(...P(84, 300))); p.addQuadCurve(new Point(...P(72, 330)), new Point(...P(84, 318))); p.addLine(new Point(...P(58, 344))); c.addPath(p); c.setStrokeColor(col); c.setLineWidth(w * u); c.strokePath(); };
  dot(84, 48, 34, new Color('#1b1b1b')); dot(84, 48, 24, new Color('#2c2c2c')); tube(8, new Color('#bdbdbd')); tube(2.5, new Color('#f2f2f2')); dot(84, 48, 9, new Color('#8d8d8d'));
  const H = (x, y) => { const a = 38 * Math.PI / 180, dx = x - 52, dy = y - 352; return P(52 + dx * Math.cos(a) - dy * Math.sin(a), 352 + dx * Math.sin(a) + dy * Math.cos(a)); };
  shape(c, [H(36, 336), H(70, 336), H(70, 382), H(36, 382)], new Color('#262626')); shape(c, [H(41, 380), H(51, 380), H(51, 388), H(41, 388)], new Color('#8d8d8d'));
  return c.getImage();
}
// The cover's own colours: shrunk to a few dots, then stretched back out, which melts it into a soft glow.
function glow(pic) { if (!pic) return null; let i = pic; for (const n of [24, 5]) { const c = ctx(n, n, false); c.opaque = true; c.drawImageInRect(i, new Rect(0, 0, n, n)); i = c.getImage(); } for (const n of [40, 360]) { const c = ctx(n, n, false); c.opaque = true; c.drawImageInRect(i, new Rect(-n * .1, -n * .1, n * 1.2, n * 1.2)); if (n === 360) { c.setFillColor(new Color('#0d120e', .5)); c.fillRect(new Rect(0, 0, n, n)); } i = c.getImage(); } return i; }

// ---- the widget
// Widget widths from Apple's design guide, by the shorter side of the screen
function small() { const s = Device.screenSize(), m = Math.min(s.width, s.height); let v = 141; for (const [a, b] of Device.isPad() ? [[744, 141], [810, 146], [820, 155], [1024, 170], [1032, 170], [1192, 188]] : [[320, 141], [375, 148], [390, 158], [414, 169]]) if (m >= a) v = b; return v; }
const text = (box, s, font, lines, op = 1) => { const t = box.addText(s); t.font = font; t.textColor = new Color('#f4f1ea', op); t.lineLimit = lines; t.minimumScaleFactor = .8; return t; };
async function build(family = 'medium') {
  const w = new ListWidget(), B = small(), g = new LinearGradient(); g.colors = [new Color('#4f6650'), new Color('#141a15')]; g.locations = [0, 1]; w.backgroundGradient = g;
  let s; try { s = await look(); } catch (e) { if (e !== SIGNED_OUT) throw e; w.url = URLScheme.forRunningScript(); w.addSpacer(); text(w, 'Spin', Font.boldSystemFont(17), 1); w.addSpacer(3); text(w, load('pending') ? 'Finish signing in: tap here' : 'Tap to connect Spotify', Font.systemFont(13), 3, .75); w.addSpacer(); return w; }
  const soon = s.off ? 5 : s.on ? Math.min(5, Math.max(1, s.left / 6e4 + .1)) : 10; w.refreshAfterDate = new Date(Date.now() + soon * 6e4); w.url = s.uri || 'spotify:';
  const title = s.title || 'Nothing playing', who = s.artist || 'Play something on Spotify', state = s.off ? 'Offline' : s.on ? '' : s.title ? 'Paused' : '';
  if (family === 'accessoryInline') { w.addText(s.title ? `${title} · ${who}` : title); return w; }
  if (family === 'accessoryRectangular') { text(w, title, Font.semiboldSystemFont(14), 2); text(w, who, Font.systemFont(12), 1, .8); return w; }
  const disc = (W, sleeve) => record(W, { ...s, sleeve });
  if (family === 'accessoryCircular') { w.addImage(disc(76)); return w; }
  const back = glow(s.pic); if (back) w.backgroundImage = back;
  const put = (box, W, sleeve) => { const im = disc(W, sleeve), i = box.addImage(im); i.imageSize = new Size(W, W * im.size.height / im.size.width); return i; };
  if (family === 'small') { w.setPadding(8, 8, 8, 8); put(w, B - 18).centerAlignImage(); return w; }
  if (family === 'medium') {
    w.setPadding(10, 12, 10, 16); const r = w.addStack(); r.centerAlignContent(); put(r, B - 16); r.addSpacer(14); const c = r.addStack(); c.layoutVertically();
    text(c, title, Font.boldSystemFont(16), 3); c.addSpacer(3); text(c, who, Font.systemFont(13), 2, .72); if (state) { c.addSpacer(7); text(c, state, Font.mediumSystemFont(11), 1, .5); } r.addSpacer(); return w;
  }
  const W = B * 2.167 - 36; w.setPadding(16, 18, 16, 18);
  if (family === 'extraLarge') { const r = w.addStack(); r.centerAlignContent(); put(r, W * 1.2, true); r.addSpacer(20); const c = r.addStack(); c.layoutVertically(); text(c, title, Font.boldSystemFont(24), 3); c.addSpacer(5); text(c, who, Font.systemFont(17), 2, .72); if (state) { c.addSpacer(10); text(c, state, Font.mediumSystemFont(13), 1, .5); } r.addSpacer(); return w; }
  w.addSpacer(); put(w, W, true).centerAlignImage(); w.addSpacer(); text(w, title, Font.boldSystemFont(19), 1); w.addSpacer(2); text(w, state ? `${who} · ${state}` : who, Font.systemFont(14), 1, .72); return w;
}

// ---- signing in (PKCE: no password or secret passes through this script)
const URLSAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function b64(b) { let s = ''; for (let i = 0; i < b.length; i += 3) { const n = b[i] << 16 | (b[i + 1] || 0) << 8 | (b[i + 2] || 0); s += URLSAFE[n >> 18] + URLSAFE[n >> 12 & 63] + (i + 1 < b.length ? URLSAFE[n >> 6 & 63] : '') + (i + 2 < b.length ? URLSAFE[n & 63] : ''); } return s; }
function sha256(s) {
  const K = [], H = [], M = 2 ** 32, rr = (x, n) => x >>> n | x << 32 - n; for (let c = 2; K.length < 64; c++) { let p = true; for (let i = 2; i * i <= c; i++) if (c % i === 0) { p = false; break; } if (p) { if (H.length < 8) H.push(Math.floor((c ** .5 % 1) * M) | 0); K.push(Math.floor((Math.cbrt(c) % 1) * M) | 0); } }
  const b = [...s].map(c => c.charCodeAt(0)), n = b.length * 8; b.push(128); while (b.length % 64 !== 56) b.push(0); for (let i = 7; i >= 0; i--) b.push(Math.floor(n / 2 ** (i * 8)) & 255);
  for (let o = 0; o < b.length; o += 64) { const w = []; for (let i = 0; i < 64; i++) { if (i < 16) w[i] = b[o + i * 4] << 24 | b[o + i * 4 + 1] << 16 | b[o + i * 4 + 2] << 8 | b[o + i * 4 + 3]; else { const x = w[i - 15], y = w[i - 2]; w[i] = w[i - 16] + (rr(x, 7) ^ rr(x, 18) ^ x >>> 3) + w[i - 7] + (rr(y, 17) ^ rr(y, 19) ^ y >>> 10) | 0; } }
    let [a, c, d, e, f, g, h, k] = H; for (let i = 0; i < 64; i++) { const t = k + (rr(f, 6) ^ rr(f, 11) ^ rr(f, 25)) + (f & g ^ ~f & h) + K[i] + w[i] | 0, u = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + (a & c ^ a & d ^ c & d) | 0; k = h; h = g; g = f; f = e + t | 0; e = d; d = c; c = a; a = t + u | 0; } [a, c, d, e, f, g, h, k].forEach((v, i) => { H[i] = H[i] + v | 0; }); }
  return H.flatMap(v => [v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255]);
}
const tell = async (title, message, ...buttons) => { const a = new Alert(); a.title = title; a.message = message; for (const b of buttons.slice(0, -1)) a.addAction(b); a.addCancelAction(buttons[buttons.length - 1]); return a.present(); };
function connect() {
  const rnd = () => UUID.string().replace(/-/g, ''), verifier = rnd() + rnd(), id = rnd().slice(0, 16); save('pending', { verifier, id, at: Date.now() });
  Safari.open(`${ACCOUNTS}/authorize?` + form({ response_type: 'code', client_id: CLIENT_ID, scope: SCOPES, redirect_uri: HOME, code_challenge_method: 'S256', code_challenge: b64(sha256(verifier)), state: `w.${id}.${encodeURIComponent(URLScheme.forRunningScript())}` }));
}
async function finish(code) {
  const p = load('pending'); if (!p) { await tell('Start again', 'Run this script and tap Connect Spotify first.', 'OK'); return false; }
  const { code: c, j } = await ask('POST', ACCOUNTS + '/api/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ grant_type: 'authorization_code', code, redirect_uri: HOME, client_id: CLIENT_ID, code_verifier: p.verifier }));
  if (c !== 200 || !j?.access_token) { await tell('Spotify did not accept the sign-in', (j?.error_description || 'The code may have run out.') + '\nRun this script again to try once more.', 'OK'); drop('pending'); return false; }
  keep(j); drop('pending'); return true;
}
async function app() {
  if (!/^[0-9a-f]{32}$/i.test(CLIENT_ID)) { await tell('Copy the widget from Spin', 'In Spin, open Settings, then Home Screen widget, and tap Copy. That version knows your Spotify app.', 'OK'); return; }
  const q = args.queryParameters || {}; let fresh = false;
  if (q.code && q.state) { if (q.state !== load('pending')?.id) { if (!load('tokens')) await tell('That sign-in is out of date', 'Run this script again and tap Connect Spotify.', 'OK'); } else { if (!await finish(q.code)) return; fresh = true; } }
  if (!load('tokens')) {
    const half = !!load('pending'), n = await tell('Connect Spotify', half ? 'Signed in, but did not come back here by itself? Copy the code Safari shows, then tap Use copied code.' : 'Safari opens Spotify’s sign-in, then brings you back here.', ...(half ? ['Connect Spotify', 'Use copied code', 'Cancel'] : ['Connect Spotify', 'Cancel']));
    if (n === 0) { connect(); return; } if (n !== 1 || !half) return; if (!await finish((Pasteboard.paste() || '').trim())) return; fresh = true;
  } else if (!fresh) { const n = await tell('Spin widget', 'Spotify is connected. On your Home Screen, add a Scriptable widget, touch and hold it, tap Edit Widget and choose this script.', 'Show me', 'Sign out', 'Done'); if (n === 1) { drop('tokens'); drop('pending'); return; } if (n !== 0) return; }
  if (fresh) await tell('Connected', 'Now go to your Home Screen and add a Scriptable widget. Touch and hold it, tap Edit Widget and choose this script.', 'Show me');
  const w = await build('medium'); await w.presentMedium();
}
if (config.runsInWidget) Script.setWidget(await build(config.widgetFamily || 'medium')); else await app();
Script.complete();
