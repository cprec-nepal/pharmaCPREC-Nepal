import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';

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
  ['/assets/flyer-editor.js', 'assets/flyer-editor.js'],
  ['/admin/flyer.html', 'admin/flyer.html'],
  ['/CHANGELOG.md', 'CHANGELOG.md'],
  ['/live-quiz-template.xlsx', 'live-quiz-template.xlsx'],
  ['/sw.js', 'sw.js'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/live-quiz.css', 'live-quiz.css'],
  ['/class.html', 'class.html'],
  ['/assets/live-class.js', 'assets/live-class.js'],
]);
const htmlAliases = new Map([
  ['/', '/index.html'],
  ['/privacy', '/privacy.html'],
  ['/terms', '/terms.html'],
  ['/live-quiz', '/live-quiz.html'],
  ['/class', '/class.html'],
]);
const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.png', 'image/png'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.webmanifest', 'application/manifest+json'],
  ['.ico', 'image/vnd.microsoft.icon'],
  ['.md', 'text/markdown; charset=utf-8'],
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
r = await workerFetch(new Request('http://127.0.0.1:8787/'));
ok('localhost HTTP works in Wrangler/Arena preview without redirecting', r.status === 200 && (await r.text()).includes('Aushadhi License Hub'));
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
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/CHANGELOG.md'));
ok('the footer changelog is a shipped asset (v3.91)', r.status === 200 && assetCalls.at(-1).file === 'CHANGELOG.md' && calls.at(-1).u.startsWith('https://script.google.com/') === false);
const beforeGs = calls.length;
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/vendor/../Code.gs'));
ok('no path traversal into the repo (404, never proxied, never public GitHub)', assetCalls.at(-1).file === null && r.status === 404 && calls.length === beforeGs && !calls.some(c => c.u.startsWith('https://raw.githubusercontent.com/')));
// v3.91: the flyer editor ships with the deployment, and a path resolved against a
// two-segment route (/admin/assets/…) is a clean 404 instead of a 200 HTML error page.
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/assets/flyer-editor.js'));
ok('/assets/flyer-editor.js served from ASSETS as JavaScript', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && assetCalls.at(-1).file === 'assets/flyer-editor.js');
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/admin/flyer'));
ok('/admin/flyer serves the app shell', r.status === 200 && (await r.text()).includes('Aushadhi License Hub') && assetCalls.at(-1).file === 'index.html');
const before404 = calls.length;
r = await workerFetch(new Request('https://aushadhi.cprecnepal.org.np/admin/assets/live-now.js'));
ok('a mistargeted asset URL is 404, not a proxied Apps Script error page', r.status === 404 && calls.length === before404 && /text\/plain/.test(r.headers.get('content-type') || ''));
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
// v3.87: Live Class — the CPREC Nepal classroom (livestream.cprecnepal.org.np)
{
  const SECRET = 'test-ticket-secret-at-least-32-chars';
  const classEnv = { LIVESTREAM_TICKET_SECRET: SECRET, CLASS_ACCESS: 'everyone', __verifyForTests: async (e, t) => (t !== 'tok-' + e ? { ok: false, message: 'Unauthorized' } : { ok: true, name: 'Aarav  Sharma', liveLocked: e.startsWith('locked') }) };
  const cf = (path, init, env = classEnv) => workerFetch(new Request('https://aushadhi.cprecnepal.org.np' + path, init), env);
  let r2 = await cf('/class/config');
  const cfgj = await r2.json();
  ok('v3.87 /class/config: public settings, no-store', r2.status === 200 && cfgj.access === 'everyone' && cfgj.livestreamOrigin === 'https://livestream.cprecnepal.org.np' && cfgj.sso === true && r2.headers.get('cache-control') === 'no-store');
  r2 = await cf('/class/config', undefined, { CLASS_ACCESS: 'nonsense' });
  ok('v3.87 /class/config: unknown access mode falls back to everyone', (await r2.json()).access === 'everyone');

  const tk = (body, env = classEnv) => cf('/class/ticket', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) }, env);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'aushadhi-live' });
  const tj = await r2.json();
  const [b64, sig] = String(tj.ticket || '').split('.');
  const payload = b64 ? JSON.parse(Buffer.from(b64, 'base64url').toString()) : {};
  ok('v3.87 /class/ticket: signed ticket for the signed-in student (name, pseudonym, room, 2 min)',
    r2.status === 200 && sig === createHmac('sha256', SECRET).update(b64).digest('base64url') && payload.iss === 'aushadhi' && payload.aud === 'livestream'
    && payload.room === 'aushadhi-live' && payload.name === 'Aarav Sharma' && /^[a-f0-9]{32}$/.test(payload.sub) && payload.exp - payload.iat === 120
    && /^[A-Za-z0-9_-]{8,64}$/.test(payload.jti) && !/stu@x\.org/.test(JSON.stringify(payload)) && tj.name === 'Aarav Sharma' && r2.headers.get('cache-control') === 'no-store');
  const subOf = (j) => JSON.parse(Buffer.from(String(j.ticket).split('.')[0], 'base64url').toString()).sub;
  const again = await (await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'aushadhi-live' })).json();
  const otherStu = await (await tk({ email: 'other@x.org', token: 'tok-other@x.org', room: 'aushadhi-live' })).json();
  ok('v3.87 /class/ticket: the pseudonym is stable per account and differs between accounts', subOf(again) === payload.sub && subOf(otherStu) !== payload.sub);
  r2 = await tk({ email: 'stu@x.org', token: 'wrong', room: 'aushadhi-live' });
  ok('v3.87 /class/ticket: bad session → 401', r2.status === 401);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'bad\u0000room' });
  ok('v3.87 /class/ticket: control characters in the room → 400', r2.status === 400);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'x'.repeat(129) });
  ok('v3.87 /class/ticket: a room longer than 128 characters → 400', r2.status === 400);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'NPC revision — set 2' });
  ok('v3.87 /class/ticket: a room name with spaces and dashes is accepted', r2.status === 200 && (await r2.json()).room === 'NPC revision — set 2');
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org' });
  ok('v3.87 /class/ticket: no room and no default → 400', r2.status === 400);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org' }, { ...classEnv, CLASS_DEFAULT_ROOM: 'aushadhi-live' });
  ok('v3.87 /class/ticket: CLASS_DEFAULT_ROOM is used when no room is sent', r2.status === 200 && (await r2.json()).room === 'aushadhi-live');
  r2 = await tk({ email: 'locked@x.org', token: 'tok-locked@x.org', room: 'aushadhi-live' }, { ...classEnv, CLASS_ACCESS: 'premium' });
  ok('v3.87 /class/ticket: premium mode refuses a locked account (403)', r2.status === 403 && (await r2.json()).code === 'PREMIUM_REQUIRED');
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'aushadhi-live' }, { ...classEnv, CLASS_ACCESS: 'premium' });
  ok('v3.87 /class/ticket: premium mode allows an unlocked account', r2.status === 200);
  r2 = await tk({ email: 'stu@x.org', token: 'tok-stu@x.org', room: 'aushadhi-live' }, { LIVESTREAM_TICKET_SECRET: '' });
  ok('v3.87 /class/ticket: no secret configured → 503', r2.status === 503);
  r2 = await cf('/class/ticket');
  ok('v3.87 /class/ticket: GET is not served', r2.status === 405);

  // /class/classes reads the classroom server-side
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => String(u).startsWith('https://livestream.cprecnepal.org.np/')
    ? new Response(JSON.stringify({ classes: [
        { id: 'c1', title: 'NPC revision', room: 'aushadhi-live', startAt: new Date(Date.now() + 3600000).toISOString(), durationMin: 60, status: 'upcoming' },
        { id: 'c2', title: 'Live now', room: 'room-two', startAt: new Date().toISOString(), durationMin: 45, status: 'live' },
        { id: 'bad', title: 'x', room: 'room-three', startAt: 'not a date' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    : realFetch(u, init);
  r2 = await cf('/class/classes');
  const cj = await r2.json();
  globalThis.fetch = realFetch;
  ok('v3.87 /class/classes: only well-formed classes, 30 s edge cache', cj.classes.length === 2 && cj.classes[0].room === 'aushadhi-live' && cj.classes[1].status === 'live' && r2.headers.get('cache-control') === 'public, max-age=30');
  r2 = await cf('/class/classes');
  ok('v3.87 /class/classes: classroom unreachable → empty list, no-store', (await r2.json()).unavailable === true && r2.headers.get('cache-control') === 'no-store');

  // the page itself
  r2 = await cf('/class');
  const classCsp = r2.headers.get('content-security-policy') || '', classPp = r2.headers.get('permissions-policy') || '';
  ok('v3.87 /class serves class.html with a CSP that frames only the classroom', r2.status === 200 && assetCalls.at(-1).file === 'class.html' && /script-src 'self'/.test(classCsp) && /frame-src https:\/\/livestream\.cprecnepal\.org\.np/.test(classCsp) && /frame-ancestors 'none'/.test(classCsp));
  ok('v3.87 /class delegates camera + microphone to the classroom only', /camera=\(self "https:\/\/livestream\.cprecnepal\.org\.np"\)/.test(classPp) && /microphone=\(self "https:\/\/livestream\.cprecnepal\.org\.np"\)/.test(classPp));
  r2 = await cf('/assets/live-class.js');
  ok('v3.87 the Live Class script is served as JavaScript', r2.status === 200 && /text\/javascript/.test(r2.headers.get('content-type')) && assetCalls.at(-1).file === 'assets/live-class.js');
  r2 = await cf('/');
  ok('v3.87 the app shell still has camera and microphone off', r2.status === 200 && /camera=\(\)/.test(r2.headers.get('permissions-policy') || ''));
  r2 = await cf('/class?room=aushadhi-live');
  ok('v3.87 /class?room=… is still the page (deep link)', r2.status === 200 && assetCalls.at(-1).file === 'class.html');
}
// v3.88: admin Facebook post controls go to the Durable Object, never expose the GitHub token.
{
  let forwarded = null;
  const schedulerBinding = { idFromName: name => 'id-' + name, get: id => ({ fetch: async (url, init) => {
    forwarded = { id, url: String(url), body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ jobs: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  } }) };
  const env = { FACEBOOK_SCHEDULER: schedulerBinding, GITHUB_WORKFLOW_TOKEN: 'worker-secret',
    __verifyForTests: async (e, t) => t === 'ok' ? { ok: true, isAdmin: e.startsWith('admin') } : { ok: false, message: 'Unauthorized' } };
  const request = (body) => workerFetch(new Request('https://aushadhi.cprecnepal.org.np/admin/facebook-posts', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body),
  }), env);
  r = await request({ action: 'list' });
  ok('v3.88 Facebook scheduler rejects unsigned requests', r.status === 401);
  r = await request({ action: 'list', email: 'student@x.org', token: 'ok' });
  ok('v3.88 Facebook scheduler is admin-only', r.status === 403);
  r = await request({ action: 'list', email: 'admin@x.org', token: 'ok' });
  ok('v3.88 admins can list schedules through the scheduler DO', r.status === 200 && forwarded.id === 'id-facebook-post-scheduler' && forwarded.body.action === 'list' && !(await r.text()).includes('worker-secret'));
  const noSecretEnv = { ...env, GITHUB_WORKFLOW_TOKEN: '' };
  const noSecretRequest = workerFetch(new Request('https://aushadhi.cprecnepal.org.np/admin/facebook-posts', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ action: 'schedule', email: 'admin@x.org', token: 'ok', kind: 'once' }),
  }), noSecretEnv);
  r = await noSecretRequest;
  ok('v3.88 scheduling explains when the GitHub dispatch secret is missing', r.status === 503 && /GitHub workflow token/.test(await r.text()));
}
ok('static files are not fetched from public GitHub', !calls.some(c => c.u.startsWith('https://raw.githubusercontent.com/')));
process.exit(f ? 1 : 0);
