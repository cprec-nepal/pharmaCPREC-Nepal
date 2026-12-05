// v3.77: live-quiz client — which address it connects to, falling back when one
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
  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
