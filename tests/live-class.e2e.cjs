// v3.87: Live Class page — class list, ticket handshake with the framed
// classroom (livestream.cprecnepal.org.np), guest fallback, access modes.
const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../class.html', 'utf8');
const script = fs.readFileSync(__dirname + '/../assets/live-class.js', 'utf8');
const ORIGIN = 'https://livestream.cprecnepal.org.np';
let n = 0, f = 0;
const ok = (name, c) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CLASSES = [
  { id: 'c1', title: 'NPC revision', room: 'aushadhi-live', startAt: new Date(Date.now() + 3600000).toISOString(), durationMin: 60, status: 'upcoming' },
  { id: 'c2', title: 'Live now class', room: 'room-two', startAt: new Date().toISOString(), durationMin: 45, status: 'live' },
];

function open({ signedIn = true, access = 'everyone', sso = true, ticketStatus = 200, classes = CLASSES, url = 'https://aushadhi.cprecnepal.org.np/class' } = {}) {
  const calls = [], sent = [];
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (signedIn) { w.localStorage.setItem('mcq_email', 'stu@x.org'); w.localStorage.setItem('mcq_token', 'tok'); }
  w.fetch = async (u, init) => {
    calls.push({ u: String(u), init });
    if (String(u) === '/class/config') return { ok: true, json: async () => ({ enabled: true, access, defaultRoom: '', livestreamOrigin: ORIGIN, sso }) };
    if (String(u) === '/class/classes') return { ok: true, json: async () => ({ classes }) };
    if (String(u) === '/class/ticket') {
      return { status: ticketStatus, json: async () => (ticketStatus === 200
        ? { ticket: 'TICKET', room: 'aushadhi-live', name: 'Aarav Sharma' }
        : ticketStatus === 401
          ? { error: 'Sign-in failed.', code: 'SIGN_IN', sessionExpired: true }
          : { error: 'Live Class is part of premium access — redeem an access code on your dashboard.', code: 'PREMIUM_REQUIRED' }) };
    }
    throw new Error('unexpected fetch ' + u);
  };
  const frame = w.document.getElementById('class-frame');
  w.eval(script);
  // The classroom's messages; its window is re-stubbed each time because
  // setting the frame's src gives it a new document (and window) in jsdom.
  const fromClassroom = (data, origin = ORIGIN) => {
    const cw = frame.contentWindow;
    Object.defineProperty(cw, 'postMessage', { value: (msg, target) => sent.push({ msg, target }), configurable: true, writable: true });
    w.dispatchEvent(new w.MessageEvent('message', { data: Object.assign({ ns: 'aushadhi-live' }, data), origin, source: cw }));
  };
  const shown = (id) => !w.document.getElementById(id).hidden;
  const text = (id) => w.document.getElementById(id).textContent;
  return { w, calls, sent, frame, fromClassroom, shown, text, dom };
}

