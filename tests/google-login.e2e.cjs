// v3.83: "Continue with Google" (assets/google-login.js) on the real sign-in card.
const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const gl = fs.readFileSync(__dirname + '/../assets/google-login.js', 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, f = 0;
const ok = (name, c, extra) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

function page(opts = {}) {
  const calls = [];
  const dom = new JSDOM(html, {
    url: opts.url || 'https://aushadhi.cprecnepal.org.np/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      win.fetch = async (u, init) => {
        const url = new URL(String(u));
        const p = init && init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : Object.fromEntries(url.searchParams);
        calls.push({ method: (init && init.method) || 'GET', p, url: String(u) });
        let body = { success: false, message: 'offline' };
        if (p.type === 'googleSignIn') body = win.__reply || { success: false, message: 'no' };
        return { ok: true, json: async () => body };
      };
      win.HTMLElement.prototype.scrollIntoView = function () {};
      win.HTMLCanvasElement.prototype.getContext = () => ({});
      if (opts.cid !== false) win.__GOOGLE_CLIENT_ID__ = '1234-abc.apps.googleusercontent.com';
      win.__gis = { init: null, rendered: 0 };
      win.google = { accounts: { id: {
        initialize: (o) => { win.__gis.init = o; },
        renderButton: (el, o) => { win.__gis.rendered++; win.__gis.btn = o; el.innerHTML = '<div role="button">Continue with Google</div>'; },
      } } };
    }
  });
  const w = dom.window, d = w.document;
  d.querySelector('[data-study-level="bachelor"]').click();
  return { dom, w, d, calls };
}

