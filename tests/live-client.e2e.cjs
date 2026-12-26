// v3.77/v3.78: live-quiz client — which address it connects to, falling back when one
// does not answer, and what people are told when nothing answers.
const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../live-quiz.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
const js = fs.readFileSync(__dirname + '/../live-quiz.js', 'utf8');
let n = 0, f = 0;
const ok = (name, c, extra) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// answers: url-prefix → 'room' (hello + joined) | 'dead' (closes 1006, never answers)
function page(url, answers, opts = {}) {
  const tried = [], sent = [];
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (!opts.noSession) { w.localStorage.setItem('mcq_email', 'stu@x.com'); w.localStorage.setItem('mcq_token', 'tok'); w.localStorage.setItem('mcq_role', opts.admin ? 'Admin' : 'User'); }
  if (opts.store) Object.entries(opts.store).forEach(([k, v]) => w.localStorage.setItem(k, v));
  if (opts.sess) Object.entries(opts.sess).forEach(([k, v]) => w.sessionStorage.setItem(k, v));
  w.localStorage.setItem('mcq_profile', JSON.stringify({ fullName: 'Stu' }));
  class FakeWS {
    constructor(u) {
      this.url = u; this.readyState = 0; this.ls = []; tried.push(u);
      const kind = Object.keys(answers).find(k => u.startsWith(k)) ? answers[Object.keys(answers).find(k => u.startsWith(k))] : 'dead';
      setTimeout(() => {
        if (kind === 'dead') { this.readyState = 3; this.onclose && this.onclose({ code: 1006 }); return; }
        this.readyState = 1; this.onopen && this.onopen();
        this.emit({ type: 'hello', needAuth: true });
      }, 5);
      this.kind = kind;
    }
    emit(m) { const ev = { data: JSON.stringify(m) }; this.ls.forEach(l => l(ev)); this.onmessage && this.onmessage(ev); }
    addEventListener(t, l) { if (t === 'message') this.ls.push(l); }
    send(s) { const m = JSON.parse(s); sent.push(m); if (m.type === 'auth') setTimeout(() => this.emit(opts.authReply ? opts.authReply(m) : { type: 'joined', role: /role=host/.test(this.url) ? 'host' : 'participant', admin: !!opts.admin, name: 'Stu', phase: 'lobby', participantCount: 1 }), 2); }
    close() { this.readyState = 3; }
  }
  w.WebSocket = FakeWS;
  w.eval(js);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, tried, sent };
}
const join = async (w) => { w.document.getElementById('btn-show-join').click(); w.document.getElementById('join-code').value = 'ABC234'; w.document.getElementById('btn-join').click(); await sleep(60); };
const banner = (w) => w.document.getElementById('banner').textContent;
const OWN = 'wss://aushadhi.cprecnepal.org.np/live/ws', WD = 'wss://pharmacprec-nepal.mthapaliya0512.workers.dev/live/ws';

