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
function page(url, answers) {
  const tried = [];
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('mcq_email', 'stu@x.com'); w.localStorage.setItem('mcq_token', 'tok'); w.localStorage.setItem('mcq_role', 'User');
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
    send(s) { const m = JSON.parse(s); if (m.type === 'auth') setTimeout(() => this.emit({ type: 'joined', role: 'participant', name: 'Stu', phase: 'lobby', participantCount: 1 }), 2); }
    close() { this.readyState = 3; }
  }
  w.WebSocket = FakeWS;
  w.eval(js);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, tried };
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
  ok('Worker route covers only /live/ws on our domain (the /live page stays on Pages)', /pattern = "aushadhi\.cprecnepal\.org\.np\/live\/ws\*", zone_name = "cprecnepal\.org\.np"/.test(wr) && !/live\/\*"/.test(wr));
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

  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
