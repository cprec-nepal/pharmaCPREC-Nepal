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
  const lq = fs.readFileSync(__dirname + '/../live-quiz.html', 'utf8'), le = fs.readFileSync(__dirname + '/../assets/live-embed.js', 'utf8');
  ok('v3.74: live-quiz page has an embed mode and sends stand-alone visits to /live', lq.includes('assets/live-embed.js') && /\.embed header img/.test(lq) && /location\.replace\('\/live'/.test(le) && /target = '_top'/.test(le));
  ok('v3.74: the app may frame its own pages', /frame-src 'self'/.test(html));
  // route pages: one per route, each hands over to /?route=<name>
  for (const r of ['login', 'dashboard', 'settings', 'history', 'study', 'materials', 'live', 'admin', 'quiz', 'results']) {
    const p = fs.readFileSync(__dirname + '/../' + r + '.html', 'utf8');
    ok('route page ' + r + '.html', p.includes("location.replace('/?route=" + r + "'") && /noindex/.test(p) && html.includes("'/" + r + "'"));
  }
  const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
  ok('service worker serves the app for clean addresses', /login\|dashboard\|settings\|history\|study\|materials\|live\|admin\|quiz\|results/.test(sw));
  const cu = fs.readFileSync(__dirname + '/../assets/clean-url.js', 'utf8');
  ok('live-quiz, privacy and terms tidy their address', ['live-quiz.html', 'privacy.html', 'terms.html'].every(p => fs.readFileSync(__dirname + '/../' + p, 'utf8').includes('clean-url.js')) && /replaceState/.test(cu));
  ok('sitemap uses clean addresses', !/\.html</.test(fs.readFileSync(__dirname + '/../sitemap.xml', 'utf8')));
  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