(async () => {
  let p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room', [WD]: 'room' });
  ok('main site: our own domain is tried first', p.w.__liveQuiz.WS_BASES[0] === 'wss://aushadhi.cprecnepal.org.np' && p.w.__liveQuiz.WS_BASES[1] === 'wss://pharmacprec-nepal.mthapaliya0512.workers.dev', p.w.__liveQuiz.WS_BASES);
  await join(p.w);
  ok('own domain answers → joined there, workers.dev never used', p.tried.length === 1 && p.tried[0].startsWith(OWN) && !p.w.document.getElementById('join-game').classList.contains('hidden'), p.tried);

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [WD]: 'room' });
  await join(p.w);
  ok('own-domain route missing → falls back to workers.dev and joins', p.tried.length === 2 && p.tried[1].startsWith(WD) && !p.w.document.getElementById('join-game').classList.contains('hidden'), p.tried);

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' });
  await join(p.w);
  ok('workers.dev blocked (college Wi-Fi) → own domain still works', p.tried.length === 1 && !p.w.document.getElementById('join-game').classList.contains('hidden'), p.tried);

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', {});
  await join(p.w);
  ok('nothing answers → both tried once, clear message with the code', p.tried.length === 2 && /Could not connect to the live quiz \(code 1006\)/.test(banner(p.w)) && /mobile data/.test(banner(p.w)), { tried: p.tried, banner: banner(p.w) });
  ok('…and the old dead-end text is gone', !/not available right now/.test(banner(p.w)));

  p = page('https://pharmacprec-nepal.mthapaliya0512.workers.dev/live-quiz.html', { [WD]: 'room' });
  ok('on the workers.dev page only workers.dev is used', p.w.__liveQuiz.WS_BASES.length === 1 && p.w.__liveQuiz.WS_BASES[0] === 'wss://pharmacprec-nepal.mthapaliya0512.workers.dev', p.w.__liveQuiz.WS_BASES);

  const page_ = fs.readFileSync(__dirname + '/../live-quiz.html', 'utf8'), wr = fs.readFileSync(__dirname + '/../wrangler.toml', 'utf8'), wk = fs.readFileSync(__dirname + '/../worker/worker.js', 'utf8');
  ok('page CSP and Worker CSP allow our own domain for the live connection', /connect-src[^;]*wss:\/\/aushadhi\.cprecnepal\.org\.np/.test(page_) && /connect-src[^;]*wss:\/\/aushadhi\.cprecnepal\.org\.np/.test(wk));
  const workerRoute = wr.match(/pattern = "([^"]+)", zone_name = "([^"]+)"/);
  ok('v3.86: Worker route covers the whole custom domain', !!workerRoute && workerRoute[1] === 'aushadhi.cprecnepal.org.np/*' && workerRoute[2] === 'cprecnepal.org.np');
  // v3.78: game screens — question X of N, timer ring, reveal, results with correct count, anonymous board
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' });
  await join(p.w);
  const d = p.w.document, $ = (id) => d.getElementById(id), H = p.w.__liveQuiz.handle;
  H({ type: 'question', index: 1, total: 5, question: 'Q2?', options: ['a', 'b', 'c', 'd'], durationMs: 30000, remainingMs: 30000, answered: false, yourScore: 900, yourStreak: 1 });
  ok('question shows "Question 2 of 5", what is left, a progress bar and a dot per question',
    $('q-index').textContent === '2' && $('q-total').textContent === '5' && /3 to go/.test($('q-left').textContent) && $('q-bar').style.width === '40%' && $('q-dots').children.length === 5 && $('q-dots').children[1].className === 'cur',
    { i: $('q-index').textContent, w: $('q-bar').style.width });
  ok('timer ring counts down from 30', $('q-timer').textContent === '30' && $('q-ring-arc').style.strokeDashoffset !== '');
  ok('four colour-lettered options', d.querySelectorAll('#q-options .lq-opt .k').length === 4 && d.querySelectorAll('#q-options .k')[2].textContent === 'C');
  d.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'c' }));
  ok('pressing C answers option C', d.querySelectorAll('#q-options button')[2].classList.contains('picked'));
  H({ type: 'time-up', index: 1, total: 5, answer: 1, explanation: 'because', dist: [1, 3, 1, 0], answeredCount: 5, players: 6,
    leaderboard: [{ rank: 1, name: null, you: false, score: 1800, correct: 2, incorrect: 0 }, { rank: 2, name: 'Stu', you: true, score: 900, correct: 1, incorrect: 1 }],
    yourAnswer: 2, yourCorrect: false, yourScore: 900, yourRank: 2, yourPoints: 0, yourStreak: 0, yourStats: { correct: 1, incorrect: 1 } });
  const ob = d.querySelectorAll('#q-options button');
  ok('reveal: right answer ticked, my wrong pick marked, answer spread shown', ob[1].classList.contains('right') && ob[2].classList.contains('wrong') && /3 · 60%/.test(ob[1].textContent), ob[1].textContent);
  ok('feedback says not this time + the answer + explanation', /Not this time/.test($('q-feedback').textContent) && /answer was B/.test($('q-feedback').textContent) && /because/.test($('q-feedback').textContent));
  ok('HUD shows correct count', $('hud-correct').textContent === '1');
  H({ type: 'results', total: 5, players: 6, yourScore: 2600, yourRank: 2, yourStats: { correct: 3, incorrect: 2, wrong: 1, unanswered: 1 },
    podium: [{ rank: 1, name: null, you: false, score: 4000, correct: 5, incorrect: 0 }, { rank: 2, name: 'Stu', you: true, score: 2600, correct: 3, incorrect: 2 }],
    leaderboard: [{ rank: 1, name: null, you: false, score: 4000, correct: 5, incorrect: 0 }, { rank: 2, name: 'Stu', you: true, score: 2600, correct: 3, incorrect: 2 }] });
  ok('results: "3 of 5 correct", ✓ 3, ✗ 2, points and rank', $('results-correct').textContent === '3' && $('results-total').textContent === '5' && $('results-ok').textContent === '3' && $('results-bad').textContent === '2' && $('results-score').textContent === '2,600' && $('results-rank').textContent === '#2 / 6');
  const th = [...d.querySelectorAll('#results-board th')].map(x => x.textContent);
  ok('student board: no Player column — only rank, correct, incorrect, points', th.join('|') === '#|✓ Correct|✗ Incorrect|Points', th);
  ok('own row says You, nobody else is named', /You/.test(d.querySelector('#results-board tr.me').textContent) && d.querySelectorAll('#results-board tr.me').length === 1 && !/Stu/.test($('results-board').textContent));
  ok('podium names nobody else', /Player #1/.test($('results-podium').textContent) && /You/.test($('results-podium').textContent));

  // admin playing: the room marks joined.admin → names shown
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' });
  await join(p.w);
  p.w.__liveQuiz.handle({ type: 'joined', role: 'participant', admin: true, name: 'Boss', phase: 'lobby', participantCount: 2 });
  p.w.__liveQuiz.handle({ type: 'results', total: 2, players: 2, yourScore: 0, yourRank: 2, yourStats: { correct: 0, incorrect: 2 },
    podium: [], leaderboard: [{ rank: 1, name: 'Sita Sharma', you: false, score: 900, correct: 1, incorrect: 1 }, { rank: 2, name: 'Boss', you: true, score: 0, correct: 0, incorrect: 2 }] });
  const th2 = [...p.w.document.querySelectorAll('#results-board th')].map(x => x.textContent);
  ok('admin board: Player column with names', th2[1] === 'Player' && /Sita Sharma/.test(p.w.document.getElementById('results-board').textContent), th2);

  // ── v3.79: share links, scheduling, countdowns, calendar, upcoming list ──
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone&join=abc234', { [OWN]: 'room' });
  await sleep(60);
  ok('share link joins that room straight away (no typing)', p.tried.length === 1 && /room=ABC234&role=participant/.test(p.tried[0]) && !p.w.document.getElementById('join-game').classList.contains('hidden'), p.tried);
  ok('…and the remembered code is used up', p.w.localStorage.getItem('live_join') === null);

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone&join=XYZ789', { [OWN]: 'room' }, { noSession: true });
  await sleep(30);
  let D = p.w.document; const vis = (id) => !D.getElementById(id).classList.contains("hidden");
  ok('v3.80 share link while signed out: guest form (full name + email), nothing connected yet', vis('guest-view') && !vis('signin-view') && !vis('role-select') && D.getElementById('guest-code').textContent === 'XYZ789' && p.tried.length === 0);
  ok('v3.80 …"Sign in instead" keeps the room code and skips the guest form', /\/\?route=live&signin&join=XYZ789$/.test(D.getElementById('guest-signin').href));
  D.getElementById('guest-name').value = 'S'; D.getElementById('guest-email').value = 'sita@mail.com';
  D.getElementById('btn-guest-join').click(); await sleep(20);
  ok('v3.80 guest form: a one-letter name is refused before connecting', /full name/.test(banner(p.w)) && p.tried.length === 0);
  D.getElementById('guest-name').value = '  Sita   Sharma '; D.getElementById('guest-email').value = 'sita@mail';
  D.getElementById('btn-guest-join').click(); await sleep(20);
  ok('v3.80 guest form: a bad email is refused before connecting', /valid email/.test(banner(p.w)) && p.tried.length === 0);
  D.getElementById('guest-email').value = 'Sita@Mail.com';
  D.getElementById('btn-guest-join').click(); await sleep(60);
  const ga = p.sent.find(m => m.type === 'auth');
  ok('v3.80 guest joins that room with name, email and a device key — no token', ga && ga.guest === true && ga.name === 'Sita Sharma' && ga.email === 'sita@mail.com' && /^[A-Za-z0-9_-]{24}$/.test(ga.key) && !('token' in ga) && /room=XYZ789&role=participant/.test(p.tried[0]) && vis('join-game'), ga);
  const kept = JSON.parse(p.w.localStorage.getItem('live_guest') || '{}');
  ok('v3.80 …name, email and key remembered on this device', kept.name === 'Sita Sharma' && kept.key === ga.key);
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone&join=XYZ789', { [OWN]: 'room' }, { noSession: true, store: { live_guest: JSON.stringify(kept) } });
  await sleep(30);
  ok('v3.80 next time the form is filled in for them', p.w.document.getElementById('guest-name').value === 'Sita Sharma' && p.w.document.getElementById('guest-email').value === 'sita@mail.com');
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' }, { noSession: true, store: { live_guest: JSON.stringify(kept) }, sess: { live_room: JSON.stringify({ code: 'XYZ789', want: 'participant', guest: true }) } });
  await sleep(60);
  ok('v3.80 a guest who reloads mid-quiz rejoins as the same guest', p.sent.some(m => m.type === 'auth' && m.guest && m.key === kept.key));

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone&join=MEM234', { [OWN]: 'room' }, { noSession: true, authReply: () => ({ type: 'auth-failed', message: 'This quiz needs an account', guestsClosed: true }) });
  await sleep(20);
  p.w.document.getElementById('guest-name').value = 'Ram Thapa'; p.w.document.getElementById('guest-email').value = 'ram@mail.com';
  p.w.document.getElementById('btn-guest-join').click(); await sleep(60);
  ok('v3.80 room without guests → sign-in screen, link keeps the room', !p.w.document.getElementById('signin-view').classList.contains('hidden') && /members/.test(banner(p.w)) && /signin&join=MEM234/.test(p.w.document.querySelector('#signin-view a').href));

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone&join=DUP234', { [OWN]: 'room' }, { noSession: true, authReply: () => ({ type: 'auth-failed', message: 'This email is already playing in this quiz on another device.', guestInput: true }) });
  await sleep(20);
  p.w.document.getElementById('guest-name').value = 'Ram Thapa'; p.w.document.getElementById('guest-email').value = 'ram@mail.com';
  p.w.document.getElementById('btn-guest-join').click(); await sleep(60);
  ok('v3.80 server refuses the details → back to the guest form with the reason', !p.w.document.getElementById('guest-view').classList.contains('hidden') && /already playing/.test(banner(p.w)) && p.w.document.getElementById('guest-name').value === 'Ram Thapa');

  // host: guests badge + email, allow-guests switch, CSV download
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' }, { admin: true });
  p.w.__liveQuiz.handle({ type: 'joined', role: 'host', admin: true, name: 'Boss', phase: 'lobby', participantCount: 0, allowGuests: true });
  ok('v3.80 host: "guests can join" switch shows the room setting', p.w.document.getElementById('room-guests').checked === true);
  p.w.__liveQuiz.handle({ type: 'roster', participants: [{ name: 'Gita Rai', score: 0, guest: true, email: 'gita@mail.com' }, { name: 'Sita Sharma', score: 0 }] });
  const li = [...p.w.document.querySelectorAll('#host-roster li, #roster li, li')].find(x => /Gita Rai/.test(x.textContent));
  ok('v3.80 host roster marks guests', li && /guest/.test(li.textContent) && li.title === 'gita@mail.com', li && li.outerHTML);
  const csv = p.w.__liveQuiz.resultsCsv({ leaderboard: [{ rank: 1, name: 'Gita Rai', guest: true, email: 'gita@mail.com', correct: 3, incorrect: 1, score: 2800 }, { rank: 2, name: '=HYPERLINK("x")', guest: false, email: null, correct: 1, incorrect: 3, score: 900 }] });
  ok('v3.80 results CSV: rank, name, type, email, correct, incorrect, points; formulas defused', csv.startsWith('\ufeffRank,Name,Type,Email,Correct,Incorrect,Points\r\n1,Gita Rai,Guest,gita@mail.com,3,1,2800\r\n') && csv.includes('2,"\'=HYPERLINK(""x"")",Account,,1,3,900'), csv);

  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?embed=1', { [OWN]: 'room' }, { store: { live_join: 'QWE234' } });
  await sleep(60);
  ok('inside the dashboard: the code the app stored from /live?join= is joined', p.tried.length === 1 && /room=QWE234/.test(p.tried[0]), p.tried);

  // participant in a scheduled lobby
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' });
  await join(p.w);
  const sc = { code: 'ABC234', title: 'Pharmacology mock', startAt: Date.now() + 3723000, startsInMs: 3723000, total: 20, durationMs: 30000, revealMs: 8000, listed: true };
  p.w.__liveQuiz.handle({ type: 'scheduled', schedule: sc });
  D = p.w.document;
  ok('scheduled lobby: title, time, live countdown', !D.getElementById('join-sched').classList.contains('hidden') && D.getElementById('js-title').textContent === 'Pharmacology mock' && /^01:02:0[23]$/.test(D.getElementById('js-clock').textContent) && /20 questions · 30 s each/.test(D.getElementById('js-when').textContent), D.getElementById('js-clock').textContent);
  const shareTxt = D.getElementById('join-share').textContent;
  ok('lobby share row: copy, WhatsApp, Viber, Facebook, calendar', D.querySelector('#join-share input').value === 'https://aushadhi.cprecnepal.org.np/live?join=ABC234' && ['Copy link', 'WhatsApp', 'Viber', 'Facebook', 'Google Calendar', '.ics'].every(t => shareTxt.includes(t)), shareTxt);
  ok('WhatsApp message carries the title and the link', /wa\.me\/\?text=.*Pharmacology%20mock.*live%3Fjoin%3DABC234/.test([...D.querySelectorAll('#join-share a')].find(a => a.textContent === 'WhatsApp').href));
  const cal = p.w.__liveQuiz.calendarLinks(sc);
  const st = new Date(sc.startAt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  ok('calendar: Google link + .ics with start, link and a 10-min reminder', cal.google.includes('dates=' + st + '/') && /DTSTART:\d{8}T\d{6}Z/.test(cal.ics) && cal.ics.includes('URL:https://aushadhi.cprecnepal.org.np/live?join=ABC234') && cal.ics.includes('TRIGGER:-PT10M'));
  p.w.__liveQuiz.handle({ type: 'question', index: 0, total: 20, question: 'Q1', options: ['a', 'b'], durationMs: 30000, remainingMs: 30000 });
  ok('first question (automatic start) replaces the countdown', D.getElementById('join-sched').classList.contains('hidden') && !D.getElementById('join-question').classList.contains('hidden'));
  p.w.__liveQuiz.handle({ type: 'time-up', index: 0, total: 20, answer: 0, dist: [0, 0], answeredCount: 0, players: 1, leaderboard: [], yourAnswer: null, yourCorrect: false, yourScore: 0, yourRank: 1, nextInMs: 5000, yourStats: { correct: 0, incorrect: 1 } });
  ok('self-running quiz: "Next question in 5 s"', /Next question in 5 s/.test(D.getElementById('q-feedback').textContent));
  p.w.__liveQuiz.handle({ type: 'unscheduled' });

  // host schedules a quiz
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' }, { admin: true });
  D = p.w.document;
  D.getElementById('btn-show-host').click();
  D.getElementById('btn-sample').click();
  const sch = D.querySelector('input[name="run-mode"][value="schedule"]'); sch.checked = true; sch.dispatchEvent(new p.w.Event('change'));
  ok('schedule mode: fields shown, default time filled, button says Schedule quiz', !D.getElementById('sched-fields').classList.contains('hidden') && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(D.getElementById('sched-at').value) && D.getElementById('btn-create').textContent === 'Schedule quiz');
  D.getElementById('sched-at').value = '2001-01-01T10:00';
  D.getElementById('btn-create').click();
  ok('a time in the past is refused before connecting', /at least 1 minute/.test(banner(p.w)) && p.tried.length === 0);
  const at = new Date(Date.now() + 2 * 86400000); at.setSeconds(0, 0);
  const z = (x) => String(x).padStart(2, '0');
  D.getElementById('sched-at').value = at.getFullYear() + '-' + z(at.getMonth() + 1) + '-' + z(at.getDate()) + 'T' + z(at.getHours()) + ':' + z(at.getMinutes());
  D.getElementById('sched-title').value = 'Sunday mock';
  D.getElementById('sched-listed').checked = false;
  D.getElementById('btn-create').click();
  await sleep(60);
  const sm = p.sent.find(m => m.type === 'schedule');
  ok('host sends schedule {questions, startAt, title, listed} once signed in', sm && sm.startAt === at.getTime() && sm.title === 'Sunday mock' && sm.listed === false && sm.questions.length === 5 && sm.durationMs === 30000 && sm.revealMs === 8000, sm && { startAt: sm.startAt, want: at.getTime() });
  p.w.__liveQuiz.handle({ type: 'scheduled', schedule: { code: 'ABC234', title: 'Sunday mock', startAt: at.getTime(), startsInMs: at.getTime() - Date.now(), total: 5, durationMs: 30000, revealMs: 8000, listed: false } });
  ok('host sees the schedule card with countdown + share link', !D.getElementById('host-sched').classList.contains('hidden') && /^[12]d \d\d:\d\d:\d\d$/.test(D.getElementById('hs-clock').textContent) && /live\?join=/.test(D.querySelector('#host-share input').value) && D.getElementById('btn-start').textContent === 'Start quiz now', D.getElementById('hs-clock').textContent);
  ok('link-only quiz remembered on this browser for the admin', JSON.parse(p.w.localStorage.getItem('live_hosted'))[0].title === 'Sunday mock');
  D.getElementById('btn-start').click();
  ok('Start quiz now sends start without re-sending questions', p.sent.at(-1).type === 'start' && !p.sent.at(-1).questions);

  // upcoming list on the role screen — students: the public list
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', {});
  let fetched = [];
  const PUB = { quizzes: [{ code: 'PUB222', title: 'Open mock', startsInMs: 1800000, total: 10, durationMs: 30000 }] };
  p.w.fetch = async (u, o) => { fetched.push([u, o]); return { ok: true, status: 200, json: async () => PUB }; };
  await p.w.__liveQuiz.loadUpcoming();
  D = p.w.document;
  let items = [...D.querySelectorAll('#upcoming li')].map(li => li.textContent);
  ok('upcoming list (students): public list from our own domain, Join / Link / Calendar, no Manage', fetched.length === 1 && fetched[0][0] === 'https://aushadhi.cprecnepal.org.np/live/ws/upcoming' && items.length === 1 && /Open mock/.test(items[0]) && /in 30 min/.test(items[0]) && /Join/.test(items[0]) && /Link/.test(items[0]) && /Calendar/.test(items[0]) && !/Manage/.test(items[0]) && D.getElementById('upcoming-title').textContent === '📡 Live & upcoming quizzes', items);
  [...D.querySelectorAll('#upcoming li')][0].querySelector('button').click();
  await sleep(30);
  ok('Join on the list connects to that room', p.tried.some(u => /room=PUB222&role=participant/.test(u)), p.tried);

  // v3.82 students see what is on: live first, then open rooms, then scheduled
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' });
  const PUB2 = { quizzes: [
    { code: 'LIV111', title: 'Running now', state: 'live', startsInMs: -300000, total: 10 },
    { code: 'OPN222', title: 'Class test', state: 'open', startsInMs: -60000, total: 0 },
    { code: 'SCH333', title: 'Sunday mock', state: 'scheduled', startsInMs: 7200000, total: 20 },
  ] };
  p.w.fetch = async () => ({ ok: true, status: 200, json: async () => PUB2 });
  await p.w.__liveQuiz.loadUpcoming();
  D = p.w.document;
  items = [...D.querySelectorAll('#upcoming li')].map(li => li.textContent);
  ok('v3.82 students: live (Join now) → open (waiting room) → scheduled; no Manage, no Calendar for live/open', items.length === 3 && /Running now.*● Live now/.test(items[0]) && /Join now/.test(items[0]) && !/Calendar|Manage|link only/.test(items[0]) && /Class test.*Open — starting soon.*Waiting room open/.test(items[1]) && !/questions/.test(items[1]) && /Sunday mock/.test(items[2]) && /in 2 h/.test(items[2]) && /Calendar/.test(items[2]) && !items.some(t => /Manage/.test(t)), items);
  [...D.querySelectorAll('#upcoming li')][0].querySelector('button').click(); await sleep(40);
  ok('v3.82 Join now on a live quiz connects to it', p.tried.some(u => /room=LIV111&role=participant/.test(u)), p.tried);

  // v3.82 "Start now" rooms send title + listed with the guests setting; in-room switch
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' }, { admin: true });
  D = p.w.document;
  D.getElementById('btn-show-host').click(); D.getElementById('btn-sample').click();
  D.getElementById('sched-title').value = 'Class test'; D.getElementById('sched-listed').checked = true;
  D.getElementById('btn-create').click(); await sleep(60);
  const st82 = p.sent.find(m => m.type === 'settings');
  ok('v3.82 Start now: title and "show on the list" are sent to the room', st82 && st82.title === 'Class test' && st82.listed === true && st82.allowGuests === true, st82);
  p.w.__liveQuiz.handle({ type: 'joined', role: 'host', admin: true, name: 'Boss', phase: 'lobby', participantCount: 0, allowGuests: true, listed: true });
  ok('v3.82 room switch shows the list setting', D.getElementById('room-listed').checked === true);
  D.getElementById('room-listed').checked = false; D.getElementById('room-listed').dispatchEvent(new p.w.Event('change'));
  ok('v3.82 un-ticking hides it from the list', p.sent.at(-1).type === 'settings' && p.sent.at(-1).listed === false && !('allowGuests' in p.sent.at(-1)));

  // v3.81 admins: every open room from any device — scheduled, live, finished, link-only
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', { [OWN]: 'room' }, { admin: true, store: { live_hosted: JSON.stringify([{ code: 'PRV111', title: 'Only on this browser', startAt: Date.now() + 86400000, total: 3, durationMs: 20000 }]) } });
  fetched = [];
  const ALL = { quizzes: [
    { code: 'LIV111', title: 'Running now', state: 'live', startsInMs: -120000, total: 10, listed: false, allowGuests: true },
    { code: 'SCH222', title: 'Sunday mock', state: 'scheduled', startsInMs: 3600000 * 3, total: 20, listed: true },
    { code: 'LNK333', title: 'Staff only', state: 'scheduled', startsInMs: 3600000 * 30, total: 5, listed: false },
    { code: 'DON444', title: 'Morning quiz', state: 'done', startsInMs: -3600000, total: 8, listed: false, until: Date.now() + 1200000 },
  ] };
  p.w.fetch = async (u, o) => { fetched.push([u, o]); return /manage/.test(u) ? { ok: true, status: 200, json: async () => ALL } : { ok: true, status: 200, json: async () => PUB }; };
  await p.w.__liveQuiz.loadUpcoming();
  D = p.w.document;
  const lis = [...D.querySelectorAll('#upcoming li')];
  items = lis.map(li => li.textContent);
  const body = fetched[0] && fetched[0][1] && JSON.parse(fetched[0][1].body);
  ok('v3.81 admins ask /live/ws/manage (POST, session in the body, not the URL)', fetched[0][0] === 'https://aushadhi.cprecnepal.org.np/live/ws/manage' && fetched[0][1].method === 'POST' && body.email === 'stu@x.com' && body.token === 'tok' && !/tok/.test(fetched[0][0]), fetched.map(f => f[0]));
  ok('v3.81 admins see live first, then upcoming (soonest first), then finished; plus this browser\'s link-only ones', lis.map(li => li.dataset.state).join() === 'live,scheduled,scheduled,scheduled,done' && /Running now/.test(items[0]) && /Sunday mock/.test(items[1]) && /Only on this browser/.test(items[2]) && /Staff only/.test(items[3]) && /Morning quiz/.test(items[4]), items);
  ok('v3.81 badges: Live now / link only / guests / Finished', /● Live now/.test(items[0]) && /guests/.test(items[0]) && /🔒 link only/.test(items[3]) && !/link only/.test(items[1]) && /✓ Finished/.test(items[4]) && /results kept until/.test(items[4]), items);
  ok('v3.81 buttons: Manage (live) / Manage / Results; finished rooms have no Join, Link or Calendar', /Manage \(live\)/.test(items[0]) && !/Calendar/.test(items[0]) && /⚙ Manage/.test(items[1]) && /Calendar/.test(items[1]) && /📊 Results/.test(items[4]) && !/Join|Link|Calendar/.test(items[4]) && D.getElementById('upcoming-title').textContent.includes('running, upcoming and finished'), items);
  [...lis[4].querySelectorAll('button')].find(b => /Results/.test(b.textContent)).click();
  await sleep(60);
  ok('v3.81 Results / Manage opens that room as host', p.tried.some(u => /room=DON444&role=host/.test(u)) && !D.getElementById('host-room').classList.contains('hidden') && D.getElementById('host-code').textContent === 'DON444', p.tried);
  D.getElementById('btn-host-list').click(); await sleep(20);
  ok('v3.81 "← All live quizzes" closes the screen (room stays open) and shows the list again', !D.getElementById('role-select').classList.contains('hidden') && /Manage/.test(banner(p.w)));

  // manage list not available (older server / refused) → the public list + this browser's link-only ones, as before
  p = page('https://aushadhi.cprecnepal.org.np/live-quiz?standalone', {}, { admin: true, store: { live_hosted: JSON.stringify([{ code: 'PRV111', title: 'Private one', startAt: Date.now() + 86400000, total: 3, durationMs: 20000 }]) } });
  p.w.fetch = async (u) => /manage/.test(u) ? { ok: false, status: 403, json: async () => ({}) } : { ok: true, status: 200, json: async () => PUB };
  await p.w.__liveQuiz.loadUpcoming();
  items = [...p.w.document.querySelectorAll('#upcoming li')].map(li => li.textContent);
  ok('v3.81 fallback: public list + link-only from this browser, Manage still offered', items.length === 2 && /Open mock/.test(items[0]) && /Private one.*link only/.test(items[1]) && items.every(t => /Manage/.test(t)), items);

  // v3.82: dashboard card (assets/live-now.js) — live & upcoming quizzes for everyone signed in
  {
    const ln = fs.readFileSync(__dirname + '/../assets/live-now.js', 'utf8');
    const mk = (opts = {}) => {
      const dom = new JSDOM('<div id="panel-overview" class="' + (opts.hidden ? 'hidden' : '') + '"><div id="live-now" class="hidden"></div></div><a id="btn-nav-live" href="/live">Live Quiz <span class="ml-auto bg-amber-500">NEW</span></a><iframe id="live-frame" src="/live-quiz?embed=1"></iframe>', { url: opts.url || 'https://aushadhi.cprecnepal.org.np/dashboard', runScripts: 'outside-only' });
      const w = dom.window, calls = [];
      if (!opts.signedOut) w.localStorage.setItem('mcq_token', 'tok');
      w.fetch = async (u) => { calls.push(u); return { ok: true, json: async () => opts.data || { quizzes: [] } }; };
      w.__clicked = 0; w.document.getElementById('btn-nav-live').addEventListener('click', () => w.__clicked++);
      w.eval(ln);
      return { w, calls };
    };
    const DATA = { quizzes: [
      { code: 'LIV111', title: 'Running now', state: 'live', startsInMs: -300000, total: 10 },
      { code: 'OPN222', title: '<img src=x onerror=alert(1)>', state: 'open', startsInMs: -60000, total: 0 },
      { code: 'SCH333', title: 'Sunday mock', state: 'scheduled', startsInMs: 3 * 3600000, total: 20 },
      { code: 'SCH444', title: 'Monday mock', state: 'scheduled', startsInMs: 27 * 3600000, total: 20 },
      { code: 'SCH555', title: 'Tuesday mock', state: 'scheduled', startsInMs: 51 * 3600000, total: 20 },
      { code: 'bad!', title: 'Broken', state: 'live', startsInMs: 0 },
    ] };
    let d = mk({ data: DATA }); await sleep(30);
    const box = d.w.document.getElementById('live-now'), lis = [...box.querySelectorAll('li')];
    ok('v3.82 dashboard card: reads /live/ws/upcoming on our own domain and shows live → open → scheduled (max 4)', d.calls[0] === '/live/ws/upcoming' && !box.classList.contains('hidden') && lis.length === 4 && lis.map(l => l.dataset.state).join() === 'live,open,scheduled,scheduled' && /Live & upcoming quizzes/.test(box.textContent) && /\+ 1 more on the Live page/.test(box.textContent), lis.map(l => l.textContent));
    ok('v3.82 dashboard card: badges + buttons (Join now / Join / Open), titles as text (no HTML injection), bad codes dropped', /● Live now/.test(lis[0].textContent) && /Join now/.test(lis[0].textContent) && /Open — starting soon/.test(lis[1].textContent) && !box.querySelector('img') && /<img/.test(lis[1].textContent) && /in 3 h/.test(lis[2].textContent) && /Scheduled/.test(lis[2].textContent) && !/Broken/.test(box.textContent));
    d.w.__liveNow.join('LIV111');
    ok('v3.82 dashboard Join: hands the code to the Live page (fresh frame) and opens it', d.w.localStorage.getItem('live_join') === 'LIV111' && !d.w.document.getElementById('live-frame').hasAttribute('src') && d.w.__clicked === 1);
    d = mk({ data: { quizzes: [] } }); await sleep(30);
    ok('v3.82 dashboard card hidden when nothing is on', d.w.document.getElementById('live-now').classList.contains('hidden') && d.calls.length === 1);
    d = mk({ data: DATA, signedOut: true }); await sleep(30);
    ok('v3.82 dashboard card: not loaded when signed out', d.calls.length === 0);
    d = mk({ data: DATA, hidden: true }); await sleep(30);
    const bd = d.w.document.querySelector('#btn-nav-live span');
    ok('v3.82 menu badge: "● LIVE" (red) on every page while a quiz runs', d.calls.length === 1 && bd.textContent === '● LIVE' && !/amber/.test(bd.className) && /1 live quiz running/.test(bd.title));
    d = mk({ data: { quizzes: [DATA.quizzes[2]] } }); await sleep(30);
    ok('…and back to NEW when nothing is live', d.w.document.querySelector('#btn-nav-live span').textContent === 'NEW');
    d = mk({ data: DATA, url: 'https://script.googleusercontent.com/x' }); await sleep(30);
    ok('v3.82 dashboard card: off outside our domain (Apps Script copy)', d.calls.length === 0);
    const idx2 = fs.readFileSync(__dirname + '/../index.html', 'utf8'), sw2 = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
    ok('v3.82 index has the card + script; service worker never caches /live/ws', /<div id="live-now" class="hidden mb-6"><\/div>/.test(idx2) && /<script src="\/assets\/live-now\.js\?v=[\d.]+" defer><\/script>/.test(idx2) && /startsWith\('\/live\/ws'\)\) return;/.test(sw2));
  }

  const embed = fs.readFileSync(__dirname + '/../assets/live-embed.js', 'utf8'), idx = fs.readFileSync(__dirname + '/../index.html', 'utf8');
  ok('/live-quiz?join= → /live?join= keeps the code; the app stores it and opens Live', /'\/live' \+ \(j \? '\?join=' \+ j\[1\]\.toUpperCase\(\) : ''\)/.test(embed) && /localStorage\.setItem\('live_join', lj\.toUpperCase\(\)\); startRoute = 'panel-live'/.test(idx));
  ok('page CSP allows reading the upcoming list from the fallback address', /connect-src[^;]*https:\/\/pharmacprec-nepal\.mthapaliya0512\.workers\.dev/.test(page_));

  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
