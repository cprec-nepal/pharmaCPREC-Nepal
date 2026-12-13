/* v3.83: "Continue with Google" on the sign-in card.
 * Google Identity Services gives us a signed ID token for the Google account;
 * the backend (type=googleSignIn) checks it with Google and then signs the
 * student in, asks an admin for the second-factor code, or (v3.85) goes
 * straight on to a normal "Request access" for a new email — pending until an
 * admin approves it (consent: "By continuing you agree…" on the card).
 * Off until GOOGLE_CLIENT_ID is filled in (same value as GOOGLE_CLIENT_ID_ in
 * Code.gs). Kept out of index.html (size budget); only runs on our own domain
 * — the Client ID's "Authorized JavaScript origins" must list it. */
(function () {
  var GOOGLE_CLIENT_ID = '941488690765-qdp6f6uf1gc5tbpr15lciao1vgsp6kt2.apps.googleusercontent.com';
  var cid = (window.__GOOGLE_CLIENT_ID__ || GOOGLE_CLIENT_ID || '').trim();
  if (!cid || !/^(aushadhi\.cprecnepal\.org\.np|localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  var action = document.getElementById('btn-auth-action');
  if (!action || typeof api !== 'function' || typeof finishLogin !== 'function') return;

  // "or" divider + button holder, right under "Continue with Email"
  var wrap = document.createElement('div');
  wrap.id = 'google-signin-wrap';
  wrap.setAttribute('style', 'display:none');
  var or = document.createElement('div');
  or.setAttribute('style', 'display:flex;align-items:center;gap:10px;margin:2px 0 12px;font-size:12px;color:var(--fg-muted)');
  or.innerHTML = '<span style="flex:1;height:1px;background:var(--card-border)"></span><span>or</span><span style="flex:1;height:1px;background:var(--card-border)"></span>';
  var holder = document.createElement('div');
  holder.id = 'google-signin';
  holder.setAttribute('style', 'display:flex;justify-content:center;min-height:44px');
  var hint = document.createElement('p');
  hint.id = 'google-signin-hint';
  hint.setAttribute('style', 'margin:8px 0 0;font-size:11px;color:var(--fg-muted)');
  hint.textContent = 'New here? Continue with Google to request access — an admin approves it, then you sign in with the same button.';
  wrap.appendChild(or);
  wrap.appendChild(holder);
  wrap.appendChild(hint);
  action.parentNode.insertBefore(wrap, action.nextSibling);

  var busy = false;
  function v(id) { var e = document.getElementById(id); return e ? e : {}; }
  function say(msg, kind) { try { toast(msg, kind); } catch (e) {} }

  function onCredential(resp) {
    if (busy || !resp || !resp.credential) return;
    if (!state.studyLevel) { say('Choose Diploma or Bachelor first.', 'error'); return; }
    // v3.90: the chosen pharmacy program is recorded on access requests and checked at sign-in.
    var p = { type: 'googleSignIn', credential: resp.credential, ip: 'web', register: '1', termsVersion: APP_VERSION, studyLevel: state.studyLevel };
    var ref = (v('auth-referral').value || '').trim();
    if (ref) p.referralCode = ref;
    if (state.mode === 'register' && v('auth-accept-terms').checked) p.acceptTerms = 'yes';
    busy = true;
    holder.style.opacity = '0.5';
    Promise.resolve(api(p)).then(function (res) {
      res = res || {};
      if (res.email) { state.email = res.email; v('auth-email').value = res.email; }
      if (res.requested) {
        v('auth-pending-msg').classList && v('auth-pending-msg').classList.remove('hidden');
        if (state.mode === 'register') document.getElementById('btn-toggle-mode').onclick();
        say(res.message, 'success');
      } else if (res.success && res.token) {
        finishLogin(res, res.email);
      } else if (res.otpRequired) {
        // admin: Google replaced the password; the second-factor code is still needed
        openOtpModal(res.totp ? 'totp' : 'admin');
        var rs = document.getElementById('btn-otp-resend');
        if (rs) rs.style.display = 'none'; // a new code = press "Continue with Google" again
        say(res.message, 'success');
      } else if (res.notRegistered) {
        if (state.mode !== 'register') document.getElementById('btn-toggle-mode').onclick();
        say(res.message, 'info');
      } else if (res.pending) {
        v('auth-pending-msg').classList && v('auth-pending-msg').classList.remove('hidden');
        if (state.mode === 'register') document.getElementById('btn-toggle-mode').onclick();
        say(res.message, 'info');
      } else {
        say(res.message || 'Google sign-in failed — please try again.', 'error');
      }
    }).catch(function () {
      say('Google sign-in failed — please try again.', 'error');
    }).then(function () { busy = false; holder.style.opacity = ''; });
  }

  function start() {
    var g = window.google && google.accounts && google.accounts.id;
    if (!g) return;
    g.initialize({ client_id: cid, callback: onCredential, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, context: 'signin', itp_support: true });
    var w = Math.min(400, Math.max(200, Math.round(action.getBoundingClientRect().width || 320)));
    g.renderButton(holder, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center', width: w });
    wrap.style.display = '';
  }

  var s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = start;
  s.onerror = function () { wrap.style.display = 'none'; };
  document.head.appendChild(s);
  window.__googleLogin = { onCredential: onCredential, start: start };
})();
