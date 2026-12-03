const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const XSS = '<img src=x onerror="window.__pwned=1">';
const calls = [];
const dom = new JSDOM(html, {
  url: 'https://aushadhi.cprecnepal.org.np/', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(win) {
    win.fetch = async (u, init) => {
      const url = new URL(String(u));
      const p = init && init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : Object.fromEntries(url.searchParams);
      calls.push({ method: (init && init.method) || 'GET', p, url: String(u) });
      const t = p.type; let body = { success: false, message: 'offline' };
      if (t === 'getPendingUsers') body = { success: true, pending: [{ email: "a'@x.com", date: XSS, ip: XSS, location: XSS }] };
      if (t === 'getUsers') body = { success: true, users: [{ email: 'u@x.com', fullName: XSS, role: XSS, avatar: 'x" onerror="window.__pwned=2', status: XSS }] };
      if (t === 'verifyCode') body = { success: false, message: XSS };
      return { ok: true, json: async () => body };
    };
    win.HTMLElement.prototype.scrollIntoView = function() {};
    win.HTMLCanvasElement.prototype.getContext = () => ({});
    win.URL.createObjectURL = () => 'blob:stub';
    win.confirm = () => true;
  }
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await sleep(100);
  const w = dom.window, doc = w.document; let n = 0, f = 0;
  const ok = (name, c) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name); } };
  ok('auth screen visible', !doc.getElementById('step-auth').classList.contains('hidden'));
  ok('logos present', doc.querySelector('header img').alt === 'Aushadhi License Hub');
  w.eval("state.email='admin@cprecnepal.org.np'; state.token='t'; state.isAdmin=true;");
  await w.eval('loadPendingUsers()'); await w.eval('loadUsers()'); await sleep(50);
  const pend = doc.getElementById('admin-pending-list'), users = doc.getElementById('admin-users-list');
  ok('pending list renders text, no <img> injected', pend.querySelectorAll('img').length === 0 && pend.textContent.includes('<img src=x'));
  ok('approve button carries email via data attribute', pend.querySelector('button').dataset.email === "a'@x.com");
  ok('users list: unsafe avatar replaced by fallback', users.querySelectorAll('img').length === 1 && users.querySelector('img').src.startsWith('https://ui-avatars.com/') && !users.querySelector('img').hasAttribute('onerror'));
  ok('users list shows escaped name', users.textContent.includes('<img src=x'));
  w.eval('toast(' + JSON.stringify(XSS) + ', "error")'); await sleep(20);
  ok('toast escapes HTML', doc.getElementById('toast-container').querySelectorAll('img').length === 0);
  ok('no injected handler ran', !w.__pwned);
  w.eval("state.mode='login'; state.method='password';");
  doc.getElementById('auth-email').value = 'user@gmail.com';
  doc.getElementById('auth-password').value = 'pw123456';
  doc.getElementById('btn-auth-action').click(); await sleep(50);
  const vc = calls.find(c => c.p.type === 'verifyCode');
  ok('password login sent as POST (not in URL)', vc && vc.method === 'POST' && !vc.url.includes('pw123456'));
  w.eval("state.isAdmin=false; state.email=''; state.token='';");
  doc.getElementById('btn-demo').click(); await sleep(50);
  ok('demo dashboard', !doc.getElementById('step-dashboard').classList.contains('hidden'));
  const fac = doc.getElementById('filter-faculty'), lvl = doc.getElementById('filter-level');
  ok('set gated before faculty', lvl.disabled === true);
  fac.value = [...fac.options].find(o => o.value).value; fac.dispatchEvent(new w.Event('change'));
  ok('set unlocked after faculty', !lvl.disabled);
  doc.getElementById('btn-start-quiz').click(); await sleep(30);
  ok('quiz started', !doc.getElementById('step-quiz').classList.contains('hidden'));
  doc.querySelector('#quiz-area .option-card').click();
  ok('answer marked', !!doc.querySelector('#quiz-area .option-card.correct, #quiz-area .option-card.wrong'));
  w.eval('state.quiz.data.forEach((q,i)=>{ if(state.quiz.answers[i]===undefined) state.quiz.answers[i]="A"; })');
  await w.eval("$('btn-q-finish').onclick()"); await sleep(30);
  ok('results + review rendered', doc.getElementById('res-review').children.length > 0 && doc.getElementById('res-score').textContent.includes('/'));
  console.log(`\n${n} passed, ${f} failed`); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
