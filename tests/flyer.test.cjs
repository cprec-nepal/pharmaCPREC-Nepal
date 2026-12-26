#!/usr/bin/env node
/*
 * v3.91 — Admin Panel › Flyer editor + Canva hand-off.
 *
 * There is no browser in this test environment, so the editor is exercised
 * through a tiny DOM/canvas shim: enough to run layout() → drawScene() →
 * svgOf() for real, and to prove the QR drawn with the vendored generator
 * decodes back to the exact join link (jsQR is an independent reader).
 * The Worker side is tested with a mocked fetch: disabled state, PKCE
 * authorize URL, CSRF state check, asset-upload → create-design chain,
 * size/permission guards, and that the client secret never appears anywhere.
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const jsQR = require('jsqr');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name, extra != null ? '-> ' + extra : ''); } };

// ─────────────────────────────────────────────────────────────────────────
// 1. wiring in index.html / sw.js / worker.js / admin route page
// ─────────────────────────────────────────────────────────────────────────
const html = read('index.html');
const ver = (html.match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
ok('index.html: APP_VERSION is a number string', !!ver, ver);
ok('index.html: Flyer editor is an admin sub-tab', /ASUB = \{[^}]*flyer: 'Flyer editor'/.test(html));
ok('index.html: nav builds the flyer tab', /'users', 'questions', 'library', 'codes', 'flyer'/.test(html));
ok('index.html: subOf() understands /admin/flyer', /\/admin\\\/\(users\|questions\|library\|codes\|flyer\)/.test(html.replace(/\n/g, '')) || html.includes('(users|questions|library|codes|flyer)'));
ok('index.html: flyer section markup + mount node', /data-sub="flyer"[^>]*id="admin-flyer-wrap"/.test(html) && html.includes('<div id="flyer-editor"'));
ok('index.html: editor mounted from paintAdmin (no inline page load cost)', /adminSub === 'flyer' && window\.FlyerEditor/.test(html));
ok('index.html: overview card links to the editor', html.includes('id="btn-admin-flyer"') && html.includes("showAdminSub('flyer')"));
const tags = [...html.matchAll(/<script src="([^"?]+)(\?v=([\d.]+))?" defer><\/script>/g)].map((m) => [m[1], m[3]]);
ok('index.html: flyer-editor.js is loaded with ?v=APP_VERSION', tags.some((t) => t[0].endsWith('flyer-editor.js') && t[1] === ver), JSON.stringify(tags));
ok('index.html: every ?v= tag equals APP_VERSION', [...new Set(html.match(/\?v=([\d.]+)/g) || [])].every((v) => v === '?v=' + ver), JSON.stringify([...new Set(html.match(/\?v=[\d.]+/g) || [])]));
// v3.91: every same-origin file the shell needs must be requested from the site ROOT.
// Relative URLs resolve against the current path, so on /admin/flyer the browser asked for
// /admin/assets/flyer-editor.js — the Worker proxied that to Apps Script and the editor
// silently never loaded.
const relTags = [...html.matchAll(/<(?:script|link)[^>]+\b(?:src|href)="(?!\/|https?:|data:|mailto:|#)[^"]+"/g)].map((m) => m[0]);
ok('index.html: no relative <script>/<link> URLs (they break on /admin/* routes)', relTags.length === 0, relTags.join(' | ').slice(0, 200));
ok('index.html: the flyer editor is fetched from the site root', /<script src="\/assets\/flyer-editor\.js\?v=[\d.]+/.test(html));
ok('index.html: service worker + manifest use root-absolute paths', /register\('\/sw\.js'\)/.test(html) && /mf\.href = '\/manifest\.webmanifest'/.test(html));
ok('index.html: lazy vendor loaders use root-absolute paths', /\['\/vendor\/(pdf|qrcode|jszip)/.test(html) && !/\['vendor\//.test(html));const live = read('live-quiz.html');
ok('live-quiz.html: release rule keeps ?v= in sync with APP_VERSION', (live.match(/\?v=([\d.]+)/g) || []).every((v) => v === '?v=' + ver), live.match(/\?v=[\d.]+/g));
const sw = read('sw.js');
const routeRe = new RegExp(sw.match(/const ROUTE = (\/.*\/);/)[1].slice(1, -1));
ok('sw.js: /admin/flyer is shell-navigable', routeRe.test('/admin/flyer') && routeRe.test('/admin/flyer.html'));
ok('sw.js: unknown admin sub-pages still rejected', !routeRe.test('/admin/secrets') && !routeRe.test('/admin/flyerx'));
ok('sw.js: cache name bumped so the new shell is picked up', /const CACHE = 'alh-shell-only-v[1-9]'/.test(sw));
const wjs = read('worker/worker.js');
ok('worker: appPath allows /admin/flyer', wjs.includes('users|questions|library|codes|flyer'));
ok('worker: /canva/* routed to the canva module', wjs.includes("import { handleCanva_ } from './canva.mjs'") && wjs.includes('handleCanva_(request, env, url, securityHeaders_'));
const routePage = read('admin/flyer.html');
ok('admin/flyer.html: route page hands over to the app', routePage.includes("location.replace('/?route=admin/flyer'") && routePage.includes('noindex'));
const client = read('assets/flyer-editor.js');
ok('editor: no Canva credentials or API host in client code', !/api\.canva\.com|client_secret|CANVA_CLIENT_SECRET/.test(client));
const remote = [...client.matchAll(/https?:\/\/[^"'\s)]+/g)].map((m) => m[0]).filter((u) => !u.startsWith('http://www.w3.org/') && !u.startsWith('https://www.w3.org/'));   // xml namespaces are not fetches
ok('editor: no remote scripts except the vendored QR fallback', remote.every((u) => u.startsWith('https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/')), JSON.stringify(remote));
ok('editor: same-origin Canva calls only', client.includes("fetch('/canva/status'") && client.includes("fetch('/canva/design'"));
ok('editor: QR is drawn locally, never asked of a web service', client.includes('vendor/qrcode.min.js') && !/api\.qrcode|quickchart|qrcode\.monday/i.test(client));
ok('editor: room code is sanitised to 6 chars and upper-cased', /toUpperCase\(\)\.replace\(\[|\{?\^A-Z0-9/.test(client.replace(/\n/g, '')) || client.includes("toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)"));
ok('editor: its own asset URLs are root-absolute too', /var LOGO = '\/assets\//.test(client) && /'\/vendor\/qrcode\.min\.js'/.test(client));

// ─────────────────────────────────────────────────────────────────────────
// 2. run the editor for real under a DOM shim
// ─────────────────────────────────────────────────────────────────────────
const measureText = (t, font) => t.length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)[1]) * 0.56);
function ctx2d() {
  const g = { font: '10px x', fillStyle: '', strokeStyle: '', lineWidth: 1, textBaseline: '' };
  ['clearRect', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'fill', 'stroke', 'save', 'restore', 'translate', 'rotate', 'drawImage', 'fillText', 'rect'].forEach((k) => { g[k] = () => {}; });
  g.measureText = (t) => ({ width: measureText(t, g.font) });
  g.createLinearGradient = g.createRadialGradient = () => ({ addColorStop: () => {} });
  return g;
}
function el(tag) {
  const n = {
    tagName: tag, children: [], style: {}, dataset: {}, attrs: {}, _t: {},
    className: '', innerHTML: '', textContent: '', value: '', type: '', checked: false,
    appendChild(c) { this.children.push(c); c.parent = this; return c; },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(ev, fn) { (this._t[ev] = this._t[ev] || []).push(fn); },
    dispatch(ev) { (this._t[ev] || []).forEach((f) => f({ target: this })); },
    click() { this.dispatch('click'); },
    getContext: () => ctx2d(),
    toBlob: (cb) => cb(new Blob(['png'], { type: 'image/png' })),
    focus() {},
  };
  Object.defineProperty(n, 'innerHTML', { get() { return this._html || ''; }, set(v) { this._html = v; this.children = []; } });
  const walk = (n, acc) => { n.children.forEach((c) => { acc.push(c); walk(c, acc); }); return acc; };
  n.all = () => walk(n, []);
  n.matches = (sel) => sel.split(',').map((x) => x.trim()).some((x) => (x.startsWith('.') ? n.className.includes(x.slice(1)) : x.startsWith('[') ? n.dataset[x.slice(1, -1).replace('data-', '')] != null : n.tagName === x));
  n.querySelectorAll = (sel) => n.all().filter((c) => c.matches(sel));
  n.querySelector = (sel) => n.querySelectorAll(sel)[0] || null;
  return n;
}
const doc = { head: el('head'), body: el('body'), createElement: el, getElementById: () => null, addEventListener: () => {} };
const store = {};
const win = {
  qrcode: null, innerWidth: 1200, location: { search: '', href: '' },
  requestAnimationFrame: (f) => f(), setTimeout, URLSearchParams, Blob, navigator: { clipboard: { writeText: () => Promise.resolve() } },
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  Image: function () { const o = {}; Object.defineProperty(o, 'src', { set() { o.onload && setTimeout(() => o.onload(), 0); } }); return o; },
  fetch: (u) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ enabled: false }) }),
  open: () => {}, document: doc, console,
};
win.window = win; win.self = win; vm.createContext(win);
vm.runInContext(read('vendor/qrcode.min.js'), win);
ok('vendor: qrcode global is available to the editor', typeof win.qrcode === 'function');
vm.runInContext(read('assets/flyer-editor.js'), win);
const FE = win.FlyerEditor;
ok('editor: registers window.FlyerEditor', !!FE && typeof FE.mount === 'function');
FE.setDefaults({ code: 'WJN6DN', size: 'feed', host: 'aushadhi.cprecnepal.org.np' });
const root = el('div');
FE.mount(root);
const sc = FE.scene();
ok('editor: mount() produced a canvas scene', !!sc && sc.W === 1080 && sc.H === 1350, sc && sc.W + 'x' + sc.H);
ok('editor: join link is the exact live URL', FE.joinUrl() === 'https://aushadhi.cprecnepal.org.np/live?join=WJN6DN', FE.joinUrl());
ok('editor: scene carries headline, room code and QR shapes',
  sc.shapes.some((x) => x.t === 'text' && x.s === 'MODEL SET 1') &&
  sc.shapes.some((x) => x.t === 'text' && x.s === 'WJN6DN' && x.mono) &&
  sc.shapes.some((x) => x.t === 'qr' && x.text === FE.joinUrl()));
ok('editor: QR is inside the join card (no overflow)', (() => {
  const qr = sc.shapes.find((x) => x.t === 'qr'), card = sc.card;
  return qr.x >= card.x && qr.x + qr.size <= card.x + card.w && qr.y >= card.y && qr.y + qr.size <= card.y + card.h;
})());
const svg = FE.svg();
ok('editor: SVG export is well formed', svg.startsWith('<svg') && svg.trim().endsWith('</svg>') && !/NaN|undefined|null;/.test(svg));
ok('editor: SVG keeps copy as real text nodes (Canva imports them as text)', (svg.match(/<text /g) || []).length >= 8 && svg.includes('MODEL SET 1'));
ok('editor: SVG draws the QR as vector rects, not a bitmap', (svg.match(/<rect /g) || []).length > 40 && svg.includes('fill="#06231f"'));
ok('editor: no unescaped markup in exported text', !/<text[^>]*>[^<]*<(?!\/?[a-z])/i.test(svg));
// nothing may hang off the canvas, at any format
const boxOf = (sh, scene) => (sh.t === 'text' || sh.t === 'label')
  ? { x: sh.x, y: sh.y, w: measureText(sh.s, sh.px + 'px'), h: sh.px * 1.25 }
  : sh.t === 'qr' ? { x: sh.x, y: sh.y, w: sh.size, h: sh.size }
  : sh.t === 'band' ? { x: 0, y: sh.y, w: scene.W, h: sh.h }
  : (sh.x == null || sh.w == null) ? null : { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
const overflows = (scene) => scene.shapes
  .map((sh) => ({ sh, b: boxOf(sh, scene) }))
  .filter((o) => o.b && (o.b.x < -1 || o.b.y < -1 || o.b.x + o.b.w > scene.W + 1 || o.b.y + o.b.h > scene.H + 1))
  .map(({ sh }) => sh.t + ':' + (sh.s || '').slice(0, 24));
ok('editor: feed layout stays inside the canvas', overflows(sc).length === 0, JSON.stringify(overflows(sc)));
FE.setDefaults({ size: 'square' });
const sq = FE.scene();
ok('editor: square (1:1) layout stays inside the canvas', overflows(sq).length === 0, JSON.stringify(overflows(sq)));
ok('editor: square keeps the join card clear of the bottom strip', sq.card.y + sq.card.h <= sq.H - 60, JSON.stringify(sq.card));
FE.setDefaults({ size: 'story' });
ok('editor: story (9:16) layout stays inside the canvas', overflows(FE.scene()).length === 0, JSON.stringify(overflows(FE.scene())));
FE.setDefaults({ size: 'a4' });
const a4 = FE.scene();
ok('editor: A4 layout stays inside the canvas', overflows(a4).length === 0, JSON.stringify(overflows(a4)));
ok('editor: A4 is 2480x3508 and under the Canva 25 MP custom-size limit', a4.W === 2480 && a4.H === 3508 && a4.W * a4.H <= 25e6);
FE.setDefaults({ size: 'feed', code: 'WJN6DN' }); FE.mount(el('div'));
// the story format must not clip the URL or the code
FE.setDefaults({ size: 'story' });
const st = FE.scene();
const urlShape = st.shapes.find((x) => x.t === 'text' && /live\?join=/.test(x.s));
ok('editor: story format fits the URL inside the card', urlShape && urlShape.x + measureText(urlShape.s, urlShape.px + 'px') <= st.card.x + st.card.w);
ok('editor: story QR stays inside its card', (() => { const q = st.shapes.find((x) => x.t === 'qr'); return q && q.y >= st.card.y && q.y + q.size <= st.card.y + st.card.h; })());

// the join URL must clear the white QR panel, not merely the card edge — measured with the
// widest common monospace advance (0.62 em), which is what the editor's tw() floor assumes.
for (const fmt of ['feed', 'story', 'square', 'a4']) {
  FE.setDefaults({ size: fmt, code: 'WJN6DN' });
  const sc2 = FE.scene();
  const u = sc2.shapes.find((x) => x.t === 'text' && /live\?join=/.test(x.s));
  const q = sc2.shapes.find((x) => x.t === 'qr');
  const panel = sc2.shapes.reduce((b, x) => (x.t === 'rect' && x.fill === '#ffffff' && x.x <= q.x + 1 && (!b || x.x > b.x) ? x : b), null);
  const wgt = u.s.length * u.px * 0.62 + (u.ls || 0) * u.px * (u.s.length - 1);
  ok(fmt + ': join URL clears the QR panel (0.62 em mono)', !!u && !!panel && u.x + wgt <= panel.x - 2,
    u && panel ? JSON.stringify({ px: u.px, right: Math.round(u.x + wgt), panel: Math.round(panel.x) }) : 'shape missing');
}
FE.setDefaults({ size: 'feed', code: 'WJN6DN' });

// ─────────────────────────────────────────────────────────────────────────
// 3. the QR the editor draws decodes back to the join link
// ─────────────────────────────────────────────────────────────────────────
{
  const qr = sc.shapes.find((x) => x.t === 'qr');
  const qrWin = { qrcode: win.qrcode };
  const mods = (function () { const q = win.qrcode(0, 'M'); q.addData(qr.text); q.make(); const n = q.getModuleCount(), m = []; for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(q.isDark(r, c) ? 1 : 0); m.push(row); } return m; })();
  const quiet = 4, n = mods.length, scale = 8, W = (n + quiet * 2) * scale;
  const px = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mods[r][c]) for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) { const i = ((((r + quiet) * scale) + y) * W + ((c + quiet) * scale) + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  const d = jsQR(px, W, W);
  ok('QR: independent reader gets the exact join link back', d && d.data === qr.text, d && d.data);
  ok('QR: module count is readable at the printed size (>=4 px per module)', Math.floor(qr.size / (n + quiet * 2)) >= 4 || qr.size >= 240, 'modules=' + n);
  void qrWin;
}

// ─────────────────────────────────────────────────────────────────────────
// 4. Worker: Canva Connect bridge
// ─────────────────────────────────────────────────────────────────────────
(async () => {
  const C = await import(path.join(ROOT, 'worker/canva.mjs'));
  const sec = (h) => { ['strict-transport-security', 'x-content-type-options'].forEach(() => {}); h.set('x-content-type-options', 'nosniff'); return h; };
  const ABS = (u) => (/^https?:/.test(u) ? u : 'https://aushadhi.cprecnepal.org.np' + u);   // dev-origin cases pass a full URL
  const REQ = (u, init) => new Request(ABS(u), init);
  const URL_ = (u) => new URL(ABS(u));
  const env = { CANVA_CLIENT_ID: 'CID', CANVA_CLIENT_SECRET: 'cnvca_SECRET', CANVA_SCOPES: 'asset:write design:content:write' };
  const verify = (e, t) => Promise.resolve(t === 'good' ? { ok: true, isAdmin: e.startsWith('admin') } : { ok: false, message: 'no' });
  const route = async (u, init, e, ck) => {
    const req = REQ(u, init);
    if (ck) req.headers.set('cookie', ck);
    return C.handleCanva_(req, e, URL_(u), sec, verify);
  };

  // disabled deployment
  let r = await route('/canva/status', undefined, {});
  let j = await r.json();
  ok('canva: status answers with enabled:false when unconfigured', r.status === 200 && j.enabled === false && !j.clientId);
  r = await route('/canva/design', { method: 'POST', body: '{}' }, {}, undefined);
  ok('canva: design route refuses until configured', r.status === 501, r.status);

  // configured: status + authorize URL
  r = await route('/canva/status', undefined, env); j = await r.json();
  ok('canva: status never returns the client secret', j.enabled === true && j.clientId === 'CID' && !JSON.stringify(j).includes('cnvca_SECRET'));
  const pair = await C.pkcePair_();
  ok('canva: PKCE verifier is url-safe and challenge is sha256-derived', /^[A-Za-z0-9_-]{43,128}$/.test(pair.verifier) && /^[A-Za-z0-9_-]{43}$/.test(pair.challenge));
  const au = C.authorizeUrl_({ clientId: 'CID', scopes: 'asset:write design:content:write' }, 'https://aushadhi.cprecnepal.org.np/canva/callback', pair.challenge, 'ST');
  const q = new URL(au);
  ok('canva: authorize URL matches the documented shape',
    q.origin === 'https://www.canva.com' && q.pathname === '/api/oauth/authorize' &&
    q.searchParams.get('response_type') === 'code' && q.searchParams.get('code_challenge_method') === 's256' &&
    q.searchParams.get('code_challenge') === pair.challenge && q.searchParams.get('scope') === 'asset:write design:content:write' &&
    q.searchParams.get('redirect_uri') === 'https://aushadhi.cprecnepal.org.np/canva/callback' && q.searchParams.get('state') === 'ST');
  r = await route('/canva/auth', undefined, env);
  ok('canva: /canva/auth 302s to Canva with an httpOnly PKCE cookie',
    r.status === 302 && String(r.headers.get('location')).startsWith('https://www.canva.com/api/oauth/authorize?') &&
    /canva_pkce=.*HttpOnly; Secure; SameSite=Lax/.test(r.headers.get('set-cookie')));

  // v3.91: WebKit drops a Secure cookie that was set over plain http, which would break the
  // state check under `wrangler dev` — so Secure is only dropped for the loopback origin.
  const devCookie = String((await route('http://127.0.0.1:8787/canva/auth', undefined, env)).headers.get('set-cookie'));
  ok('canva: loopback dev cookie keeps HttpOnly + SameSite=Lax and is storable over http',
    /canva_pkce=/.test(devCookie) && /HttpOnly/.test(devCookie) && /SameSite=Lax/.test(devCookie) && !/Secure/.test(devCookie));
  const liveCookie = String((await route('http://aushadhi.cprecnepal.org.np/canva/auth', undefined, env)).headers.get('set-cookie'));
  ok('canva: the real host is still Secure-flagged even on an http request', /HttpOnly; Secure; SameSite=Lax/.test(liveCookie));

  // callback CSRF check + token exchange
  r = await route('/canva/callback?code=abc&state=WRONG', undefined, env, 'canva_pkce=' + encodeURIComponent('{"v":"V","s":"RIGHT"}'));
  ok('canva: callback with a mismatched state never exchanges the code', r.status === 302 && r.headers.get('location').includes('canva=badstate'));
  let calls = [];
  globalThis.fetch = async (u, init) => {
    calls.push({ u: String(u), h: init.headers, b: init.body, m: init.method });
    if (String(u).endsWith('/oauth/token')) return new Response(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 14400 }), { headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 500 });
  };
  r = await route('/canva/callback?code=abc&state=RIGHT', undefined, env, 'canva_pkce=' + encodeURIComponent('{"v":"VER","s":"RIGHT"}'));
  const tokCall = calls.find((c) => c.u.endsWith('/oauth/token'));
  ok('canva: code exchanged with the PKCE verifier + basic auth',
    tokCall && /grant_type=authorization_code/.test(tokCall.b) && /code_verifier=VER/.test(tokCall.b) && /^Basic /.test(tokCall.h.authorization));
  ok('canva: token exchange uses the client secret, not a browser-readable path',
    Buffer.from(tokCall.h.authorization.split(' ')[1], 'base64').toString() === 'CID:cnvca_SECRET' && /HttpOnly/.test(r.headers.get('set-cookie')));
  ok('canva: callback returns to the flyer editor', r.status === 302 && r.headers.get('location') === '/admin/flyer?canva=connected');

  // full design hand-off chain
  calls = [];
  globalThis.fetch = async (u, init) => {
    calls.push({ u: String(u), h: init.headers, b: init.body, m: init.method });
    const s = String(u);
    if (s.endsWith('/oauth/token')) return new Response(JSON.stringify({ access_token: 'AT', expires_in: 14400 }), { headers: { 'content-type': 'application/json' } });
    if (s.endsWith('/asset-uploads') && init.method === 'POST') return new Response(JSON.stringify({ job: { id: 'J1', status: 'created' } }));
    if (s.endsWith('/asset-uploads/J1')) return new Response(JSON.stringify({ job: { id: 'J1', status: 'success' }, asset: { id: 'ASSET1' } }));
    if (s.endsWith('/designs')) return new Response(JSON.stringify({ design: { id: 'D1', urls: { edit_url: 'https://www.canva.com/api/design/T/edit', view_url: 'https://www.canva.com/api/design/T/view' } } }));
    return new Response('{}', { status: 500 });
  };
  const pngB64 = Buffer.from('fake-png-bytes').toString('base64');
  const cookieTok = 'canva_tok=' + encodeURIComponent(JSON.stringify({ access: 'AT', refresh: null, expiresAt: Date.now() + 3600000 }));
  r = await route('/canva/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@x.org', token: 'good', title: 'Model Set 1 LIVE QUIZ', width: 1080, height: 1350, image: 'data:image/png;base64,' + pngB64 }) }, env, cookieTok);
  j = await r.json();
  const up = calls.find((c) => c.u.endsWith('/asset-uploads'));
  const des = calls.find((c) => c.u.endsWith('/designs'));
  ok('canva: admin flyer is uploaded as an octet-stream asset with a base64 name',
    up && up.h['content-type'] === 'application/octet-stream' && up.h['asset-upload-metadata'] &&
    JSON.parse(up.h['asset-upload-metadata']).name_base64 === Buffer.from('Model Set 1 LIVE QUIZ').toString('base64') &&
    up.b instanceof Uint8Array && Buffer.from(up.b).toString() === 'fake-png-bytes');
  ok('canva: design is created at the flyer size holding that asset',
    des && JSON.parse(des.b).design_type.type === 'custom' && JSON.parse(des.b).design_type.width === 1080 &&
    JSON.parse(des.b).design_type.height === 1350 && JSON.parse(des.b).asset_id === 'ASSET1' && JSON.parse(des.b).type === 'type_and_asset');
  ok('canva: edit_url is returned and bearer tokens are used', j.editUrl === 'https://www.canva.com/api/design/T/edit' && up.h.authorization === 'Bearer AT', JSON.stringify(j));
  ok('canva: no response body carries the client secret or the refresh token', !JSON.stringify(j).includes('cnvca_SECRET') && !JSON.stringify(j).includes('AT'));

  // guards
  r = await route('/canva/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'student@x.org', token: 'good', width: 1080, height: 1350, image: 'data:image/png;base64,' + pngB64 }) }, env, cookieTok);
  ok('canva: non-admin cannot create designs', r.status === 403, r.status);
  r = await route('/canva/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@x.org', token: 'good', width: 9000, height: 9000, image: 'data:image/png;base64,' + pngB64 }) }, env, cookieTok);
  ok('canva: oversized designs rejected before any API call (25,000,000 px limit)', r.status === 400 && (await r.json()).error.includes('25,000,000'));
  r = await route('/canva/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@x.org', token: 'good', width: 1080, height: 1350, image: 'data:text/html;base64,' + pngB64 }) }, env, cookieTok);
  ok('canva: only PNG/JPEG data URLs accepted', r.status === 400);
  r = await route('/canva/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@x.org', token: 'good', width: 1080, height: 1350, image: 'data:image/png;base64,' + pngB64 }) }, env, undefined);
  ok('canva: connected session required (asks for auth instead of failing)', r.status === 401 && (await r.json()).needAuth === true);
  r = await route('/canva/whatever', undefined, env);
  ok('canva: unknown /canva route is 404, never a fall-through to assets', r.status === 404);
  r = await route('/canva/status', undefined, env);
  ok('canva: responses are no-store (tokens are never cacheable)', r.headers.get('cache-control') === 'no-store');

  // ─────────────────────────────────────────────────────────────────────────
  // 5. the real page in jsdom: the tab must actually show the editor
  //    (v3.91 hotfix — .hidden { display:none !important } beat paintAdmin's
  //     inline style, so the mounted editor stayed invisible in the browser)
  // ─────────────────────────────────────────────────────────────────────────
  const { JSDOM } = require('jsdom');
  const ctx2d = () => ({
    canvas: {}, font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textBaseline: 'top',
    measureText: (t) => ({ width: String(t).length * 12 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    clearRect() {}, fillRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {},
    fill() {}, stroke() {}, fillText() {}, strokeText() {}, roundRect() {}, clip() {}, rect() {},
    save() {}, restore() {}, translate() {}, rotate() {}, drawImage() {}, scale() {}, setTransform() {},
  });
  const page = new JSDOM(html, {
    url: 'https://aushadhi.cprecnepal.org.np/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      win.fetch = async () => ({ ok: true, json: async () => ({ success: false, message: 'offline' }) });
      win.HTMLElement.prototype.scrollIntoView = function () {};
      win.HTMLCanvasElement.prototype.getContext = function () { return ctx2d(); };
      win.confirm = () => true;
      win.sessionStorage.setItem('alh_demo', '1');
    },
  }).window;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(120);
  // jsdom does not fetch <script src>, so give the page the same two files index.html loads
  page.eval(read('vendor/qrcode.min.js'));
  page.eval(read('assets/flyer-editor.js'));            // jsdom does not fetch <script src> here
  page.eval("state.isAdmin = true; state.role = 'Admin'; state.email = 'admin@cprecnepal.org.np'; updateUI();");
  await wait(20);
  const pd = page.document;
  const shown = (el) => !!el && !el.classList.contains('hidden') && el.style.display !== 'none' && !el.closest('.hidden');
  ok('page: the Admin nav offers the Flyer editor tab', !!pd.querySelector('#admin-sub [data-asub="flyer"]'));
  page.eval("showAdminSub('flyer')"); await wait(20);
  const wrap = pd.getElementById('admin-flyer-wrap'), host = pd.getElementById('flyer-editor');
  ok('page: /admin/flyer sets the panel title and the clean address', pd.getElementById('admin-title').textContent === 'Flyer editor' && page.location.pathname === '/admin/flyer');
  ok('page: the flyer section is actually visible (not left .hidden)', shown(wrap), wrap.className + ' / display=' + wrap.style.display);
  ok('page: the editor mounted — canvas + form controls', host.querySelectorAll('canvas').length === 1 && host.querySelectorAll('input,select').length >= 12 && host.querySelectorAll('button').length >= 5,
    'canvas=' + host.querySelectorAll('canvas').length + ' fields=' + host.querySelectorAll('input,select').length + ' buttons=' + host.querySelectorAll('button').length);
  ok('page: the loading placeholder is replaced by the editor', !/Loading the flyer editor/.test(host.textContent));
  ok('page: export buttons present', ['Download PNG', 'Download SVG (Canva)', 'Copy join link', 'Download JSON spec'].every((b) => [...host.querySelectorAll('button')].some((x) => x.textContent.trim() === b)));
  const cap = host.textContent;
  ok('page: the caption states the size, room code and join link', /1080×1350/.test(cap) && /aushadhi\.cprecnepal\.org\.np\/live/.test(cap), cap.slice(0, 120));
  ok('page: no script tag points at a third-party QR service',
    ![...pd.querySelectorAll('script')].some((x) => x.src && !/vendor\/qrcode\.min\.js|raw\.githubusercontent\.com\/cprec-nepal\/|assets\/|google/i.test(x.src)),
    [...pd.querySelectorAll('script')].map((x) => x.src).filter(Boolean).join(' '));
  ok('page: the mounted scene carries a QR built from the join link', (() => {
    const sc = page.FlyerEditor.scene();
    const q = sc.shapes.find((x) => x.t === 'qr');
    return !!q && q.text === page.FlyerEditor.joinUrl() && /^https:\/\/aushadhi\.cprecnepal\.org\.np\/live/.test(q.text);
  })(), page.FlyerEditor.scene().shapes.map((x) => x.t).join(','));
  page.eval("showAdminSub('overview')"); await wait(20);
  ok('page: the flyer section is hidden again on the overview', !shown(wrap));
  page.close();


  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
