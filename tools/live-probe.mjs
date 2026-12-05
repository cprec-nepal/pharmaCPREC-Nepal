#!/usr/bin/env node
// Live quiz health check (v3.77): opens a real WebSocket to the live server and
// reports what happens. A healthy server answers {type:'hello'} and, for the
// fake sign-in sent here, {type:'auth-failed'} + close 4003.
// Usage: node tools/live-probe.mjs [https://<worker>.workers.dev]
const base = (process.argv[2] || 'https://pharmacprec-nepal.mthapaliya0512.workers.dev').replace(/\/+$/, '');
const wsUrl = base.replace(/^http/, 'ws') + '/live/ws?room=PROBE1&role=participant';
const t0 = Date.now(), ms = () => (Date.now() - t0) + ' ms';
const log = (...a) => console.log('[' + ms() + ']', ...a);

// 1) plain HTTP request with upgrade headers: shows the status the Worker returns
try {
  const r = await fetch(wsUrl.replace(/^ws/, 'http'), { headers: { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } });
  log('HTTP upgrade request →', r.status, r.statusText, '| content-type:', r.headers.get('content-type'));
  if (r.status !== 101) log('body:', (await r.text()).slice(0, 400));
} catch (e) { log('HTTP upgrade request failed:', e.message); }

// 2) real WebSocket
let gotHello = false, gotRefusal = false;
const ws = new WebSocket(wsUrl);
const done = (code) => { console.log('\nRESULT:', gotHello && gotRefusal ? 'OK — live server reachable and answering' : 'PROBLEM — see the log above'); process.exit(code); };
setTimeout(() => { log('timeout (15 s)'); done(1); }, 15000);
ws.onopen = () => { log('socket open'); ws.send(JSON.stringify({ type: 'auth', email: 'probe@example.com', token: 'not-a-real-token' })); };
ws.onmessage = (ev) => { log('message:', String(ev.data).slice(0, 300)); try { const m = JSON.parse(ev.data); if (m.type === 'hello') gotHello = true; if (m.type === 'auth-failed') gotRefusal = true; } catch {} };
ws.onerror = (ev) => log('socket error:', (ev && (ev.message || (ev.error && ev.error.message))) || 'unknown');
ws.onclose = (ev) => { log('socket closed: code', ev.code, 'reason', JSON.stringify(ev.reason || '')); done(gotHello && gotRefusal ? 0 : 1); };
