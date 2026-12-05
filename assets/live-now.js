/* v3.82: "Live & upcoming quizzes" card on the dashboard.
 * Shows listed live quizzes (Join now), open waiting rooms and scheduled ones
 * from GET /live/ws/upcoming, refreshed every 30 s while signed in and the tab
 * is visible; the menu's Live Quiz badge turns into "● LIVE" while one runs. Join hands the room code to the Live page (same as a share link).
 * Kept out of index.html (size budget); only runs on our own domain. */
(function () {
  if (!/^(aushadhi\.cprecnepal\.org\.np|localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  var box = document.getElementById('live-now');
  if (!box) return;
  var MAX = 4, busy = false, last = '';

  function signedIn() { try { return !!localStorage.getItem('mcq_token'); } catch (e) { return false; } }
  function tabVisible() { return document.visibilityState !== 'hidden'; }
  // The menu's Live Quiz badge: "● LIVE" while a listed quiz is running (seen on every page and on phones)
  var badge = document.querySelector('#btn-nav-live span'), badgeText = badge ? badge.textContent : '', badgeClass = badge ? badge.className : '';
  function setBadge(live) {
    if (!badge) return;
    if (live) { badge.textContent = '● LIVE'; badge.className = 'ml-auto px-2 py-0.5 rounded-full text-white text-[11px] font-bold'; badge.style.background = '#dc2626'; badge.title = live + ' live quiz' + (live === 1 ? '' : 'zes') + ' running now'; }
    else { badge.textContent = badgeText; badge.className = badgeClass; badge.style.background = ''; badge.removeAttribute('title'); }
  }
  function el(tag, style, text) {
    var e = document.createElement(tag);
    if (style) e.setAttribute('style', style);
    if (text != null) e.textContent = text;
    return e;
  }
  function when(t) {
    try { return new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return new Date(t).toString(); }
  }
  function inText(ms) {
    var m = Math.round(ms / 60000);
    if (m < 1) return 'starting now';
    if (m < 60) return 'in ' + m + ' min';
    var h = Math.round(m / 60);
    return h < 48 ? 'in ' + h + ' h' : 'in ' + Math.round(h / 24) + ' days';
  }
  function join(code) {
    try { localStorage.setItem('live_join', code); } catch (e) {}
    var f = document.getElementById('live-frame');
    if (f) f.removeAttribute('src');                 // the Live page reads the code when it loads
    var b = document.getElementById('btn-nav-live');
    if (b) b.click(); else location.href = '/live?join=' + code;
  }
  function seeAll() {
    var b = document.getElementById('btn-nav-live');
    if (b) b.click(); else location.href = '/live';
  }
  var BADGE = {
    live: ['● Live now', 'background:#fee2e2;color:#b91c1c'],
    open: ['Open — starting soon', 'background:#dcfce7;color:#166534'],
    scheduled: ['Scheduled', 'background:#e0f2fe;color:#075985'],
  };
  function render(list) {
    var key = JSON.stringify(list.map(function (q) { return [q.code, q.state, q.title, Math.round(q.startsInMs / 60000)]; }));
    if (key === last) return;
    last = key;
    box.innerHTML = '';
    box.classList.toggle('hidden', !list.length);
    if (!list.length) return;
    var head = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.6rem');
    head.appendChild(el('h4', 'font-weight:600;font-size:1rem;margin:0', '📡 Live & upcoming quizzes'));
    var all = el('a', 'font-size:.8rem;font-weight:600;color:var(--accent);cursor:pointer', 'See all →');
    all.href = '/live';
    all.addEventListener('click', function (ev) { ev.preventDefault(); seeAll(); });
    head.appendChild(all);
    box.appendChild(head);
    var ul = el('ul', 'display:grid;gap:.5rem;list-style:none;margin:0;padding:0');
    list.slice(0, MAX).forEach(function (q) {
      var li = el('li', 'display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;padding:.7rem .85rem;border-radius:.75rem;border:1px solid ' + (q.state === 'live' ? '#fca5a5' : 'var(--card-border)'));
      li.setAttribute('data-state', q.state);
      var info = el('div', 'flex:1 1 12rem;min-width:0');
      var t = el('div', 'font-weight:600', q.title || 'Live quiz');
      var b = BADGE[q.state] || BADGE.scheduled;
      t.appendChild(el('span', 'display:inline-block;margin-left:.4rem;border-radius:999px;font-size:.68rem;font-weight:700;padding:.05rem .45rem;vertical-align:middle;' + b[1], b[0]));
      info.appendChild(t);
      var w = q.state === 'live' ? 'Started ' + when(q.startAt) + (q.total ? ' · ' + q.total + ' questions' : '')
        : q.state === 'open' ? 'Waiting room open — join now'
        : when(q.startAt) + (q.total ? ' · ' + q.total + ' questions' : '') + ' · ' + inText(q.startAt - Date.now());
      info.appendChild(el('div', 'font-size:.78rem;color:var(--fg-muted)', w));
      li.appendChild(info);
      var btn = el('button', 'padding:.4rem .9rem;font-size:.85rem', q.state === 'live' ? 'Join now' : q.state === 'open' ? 'Join' : 'Open');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.addEventListener('click', function () { join(q.code); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (list.length > MAX) box.appendChild(el('div', 'font-size:.75rem;color:var(--fg-muted);margin-top:.4rem', '+ ' + (list.length - MAX) + ' more on the Live page'));
  }
  function load() {
    if (busy || !signedIn() || !tabVisible()) return Promise.resolve();
    busy = true;
    return fetch('/live/ws/upcoming', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !Array.isArray(j.quizzes)) return;
        var now = Date.now(), ok = j.quizzes.filter(function (q) { return /^[A-Z0-9]{6}$/.test(q.code || ''); });
        setBadge(ok.filter(function (q) { return q.state === 'live'; }).length);
        render(ok.map(function (q) { return Object.assign({ state: 'scheduled' }, q, { startAt: now + (Number(q.startsInMs) || 0) }); }));
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }
  window.__liveNow = { load: load, render: render, join: join };
  setInterval(load, 30000);
  document.addEventListener('visibilitychange', load);
  var p = document.getElementById('panel-overview');
  if (p && window.MutationObserver) new MutationObserver(function () { load(); }).observe(p, { attributes: true, attributeFilter: ['class'] });
  load();
})();
