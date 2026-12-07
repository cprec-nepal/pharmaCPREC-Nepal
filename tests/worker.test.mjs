import { readFileSync } from 'node:fs';

const calls = [];
globalThis.fetch = async (u, init) => {
  calls.push({ u: String(u), m: init.method, b: !!init.body });
  if (String(u).startsWith('https://script.google.com/') && init.method === 'POST') return new Response('', { status: 302, headers: { Location: 'https://script.googleusercontent.com/echo?x=1' } });
  if (String(u).startsWith('https://script.googleusercontent.com/')) return init.method === 'GET' ? new Response('{"success":true}', { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('405', { status: 405 });
  return new Response('<html>app</html>', { status: 200, headers: { 'content-type': 'text/html' } });
};

// v3.86: model the Cloudflare Static Assets binding used in wrangler.toml.
// Keep the fixture list explicit so tests fail if a requested file is not part
// of the deployable asset set; no request should go to raw.githubusercontent.com.
const assetFiles = new Map([
  ['/index.html', 'index.html'],
  ['/assets/logo-512.png', 'assets/logo-512.png'],
  ['/privacy.html', 'privacy.html'],
  ['/terms.html', 'terms.html'],
  ['/live-quiz.html', 'live-quiz.html'],
  ['/assets/clean-url.js', 'assets/clean-url.js'],
  ['/live-quiz.js', 'live-quiz.js'],
  ['/vendor/jszip.min.js', 'vendor/jszip.min.js'],
  ['/live-quiz-template.xlsx', 'live-quiz-template.xlsx'],
  ['/sw.js', 'sw.js'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/live-quiz.css', 'live-quiz.css'],
]);
const htmlAliases = new Map([
  ['/', '/index.html'],
  ['/privacy', '/privacy.html'],
  ['/terms', '/terms.html'],
  ['/live-quiz', '/live-quiz.html'],
]);
const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.png', 'image/png'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.webmanifest', 'application/manifest+json'],
  ['.ico', 'image/vnd.microsoft.icon'],
]);
const assetCalls = [];
const ASSETS = {
  async fetch(request) {
    const url = new URL(request.url);
    const assetPath = htmlAliases.get(url.pathname) || url.pathname;
    const file = assetFiles.get(assetPath);
    assetCalls.push({ requestPath: url.pathname + url.search, assetPath, file: file || null });
    if (!file) return new Response(null, { status: 404 });
    const ext = file.slice(file.lastIndexOf('.'));
    const body = request.method === 'HEAD' ? null : readFileSync(new URL('../' + file, import.meta.url));
    return new Response(body, { status: 200, headers: { 'content-type': mimeTypes.get(ext) || 'application/octet-stream' } });
  },
};