(async () => {
  // ── signed-in student ────────────────────────────────────────────────────
  let t = open(); await sleep(30);
  const listText = t.text('class-list');
  ok('v3.87: the scheduled classes are listed (title, room, Live now badge)', /NPC revision/.test(listText) && /room aushadhi-live/.test(listText) && /Live now class/.test(listText) && /● Live now/.test(listText) && t.text('class-list').includes('45 min'));
  const adminLink = t.w.document.getElementById('class-admin-link');
  ok('Live Class page links securely to the CPREC Nepal classroom admin', adminLink.href === 'https://livestream.cprecnepal.org.np/admin.html' && adminLink.target === '_blank' && adminLink.rel.includes('noopener') && adminLink.rel.includes('noreferrer'));
  const studentLink = t.w.document.getElementById('class-student-link');
  ok('Live Class page offers students the standalone livestream site', studentLink.href === ORIGIN + '/' && studentLink.target === '_blank' && studentLink.rel.includes('noopener'));
  ok('v3.87: nothing is framed before a class is chosen', !t.shown('class-stage') && t.shown('class-setup') && !t.frame.getAttribute('src'));
  const liveBtn = [...t.w.document.querySelectorAll('#class-list .cls')][1].querySelector('button');
  liveBtn.click(); await sleep(20);
  ok('v3.87: "Join now" frames the classroom for that room', t.shown('class-stage') && !t.shown('class-setup') && t.frame.getAttribute('src') === ORIGIN + '/?embed=aushadhi&room=room-two' && t.w.location.pathname + t.w.location.search === '/class?room=room-two');
  ok('v3.87: the frame may use camera, microphone, fullscreen and screen sharing', /camera/.test(t.frame.getAttribute('allow')) && /microphone/.test(t.frame.getAttribute('allow')) && /display-capture/.test(t.frame.getAttribute('allow')) && t.frame.hasAttribute('allowfullscreen') && t.frame.title === 'CPREC Nepal livestream' && /min-height:\s*720px/.test(t.frame.getAttribute('style')) && /border:\s*0/.test(t.frame.getAttribute('style')));
  ok('v3.87: "Open in new tab" points at the classroom, not the embed', t.w.document.getElementById('class-open-tab').href === ORIGIN + '/?room=room-two');

  t.fromClassroom({ type: 'ready', id: 7, room: 'room-two' }); await sleep(30);
  const ticketCall = t.calls.find(c => c.u === '/class/ticket');
  ok('v3.87: the classroom asks for a ticket → POST /class/ticket with the session and room', !!ticketCall && ticketCall.init.method === 'POST' && ticketCall.init.headers['content-type'] === 'text/plain' && JSON.parse(ticketCall.init.body).email === 'stu@x.org' && JSON.parse(ticketCall.init.body).token === 'tok' && JSON.parse(ticketCall.init.body).room === 'room-two');
  ok('v3.87: the ticket goes back by postMessage to the classroom origin only', t.sent.length === 1 && t.sent[0].target === ORIGIN && t.sent[0].msg.ns === 'aushadhi-live' && t.sent[0].msg.type === 'ticket' && t.sent[0].msg.ticket === 'TICKET' && t.sent[0].msg.id === 7 && t.sent[0].msg.room === 'room-two');

  t.fromClassroom({ type: 'status', state: 'waiting', room: 'room-two', message: 'not started' }); await sleep(10);
  ok('v3.87: waiting for the instructor is shown', /Waiting for the instructor/.test(t.text('class-status')));
  t.fromClassroom({ type: 'status', state: 'joined', room: 'room-two', identity: 'Aarav Sharma' }); await sleep(10);
  ok('v3.87: joined → Live + the name used in class', t.text('class-status') === 'Live' && t.text('class-identity') === 'as Aarav Sharma');

  const before = t.calls.length;
  t.fromClassroom({ type: 'ready', id: 8, room: 'room-two' }, 'https://evil.example'); await sleep(20);
  ok('v3.87: a message from another origin is ignored', t.calls.length === before && t.sent.length === 1);
  t.w.dispatchEvent(new t.w.MessageEvent('message', { data: { ns: 'aushadhi-live', type: 'ready', id: 9, room: 'room-two' }, origin: ORIGIN, source: t.w }));
  await sleep(20);
  ok('v3.87: a message that is not from the frame is ignored', t.calls.length === before && t.sent.length === 1);

  t.w.document.getElementById('class-leave').click(); await sleep(20);
  ok('v3.87: Leave unloads the classroom and returns to the list', !t.shown('class-stage') && t.shown('class-setup') && t.frame.src === 'about:blank' && t.w.location.pathname === '/class' && t.w.location.search === '');

  // ── room code form ───────────────────────────────────────────────────────
  const form = t.w.document.getElementById('class-room-form');
  t.w.document.getElementById('class-room').value = 'x'.repeat(129);
  form.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true })); await sleep(10);
  ok('v3.87: an invalid room code is refused', !t.shown('class-stage') && /up to 128 characters/.test(t.text('class-error')) && !t.w.document.getElementById('class-error').hidden);
  t.w.document.getElementById('class-room').value = 'aushadhi-live';
  form.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true })); await sleep(10);
  ok('v3.87: a typed room code opens that room', t.shown('class-stage') && t.frame.getAttribute('src') === ORIGIN + '/?embed=aushadhi&room=aushadhi-live' && t.w.document.getElementById('class-error').hidden);

  // the student types another room inside the classroom → the ticket follows it
  t.fromClassroom({ type: 'ready', id: 10, room: 'other-room' }); await sleep(30);
  ok('v3.87: a room typed in the classroom is used for the ticket and shown', JSON.parse(t.calls.at(-1).init.body).room === 'other-room' && t.text('class-room-name') === 'other-room' && t.w.document.getElementById('class-open-tab').href === ORIGIN + '/?room=other-room');

  // ── guest, access = everyone ─────────────────────────────────────────────
  t = open({ signedIn: false }); await sleep(30);
  ok('v3.87: a visitor is told they can join by typing a name', /not signed in/.test(t.text('class-intro')));
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  t.fromClassroom({ type: 'ready', id: 1, room: 'aushadhi-live' }); await sleep(20);
  ok('v3.87: a visitor gets "guest" (no ticket request)', !t.calls.some(c => c.u === '/class/ticket') && t.sent.length === 1 && t.sent[0].msg.type === 'guest' && /name to join/.test(t.text('class-status')));

  // ── guest, access = signedin ─────────────────────────────────────────────
  t = open({ signedIn: false, access: 'signedin' }); await sleep(30);
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  ok('v3.87: signedin mode — a visitor is asked to sign in, nothing is framed', !t.shown('class-stage') && /Sign in to Aushadhi/.test(t.text('class-error')) && !t.frame.getAttribute('src'));

  // ── premium required ─────────────────────────────────────────────────────
  t = open({ access: 'premium', ticketStatus: 403 }); await sleep(30);
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  t.fromClassroom({ type: 'ready', id: 1, room: 'aushadhi-live' }); await sleep(30);
  ok('v3.87: a refused ticket returns to the list with the reason', !t.shown('class-stage') && t.shown('class-setup') && /premium access/.test(t.text('class-error')) && t.frame.src === 'about:blank' && t.sent.length === 0);

  // ── session expired while signed in (access = signedin) ──────────────────
  t = open({ access: 'signedin', ticketStatus: 401 }); await sleep(30);
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  t.fromClassroom({ type: 'ready', id: 1, room: 'aushadhi-live' }); await sleep(30);
  ok('v3.87: an expired session is not downgraded to a guest', !t.shown('class-stage') && t.shown('class-setup') && /session has expired/.test(t.text('class-error')) && t.sent.length === 0);

  // ── secret not set up yet ────────────────────────────────────────────────
  t = open({ sso: false }); await sleep(30);
  ok('v3.87: without the ticket secret the page says so', /not set up yet/.test(t.text('class-intro')));
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  t.fromClassroom({ type: 'ready', id: 1, room: 'aushadhi-live' }); await sleep(20);
  ok('v3.87: …and signed-in students fall back to the guest form', !t.calls.some(c => c.u === '/class/ticket') && t.sent[0].msg.type === 'guest');

  // ── instructor ends the class ────────────────────────────────────────────
  t = open(); await sleep(30);
  t.w.document.querySelector('#class-list .cls button').click(); await sleep(20);
  t.fromClassroom({ type: 'status', state: 'ended', room: 'aushadhi-live' }); await sleep(20);
  ok('v3.87: when the instructor ends the class the student returns to the list', !t.shown('class-stage') && t.shown('class-setup') && t.frame.src === 'about:blank');

  // ── deep link + default room ─────────────────────────────────────────────
  t = open({ url: 'https://aushadhi.cprecnepal.org.np/class?room=room-two' }); await sleep(40);
  ok('v3.87: /class?room=… opens that room straight away', t.shown('class-stage') && t.frame.getAttribute('src') === ORIGIN + '/?embed=aushadhi&room=room-two');
  t = open({ classes: [] }); await sleep(30);
  ok('v3.87: no classes → the page says so and keeps the room code form', /No classes are scheduled/.test(t.text('class-list')) && t.shown('class-room-form'));

  // ── page safety ──────────────────────────────────────────────────────────
  ok('v3.87: the page is noindex and carries no inline script', /<meta name="robots" content="noindex"/.test(html) && !/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/.test(html));
  ok('Live Class is removed from the Aushadhi navigation while its direct page remains available', !/<a id="btn-nav-class"/.test(fs.readFileSync(__dirname + '/../index.html', 'utf8')) && fs.existsSync(__dirname + '/../class.html'));

  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
