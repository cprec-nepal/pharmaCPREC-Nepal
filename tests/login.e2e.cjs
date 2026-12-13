// v3.50 login smoothness — code login and password login, end to end in jsdom.
const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const calls = [];
let busyOnce = 0;
const dom = new JSDOM(html, {
  url: 'https://aushadhi.cprecnepal.org.np/', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(win) {
    win.fetch = async (u, init) => {
      const url = new URL(String(u));
      const p = init && init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : Object.fromEntries(url.searchParams);
      calls.push({ method: (init && init.method) || 'GET', p, url: String(u) });
      // v3.52: simulate a browser that blocks the reply to a cross-site POST
      // (the request still reaches the server, the page just can't read it).
      if (win.__blockPost && init && init.method === 'POST') { if (new URLSearchParams(String(init.body)).get('type') === 'verifyCode') win.__postReached = (win.__postReached || 0) + 1; throw new TypeError('Failed to fetch'); }
      const t = p.type, em = (p.email || '').toLowerCase(); let body = { success: false, message: 'offline' };
      if (t === 'sendCode') {
        if (em === 'busy@x.com' && busyOnce++ < 1) body = { success: false, busy: true, message: 'The server is busy' };
        else if (em === 'cool@x.com') body = { success: false, cooldown: true, wait: 42, message: 'A code was just sent — check your inbox.' };
        else if (em === 'boss@x.com') body = { success: false, adminPasswordRequired: true, message: 'Admin accounts sign in with password + emailed code.' };
        else body = { success: true, message: 'Verification code sent' };
      }
      if (t === 'verifyCode') {
        if (p.method === 'password') {
          if (em === 'boss@x.com' && p.code === 'bosspass1') body = { success: false, otpRequired: true, message: 'Password accepted — enter the 6-digit code we emailed you.' };
          else if (em === 'totp@x.com' && p.code === 'bosspass1') body = { success: false, otpRequired: true, totp: true, message: 'enter app code' };
          else if (p.code === 'goodpass1') body = { success: true, token: 'TOKpw', role: 'User', email: em, fullName: 'Pw User' };
          else body = { success: false, message: 'Invalid email or password.' };
        } else body = p.code === '123456' ? { success: true, token: 'TOK' + em, role: em.startsWith('boss') ? 'Admin' : 'User', email: em, fullName: 'Code User' } : { success: false, message: 'Invalid Code' };
      }
      if (t === 'getMCQs' || t === 'getFilters' || t === 'getProfile' || t === 'getHistory') body = { success: true, data: [], history: [], profile: {} };
      return { ok: true, json: async () => body };
    };
    win.HTMLElement.prototype.scrollIntoView = function() {};
    win.HTMLCanvasElement.prototype.getContext = () => ({});
  }
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await sleep(100);
  const w = dom.window, doc = w.document, $ = id => doc.getElementById(id); let n = 0, f = 0;
  const ok = (name, c) => { if (c) { n++; console.log('ok', name); } else { f++; console.log('FAIL', name); } };
  const modalOpen = () => !$('modal-back').classList.contains('hidden');
  const enter = (id) => $(id).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event('input', { bubbles: true })); };
  const reset = () => { w.eval("closeOtpModal(); state.token=''; state.mode='login'; if (state.method==='password') $('btn-toggle-method').onclick();"); calls.length = 0; };

  ok('fields have autofill/keyboard hints', $('auth-email').getAttribute('autocomplete') === 'username' && $('auth-password').getAttribute('autocomplete') === 'current-password' && $('input-otp').getAttribute('autocomplete') === 'one-time-code' && $('input-otp').getAttribute('inputmode') === 'numeric');

  // Program choice is required before email authentication starts.
  $('auth-email').value = 'need-level@x.com'; enter('auth-email'); await sleep(20);
  ok('sign-in requires a Diploma or Bachelor section', !calls.some(c => c.p.type === 'sendCode') && /Choose Diploma or Bachelor/.test($('toast-container').textContent));
  doc.querySelector('[data-study-level="bachelor"]').click();

  // invalid email never hits the server
  $('auth-email').value = 'not-an-email'; enter('auth-email'); await sleep(20);
  ok('invalid email rejected locally', !calls.some(c => c.p.type === 'sendCode'));

  // ---- CODE LOGIN ----
  $('auth-email').value = 'Stu@X.com '; enter('auth-email'); await sleep(30);
  ok('Enter in email field sends the code', calls.some(c => c.p.type === 'sendCode'));
  ok('code dialog opens and says where the code went', modalOpen() && /stu@x\.com/i.test($('otp-hint').textContent));
  ok('resend shows a countdown', $('btn-otp-resend').disabled && /Resend in \d+s/.test($('btn-otp-resend').textContent));
  await sleep(40); ok('focus moves to the code box', doc.activeElement === $('input-otp'));
  type('input-otp', '12a'); ok('code box keeps digits only', $('input-otp').value === '12');
  type('input-otp', '000000'); await sleep(30);
  ok('6 digits auto-submit; wrong code clears box, dialog stays', calls.some(c => c.p.type === 'verifyCode' && c.p.code === '000000') && $('input-otp').value === '' && modalOpen());
  type('input-otp', '123'); enter('input-otp'); await sleep(20);
  ok('short code rejected without a server call', !calls.some(c => c.p.type === 'verifyCode' && c.p.code === '123'));
  type('input-otp', '123 456'); await sleep(40);
  ok('pasted "123 456" → signed in', w.eval('state.token') === 'TOKstu@x.com' && !modalOpen() && !$('step-dashboard').classList.contains('hidden'));
  ok('email sign-in sends the selected program', calls.some(c => c.p.type === 'verifyCode' && c.p.studyLevel === 'bachelor'));
  ok('session stored', w.localStorage.getItem('mcq_token') === 'TOKstu@x.com');

  // cooldown → dialog still opens so the earlier code can be entered
  w.eval("showStep('step-auth')"); reset();
  $('auth-email').value = 'cool@x.com'; $('btn-auth-action').click(); await sleep(30);
  ok('cooldown reply still opens the dialog with remaining seconds', modalOpen() && /Resend in 42s/.test($('btn-otp-resend').textContent));
  // Change email / Escape
  $('btn-otp-cancel').click();
  ok('"Change email" closes the dialog', !modalOpen());
  $('btn-auth-action').click(); await sleep(30);
  doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok('Esc closes the dialog', !modalOpen());

  // resend after the countdown
  reset(); $('auth-email').value = 'stu2@x.com'; $('btn-auth-action').click(); await sleep(30);
  w.eval("startResendCooldown(0)");
  ok('resend enabled after countdown', !$('btn-otp-resend').disabled && $('btn-otp-resend').textContent === 'Resend code');
  calls.length = 0; await $('btn-otp-resend').onclick(); await sleep(20);
  ok('resend requests a new code and restarts countdown', calls.filter(c => c.p.type === 'sendCode').length === 1 && $('btn-otp-resend').disabled);

  // busy server → quiet automatic retry
  reset(); $('auth-email').value = 'busy@x.com'; $('btn-auth-action').click(); await sleep(1800);
  ok('busy reply retried automatically, then code sent', calls.filter(c => c.p.type === 'sendCode').length === 2 && modalOpen());

  // admin trying code login → switched to password mode
  reset(); $('auth-email').value = 'boss@x.com'; $('btn-auth-action').click(); await sleep(30);
  ok('admin code login → switched to password mode', w.eval('state.method') === 'password' && !$('auth-password-group').classList.contains('hidden'));

  // ---- PASSWORD LOGIN ----
  reset();
  ok('code mode: password box hidden', $('auth-password-group').classList.contains('hidden'));
  $('btn-toggle-method').click(); await sleep(60);
  ok('"Login with Password" SHOWS the password box (was inverted)', !$('auth-password-group').classList.contains('hidden') && w.eval('state.method') === 'password' && $('btn-toggle-method').innerText === 'Login with OTP');
  $('btn-toggle-method').click();
  ok('"Login with OTP" hides it again', $('auth-password-group').classList.contains('hidden') && w.eval('state.method') === 'otp');
  $('btn-toggle-method').click(); await sleep(60);
  ok('switching to password focuses the password box', doc.activeElement === $('auth-password'));
  $('btn-toggle-pw').click();
  ok('show password', $('auth-password').type === 'text' && $('btn-toggle-pw').textContent === 'Hide');
  $('btn-toggle-pw').click();
  ok('hide password', $('auth-password').type === 'password');
  $('auth-email').value = 'pw@x.com'; $('auth-password').value = 'wrongpass1'; enter('auth-password'); await sleep(30);
  ok('wrong password → hint to use a code', /Login with OTP/.test($('toast-container').textContent));
  const vc = calls.find(c => c.p.type === 'verifyCode');
  ok('password sent by POST, never in the URL', vc && vc.method === 'POST' && !vc.url.includes('wrongpass1'));
  $('auth-password').value = 'goodpass1'; enter('auth-password'); await sleep(40);
  ok('Enter in password field signs in', w.eval('state.token') === 'TOKpw' && !$('step-dashboard').classList.contains('hidden'));
  ok('password field cleared after sign-in', $('auth-password').value === '');

  // admin: password → emailed code
  w.eval("showStep('step-auth')"); reset(); $('btn-toggle-method').onclick();
  $('auth-email').value = 'boss@x.com'; $('auth-password').value = 'bosspass1'; $('btn-auth-action').click(); await sleep(30);
  ok('admin password → code dialog (emailed)', modalOpen() && /emailed a 6-digit code to boss@x\.com/.test($('otp-hint').textContent) && $('btn-otp-resend').style.display !== 'none');
  w.eval("startResendCooldown(0)"); calls.length = 0; await $('btn-otp-resend').onclick(); await sleep(20);
  ok('admin resend re-runs the password step (not sendCode)', calls.some(c => c.p.type === 'verifyCode' && c.p.method === 'password') && !calls.some(c => c.p.type === 'sendCode'));
  type('input-otp', '123456'); await sleep(40);
  ok('admin signed in after code', w.eval('state.token') === 'TOKboss@x.com' && w.eval('state.isAdmin') === true);

  // admin with authenticator
  w.eval("showStep('step-auth')"); reset(); $('btn-toggle-method').onclick();
  $('auth-email').value = 'totp@x.com'; $('auth-password').value = 'bosspass1'; $('btn-auth-action').click(); await sleep(30);
  ok('authenticator admin → app-code dialog, no resend', modalOpen() && /authenticator app/.test($('otp-hint').textContent) && $('btn-otp-resend').style.display === 'none' && $('input-otp').placeholder === 'App code');

  // ---- v3.52: POST reply blocked → same request retried by GET ----
  w.eval("showStep('step-auth')"); reset(); w.__blockPost = true;
  $('auth-email').value = 'stu9@x.com'; $('btn-auth-action').click(); await sleep(30);
  type('input-otp', '123456'); await sleep(60);
  const vPost = calls.find(c => c.p.type === 'verifyCode' && c.method === 'POST'), vGet = calls.find(c => c.p.type === 'verifyCode' && c.method === 'GET');
  ok('blocked POST is retried once by GET with the SAME request id', vPost && vGet && /^[0-9a-f]{24}$/.test(vPost.p.rid) && vGet.p.rid === vPost.p.rid && vGet.p.code === '123456');
  ok('…and the person is signed in (no "Network Error")', w.eval('state.token') === 'TOKstu9@x.com' && !/Network Error/.test($('toast-container').textContent));
  w.eval("showStep('step-auth')"); reset(); w.__postReached = 0;
  $('btn-toggle-method').click();
  $('auth-email').value = 'pw@x.com'; $('auth-password').value = 'goodpass1'; enter('auth-password'); await sleep(60);
  ok('after one blocked POST, later sign-ins go straight to GET', !w.__postReached && w.eval('state.token') === 'TOKpw');
  w.__blockPost = false;
  ok('network failure message is plain-language', /Couldn't reach the server/.test(w.eval("(async()=>0)") && (await w.eval("(async () => { const f = window.fetch; window.fetch = async () => { throw new TypeError('x'); }; const r = await apiOnce({ type: 'getFilters' }); window.fetch = f; return r.message; })()"))));
  console.log(`\n${n} passed, ${f} failed`);
  process.exit(f ? 1 : 0);
})();