const { default: w } = await import('../worker/worker.js');
const workerFetch = (request, env = {}) => w.fetch(request, { ASSETS, ...env });
let f = 0; const ok = (n, c) => { console.log(c ? 'ok' : 'FAIL', n); if (!c) f++; };
let r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/', { method: 'POST', body: 'type=verifyCode&code=x' }));
ok('POST → 302 → GET echo returns JSON', r.status === 200 && (await r.text()) === '{"success":true}' && calls.at(-1).m === 'GET' && !calls.at(-1).b);
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/assets/logo-512.png'));
ok('asset served from ASSETS with its image content type', r.status === 200 && r.headers.get('content-type') === 'image/png' && assetCalls.at(-1).assetPath === '/assets/logo-512.png' && assetCalls.at(-1).file === 'assets/logo-512.png');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getMCQs'));
ok('GET API proxied', r.status === 200);
const hdrOk = (h) => h.get('strict-transport-security') && h.get('x-content-type-options') === 'nosniff' && h.get('x-frame-options') === 'SAMEORIGIN' && /frame-ancestors/.test(h.get('content-security-policy') || '') && h.get('referrer-policy');
ok('security headers on app/API responses (QA F-09)', hdrOk(r.headers));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/'));
ok('security headers on HTML page', hdrOk(r.headers));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/privacy.html'));
ok('privacy page served from ASSETS with strict CSP', r.status === 200 && /text\/html/.test(r.headers.get('content-type')) && /default-src 'none'/.test(r.headers.get('content-security-policy')) && assetCalls.at(-1).file === 'privacy.html');
r = await workerFetch(new Request('http://aushadhi.cprecnepal.org.np/?a=1'));
ok('HTTP → HTTPS 301 (TC-SEC-02)', r.status === 301 && r.headers.get('location') === 'https://aushadhi.cprecnepal.org.np/?a=1');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getProfile'));
ok('API replies are no-store (v3.49)', r.headers.get('cache-control') === 'no-store');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/'));
ok('app shell served from bundled index with revalidation', r.status === 200 && r.headers.get('cache-control') === 'no-cache' && (await r.text()).includes('Aushadhi License Hub'));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/dashboard'));
ok('clean app routes serve the shell', r.status === 200 && (await r.text()).includes('Aushadhi License Hub'));
const beforeApi = calls.length;
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/api?type=getProfile'));
ok('/api GET bypasses static assets and is not cached', calls.length > beforeApi && r.headers.get('cache-control') === 'no-store');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/api', {method: 'POST', body: 'type=login'}));
ok('/api POST reaches the backend', (await r.json()).success === true);
const realFetch = globalThis.fetch;
globalThis.fetch = (u, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
const realST = globalThis.setTimeout; globalThis.setTimeout = (fn) => realST(fn, 5);
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getMCQs'));
globalThis.setTimeout = realST; globalThis.fetch = realFetch;
const tj = await r.json();
ok('hung upstream → 504 JSON timeout (v3.49)', r.status === 504 && tj.timeout === true && r.headers.get('cache-control') === 'no-store');
// v3.86: static files are read from the deployment bundle and get the proper CSP.
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.html'));
let csp = r.headers.get('content-security-policy') || '';
ok('live-quiz page served from ASSETS with its own CSP', r.status === 200 && /text\/html/.test(r.headers.get('content-type')) && /script-src 'self'/.test(csp) && /connect-src 'self'/.test(csp) && !/unsafe-inline'[^;]*;?\s*$/.test(csp.split('script-src')[1].split(';')[0]) && assetCalls.at(-1).file === 'live-quiz.html');
// v3.86: Cloudflare HTML handling maps clean URLs to their .html assets.
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz'));
ok('/live-quiz serves live-quiz.html with the live CSP', r.status === 200 && assetCalls.at(-1).requestPath === '/live-quiz' && assetCalls.at(-1).file === 'live-quiz.html' && /connect-src 'self'/.test(r.headers.get('content-security-policy') || ''));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/privacy'));
ok('/privacy serves privacy.html with the static CSP', r.status === 200 && assetCalls.at(-1).requestPath === '/privacy' && assetCalls.at(-1).file === 'privacy.html' && /script-src 'self'/.test(r.headers.get('content-security-policy') || ''));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/assets/clean-url.js'));
ok('/assets/*.js served from ASSETS as JavaScript', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'assets/clean-url.js');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.js'));
ok('live-quiz script served as JavaScript', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'live-quiz.js');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/vendor/jszip.min.js'));
ok('vendor scripts served from ASSETS, not public GitHub', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'vendor/jszip.min.js' && !calls.some(c => c.u.startsWith('https://raw.githubusercontent.com/')));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz-template.xlsx'));
ok('template served as xlsx', r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'live-quiz-template.xlsx');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/vendor/../Code.gs'));
ok('no path traversal into the repo', assetCalls.at(-1).file === null && calls.at(-1).u.startsWith('https://script.google.com/') && !calls.some(c => c.u.startsWith('https://raw.githubusercontent.com/')));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/sw.js'));
csp = r.headers.get('content-security-policy') || '';
ok('service worker served as JS with same-origin connect policy', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && /connect-src 'self'/.test(csp) && assetCalls.at(-1).file === 'sw.js');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/manifest.webmanifest'));
ok('web manifest served from ASSETS', r.status === 200 && /manifest\+json/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'manifest.webmanifest');
// Live routes
let fwd = null;
const env = { LIVE_ROOM: { idFromName: (n) => 'id-' + n, get: (id) => ({ fetch: async (req) => { fwd = { id, url: req.url }; return new Response('upgraded', { status: 200 }); } }) } };
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws?room=abc234&role=host', { headers: { Upgrade: 'websocket' } }), env);
ok('/live/ws routes to the room Durable Object (code upper-cased)', fwd && fwd.id === 'id-ABC234' && (await r.text()) === 'upgraded');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws?room=bad', { headers: { Upgrade: 'websocket' } }), env);
ok('/live/ws rejects a bad room code', r.status === 400);
// v3.79: upcoming scheduled quizzes come from the index object, readable cross-origin only from our site
let ixSeen = null;
const ixEnv = { LIVE_ROOM: { idFromName: (n) => 'id-' + n, get: (id) => ({ fetch: async (u) => { ixSeen = { id, u: String(u.url || u) }; return new Response('{"quizzes":[{"code":"AAA111"}]}'); } }) } };
r = await workerFetch(new Request('https://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws/upcoming', { headers: { Origin: 'https://aushadhi.cprecnepal.org.np' } }), ixEnv);
ok('/live/ws/upcoming reads the index object (no-store, CORS for our site)', ixSeen && ixSeen.id === 'id-__index__' && /\/index\/list$/.test(ixSeen.u) && (await r.json()).quizzes[0].code === 'AAA111' && r.headers.get('cache-control') === 'no-store' && r.headers.get('access-control-allow-origin') === 'https://aushadhi.cprecnepal.org.np');
r = await workerFetch(new Request('https://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws/upcoming', { headers: { Origin: 'https://evil.example' } }), ixEnv);
ok('/live/ws/upcoming: no CORS for other sites', !r.headers.get('access-control-allow-origin'));
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/upcoming', { method: 'POST' }), ixEnv);
ok('/live/ws/upcoming: index cannot be written from outside', r.status !== 200 || !/quizzes/.test(await r.text()));
// v3.81: /live/ws/manage — every open room, admins only (session checked), POST only
{
  const seen = [];
  const mEnv = Object.assign({}, ixEnv, { __verifyForTests: async (e, t, wantAdmin) => { seen.push([e, wantAdmin]); return t !== 'tok-' + e ? { ok: false, message: 'Unauthorized' } : { ok: true, isAdmin: e.startsWith('admin') }; } });
  const mf = (body, extra = {}) => workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/manage', Object.assign({ method: 'POST', headers: { 'content-type': 'text/plain', Origin: 'https://aushadhi.cprecnepal.org.np' }, body: JSON.stringify(body) }, extra)), mEnv);
  ixSeen = null; r = await mf({ email: 'admin@x.org', token: 'tok-admin@x.org' });
  ok('v3.81 /live/ws/manage: admin → full index list (all=1), no-store, CORS for our site', r.status === 200 && ixSeen && /\/index\/list\?all=1$/.test(ixSeen.u) && (await r.json()).quizzes[0].code === 'AAA111' && r.headers.get('cache-control') === 'no-store' && r.headers.get('access-control-allow-origin') === 'https://aushadhi.cprecnepal.org.np' && seen[0][1] === true);
  ixSeen = null; r = await mf({ email: 'stu@x.org', token: 'tok-stu@x.org' });
  ok('v3.81 /live/ws/manage: students refused (403), index not read', r.status === 403 && ixSeen === null);
  r = await mf({ email: 'admin@x.org', token: 'wrong' });
  ok('v3.81 /live/ws/manage: bad session refused (401)', r.status === 401);
  r = await mf({});
  ok('v3.81 /live/ws/manage: no session refused (401)', r.status === 401);
  r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/manage'), mEnv);
  ok('v3.81 /live/ws/manage: GET is not served the list', r.status !== 200 || !/quizzes/.test(await r.text()));
}
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live/create', { method: 'POST' }), env);
const rc = await r.json();
ok('/live/create mints a 6-char code', /^[A-Z2-9]{6}$/.test(rc.roomCode) && r.headers.get('cache-control') === 'no-store');
// v3.86: live-quiz assets and the release query stay on the local ASSETS binding.
{
  const page = readFileSync(new URL('../live-quiz.html', import.meta.url), 'utf8');
  const srv = (page.match(/<meta name="live-server" content="([^"]*)"/) || [])[1] || '';
  const wss = srv.replace(/^https:/, 'wss:');
  const liveCsp = (await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.html'))).headers.get('content-security-policy') || '';
  const metaCsp = (page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  ok('live-server is an https workers.dev address allowed by the page CSP and LIVE_CSP', /^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(srv) && /connect-src [^;]*/.test(metaCsp) && metaCsp.match(/connect-src [^;]*/)[0].split(' ').includes(wss) && /connect-src [^;]*/.test(liveCsp) && liveCsp.match(/connect-src [^;]*/)[0].split(' ').includes(wss));
}
{
  const app = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ver = (app.match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
  const page = readFileSync(new URL('../live-quiz.html', import.meta.url), 'utf8');
  const refs = [...page.matchAll(/(?:href|src)="((?:vendor\/)?[\w.-]+\.(?:css|js))(\?v=[^"]*)?"/g)];
  ok('every live-quiz css/js link carries ?v=APP_VERSION (v3.58)', !!ver && refs.length === 5 && refs.every(m => m[2] === '?v=' + ver));
  const r2 = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.css?v=' + ver));
  const asset = assetCalls.at(-1);
  ok('Worker passes the release query to the bundled asset', r2.status === 200 && asset.requestPath === '/live-quiz.css?v=' + ver && asset.file === 'live-quiz.css');
}
ok('static files are not fetched from public GitHub', !calls.some(c => c.u.startsWith('https://raw.githubusercontent.com/')));
process.exit(f ? 1 : 0);
