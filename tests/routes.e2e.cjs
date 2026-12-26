// v3.73: clean addresses — /login, /dashboard, /history … deep links, route pages, live quiz link
const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let n = 0, f = 0;
const ok = (name, c) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function open(url, { demo = false } = {}) {
  return new JSDOM(html, {
    url, runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      win.fetch = async () => ({ ok: true, json: async () => ({ success: false, message: 'offline' }) });
      win.HTMLElement.prototype.scrollIntoView = function () {};
      win.HTMLCanvasElement.prototype.getContext = () => ({});
      win.confirm = () => true;
      if (demo) win.sessionStorage.setItem('alh_demo', '1');
    }
  }).window;
}
const shown = (w, id) => !w.document.getElementById(id).classList.contains('hidden');
(async () => {
  let w = open('https://aushadhi.cprecnepal.org.np/?route=history', { demo: true }); await sleep(80);
  ok('route page hand-off: /?route=history opens History at /history', w.location.pathname === '/history' && w.location.search === '' && shown(w, 'panel-history'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=settings&ref=ABC12#x', { demo: true }); await sleep(80);
  ok('route parameter removed from the address', w.location.pathname === '/settings' && !/route=/.test(w.location.href) && shown(w, 'panel-settings'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/materials', { demo: true }); await sleep(80);
  ok('direct /materials (service worker serves the app) opens Study Materials', w.location.pathname === '/materials' && shown(w, 'panel-resources'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/history'); await sleep(80);
  ok('signed out: /history shows sign-in at /login', w.location.pathname === '/login' && shown(w, 'step-auth'));
  w.document.getElementById('btn-demo').click(); await sleep(50);
  ok('…and after sign-in opens History', w.location.pathname === '/history' && shown(w, 'panel-history'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=admin', { demo: true }); await sleep(80);
  ok('non-admin asking for /admin gets the dashboard', w.location.pathname === '/dashboard' && shown(w, 'panel-overview') && !shown(w, 'panel-admin'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=results', { demo: true }); await sleep(80);
  ok('/results without a finished quiz → dashboard', w.location.pathname === '/dashboard');
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/index.html'); await sleep(60);
  ok('/index.html tidied to /login (signed out)', w.location.pathname === '/login');
  w.close();
  w = open('https://script.googleusercontent.com/macros/echo?x=1', { demo: true }); await sleep(80);
  ok('Apps Script copy: address never changed, live quiz links to the site', w.location.pathname === '/macros/echo' && w.document.getElementById('btn-nav-live').href === 'https://aushadhi.cprecnepal.org.np/live-quiz' && w.document.getElementById('live-frame').getAttribute('src') === null);
  w.close();
  // v3.74: Live Quiz inside the dashboard
  w = open('https://aushadhi.cprecnepal.org.np/', { demo: true }); await sleep(80);
  w.document.getElementById('btn-nav-live').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await sleep(30);
  ok('v3.74: Live Quiz menu opens the Live panel at /live, menu stays', w.location.pathname === '/live' && shown(w, 'panel-live') && !shown(w, 'panel-overview') && w.document.getElementById('live-frame').getAttribute('src') === '/live-quiz?embed=1');
  w.eval("showPanel('panel-history')"); await sleep(20);
  ok('v3.74: leaving keeps the live frame loaded (room stays connected)', w.location.pathname === '/history' && !shown(w, 'panel-live') && !!w.document.getElementById('live-frame').getAttribute('src'));
  w.document.getElementById('btn-admin-live').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await sleep(20);
  ok('v3.74: "Host a live quiz" opens the Live panel', w.location.pathname === '/live' && shown(w, 'panel-live'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=live', { demo: true }); await sleep(80);
  ok('v3.74: /live deep link opens the Live panel', w.location.pathname === '/live' && shown(w, 'panel-live'));
  w.close();
  // v3.79: share link /live?join=CODE (live.html hands it on as /?route=live&join=CODE)
  w = open('https://aushadhi.cprecnepal.org.np/?route=live&join=abc234', { demo: true }); await sleep(80);
  ok('v3.79: share link opens the Live panel at /live and stores the room code for the quiz', w.location.pathname === '/live' && !/join=/.test(w.location.href) && shown(w, 'panel-live') && w.localStorage.getItem('live_join') === 'ABC234');
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=live&join=abc234'); await sleep(80);
  ok('v3.79: signed out → sign-in first, code kept', w.location.pathname === '/login' && w.localStorage.getItem('live_join') === 'ABC234');
  w.document.getElementById('btn-demo').click(); await sleep(50);
  ok('…and after sign-in the Live panel opens', w.location.pathname === '/live' && shown(w, 'panel-live'));
  w.close();
  // v3.80: signed out → the guest form (name + email); "Sign in instead" (&signin) → the normal sign-in, code kept
  ok('v3.80: the app sends signed-out share-link visitors to the guest form', /if \(!localStorage\.getItem\('mcq_token'\) && !sessionStorage\.getItem\('alh_demo'\) && !u\.searchParams\.has\('signin'\)\) location\.replace\('\/live-quiz\?standalone&join=' \+ lj\.toUpperCase\(\)\)/.test(html));
  w = open('https://aushadhi.cprecnepal.org.np/?route=live&signin&join=abc234'); await sleep(80);
  ok('v3.80: "Sign in instead" → sign-in, code kept, address tidy', w.location.pathname === '/login' && !/signin|join/.test(w.location.search) && w.localStorage.getItem('live_join') === 'ABC234');
  w.close();
  {
    const lh = fs.readFileSync(__dirname + '/../live.html', 'utf8'), code = lh.match(/<script>([\s\S]*?)<\/script>/)[1];
    const go = (search, token) => { let to = null; new Function('location', 'localStorage', code)({ search, hash: '', replace: (u) => { to = u; } }, { getItem: () => token }); return to; };
    ok('v3.80 live.html: signed out + join link → guest form', go('?join=abc234', '') === '/live-quiz?standalone&join=ABC234');
    ok('v3.80 live.html: signed in → the app as before', go('?join=abc234', 'tok') === '/?route=live&join=abc234');
    ok('v3.80 live.html: no link / "signin" → the app', go('', '') === '/?route=live' && go('?signin&join=abc234', '') === '/?route=live&signin&join=abc234');
  }
  w = open('https://aushadhi.cprecnepal.org.np/?route=live&join=bad!!', { demo: true }); await sleep(80);
  ok('v3.79: a malformed code is ignored', w.localStorage.getItem('live_join') === null);
  w.close();
  const lq = fs.readFileSync(__dirname + '/../live-quiz.html', 'utf8'), le = fs.readFileSync(__dirname + '/../assets/live-embed.js', 'utf8');
  ok('v3.74: live-quiz page has an embed mode and sends stand-alone visits to /live', lq.includes('assets/live-embed.js') && /\.embed header img/.test(lq) && /location\.replace\('\/live'/.test(le) && /target = '_top'/.test(le));
  ok('v3.74: the app may frame its own pages', /frame-src 'self'/.test(html));
  // v3.75: admin sub-pages
  const asAdmin = (w, email) => w.eval(`state.isAdmin = true; state.role = 'Admin'; state.email = '${email}'; updateUI();`);
  const visible = (w, el) => el.style.display !== 'none' && !el.classList.contains('hidden');
  w = open('https://aushadhi.cprecnepal.org.np/', { demo: true }); await sleep(80);
  asAdmin(w, 'admin@cprecnepal.org.np'); await sleep(10);
  const d = w.document, subBtn = (k) => d.querySelector(`#admin-sub [data-asub="${k}"]`);
  ok('v3.75: admins get Users, Questions, Study library, Access codes under Admin', !d.getElementById('admin-sub').classList.contains('hidden') && ['users', 'questions', 'library', 'codes'].every(k => !!subBtn(k)));
  ok('v3.75: the open page is highlighted in the menu', d.querySelectorAll('.nav-btn.on').length === 1 && /showPanel\('panel-overview'\)/.test(d.querySelector('.nav-btn.on').getAttribute('onclick')));
  subBtn('users').click(); await sleep(10);
  ok('v3.75: Users → /admin/users shows only approvals, users, create admin', w.location.pathname === '/admin/users' && shown(w, 'panel-admin') && visible(w, d.getElementById('admin-pending-list').parentElement) && visible(w, d.getElementById('admin-create-wrap')) && !visible(w, d.getElementById('fb-post-wrap')) && !visible(w, d.getElementById('mcq-subject').closest('[data-sub]')) && d.getElementById('admin-title').textContent === 'Users' && subBtn('users').classList.contains('on'));
  subBtn('questions').click(); await sleep(10);
  ok('v3.75: Questions → /admin/questions (add + delete MCQ)', w.location.pathname === '/admin/questions' && visible(w, d.getElementById('mcq-subject').closest('[data-sub]')) && visible(w, d.getElementById('del-qnumber').closest('[data-sub]')) && !visible(w, d.getElementById('admin-pending-list').parentElement));
  subBtn('library').click(); await sleep(10);
  ok('v3.75: Study library → /admin/library', w.location.pathname === '/admin/library' && visible(w, d.getElementById('pdf-upload-file').closest('[data-sub]')) && !visible(w, d.getElementById('del-qnumber').closest('[data-sub]')));
  subBtn('codes').click(); await sleep(10);
  ok('v3.75: Access codes → /admin/codes', w.location.pathname === '/admin/codes' && visible(w, d.getElementById('admin-access-wrap')) && !visible(w, d.getElementById('pdf-upload-file').closest('[data-sub]')));
  d.getElementById('btn-nav-admin').click(); await sleep(10);
  ok('v3.75: Admin itself is the overview at /admin', w.location.pathname === '/admin' && visible(w, d.getElementById('fb-post-wrap')) && !visible(w, d.getElementById('admin-access-wrap')) && d.getElementById('admin-title').textContent === 'Admin Panel' && d.getElementById('btn-nav-admin').classList.contains('on'));
  w.history.replaceState(null, '', '/admin/questions'); w.dispatchEvent(new w.PopStateEvent('popstate')); await sleep(10);
  ok('v3.75: Back/Forward to /admin/questions opens that sub-page', w.location.pathname === '/admin/questions' && visible(w, d.getElementById('del-qnumber').closest('[data-sub]')) && subBtn('questions').classList.contains('on'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=admin/library'); await sleep(80);
  ok('v3.75: signed out: /admin/library asks to sign in first', w.location.pathname === '/login' && shown(w, 'step-auth'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/?route=admin/users', { demo: true }); await sleep(80);
  ok('v3.75: students asking for /admin/users get the dashboard', w.location.pathname === '/dashboard' && !shown(w, 'panel-admin') && w.document.getElementById('admin-sub').classList.contains('hidden'));
  w.close();
  w = open('https://aushadhi.cprecnepal.org.np/', { demo: true }); await sleep(80);
  asAdmin(w, 'other@cprecnepal.org.np'); w.eval("showAdminSub('codes')"); await sleep(10);
  ok('v3.75: ordinary admins: no Access codes item; /admin/codes falls back to the overview', w.document.getElementById('btn-nav-access').classList.contains('hidden') && w.location.pathname === '/admin' && visible(w, w.document.getElementById('admin-access-note')));
  w.close();
  // route pages: one per route, each hands over to /?route=<name>
  for (const r of ['login', 'dashboard', 'settings', 'history', 'study', 'materials', 'live', 'admin', 'quiz', 'results']) {
    const p = fs.readFileSync(__dirname + '/../' + r + '.html', 'utf8');
    ok('route page ' + r + '.html', p.includes("location.replace('/?route=" + r + "'") && /noindex/.test(p) && html.includes("'/" + r + "'"));
  }
  const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
  ok('service worker serves the app for clean addresses', /login\|dashboard\|settings\|history\|study\|materials\|live\|admin\(\\\/\(users\|questions\|library\|codes\|flyer\)\)\?\|quiz\|results/.test(sw));
  ok('v3.75: route pages for admin sub-pages (+ /admin/ fallback)', ['users', 'questions', 'library', 'codes'].every(r => fs.readFileSync(__dirname + '/../admin/' + r + '.html', 'utf8').includes("location.replace('/?route=admin/" + r + "'")) && fs.readFileSync(__dirname + '/../admin/index.html', 'utf8').includes("location.replace('/?route=admin'"));
  const cu = fs.readFileSync(__dirname + '/../assets/clean-url.js', 'utf8');
  ok('live-quiz, privacy and terms tidy their address', ['live-quiz.html', 'privacy.html', 'terms.html'].every(p => fs.readFileSync(__dirname + '/../' + p, 'utf8').includes('clean-url.js')) && /replaceState/.test(cu));
  ok('sitemap uses clean addresses', !/\.html</.test(fs.readFileSync(__dirname + '/../sitemap.xml', 'utf8')));
  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
