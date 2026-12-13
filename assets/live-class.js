/* v3.87: Live Class — the CPREC Nepal classroom (livestream.cprecnepal.org.np)
 * embedded on /class.
 * Signed-in students get a short-lived ticket from POST /class/ticket and the
 * classroom joins them with their own name; visitors (CLASS_ACCESS=everyone)
 * get the classroom's own join form. The ticket never appears in a URL: the
 * framed classroom asks for it with postMessage and gets it back the same way.
 * Kept out of index.html (size budget); only runs on our own domain. */
(function () {
  if (!/^(aushadhi\.cprecnepal\.org\.np|localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  var NS = 'aushadhi-live';
  var ROOM_RE = /^[^\u0000-\u001f\u007f]{1,128}$/;   // what the classroom itself accepts
  var $ = function (id) { return document.getElementById(id); };
  var cfg = null, room = '', heard = false, watchdog = null;

  function creds() {
    try { return { email: localStorage.getItem('mcq_email') || '', token: localStorage.getItem('mcq_token') || '' }; }
    catch (e) { return { email: '', token: '' }; }
  }
  function setStatus(text, kind) {
    var p = $('class-status');
    p.textContent = text;
    p.className = 'pill' + (kind ? ' ' + kind : '');
  }
  function showError(msg) {
    ['class-error', 'class-stage-error'].forEach(function (id) {
      var e = $(id);
      if (!e) return;
      e.textContent = msg || '';
      e.hidden = !msg;
    });
  }
  function when(iso) {
    try { return new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return String(iso); }
  }
  function classroomUrl(name, embed) {
    return cfg.livestreamOrigin + '/?' + (embed ? 'embed=aushadhi&' : '') + 'room=' + encodeURIComponent(name);
  }

  // ── Classes ──────────────────────────────────────────────────────────────
  function renderClasses(list, unavailable) {
    var box = $('class-list');
    box.textContent = '';
    var rows = list.slice();
    if (cfg.defaultRoom && !rows.some(function (c) { return c.room === cfg.defaultRoom; })) {
      rows.unshift({ title: 'Live class room', room: cfg.defaultRoom, status: 'upcoming', startAt: '', durationMin: 0 });
    }
    if (!rows.length) {
      var p = document.createElement('p');
      p.className = 'muted';
      p.textContent = unavailable
        ? 'The classroom could not be reached right now. You can still open a room code below.'
        : 'No classes are scheduled right now. If your instructor gave you a room code, enter it below.';
      box.appendChild(p);
      return;
    }
    rows.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'cls' + (c.status === 'live' ? ' live' : '');
      var info = document.createElement('div');
      info.className = 'cls-info';
      var title = document.createElement('div');
      title.className = 'cls-title';
      title.textContent = c.title;
      var badge = document.createElement('span');
      badge.className = 'badge' + (c.status === 'live' ? ' live' : '');
      badge.textContent = c.status === 'live' ? '● Live now' : 'Upcoming';
      title.appendChild(badge);
      var meta = document.createElement('div');
      meta.className = 'muted';
      meta.textContent = (c.startAt ? 'Starts ' + when(c.startAt) + (c.durationMin ? ' · ' + c.durationMin + ' min' : '') + ' · ' : '') + 'room ' + c.room;
      info.appendChild(title);
      info.appendChild(meta);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (c.status === 'live' ? ' primary' : '');
      btn.textContent = c.status === 'live' ? 'Join now' : 'Open';
      btn.addEventListener('click', function () { openRoom(c.room); });
      row.appendChild(info);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }
  function loadClasses() {
    return fetch('/class/classes', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { classes: [], unavailable: true }; })
      .then(function (j) { renderClasses(Array.isArray(j.classes) ? j.classes : [], !!j.unavailable); })
      .catch(function () { renderClasses([], true); });
  }

  // ── Ticket ───────────────────────────────────────────────────────────────
  // Resolves with { ticket, room, name } | { guest: true } | { error }.
  function getTicket(want) {
    if (!cfg.sso) return Promise.resolve({ guest: cfg.access === 'everyone' });
    var c = creds();
    if (!c.email || !c.token) {
      return Promise.resolve(cfg.access === 'everyone'
        ? { guest: true }
        : { error: 'Sign in to Aushadhi to join the live class.', code: 'SIGN_IN' });
    }
    return fetch('/class/ticket', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },   // text/plain: no CORS preflight, same as /live/ws/manage
      body: JSON.stringify({ email: c.email, token: c.token, room: want }),
    })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.j.ticket) return { ticket: res.j.ticket, room: res.j.room, name: res.j.name };
        if (res.status === 401) {
          return cfg.access === 'everyone'
            ? { guest: true, signedOut: true }
            : { error: res.j.sessionExpired ? 'Your session has expired — sign in again to join.' : (res.j.error || 'Sign in to Aushadhi to join the live class.'), code: 'SIGN_IN' };
        }
        return { error: res.j.error || 'Could not get a class ticket.', code: res.j.code };
      })
      .catch(function () { return { error: 'Could not reach Aushadhi — please try again.' }; });
  }
  function replyTo(want, id, reply) {
    var out = { ns: NS, id: id, room: want };
    if (reply.ticket) { out.type = 'ticket'; out.ticket = reply.ticket; }
    else if (reply.guest) {
      out.type = 'guest';
      setStatus(reply.signedOut ? 'Not signed in — enter your name to join' : 'Enter your name to join', 'warn');
    } else {
      // Nothing to join with: back to the class list with the reason.
      leave();
      setStatus('Cannot join', 'err');
      showError(reply.error);
      return;
    }
    try { $('class-frame').contentWindow.postMessage(out, cfg.livestreamOrigin); } catch (e) {}
  }

  // ── Classroom frame ──────────────────────────────────────────────────────
  function openRoom(name) {
    if (!cfg) return;
    if (!ROOM_RE.test(name)) { showError('Enter a room code of up to 128 characters.'); return; }
    var c = creds();
    if ((!c.email || !c.token) && cfg.access !== 'everyone') { showError('Sign in to Aushadhi to join the live class.'); return; }
    showError('');
    room = name;
    $('class-setup').hidden = true;
    $('class-stage').hidden = false;
    document.body.classList.add('in-class');
    $('class-room-name').textContent = name;
    $('class-identity').textContent = '';
    $('class-open-tab').href = classroomUrl(name, false);
    setStatus('Opening ' + name + '…', 'warn');
    $('class-frame').src = classroomUrl(name, true);
    // The classroom answers within a moment; if it never does, say so.
    heard = false;
    clearTimeout(watchdog);
    watchdog = setTimeout(function () {
      if (heard || !room) return;
      setStatus('The classroom did not answer', 'err');
      showError('The classroom did not load. Check the Live Class address, or use "Open in new tab".');
    }, 20000);
    try { history.replaceState(null, '', '/class?room=' + encodeURIComponent(name)); } catch (e) {}
  }
  function leave() {
    clearTimeout(watchdog);
    try { $('class-frame').src = 'about:blank'; } catch (e) {}
    room = '';
    showError('');
    document.body.classList.remove('in-class');
    $('class-stage').hidden = true;
    $('class-setup').hidden = false;
    $('class-identity').textContent = '';
    setStatus('Choose a class', '');
    try { history.replaceState(null, '', '/class'); } catch (e) {}
    loadClasses();
  }
  function onMessage(ev) {
    if (!cfg || ev.origin !== cfg.livestreamOrigin) return;
    var frame = $('class-frame');
    if (!frame || ev.source !== frame.contentWindow) return;
    var m = ev.data;
    if (!m || m.ns !== NS) return;
    heard = true;
    clearTimeout(watchdog);
    if (m.type === 'ready') {
      // The classroom asks for a ticket for the room it is about to join
      // (the room in the link, or one the student typed).
      var want = String(m.room || room || '').trim();
      if (ROOM_RE.test(want) && want !== room) {
        room = want;
        $('class-room-name').textContent = want;
        $('class-open-tab').href = classroomUrl(want, false);
        try { history.replaceState(null, '', '/class?room=' + encodeURIComponent(want)); } catch (e) {}
      }
      getTicket(want || room).then(function (reply) { replyTo(want || room, m.id, reply); });
      return;
    }
    if (m.type !== 'status') return;
    if (m.state === 'joined') {
      setStatus('Live', 'live');
      $('class-identity').textContent = m.identity ? 'as ' + m.identity : '';
    } else if (m.state === 'waiting') setStatus('Waiting for the instructor to start…', 'warn');
    else if (m.state === 'error') { setStatus('Could not join', 'err'); showError(m.message || 'Could not join the class.'); }
    else if (m.state === 'left') setStatus('Left the class', '');
    else if (m.state === 'ended') leave();
  }

  // ── Init ─────────────────────────────────────────────────────────────────
  $('class-room-form').addEventListener('submit', function (e) {
    e.preventDefault();
    openRoom($('class-room').value.trim());
  });
  $('class-leave').addEventListener('click', leave);
  window.addEventListener('message', onMessage);

  fetch('/class/config', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('config'); return r.json(); })
    .then(function (j) {
      cfg = j;
      $('class-student-link').href = cfg.livestreamOrigin + '/';
      var c = creds(), signedIn = !!(c.email && c.token);
      if (!signedIn && cfg.access !== 'everyone') $('class-intro').textContent = 'Sign in to Aushadhi to join the live class.';
      else if (!cfg.sso) $('class-intro').textContent = 'Live Class sign-in is not set up yet — you can still join by typing your name in the classroom.';
      else if (!signedIn) $('class-intro').textContent = 'You are not signed in — join by typing your name, or sign in to join with your own name automatically.';
      return loadClasses().then(function () {
        var deep = new URLSearchParams(location.search).get('room');
        if (deep && ROOM_RE.test(deep.trim())) openRoom(deep.trim());
      });
    })
    .catch(function () {
      $('class-list').textContent = '';
      setStatus('Unavailable', 'err');
      showError('Could not load the live class settings. Please reload the page.');
    });
})();
