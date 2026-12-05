/* tiktok-connect.html — TikTok Login Kit (web) for the daily-post workflow (v3.72).
 * Sends the super admin to TikTok's consent screen and shows the one-time code
 * that comes back. The code is turned into a login by GitHub Actions
 * (.github/workflows/tiktok-connect.yml); nothing is stored on this site. */
(function () {
  'use strict';
  var REDIRECT = 'https://aushadhi.cprecnepal.org.np/tiktok-connect.html';
  var $ = function (id) { return document.getElementById(id); };
  var show = function (id) { ['start', 'done', 'fail'].forEach(function (s) { $(s).classList.toggle('hid', s !== id); }); };
  var q = new URLSearchParams(location.search);
  // keep the code out of the address bar, history and any later Referer
  if (location.search) history.replaceState(null, '', location.pathname);

  var saved = sessionStorage.getItem('alh_tt_state');
  if (q.get('error')) {
    $('fail-msg').textContent = 'TikTok said: ' + (q.get('error_description') || q.get('error')) + '. Check that the redirect URI in the TikTok app is exactly ' + REDIRECT + ' and that Login Kit + Content Posting API are added.';
    show('fail');
  } else if (q.get('code')) {
    if (!saved || q.get('state') !== saved) {
      $('fail-msg').textContent = 'This answer did not start on this page (security check failed). Start again.';
      show('fail');
    } else {
      sessionStorage.removeItem('alh_tt_state');
      $('code').value = q.get('code');
      if (q.get('scopes')) $('scopes').textContent = 'Permissions granted: ' + q.get('scopes');
      show('done');
    }
  } else {
    show('start');
    var last = localStorage.getItem('alh_tt_ck');
    if (last) $('ck').value = last;
  }

  $('go').addEventListener('click', function () {
    var ck = $('ck').value.trim();
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(ck)) { $('start-err').textContent = 'Paste the Client key (letters and numbers, from the app’s Credentials).'; $('start-err').classList.remove('hid'); return; }
    localStorage.setItem('alh_tt_ck', ck);
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    var state = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    sessionStorage.setItem('alh_tt_state', state);
    var scopes = ['user.info.basic', 'video.upload'].concat($('pub').checked ? ['video.publish'] : []);
    location.href = 'https://www.tiktok.com/v2/auth/authorize/?' + new URLSearchParams({
      client_key: ck, scope: scopes.join(','), response_type: 'code', redirect_uri: REDIRECT, state: state }).toString();
  });
  $('copy').addEventListener('click', function () {
    var t = $('code'); t.select();
    (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(function () { $('copy').textContent = 'Copied ✓'; }, function () { document.execCommand('copy'); $('copy').textContent = 'Copied ✓'; });
  });
  $('again').addEventListener('click', function () { show('start'); var l = localStorage.getItem('alh_tt_ck'); if (l) $('ck').value = l; });
})();
