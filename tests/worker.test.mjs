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
process.exit(f ? 1 : 0);