(async () => {
  // 1) on our domain with a client ID
  let { w, d, calls } = page();
  await sleep(80);
  w.eval(gl);
  const s = [...d.querySelectorAll('script[src]')].find(x => x.src === 'https://accounts.google.com/gsi/client');
  ok('loads Google Identity Services once', !!s && s.async);
  ok('button area is placed under "Continue with Email", hidden until Google loads', d.getElementById('btn-auth-action').nextElementSibling.id === 'google-signin-wrap' && d.getElementById('google-signin-wrap').style.display === 'none');
  s.onload();
  ok('Google button rendered (popup, no auto sign-in, our client ID)', w.__gis.rendered === 1 && w.__gis.init.client_id === '1234-abc.apps.googleusercontent.com' && w.__gis.init.ux_mode === 'popup' && w.__gis.init.auto_select === false && w.__gis.btn.text === 'continue_with' && d.getElementById('google-signin-wrap').style.display === '');
  const csp = d.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
  ok('CSP allows Google sign-in (script, style, frame, connect) and nothing broader', ['script-src', 'style-src', 'connect-src', 'frame-src'].every(k => new RegExp(k + " [^;]*https://accounts\\.google\\.com").test(csp)) && !/default-src [^;]*google/.test(csp));
  ok('index loads the script (deferred, from the site root)', /<script src="\/assets\/google-login\.js\?v=[\d.]+" defer><\/script>/.test(html));

  // 2) student signs in
  w.__reply = { success: true, token: 'tok-g', role: 'User', email: 'gita@gmail.com', fullName: 'Gita Sharma', avatar: '' };
  w.__gis.init.callback({ credential: 'aaa.bbb.ccc' });
  await sleep(60);
  let c = calls.find(x => x.p.type === 'googleSignIn');
  ok('credential sent by POST (never in the address)', c && c.method === 'POST' && c.p.credential === 'aaa.bbb.ccc' && c.p.studyLevel === 'bachelor' && !c.url.includes('aaa.bbb.ccc'), c);
  ok('student lands on the dashboard, session saved', w.localStorage.getItem('mcq_token') === 'tok-g' && w.localStorage.getItem('mcq_email') === 'gita@gmail.com' && !d.getElementById('step-dashboard').classList.contains('hidden'));

  // 3) v3.85: a new Google email goes straight on to a pending request (no second press)
  ({ w, d, calls } = page()); await sleep(80); w.eval(gl); w.__googleLogin.start();
  ok('hint under the button explains new users get a request', /request access/i.test(d.getElementById('google-signin-hint').textContent));
  w.__reply = { success: true, requested: true, email: 'newbie@gmail.com', message: 'Request sent to Admin for newbie@gmail.com.' };
  w.__gis.init.callback({ credential: 'a.b.c' }); await sleep(60);
  c = calls.filter(x => x.p.type === 'googleSignIn').at(-1);
  ok('one press: request sent with register + version (no Terms box needed on the sign-in screen)', c && c.p.register === '1' && c.p.termsVersion === w.eval('APP_VERSION') && c.p.studyLevel === 'bachelor' && !c.p.acceptTerms, c && c.p);
  ok('request filed: pending banner shown, email filled in, stays on sign-in, no session', !d.getElementById('auth-pending-msg').classList.contains('hidden') && d.getElementById('auth-email').value === 'newbie@gmail.com' && w.eval('state.mode') === 'login' && !w.localStorage.getItem('mcq_token') && /Request sent/.test(d.getElementById('toast-container').textContent));
  // from the Register form: ticked box + referral are sent, then back to sign-in
  ({ w, d, calls } = page()); await sleep(80); w.eval(gl); w.__googleLogin.start();
  w.eval("$('btn-toggle-mode').onclick()");
  d.getElementById('auth-accept-terms').checked = true;
  d.getElementById('auth-referral').value = ' GITA1234 ';
  w.__reply = { success: true, requested: true, email: 'boxed@gmail.com', message: 'Request sent to Admin for boxed@gmail.com.' };
  w.__gis.init.callback({ credential: 'a.b.e' }); await sleep(60);
  c = calls.filter(x => x.p.type === 'googleSignIn').at(-1);
  ok('Register form: ticked box and referral are sent', c.p.acceptTerms === 'yes' && c.p.referralCode === 'GITA1234', c.p);
  ok('Register form: back to sign-in with the pending banner', w.eval('state.mode') === 'login' && !d.getElementById('auth-pending-msg').classList.contains('hidden'));
  // older backend (3.84) still answering notRegistered → Register form opens
  ({ w, d, calls } = page()); await sleep(80); w.eval(gl); w.__googleLogin.start();
  w.__reply = { success: false, notRegistered: true, email: 'old@gmail.com', message: 'There is no account yet.' };
  w.__gis.init.callback({ credential: 'a.b.h' }); await sleep(60);
  ok('older backend reply (notRegistered) still handled: Register form with the email', w.eval('state.mode') === 'register' && d.getElementById('auth-email').value === 'old@gmail.com');
  w.eval("$('btn-toggle-mode').onclick()");

  // 4) admin → second-factor code box
  w.__reply = { success: false, otpRequired: true, email: 'admin@cprecnepal.org.np', message: 'Google account confirmed — enter the 6-digit code we emailed you.' };
  w.__gis.init.callback({ credential: 'a.b.f' }); await sleep(60);
  ok('admin: code box opens for the Google email (resend hidden), no session yet', !d.getElementById('modal-back').classList.contains('hidden') && w.eval('state.email') === 'admin@cprecnepal.org.np' && d.getElementById('btn-otp-resend').style.display === 'none' && !w.localStorage.getItem('mcq_token'));
  w.eval('closeOtpModal()');

  // 5) pending / errors are shown as text
  w.__reply = { success: false, pending: true, message: '<img src=x onerror="window.__pwned=1"> waiting for approval' };
  w.__gis.init.callback({ credential: 'a.b.g' }); await sleep(60);
  ok('pending: banner + message as text (no HTML injection)', !d.getElementById('auth-pending-msg').classList.contains('hidden') && !w.__pwned && !d.querySelector('#toast-container img'));
  ok('pending is shown as information, not an error', d.getElementById('toast-container').lastElementChild.getAttribute('role') === 'status' && !/error/.test(d.getElementById('toast-container').lastElementChild.className));

  // 6) off without a client ID, and off on other hosts (Apps Script copy)
  ({ w, d } = page({ cid: false })); await sleep(80); w.eval(gl);
  ok('built-in client ID used when no override is given', !!d.getElementById('google-signin-wrap') && (w.__googleLogin.start(), w.__gis.init.client_id === (gl.match(/var GOOGLE_CLIENT_ID = '([^']*)'/) || [])[1]));
  ({ w, d } = page({ cid: false })); await sleep(80); w.eval(gl.replace(/var GOOGLE_CLIENT_ID = '[^']*'/, "var GOOGLE_CLIENT_ID = ''"));
  ok('no client ID → no Google button, Google not loaded', !d.getElementById('google-signin-wrap') && ![...d.querySelectorAll('script[src]')].some(x => /accounts\.google\.com/.test(x.src)));
  ({ w, d } = page({ url: 'https://n-abc-script.googleusercontent.com/userCodeAppPanel' })); await sleep(80); w.eval(gl);
  ok('other hosts → no Google button', !d.getElementById('google-signin-wrap'));

  // 7) client IDs in the website and the backend must match
  const fe = (gl.match(/var GOOGLE_CLIENT_ID = '([^']*)'/) || [])[1];
  const be = (fs.readFileSync(__dirname + '/../Code.gs', 'utf8').match(/const GOOGLE_CLIENT_ID_ = "([^"]*)"/) || [])[1];
  ok('client ID is the same in google-login.js and Code.gs', fe !== undefined && fe === be && (fe === '' || /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(fe)), { fe, be });

  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
