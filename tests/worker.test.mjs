const calls = [];
globalThis.fetch = async (u, init) => {
  calls.push({ u: String(u), m: init.method, b: !!init.body });
  if (String(u).startsWith('https://raw.githubusercontent.com/')) return new Response(new Uint8Array([137,80,78,71]), { status: 200 });
  if (String(u).startsWith('https://script.google.com/') && init.method === 'POST') return new Response('', { status: 302, headers: { Location: 'https://script.googleusercontent.com/echo?x=1' } });
  if (String(u).startsWith('https://script.googleusercontent.com/')) return init.method === 'GET' ? new Response('{"success":true}', { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('405', { status: 405 });
  return new Response('<html>app</html>', { status: 200, headers: { 'content-type': 'text/html' } });
};
const { default: w } = await import('../worker/worker.js');
let f = 0; const ok = (n, c) => { console.log(c ? 'ok' : 'FAIL', n); if (!c) f++; };
let r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/', { method: 'POST', body: 'type=verifyCode&code=x' }), {});
ok('POST → 302 → GET echo returns JSON', r.status === 200 && (await r.text()) === '{"success":true}' && calls.at(-1).m === 'GET' && !calls.at(-1).b);
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/assets/logo-512.png'), {});
ok('asset still served', r.status === 200 && r.headers.get('content-type') === 'image/png');
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getMCQs'), {});
ok('GET API proxied', r.status === 200);
const hdrOk = (h) => h.get('strict-transport-security') && h.get('x-content-type-options') === 'nosniff' && h.get('x-frame-options') === 'SAMEORIGIN' && /frame-ancestors/.test(h.get('content-security-policy') || '') && h.get('referrer-policy');
ok('security headers on app/API responses (QA F-09)', hdrOk(r.headers));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/'), {});
ok('security headers on HTML page', hdrOk(r.headers));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/privacy.html'), {});
ok('privacy page served from repo with strict CSP', r.status === 200 && /text\/html/.test(r.headers.get('content-type')) && /default-src 'none'/.test(r.headers.get('content-security-policy')));
r = await w.fetch(new Request('http://aushadhi.cprecnepal.org.np/?a=1'), {});
ok('HTTP → HTTPS 301 (TC-SEC-02)', r.status === 301 && r.headers.get('location') === 'https://aushadhi.cprecnepal.org.np/?a=1');
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getProfile'), {});
ok('API replies are no-store (v3.49)', r.headers.get('cache-control') === 'no-store');
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/'), {});
ok('app HTML not forced no-store', r.headers.get('cache-control') !== 'no-store');
const realFetch = globalThis.fetch;
globalThis.fetch = (u, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
const realST = globalThis.setTimeout; globalThis.setTimeout = (fn) => realST(fn, 5);
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/?type=getMCQs'), {});
globalThis.setTimeout = realST; globalThis.fetch = realFetch;
const tj = await r.json();
ok('hung upstream → 504 JSON timeout (v3.49)', r.status === 504 && tj.timeout === true && r.headers.get('cache-control') === 'no-store');
// v3.54: live-quiz assets come from the repo (never the Apps Script proxy), with a strict CSP.
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.html'), {});
let csp = r.headers.get('content-security-policy') || '';
ok('live-quiz page served from repo with its own CSP (v3.54)', r.status === 200 && /text\/html/.test(r.headers.get('content-type')) && /script-src 'self'/.test(csp) && /connect-src 'self'/.test(csp) && !/unsafe-inline'[^;]*;?\s*$/.test(csp.split('script-src')[1].split(';')[0]) && calls.at(-1).u.endsWith('/live-quiz.html'));
// v3.73: clean addresses map to the same repo files
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz'), {});
ok('/live-quiz = live-quiz.html with the live CSP (v3.73)', r.status === 200 && calls.at(-1).u.endsWith('/live-quiz.html') && /connect-src 'self'/.test(r.headers.get('content-security-policy') || ''));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/privacy'), {});
ok('/privacy = privacy.html, scripts only from self (v3.73)', r.status === 200 && calls.at(-1).u.endsWith('/privacy.html') && /script-src 'self'/.test(r.headers.get('content-security-policy') || ''));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/assets/clean-url.js'), {});
ok('/assets/*.js served from the repo as JavaScript (v3.73)', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && calls.at(-1).u.endsWith('/assets/clean-url.js'));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.js'), {});
ok('live-quiz script served as JavaScript', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/vendor/jszip.min.js'), {});
ok('vendor scripts served from repo', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && calls.at(-1).u.startsWith('https://raw.githubusercontent.com/'));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz-template.xlsx'), {});
ok('template served as xlsx', r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/vendor/../Code.gs'), {});
ok('no path traversal into the repo', calls.at(-1).u.indexOf('Code.gs') === -1 || !calls.at(-1).u.startsWith('https://raw.githubusercontent.com/'));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/sw.js'), {});
csp = r.headers.get('content-security-policy') || '';
ok('service worker served from repo as JS, may fetch same-origin (PR #73 domain move)', r.status === 200 && /text\/javascript/.test(r.headers.get('content-type')) && /connect-src 'self'/.test(csp) && calls.at(-1).u.endsWith('/sw.js'));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/manifest.webmanifest'), {});
ok('web manifest served from repo', r.status === 200 && /manifest\+json/.test(r.headers.get('content-type')));
// Live routes
let fwd = null;
const env = { LIVE_ROOM: { idFromName: (n) => 'id-' + n, get: (id) => ({ fetch: async (req) => { fwd = { id, url: req.url }; return new Response('upgraded', { status: 200 }); } }) } };
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws?room=abc234&role=host', { headers: { Upgrade: 'websocket' } }), env);
ok('/live/ws routes to the room Durable Object (code upper-cased)', fwd && fwd.id === 'id-ABC234' && (await r.text()) === 'upgraded');
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws?room=bad', { headers: { Upgrade: 'websocket' } }), env);
ok('/live/ws rejects a bad room code', r.status === 400);
// v3.79: upcoming scheduled quizzes come from the index object, readable cross-origin only from our site
let ixSeen = null;
const ixEnv = { LIVE_ROOM: { idFromName: (n) => 'id-' + n, get: (id) => ({ fetch: async (u) => { ixSeen = { id, u: String(u.url || u) }; return new Response('{"quizzes":[{"code":"AAA111"}]}'); } }) } };
r = await w.fetch(new Request('https://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws/upcoming', { headers: { Origin: 'https://aushadhi.cprecnepal.org.np' } }), ixEnv);
ok('/live/ws/upcoming reads the index object (no-store, CORS for our site)', ixSeen && ixSeen.id === 'id-__index__' && /\/index\/list$/.test(ixSeen.u) && (await r.json()).quizzes[0].code === 'AAA111' && r.headers.get('cache-control') === 'no-store' && r.headers.get('access-control-allow-origin') === 'https://aushadhi.cprecnepal.org.np');
r = await w.fetch(new Request('https://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws/upcoming', { headers: { Origin: 'https://evil.example' } }), ixEnv);
ok('/live/ws/upcoming: no CORS for other sites', !r.headers.get('access-control-allow-origin'));
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/upcoming', { method: 'POST' }), ixEnv);
ok('/live/ws/upcoming: index cannot be written from outside', r.status !== 200 || !/quizzes/.test(await r.text()));
// v3.81: /live/ws/manage — every open room, admins only (session checked), POST only
{
  const seen = [];
  const mEnv = Object.assign({}, ixEnv, { __verifyForTests: async (e, t, wantAdmin) => { seen.push([e, wantAdmin]); return t !== 'tok-' + e ? { ok: false, message: 'Unauthorized' } : { ok: true, isAdmin: e.startsWith('admin') }; } });
  const mf = (body, extra = {}) => w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/manage', Object.assign({ method: 'POST', headers: { 'content-type': 'text/plain', Origin: 'https://aushadhi.cprecnepal.org.np' }, body: JSON.stringify(body) }, extra)), mEnv);
  ixSeen = null; r = await mf({ email: 'admin@x.org', token: 'tok-admin@x.org' });
  ok('v3.81 /live/ws/manage: admin → full index list (all=1), no-store, CORS for our site', r.status === 200 && ixSeen && /\/index\/list\?all=1$/.test(ixSeen.u) && (await r.json()).quizzes[0].code === 'AAA111' && r.headers.get('cache-control') === 'no-store' && r.headers.get('access-control-allow-origin') === 'https://aushadhi.cprecnepal.org.np' && seen[0][1] === true);
  ixSeen = null; r = await mf({ email: 'stu@x.org', token: 'tok-stu@x.org' });
  ok('v3.81 /live/ws/manage: students refused (403), index not read', r.status === 403 && ixSeen === null);
  r = await mf({ email: 'admin@x.org', token: 'wrong' });
  ok('v3.81 /live/ws/manage: bad session refused (401)', r.status === 401);
  r = await mf({});
  ok('v3.81 /live/ws/manage: no session refused (401)', r.status === 401);
  r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/ws/manage'), mEnv);
  ok('v3.81 /live/ws/manage: GET is not served the list', r.status !== 200 || !/quizzes/.test(await r.text()));
}
r = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live/create', { method: 'POST' }), env);
const rc = await r.json();
ok('/live/create mints a 6-char code', /^[A-Z2-9]{6}$/.test(rc.roomCode) && r.headers.get('cache-control') === 'no-store');
// v3.56: GitHub Pages copy of live-quiz.html points at the production Worker; both CSPs must allow that socket.
{
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../live-quiz.html', import.meta.url), 'utf8');
  const srv = (page.match(/<meta name="live-server" content="([^"]*)"/) || [])[1] || '';
  const wss = srv.replace(/^https:/, 'wss:');
  const liveCsp = (await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.html'), {})).headers.get('content-security-policy') || '';
  const metaCsp = (page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  ok('live-server is an https workers.dev address allowed by the page CSP and LIVE_CSP (v3.56)', /^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(srv) && /connect-src [^;]*/.test(metaCsp) && metaCsp.match(/connect-src [^;]*/)[0].split(' ').includes(wss) && /connect-src [^;]*/.test(liveCsp) && liveCsp.match(/connect-src [^;]*/)[0].split(' ').includes(wss));
}
// v3.58: release tag on live-quiz files — must match the app version, and the Worker keeps it upstream.
{
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../live-quiz.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ver = (app.match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
  const refs = [...page.matchAll(/(?:href|src)="((?:vendor\/)?[\w.-]+\.(?:css|js))(\?v=[^"]*)?"/g)];
  ok('every live-quiz css/js link carries ?v=APP_VERSION (v3.58)', !!ver && refs.length === 5 && refs.every(m => m[2] === '?v=' + ver));
  const r2 = await w.fetch(new Request('https://aushadhi.cprecnepal.org.np/live-quiz.css?v=' + ver), {});
  ok('Worker passes the release tag to the asset origin (fresh edge-cache key)', r2.status === 200 && calls.at(-1).u.endsWith('/live-quiz.css?v=' + ver));
}
process.exit(f ? 1 : 0);
