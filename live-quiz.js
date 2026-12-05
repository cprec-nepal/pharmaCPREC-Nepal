/**
 * live-quiz.js — client for the Aushadhi live quiz (v3.54; v3.78: progress, timer ring, anonymous leaderboard).
 *
 * Moved out of live-quiz.html so the page can run under a strict CSP
 * (script-src 'self', no inline handlers). Signs in with the Aushadhi session
 * the main app keeps in localStorage (mcq_email / mcq_token), so the room
 * knows who is playing and only admins can host. Reconnects by itself after a
 * dropped connection and after a page reload (the room code is kept in
 * sessionStorage); the server keeps every player's score.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const show = (id) => $(id).classList.remove('hidden');
  const hide = (id) => $(id).classList.add('hidden');

  // ── Where the live server is: same address (Worker), localhost for `wrangler dev`,
  //    or the address in <meta name="live-server"> when the page is on GitHub Pages.
  const metaServer = document.querySelector('meta[name="live-server"]');
  const LIVE_SERVER = ((metaServer && metaServer.content) || '').trim().replace(/\/+$/, '');
  const LOCAL = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const SAME_HOST = (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host;
  // v3.77: on the main site try our own domain first (a Worker route serves
  // /live/ws there), then the workers.dev address — many college / office
  // networks and web filters block *.workers.dev.
  const WS_BASES = LOCAL && location.port !== '8787' ? ['ws://127.0.0.1:8787']
    : [...new Set([/(^|\.)cprecnepal\.org\.np$/.test(location.hostname) ? SAME_HOST : '',
        LIVE_SERVER ? LIVE_SERVER.replace(/^http/i, 'ws') : SAME_HOST].filter(Boolean))];
  let baseIdx = 0;                         // which address works (kept once a room answered)

  const ROOM_KEY = 'live_room';            // sessionStorage: {code, want} for reload-rejoin
  let ws = null;
  let role = null;                         // role the server gave us
  let wantRole = 'participant';
  let roomCode = '';
  let everJoined = false;
  let closedOnPurpose = false;
  let retries = 0;
  let countdownTimer = null;
  let currentQ = null;
  let myPick = null;
  let currentSchedule = null;              // v3.79: {code, title, startAt, startsInMs, total, durationMs, revealMs, listed}
  let pendingSchedule = null;              // host: sent once the room has signed us in
  let schedTimer = null, nextTimer = null;
  const JOIN_KEY = 'live_join';            // localStorage: room code from a share link (survives sign-in)
  let guestInfo = null;                    // v3.80: {name, email, key} when joining without an account
  let pendingSettings = null, lastResults = null, lastPhase = '', lastAuto = false;   // v3.81
  const GUEST_KEY = 'live_guest';          // localStorage: the guest's name, email and device key

  function session() {
    try {
      return {
        email: localStorage.getItem('mcq_email') || '',
        token: localStorage.getItem('mcq_token') || '',
        role: localStorage.getItem('mcq_role') || '',
        profile: JSON.parse(localStorage.getItem('mcq_profile') || 'null') || {},
      };
    } catch (e) { return { email: '', token: '', role: '', profile: {} }; }
  }

  // ── Banner (replaces alert()) ──
  function banner(text, kind) {
    const el = $('banner');
    if (!text) { el.classList.add('hidden'); return; }
    const cls = {
      error: 'bg-red-50 text-red-700 border border-red-200',
      warn: 'bg-amber-50 text-amber-800 border border-amber-200',
      ok: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    }[kind || 'warn'];
    el.className = 'text-sm rounded-lg p-3 mb-4 ' + cls;
    el.textContent = text;
  }
  function setBadge(text, cls) {
    const b = $('conn-badge');
    b.textContent = text;
    b.className = 'text-xs px-3 py-1 rounded-full ' + cls;
  }

  // ── Views ──
  function onlyView(id) {
    ['signin-view', 'guest-view', 'role-select', 'host-view', 'join-view'].forEach(v => (v === id ? show(v) : hide(v)));
  }
  function showSignin() { onlyView('signin-view'); }
  // v3.80: join with a link and no account — full name + email
  function guestStored() { try { return JSON.parse(localStorage.getItem(GUEST_KEY) || 'null') || {}; } catch (e) { return {}; } }
  function showGuest(code) {
    roomCode = code;
    onlyView('guest-view');
    const g = guestStored();
    $('guest-code').textContent = code;
    if (g.name && !$('guest-name').value) $('guest-name').value = g.name;
    if (g.email && !$('guest-email').value) $('guest-email').value = g.email;
    $('guest-signin').href = '/?route=live&signin&join=' + code;
    (g.name ? $('btn-guest-join') : $('guest-name')).focus();
  }
  function guestJoin() {
    const name = $('guest-name').value.replace(/\s+/g, ' ').trim(), email = $('guest-email').value.trim().toLowerCase();
    if (name.length < 2 || !/[A-Za-z\u00C0-\uFFFF]/.test(name)) { banner('Enter your full name.', 'warn'); $('guest-name').focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { banner('Enter a valid email address.', 'warn'); $('guest-email').focus(); return; }
    const g = guestStored();
    let key = g.key;
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(key || '')) {
      const a = new Uint8Array(24); crypto.getRandomValues(a);
      key = Array.from(a, n => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[n % 64]).join('');
    }
    guestInfo = { name, email, key };
    try { localStorage.setItem(GUEST_KEY, JSON.stringify(guestInfo)); } catch (e) {}
    banner('');
    wantRole = 'participant';
    connect();
  }
  function showRoles() {
    const s0 = session();
    if (guestInfo && (!s0.email || !s0.token)) { guestInfo = null; return showGuest(roomCode); }   // v3.80: guests have no role chooser
    onlyView('role-select');
    loadUpcoming();
    const s = session();
    if (s.role && s.role !== 'Admin') {
      $('btn-show-host').disabled = true;
      $('btn-show-host').classList.add('opacity-50');
      $('btn-show-host').title = 'Only admins can host a live quiz';
    }
  }
  function showHost() { wantRole = 'host'; onlyView('host-view'); show('host-lobby'); hide('host-room'); }
  function showJoin() { wantRole = 'participant'; onlyView('join-view'); show('join-form'); hide('join-game'); $('join-code').focus(); }

  // ── Room codes (same alphabet as the Worker's /live/create) ──
  function newRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return Array.from(a, n => chars[n % chars.length]).join('');
  }

  // ── Host ──
  function hostCreate() {
    const questions = window.__parsedQuestions;
    if (!Array.isArray(questions) || !questions.length) {
      banner('Upload an Excel file (or paste JSON, or load the sample) with at least one question first.', 'warn');
      return;
    }
    pendingSchedule = null;
    if (runMode() === 'schedule') {
      const at = $('sched-at').value ? new Date($('sched-at').value).getTime() : NaN;
      if (!(at > Date.now() + 60000)) { banner('Pick a date and time at least 1 minute from now.', 'warn'); $('sched-at').focus(); return; }
      if (at > Date.now() + 60 * 86400000) { banner('Pick a date within the next 60 days.', 'warn'); return; }
      pendingSchedule = {
        type: 'schedule', questions, startAt: at, title: $('sched-title').value.trim(),
        durationMs: Number($('host-duration').value), revealMs: Number($('host-reveal').value), listed: $('sched-listed').checked,
        allowGuests: $('host-guests').checked,
      };
    }
    pendingSettings = { type: 'settings', allowGuests: $('host-guests').checked, listed: $('sched-listed').checked, title: $('sched-title').value.trim() };
    banner('');
    roomCode = newRoomCode();
    wantRole = 'host';
    connect();
  }
  function runMode() { const r = document.querySelector('input[name="run-mode"]:checked'); return r ? r.value : 'now'; }
  function syncMode() {
    const sch = runMode() === 'schedule';
    $('sched-fields').classList.toggle('hidden', !sch);
    $('auto-wrap').classList.toggle('hidden', sch);       // scheduled quizzes always run themselves
    $('btn-create').textContent = sch ? 'Schedule quiz' : 'Create room';
    if (sch && !$('sched-at').value) {                     // default: the next full hour
      const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
      $('sched-at').value = localInput(d);
    }
  }
  function localInput(d) { const z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); }
  function hostStart() {
    if (currentSchedule) { send({ type: 'start' }); return; }        // v3.79: the room holds the questions
    const questions = window.__parsedQuestions;
    if (!Array.isArray(questions) || !questions.length) {
      banner('This browser no longer has the questions (the page was reloaded). Create a new room to start a quiz.', 'warn');
      return;
    }
    send({ type: 'start', questions, durationMs: Number($('host-duration').value), auto: $('host-auto').checked, revealMs: Number($('host-reveal').value) });
  }

  // ── Participant ──
  function joinRoom() {
    const code = $('join-code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { banner('Enter the 6-character room code your host shared.', 'warn'); return; }
    banner('');
    roomCode = code;
    wantRole = 'participant';
    connect();
  }

  // ── WebSocket plumbing ──
  function connect() {
    const s = session();                   // the Aushadhi session signs the socket in
    if (!guestInfo && (!s.email || !s.token)) { showSignin(); return; }
    if (ws) { closedOnPurpose = true; try { ws.close(); } catch (e) {} }
    closedOnPurpose = false;
    setBadge('connecting…', 'bg-amber-100 text-amber-800');
    try {
      ws = new WebSocket(WS_BASES[baseIdx] + '/live/ws?room=' + encodeURIComponent(roomCode) + '&role=' + wantRole);
    } catch (e) {
      banner('Could not open the live connection: ' + e.message, 'error');
      return;
    }
    const sock = ws;
    let answered = false;                  // the room sent 'hello' on this socket
    sock.addEventListener('message', () => { answered = true; });
    const g = guestInfo;
    sock.onopen = () => sock.send(JSON.stringify(g ? { type: 'auth', guest: true, name: g.name, email: g.email, key: g.key } : { type: 'auth', email: s.email, token: s.token }));
    sock.onmessage = (ev) => { if (sock !== ws) return; let m; try { m = JSON.parse(ev.data); } catch (e) { return; } handle(m); };
    sock.onclose = (ev) => {
      if (sock !== ws) return;
      setBadge('disconnected', 'bg-slate-200 text-slate-600');
      stopCountdown();
      if (closedOnPurpose || ev.code === 4000 || ev.code === 4001 || ev.code === 4003) return;
      if (!everJoined) {
        // v3.77: this address did not answer → try the next one
        if (!answered && baseIdx < WS_BASES.length - 1) { baseIdx++; connect(); return; }
        if (!answered) baseIdx = 0;
        forgetRoom();
        banner('Could not connect to the live quiz (code ' + ev.code + '). Check your internet and try again. On college or office Wi-Fi, try mobile data: some networks block the live connection.', 'error');
        return;
      }
      if (retries < 6) {
        retries++;
        setBadge('reconnecting…', 'bg-amber-100 text-amber-800');
        setTimeout(connect, Math.min(1000 * Math.pow(2, retries - 1), 15000));
      } else {
        banner('Connection lost. Reload the page to rejoin — your score is kept.', 'error');
      }
    };
  }
  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function rememberRoom() { try { sessionStorage.setItem(ROOM_KEY, JSON.stringify({ code: roomCode, want: wantRole, guest: !!guestInfo })); } catch (e) {} }
  function forgetRoom() { try { sessionStorage.removeItem(ROOM_KEY); } catch (e) {} }

  let amAdmin = false;                     // v3.78: hosts/admins see names on the board
  let history = [];                        // per question: 'ok' | 'bad' | 'miss' (this device)
  let shownScore = 0;
  const reduceMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

  function handle(m) {
    switch (m.type) {
      case 'hello': break;
      case 'auth-failed':
        closedOnPurpose = true;
        forgetRoom();
        if (guestInfo) {                     // v3.80
          everJoined = false;
          if (m.guestsClosed) {
            guestInfo = null; showSignin();
            banner('This quiz is for Aushadhi License Hub members — sign in to join.', 'warn');
            const a = document.querySelector('#signin-view a'); if (a) a.href = '/?route=live&signin&join=' + roomCode;
          } else { showGuest(roomCode); banner(m.message || 'Could not join.', 'error'); }
          break;
        }
        if (m.sessionExpired) { showSignin(); banner(m.message || 'Your session has expired — please sign in again.', 'warn'); }
        else { banner(m.message || 'Sign-in failed.', 'error'); if (!everJoined) showRoles(); }
        break;
      case 'joined':
        lastPhase = m.phase; lastAuto = !!m.auto;
        everJoined = true; retries = 0; role = m.role;
        amAdmin = role === 'host' || !!m.admin;
        setBadge('connected', 'bg-emerald-100 text-emerald-700');
        $('whoami').textContent = (m.guest ? 'Guest: ' : 'Signed in as ') + m.name;
        rememberRoom();
        if (m.notice) banner(m.notice, 'warn'); else banner('');
        if (role === 'host') {
          onlyView('host-view'); hide('host-lobby'); show('host-room');
          $('host-code').textContent = roomCode;
          $('host-count').textContent = m.participantCount;
          const qs = window.__parsedQuestions;
          setQCount(m.total || (Array.isArray(qs) ? qs.length : 0));
          if (m.phase === 'lobby') { show('btn-start'); $('host-status').textContent = 'Share the code or link. Press Start when everyone has joined.'; }
          else { hide('btn-start'); show('host-controls'); }
          renderShare($('host-share'), roomCode, m.schedule);
          setSchedule(m.phase === 'lobby' ? m.schedule : null);
          $('room-guests').checked = !!m.allowGuests;
          $('room-listed').checked = !!m.listed;
          hide('btn-csv');
          if (pendingSettings) { send(pendingSettings); pendingSettings = null; }
          if (pendingSchedule && m.phase === 'lobby') { send(pendingSchedule); pendingSchedule = null; }
        } else {
          onlyView('join-view'); hide('join-form'); show('join-game');
          setScore(m.yourScore || 0, false);
          if (m.yourStats) $('hud-correct').textContent = m.yourStats.correct;
          if (typeof m.yourStreak === 'number') $('hud-streak').textContent = m.yourStreak;
          $('lobby-count').textContent = m.participantCount || 1;
          if (m.phase === 'lobby') showLobby('Waiting for the host to start…');
          setSchedule(m.phase === 'lobby' ? m.schedule : null);
        }
        break;
      case 'scheduled':
        setSchedule(m.schedule);
        if (role === 'host') {
          renderShare($('host-share'), roomCode, m.schedule);
          $('host-status').textContent = 'Scheduled ✔ Share the link — people can join the waiting room any time before the start.';
          rememberHosted(m.schedule);
        }
        break;
      case 'unscheduled':
        if (role === 'host') { forgetHosted(roomCode); $('host-status').textContent = 'Schedule cancelled. Press Start quiz to run it now, or close the page.'; }
        else banner('The host cancelled the scheduled start.', 'warn');
        setSchedule(null);
        if (role === 'host') renderShare($('host-share'), roomCode, null);
        break;
      case 'roster':
        renderRoster(m.participants);
        break;
      case 'settings':
        if (role === 'host') { $('room-guests').checked = !!m.allowGuests; $('room-listed').checked = !!m.listed; }
        break;
      case 'participant-joined':
      case 'participant-left':
        if (role === 'host') $('host-count').textContent = m.count;
        else if (typeof m.count === 'number') $('lobby-count').textContent = m.count;
        break;
      case 'host-left':
        if (role === 'participant') banner('The host disconnected — waiting for them to come back…', 'warn');
        break;
      case 'host-back':
        if (role === 'participant') banner('');
        break;
      case 'question':
        lastPhase = 'playing';
        currentQ = m; myPick = null;
        if (currentSchedule) { if (role === 'host') forgetHosted(roomCode); setSchedule(null); }
        stopNext();
        if (m.index === 0) history = [];
        if (role === 'host') {
          hide('btn-start'); hide('host-controls'); hide('host-podium');
          $('host-status').textContent = 'Waiting for answers…';
          $('host-board').innerHTML = '';
          renderHostQuestion(m);
        } else {
          if (typeof m.yourScore === 'number') setScore(m.yourScore, false);
          if (typeof m.yourStreak === 'number') $('hud-streak').textContent = m.yourStreak;
          renderQuestion(m);
        }
        startCountdown(m.remainingMs != null ? m.remainingMs : m.durationMs, m.durationMs);
        break;
      case 'answered':
        if (role === 'host') setAnswered(m.count, m.of);
        break;
      case 'answer-ack':
        if (role === 'participant') {
          lockOptions();
          feedback('wait', 'Answer locked in ✔', 'Wait for the timer — the answer is revealed when time is up.');
        }
        break;
      case 'time-up':
        if (m.nextInMs != null) lastAuto = true;
        stopCountdown();
        setRing(0, 0);
        history[m.index] = role === 'host' ? 'done' : m.yourAnswer == null ? 'miss' : m.yourCorrect ? 'ok' : 'bad';
        if (role === 'host') {
          const total = m.total || (currentQ && currentQ.total) || 0;
          const last = m.index + 1 >= total;
          $('btn-next').textContent = last ? 'Show final results →' : 'Next question →';
          revealOptions('host-options', m);
          renderDots('host-dots', m.index, total, true);
          $('host-status').textContent = 'Correct answer: ' + letter(m.answer) + (m.explanation ? ' — ' + m.explanation : '');
          renderBoard($('host-board'), m.leaderboard.slice(0, 10), 'Leaderboard after question ' + (m.index + 1));
          show('host-controls');
          if (m.nextInMs != null) startNext($('host-status'), m.nextInMs, last);
        } else {
          revealAnswer(m);
          if (m.nextInMs != null) startNext($('q-feedback'), m.nextInMs, m.index + 1 >= (m.total || 0));
        }
        break;
      case 'results':
        lastPhase = 'results';
        stopCountdown(); stopNext();
        forgetRoom();
        if (role === 'host') {
          hide('host-controls'); hide('btn-start'); hide('host-live');
          $('host-status').textContent = 'Quiz complete — ' + m.players + ' player' + (m.players === 1 ? '' : 's') + '.';
          renderPodium($('host-podium'), m.podium || []); show('host-podium');
          renderBoard($('host-board'), m.leaderboard, 'Final leaderboard');
          lastResults = m; show('btn-csv');
          confetti(60);
        } else {
          renderResults(m);
        }
        break;
      case 'room-closed':
        closedOnPurpose = true;
        forgetRoom();
        banner(m.message || 'This live quiz room has closed.', 'warn');
        break;
      case 'error':
        banner(m.message, 'warn');
        break;
      case 'pong': break;
    }
  }

  // ── Rendering ──
  const letter = (i) => 'ABCDEF'.charAt(i) || String(i + 1);
  const COLORS = ['#1558a6', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d'];
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function renderRoster(participants) {
    const ul = $('host-roster');
    ul.innerHTML = '';
    participants.forEach(p => {
      const li = el('li', '', p.name);
      if (p.guest) { li.appendChild(el('span', 'lq-guest', 'guest')); if (p.email) li.title = p.email; }
      ul.appendChild(li);
    });
    $('host-count').textContent = participants.length;
  }
  // Rows: {rank, name, you, score, correct, incorrect}. Students get only their own name
  // from the room; for everybody else the board shows numbers only.
  function renderBoard(box, board, title) {
    box.innerHTML = '';
    if (!board || !board.length) return;
    const names = amAdmin;
    if (title) box.appendChild(el('div', 'text-xs font-semibold text-slate-500 mb-1', title));
    const t = el('table', 'lq-table');
    const hr = el('tr');
    ['#'].concat(names ? ['Player'] : [], ['✓ Correct', '✗ Incorrect', 'Points']).forEach((h, i) => {
      const th = el('th', i === 1 && names ? 'nm' : '', h); hr.appendChild(th);
    });
    const thead = el('thead'); thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    board.forEach((p, i) => {
      const rank = p.rank || i + 1;
      const tr = el('tr', p.you ? 'me' : '');
      const td0 = el('td', '', rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] + ' ' + rank : String(rank));
      if (p.you) td0.appendChild(el('span', 'lq-you', 'You'));
      td0.style.animationDelay = Math.min(i, 12) * 40 + 'ms';
      tr.appendChild(td0);
      if (names) {
        const td = el('td', 'nm', p.name || '—');
        if (p.guest) { td.appendChild(el('span', 'lq-guest', 'guest')); if (p.email) td.appendChild(el('span', 'lq-mail', p.email)); }
        tr.appendChild(td);
      }
      tr.appendChild(el('td', 'ok', p.correct == null ? '–' : String(p.correct)));
      tr.appendChild(el('td', 'bad', p.incorrect == null ? '–' : String(p.incorrect)));
      tr.appendChild(el('td', '', fmt(p.score)));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    box.appendChild(t);
  }
  function renderPodium(box, podium) {
    box.innerHTML = '';
    podium.slice(0, 3).forEach((p, i) => {
      const d = el('div', 'p' + (i + 1) + (p.you ? ' you' : ''));
      d.appendChild(el('div', 'm', ['🥇', '🥈', '🥉'][i]));
      d.appendChild(el('div', 'nm', p.you ? 'You' : (amAdmin && p.name) ? p.name : 'Player #' + (i + 1)));
      d.appendChild(el('div', 'sc', fmt(p.score) + ' pts' + (p.correct != null ? ' · ' + p.correct + ' ✓' : '')));
      box.appendChild(d);
    });
  }
  function showLobby(text) {
    hide('join-question'); hide('join-results'); show('join-lobby');
    $('join-lobby-text').textContent = text;
  }
  function feedback(kind, head, extra, pts, streak) {
    const box = $('q-feedback');
    box.className = 'lq-fb ' + kind;
    box.innerHTML = '';
    const h = el('div', 'h', head);
    if (pts) h.appendChild(el('span', 'lq-pts', '+' + fmt(pts)));
    if (streak >= 2) h.appendChild(el('span', 'lq-streak', '🔥 ' + streak + ' in a row'));
    box.appendChild(h);
    if (extra) box.appendChild(el('div', 'x', extra));
  }
  function setScore(v, animate) {
    const e = $('join-score');
    if (!animate || reduceMotion() || v === shownScore) { e.textContent = fmt(v); shownScore = v; return; }
    const from = shownScore, t0 = performance.now();
    shownScore = v;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 700);
      e.textContent = fmt(Math.round(from + (v - from) * k));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    bump(e);
  }
  function bump(e) { e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); }
  function renderProgress(prefix, m) {
    const total = m.total || 1;
    $(prefix === 'q' ? 'q-index' : 'host-qnum').textContent = m.index + 1;
    $(prefix === 'q' ? 'q-total' : 'host-qtotal').textContent = total;
    const left = total - m.index - 1;
    $(prefix === 'q' ? 'q-left' : 'host-qleft').textContent = left > 0 ? ' · ' + left + ' to go' : ' · last question';
    $(prefix === 'q' ? 'q-bar' : 'host-bar').style.width = Math.round(((m.index + 1) / total) * 100) + '%';
    renderDots(prefix === 'q' ? 'q-dots' : 'host-dots', m.index, total, false);
  }
  function renderDots(id, index, total, closed) {
    const box = $(id);
    box.innerHTML = '';
    if (total > 40) return;                 // the bar alone is clearer for long quizzes
    for (let i = 0; i < total; i++) {
      const cls = i === index && !closed ? 'cur' : i <= index ? (history[i] || 'done') : '';
      const d = el('i', cls); d.title = 'Question ' + (i + 1);
      box.appendChild(d);
    }
  }
  function optionButton(text, i, delay) {
    const b = el('button', 'lq-opt');
    b.type = 'button';
    b.style.setProperty('--c', COLORS[i % COLORS.length]);
    b.style.animationDelay = delay + 'ms';
    b.appendChild(el('span', 'k', letter(i)));
    b.appendChild(el('span', 't', text));
    return b;
  }
  function renderHostQuestion(m) {
    show('host-live');
    setQCount(m.total);
    renderProgress('host', m);
    $('host-qtext').textContent = m.question;
    const box = $('host-options');
    box.innerHTML = '';
    m.options.forEach((o, i) => { const b = optionButton(o, i, i * 60); b.disabled = true; box.appendChild(b); });
    setAnswered(0, m.players || Number($('host-count').textContent) || 0);
  }
  function setQCount(n) { $('host-qcount').textContent = n; $('host-qword').textContent = n === 1 ? 'question' : 'questions'; }
  function setAnswered(count, of) {
    $('host-ans-text').textContent = count + ' of ' + of + ' answered';
    $('host-ans-bar').style.width = (of ? Math.round((count / of) * 100) : 0) + '%';
  }
  function renderQuestion(m) {
    show('join-question'); show('join-hud'); hide('join-lobby'); hide('join-results'); hide('q-feedback');
    renderProgress('q', m);
    $('q-text').textContent = m.question;
    const opts = $('q-options');
    opts.innerHTML = '';
    m.options.forEach((opt, i) => {
      const b = optionButton(opt, i, i * 60);
      b.addEventListener('click', () => pick(i));
      opts.appendChild(b);
    });
    if (m.answered) { lockOptions(); feedback('wait', 'You already answered this question', 'Wait for the timer.'); }
  }
  function pick(i) {
    if (myPick !== null || !currentQ) return;
    const btns = document.querySelectorAll('#q-options button');
    if (!btns[i] || btns[i].disabled) return;
    myPick = i;
    btns[i].classList.add('picked');
    btns.forEach((b, j) => { if (j !== i) b.classList.add('dim'); });
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) {}
    send({ type: 'answer', index: currentQ.index, option: i });
  }
  function lockOptions() { document.querySelectorAll('#q-options button').forEach(b => { b.disabled = true; }); }
  // Correct ✓, your wrong pick shakes, and every option shows how many chose it.
  function revealOptions(id, m) {
    const btns = document.querySelectorAll('#' + id + ' button');
    const total = m.answeredCount || 0;
    btns.forEach((b, i) => {
      b.disabled = true;
      b.classList.remove('picked', 'dim');
      if (i === m.answer) b.classList.add('right');
      else if (i === m.yourAnswer) b.classList.add('wrong');
      else b.classList.add('dim');
      if (Array.isArray(m.dist)) {
        const n = m.dist[i] || 0;
        const bar = el('span', 'd'); b.insertBefore(bar, b.firstChild);
        b.appendChild(el('span', 'n', n + (total ? ' · ' + Math.round((n / total) * 100) + '%' : '')));
        requestAnimationFrame(() => { bar.style.width = (total ? (n / total) * 100 : 0) + '%'; });
      }
    });
  }
  function revealAnswer(m) {
    revealOptions('q-options', m);
    renderDots('q-dots', m.index, m.total || (currentQ && currentQ.total) || 0, true);
    if (typeof m.yourScore === 'number') setScore(m.yourScore, true);
    if (m.yourStats) { const c = $('hud-correct'); if (c.textContent !== String(m.yourStats.correct)) { c.textContent = m.yourStats.correct; bump(c); } }
    if (typeof m.yourStreak === 'number') $('hud-streak').textContent = m.yourStreak;
    const rank = m.yourRank ? 'You are #' + m.yourRank + (m.players ? ' of ' + m.players : '') + ' with ' + fmt(m.yourScore) + ' points.' : '';
    const why = m.explanation ? ' ' + m.explanation : '';
    if (m.yourAnswer == null) feedback('bad', '⏰ Time is up — no answer', 'The answer was ' + letter(m.answer) + '. ' + rank + why);
    else if (m.yourCorrect) { feedback('ok', '🎉 Correct!', rank + why, m.yourPoints, m.yourStreak); if ((m.yourStreak || 0) >= 3) confetti(25); }
    else feedback('bad', '✗ Not this time', 'The answer was ' + letter(m.answer) + '. ' + rank + why);
  }
  function renderResults(m) {
    hide('join-question'); hide('join-lobby'); hide('join-hud'); show('join-results');
    const st = m.yourStats || { correct: 0, incorrect: 0 };
    const total = m.total || (currentQ && currentQ.total) || st.correct + st.incorrect;
    const pct = total ? st.correct / total : 0;
    $('results-correct').textContent = st.correct;
    $('results-total').textContent = total;
    $('results-ok').textContent = st.correct;
    $('results-bad').textContent = st.incorrect;
    $('results-score').textContent = fmt(m.yourScore || 0);
    $('results-rank').textContent = m.yourRank ? '#' + m.yourRank + ' / ' + m.players : '–';
    $('results-title').textContent = m.yourRank === 1 ? 'You won! 🎉' : m.yourRank && m.yourRank <= 3 ? 'On the podium!' : pct >= 0.7 ? 'Great job!' : pct >= 0.4 ? 'Good effort!' : 'Keep practising!';
    const arc = $('results-ring-arc');
    arc.style.strokeDashoffset = RING_LEN;
    requestAnimationFrame(() => requestAnimationFrame(() => { arc.style.strokeDashoffset = RING_LEN * (1 - pct); }));
    arc.style.stroke = pct >= 0.7 ? '#10b981' : pct >= 0.4 ? '#f59e0b' : '#ef4444';
    renderPodium($('results-podium'), m.podium || []);
    renderBoard($('results-board'), m.leaderboard);
    if (m.yourRank && m.yourRank <= 3 || pct >= 0.7) confetti(70);
  }
  function confetti(n) {
    if (reduceMotion()) return;
    const box = el('div', 'lq-confetti');
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < n; i++) {
      const c = el('i');
      c.style.left = Math.random() * 100 + '%';
      c.style.background = COLORS[i % COLORS.length];
      c.style.animationDelay = Math.random() * 0.6 + 's';
      c.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
      box.appendChild(c);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4000);
  }

  // ── v3.79: schedule, share link, upcoming list ──
  const SITE = /(^|\.)cprecnepal\.org\.np$/.test(location.hostname) || LOCAL ? location.origin : 'https://aushadhi.cprecnepal.org.np';
  const shareUrl = (code) => SITE + '/live?join=' + code;
  const whenText = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  function clockText(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000)), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
    const z = (n) => String(n).padStart(2, '0');
    return (d ? d + 'd ' : '') + z(h) + ':' + z(m) + ':' + z(sec);
  }
  function inText(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return 'starting now';
    if (m < 60) return 'in ' + m + ' min';
    const h = Math.round(m / 60);
    return h < 48 ? 'in ' + h + ' h' : 'in ' + Math.round(h / 24) + ' days';
  }
  function setSchedule(sc) {
    currentSchedule = sc || null;
    if (schedTimer) { clearTimeout(schedTimer); schedTimer = null; }
    const host = role === 'host';
    $('host-sched').classList.toggle('hidden', !(sc && host));
    $('join-sched').classList.toggle('hidden', !(sc && !host));
    $('btn-start').textContent = sc && host ? 'Start quiz now' : 'Start quiz';
    if (!sc) { if (!host && role) $('join-lobby-text').textContent = 'Waiting for the host to start…'; return; }
    const p = host ? 'hs' : 'js';
    $(p + '-title').textContent = sc.title || 'Live quiz';
    $(p + '-when').textContent = whenText(sc.startAt) + ' · ' + sc.total + ' question' + (sc.total === 1 ? '' : 's') + ' · ' + Math.round(sc.durationMs / 1000) + ' s each';
    if (!host) { $('join-lobby-text').textContent = 'You are in! The quiz starts automatically.'; renderShare($('join-share'), sc.code || roomCode, sc); }
    const end = performance.now() + sc.startsInMs;
    const tick = () => {
      const left = end - performance.now();
      $(p + '-clock').textContent = left > 0 ? clockText(left) : 'starting…';
      if (left > 0) schedTimer = setTimeout(tick, 250);
    };
    tick();
  }
  function startNext(box, ms, last) {
    stopNext();
    const tag = el('div', 'lq-next');
    box.appendChild(tag);
    const end = performance.now() + ms;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - performance.now()) / 1000));
      tag.textContent = (last ? 'Final results in ' : 'Next question in ') + s + ' s';
      if (s > 0) nextTimer = setTimeout(tick, 250);
    };
    tick();
  }
  function stopNext() { if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; } }
  function calendarLinks(sc) {
    const start = new Date(sc.startAt), end = new Date(sc.startAt + Math.max(10 * 60000, (sc.total || 10) * ((sc.durationMs || 30000) + (sc.revealMs || 8000))));
    const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const url = shareUrl(sc.code || roomCode), title = (sc.title || 'Live quiz') + ' — Aushadhi License Hub';
    const g = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) + '&dates=' + f(start) + '/' + f(end) + '&details=' + encodeURIComponent('Join the live quiz: ' + url) + '&location=' + encodeURIComponent(url);
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CPREC Nepal//Aushadhi Live Quiz//EN', 'BEGIN:VEVENT', 'UID:' + (sc.code || roomCode) + '-' + sc.startAt + '@aushadhi.cprecnepal.org.np',
      'DTSTAMP:' + f(new Date()), 'DTSTART:' + f(start), 'DTEND:' + f(end), 'SUMMARY:' + title.replace(/[,;\\]/g, ' '), 'DESCRIPTION:Join the live quiz: ' + url, 'URL:' + url,
      'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'DESCRIPTION:Live quiz in 10 minutes', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return { google: g, ics };
  }
  function linkBtn(text, href, cls) { const a = el('a', 'lq-btn' + (cls ? ' ' + cls : ''), text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }
  function actBtn(text, fn, cls) { const b = el('button', 'lq-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  async function copyText(text, btn) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      try { const t = el('textarea'); t.value = text; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch (e2) {}
    }
    if (btn) { const old = btn.textContent; btn.textContent = ok ? '✔ Copied' : 'Copy failed'; setTimeout(() => { btn.textContent = old; }, 1600); }
  }
  // Share row: link + copy + native share + WhatsApp / Viber / Facebook + calendar (scheduled)
  function renderShare(box, code, sc) {
    box.innerHTML = '';
    if (!code) return;
    const url = shareUrl(code);
    const msg = (sc ? (sc.title || 'Live quiz') + ' — ' + whenText(sc.startAt) + '. ' : 'Live quiz now! ') + 'Join on Aushadhi License Hub: ' + url;
    const inp = el('input'); inp.readOnly = true; inp.value = url; inp.setAttribute('aria-label', 'Share link'); inp.addEventListener('focus', () => inp.select());
    box.appendChild(inp);
    const copy = actBtn('🔗 Copy link', () => copyText(url, copy), 'lq-btn-main');
    box.appendChild(copy);
    if (navigator.share) box.appendChild(actBtn('📤 Share', () => { navigator.share({ title: 'Aushadhi Live Quiz', text: msg, url }).catch(() => {}); }));
    box.appendChild(linkBtn('WhatsApp', 'https://wa.me/?text=' + encodeURIComponent(msg)));
    box.appendChild(linkBtn('Viber', 'viber://forward?text=' + encodeURIComponent(msg)));
    box.appendChild(linkBtn('Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)));
    if (sc) {
      const c = calendarLinks(sc);
      box.appendChild(linkBtn('📅 Google Calendar', c.google));
      box.appendChild(actBtn('📅 .ics', () => {
        const a = el('a'); a.href = URL.createObjectURL(new Blob([c.ics], { type: 'text/calendar' }));
        a.download = 'live-quiz-' + (sc.code || code) + '.ics'; document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      }));
    }
  }
  // Quizzes this admin scheduled from this browser (incl. link-only ones) — to reopen them.
  const HOSTED_KEY = 'live_hosted';
  function hostedList() { try { return (JSON.parse(localStorage.getItem(HOSTED_KEY) || '[]') || []).filter(q => q.startAt > Date.now() - 60000); } catch (e) { return []; } }
  function rememberHosted(sc) {
    const list = hostedList().filter(q => q.code !== (sc.code || roomCode));
    list.push({ code: sc.code || roomCode, title: sc.title, startAt: sc.startAt, total: sc.total, durationMs: sc.durationMs, revealMs: sc.revealMs });
    try { localStorage.setItem(HOSTED_KEY, JSON.stringify(list.slice(-20))); } catch (e) {}
  }
  function forgetHosted(code) { try { localStorage.setItem(HOSTED_KEY, JSON.stringify(hostedList().filter(q => q.code !== code))); } catch (e) {} }
  const HTTP_BASES = WS_BASES.map(b => b.replace(/^ws/i, 'http'));
  async function fetchUpcoming() {
    for (const b of HTTP_BASES) {
      try {
        const r = await fetch(b + '/live/ws/upcoming', { cache: 'no-store' });
        if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.quizzes)) return j.quizzes; }
      } catch (e) {}
    }
    return null;
  }
  // v3.81: admins get every open room (scheduled, live, finished; link-only too) from any device
  async function fetchManaged() {
    const s = session();
    for (const b of HTTP_BASES) {
      try {
        const r = await fetch(b + '/live/ws/manage', { method: 'POST', cache: 'no-store', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ email: s.email, token: s.token }) });
        if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.quizzes)) return j.quizzes; }
        if (r.status === 401 || r.status === 403) return null;
      } catch (e) {}
    }
    return null;
  }
  let upTimer = null, upSeq = 0;
  async function loadUpcoming() {
    const seq = ++upSeq;                     // only the newest call draws the list
    const s = session(), admin = s.role === 'Admin' && !!s.token;
    const managed = admin ? await fetchManaged() : null;
    const listed = managed || (await fetchUpcoming()) || [];
    if (seq !== upSeq) return;
    const now = Date.now();
    const all = listed.map(q => Object.assign({ state: 'scheduled', listed: true }, q, { startAt: now + q.startsInMs }))
      .map(q => Object.assign(q, { unlisted: q.state !== 'done' && q.listed === false }));
    if (admin) hostedList().forEach(h => { if (!all.some(q => q.code === h.code)) all.push(Object.assign({ unlisted: true, state: 'scheduled' }, h)); });
    const order = { live: 0, open: 1, scheduled: 2, done: 3 };
    all.sort((a, b) => (order[a.state] - order[b.state]) || (a.state === 'done' ? b.startAt - a.startAt : a.startAt - b.startAt));
    const ul = $('upcoming');
    ul.innerHTML = '';
    $('upcoming-wrap').classList.toggle('hidden', !all.length);
    $('upcoming-title').textContent = admin ? '📡 Live quizzes — running, upcoming and finished' : '📡 Live & upcoming quizzes';
    all.forEach((q, i) => {
      const li = el('li'); li.style.animationDelay = Math.min(i, 8) * 50 + 'ms';
      li.dataset.state = q.state;
      const info = el('div', 'info');
      const t = el('div', 't', q.title || 'Live quiz');
      if (q.state === 'live') t.appendChild(el('span', 'lq-state live', '● Live now'));
      else if (q.state === 'open') t.appendChild(el('span', 'lq-state open', 'Open — starting soon'));
      else if (q.state === 'done') t.appendChild(el('span', 'lq-state done', '✓ Finished'));
      if (q.unlisted) t.appendChild(el('span', 'lq-state lock', '🔒 link only'));
      if (admin && q.allowGuests) t.appendChild(el('span', 'lq-state guests', 'guests'));
      info.appendChild(t);
      const w = el('div', 'w', q.state === 'open' ? 'Waiting room open — join now' : (q.state === 'scheduled' ? whenText(q.startAt) : 'Started ' + whenText(q.startAt)) + ' · ' + (q.total || '?') + ' questions');
      if (q.state === 'scheduled') { w.appendChild(document.createTextNode(' · ')); w.appendChild(el('span', q.startAt - Date.now() < 3600000 ? 'soon' : '', inText(q.startAt - Date.now()))); }
      if (q.state === 'done' && q.until) w.appendChild(document.createTextNode(' · results kept until ' + new Date(q.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
      info.appendChild(w);
      li.appendChild(info);
      const acts = el('div', 'acts');
      if (q.state !== 'done') acts.appendChild(actBtn(q.state === 'live' ? 'Join now' : 'Join', () => { showJoin(); $('join-code').value = q.code; joinRoom(); }, admin ? '' : 'lq-btn-main'));
      if (q.state !== 'done') { const cp = actBtn('🔗 Link', () => copyText(shareUrl(q.code), cp)); acts.appendChild(cp); }
      if (q.state === 'scheduled') acts.appendChild(linkBtn('📅 Calendar', calendarLinks(q).google));
      if (admin) acts.appendChild(actBtn(q.state === 'done' ? '📊 Results' : q.state === 'live' ? '⚙ Manage (live)' : '⚙ Manage', () => manageRoom(q.code), 'lq-btn-main'));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    clearTimeout(upTimer);                   // keep it fresh while the list is on screen
    upTimer = setTimeout(() => { if (!$('role-select').classList.contains('hidden')) loadUpcoming(); }, 30000);
  }
  function manageRoom(code) {
    showHost(); hide('host-lobby'); roomCode = code; wantRole = 'host';
    banner('Opening room ' + code + '…', 'ok');
    connect();
  }

  // v3.80: final results for the host as a spreadsheet (opens in Excel)
  function resultsCsv(m) {
    const cell = (v) => { let t = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const rows = [['Rank', 'Name', 'Type', 'Email', 'Correct', 'Incorrect', 'Points']];
    (m.leaderboard || []).forEach(p => rows.push([p.rank, p.name, p.guest ? 'Guest' : 'Account', p.email || '', p.correct, p.incorrect, p.score]));
    return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function downloadCsv() {
    if (!lastResults) return;
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([resultsCsv(lastResults)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'live-quiz-' + (roomCode || 'results') + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Countdown runs on this device's clock from the server's "time left" (no clock-skew issues).
  const RING_LEN = 119.4;                  // 2πr, r = 19
  function setRing(left, frac) {
    ['q', 'host'].forEach(p => {
      const ring = $(p + '-ring'); if (!ring) return;
      $(p + '-timer').textContent = left;
      $(p + '-ring-arc').style.strokeDashoffset = String(RING_LEN * (1 - Math.max(0, Math.min(1, frac))));
      ring.classList.toggle('warn', left <= 10 && left > 5);
      ring.classList.toggle('hot', left <= 5 && left > 0);
    });
  }
  function startCountdown(remainingMs, durationMs) {
    stopCountdown();
    const dur = durationMs || remainingMs || 1;
    const end = performance.now() + remainingMs;
    const tick = () => {
      const ms = Math.max(0, end - performance.now());
      const left = Math.ceil(ms / 1000);
      setRing(left, ms / dur);
      if (left <= 0) { stopCountdown(); return; }
      countdownTimer = setTimeout(tick, 200);
    };
    tick();
  }
  function stopCountdown() { if (countdownTimer) { clearTimeout(countdownTimer); countdownTimer = null; } }
  // Keyboard: A–F or 1–6 answers the open question.
  document.addEventListener('keydown', (e) => {
    if (role !== 'participant' || myPick !== null || !currentQ || $('join-question').classList.contains('hidden')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const k = e.key.toUpperCase();
    const i = 'ABCDEF'.indexOf(k) >= 0 && k.length === 1 ? 'ABCDEF'.indexOf(k) : '123456'.indexOf(k);
    if (i >= 0 && k.length === 1) pick(i);
  });

  // ── Excel / CSV upload — parsed in the browser; only the questions go to the room ──
  async function parseFile(file) {
    $('file-name').textContent = file.name + ' (' + Math.round(file.size / 1024) + ' KB)';
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xls')) throw new Error('old .xls files are not supported — open it in Excel and "Save as" .xlsx');
      const rows = lower.endsWith('.csv')
        ? XlsxRows.fromCsv(await file.text())
        : await XlsxRows.fromXlsx(await file.arrayBuffer(), window.JSZip);
      const { questions, errors } = QuizParser.parseQuestionsFromRows(rows);
      renderParseResult(questions, errors, file.name);
      if (questions.length) window.__parsedQuestions = questions;
    } catch (e) {
      renderParseResult([], ['Could not read the file: ' + e.message], file.name);
    }
  }
  function renderParseResult(questions, errors, filename) {
    const el = $('parse-result');
    el.innerHTML = '';
    const head = document.createElement('div'); head.className = 'font-medium';
    if (questions.length) {
      el.className = 'text-sm rounded-lg p-3 mb-3 bg-emerald-50 text-emerald-800 border border-emerald-200';
      head.textContent = 'Parsed ' + questions.length + ' question' + (questions.length === 1 ? '' : 's') + ' from ' + filename + '.';
      el.appendChild(head);
      if (errors.length) {
        const w = document.createElement('div'); w.className = 'text-amber-700 mt-1';
        w.textContent = errors.length + ' row(s) skipped: ' + errors.slice(0, 3).join('; ') + (errors.length > 3 ? ' …' : '');
        el.appendChild(w);
      }
    } else {
      el.className = 'text-sm rounded-lg p-3 mb-3 bg-red-50 text-red-700 border border-red-200';
      head.textContent = 'No questions parsed.';
      el.appendChild(head);
      const ul = document.createElement('ul'); ul.className = 'list-disc list-inside mt-1 text-xs';
      errors.forEach(e => { const li = document.createElement('li'); li.textContent = e; ul.appendChild(li); });
      el.appendChild(ul);
      const t = document.createElement('div'); t.className = 'text-xs mt-2'; t.textContent = 'Download the template to see the expected format.';
      el.appendChild(t);
    }
  }
  function useJsonInput() {
    const raw = $('host-questions').value.trim();
    let questions;
    try { questions = raw ? JSON.parse(raw) : []; }
    catch (e) { banner('Questions JSON is invalid: ' + e.message, 'error'); return; }
    if (!Array.isArray(questions) || !questions.length) { banner('Provide at least one question in the JSON array.', 'warn'); return; }
    questions = questions.map(q => ({
      question: String(q.question || ''),
      options: (q.options || []).map(String),
      answer: Number(q.answer) | 0,
      explanation: q.explanation ? String(q.explanation) : null,
    }));
    window.__parsedQuestions = questions;
    renderParseResult(questions, [], 'pasted JSON');
  }

  const SAMPLE_QUESTIONS = [
    { question: 'Which drug class is first-line for essential hypertension in most adults?',
      options: ['Thiazide diuretics', 'Nitrates', 'Statins', 'SSRIs'], answer: 0,
      explanation: 'Thiazide diuretics are recommended as initial therapy for most patients with uncomplicated hypertension.' },
    { question: 'The antidote for paracetamol (acetaminophen) overdose is:',
      options: ['Naloxone', 'Acetylcysteine', 'Flumazenil', 'Atropine'], answer: 1,
      explanation: 'IV acetylcysteine replenishes glutathione and prevents hepatotoxicity when given within 8-10 hours.' },
    { question: 'Which antibiotic is contraindicated in children under 8 years due to tooth discoloration?',
      options: ['Penicillin V', 'Amoxicillin', 'Tetracycline', 'Cephalexin'], answer: 2,
      explanation: 'Tetracyclines bind to developing teeth and bone, causing permanent discoloration; avoided in young children and pregnancy.' },
    { question: 'Metformin is primarily used to treat:',
      options: ['Type 1 diabetes', 'Type 2 diabetes', 'Hyperthyroidism', 'Osteoporosis'], answer: 1,
      explanation: 'Metformin reduces hepatic glucose output and improves insulin sensitivity; it is first-line for type 2 diabetes.' },
    { question: 'Which route of administration gives the fastest onset of action for a drug?',
      options: ['Oral', 'Subcutaneous', 'Intravenous', 'Topical'], answer: 2,
      explanation: 'Intravenous administration bypasses absorption, delivering the drug directly into circulation for immediate effect.' },
  ];

  // ── Wiring ──
  function init() {
    $('btn-show-host').addEventListener('click', showHost);
    $('btn-show-join').addEventListener('click', showJoin);
    $('btn-create').addEventListener('click', hostCreate);
    $('btn-start').addEventListener('click', hostStart);
    $('btn-next').addEventListener('click', () => send({ type: 'next' }));
    $('btn-end').addEventListener('click', () => send({ type: 'end' }));
    $('btn-join').addEventListener('click', joinRoom);
    document.querySelectorAll('input[name="run-mode"]').forEach(r => r.addEventListener('change', syncMode));
    $('btn-guest-join').addEventListener('click', guestJoin);
    ['guest-name', 'guest-email'].forEach(id => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') guestJoin(); }));
    $('room-guests').addEventListener('change', () => send({ type: 'settings', allowGuests: $('room-guests').checked }));
    $('room-listed').addEventListener('change', () => send({ type: 'settings', listed: $('room-listed').checked }));
    $('btn-csv').addEventListener('click', downloadCsv);
    $('btn-unschedule').addEventListener('click', () => { if (confirm('Cancel the scheduled start? The room stays open until you close it.')) send({ type: 'unschedule' }); });
    // v3.81: back to the list from any room; the room keeps going (open it again with Manage)
    $('btn-host-list').addEventListener('click', () => {
      const ph = lastPhase;
      closedOnPurpose = true; forgetRoom(); try { ws.close(1000); } catch (e) {}
      ws = null; role = null; setSchedule(null); stopCountdown(); stopNext(); setBadge('disconnected', 'bg-slate-200 text-slate-600');
      banner(ph === 'playing' && !lastAuto ? 'Closed. The quiz waits for a host — press Manage to carry on.' : 'Closed. The room stays open — press Manage to come back.', 'ok');
      showRoles();
    });
    $('btn-leave-host').addEventListener('click', () => {
      closedOnPurpose = true; forgetRoom(); try { ws.close(1000); } catch (e) {}
      ws = null; role = null; setSchedule(null); setBadge('disconnected', 'bg-slate-200 text-slate-600');
      banner('Closed. The quiz still starts and runs by itself at the scheduled time.', 'ok');
      showRoles();
    });
    try { $('sched-tz').textContent = '(' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')'; } catch (e) {}
    $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
    $('btn-use-json').addEventListener('click', useJsonInput);
    $('btn-sample').addEventListener('click', () => {
      window.__parsedQuestions = SAMPLE_QUESTIONS.slice();
      renderParseResult(SAMPLE_QUESTIONS, [], 'built-in pharmacy sample');
    });
    const dz = $('drop-zone'), input = $('file-input');
    input.addEventListener('change', (e) => { const f = e.target.files[0]; if (f) parseFile(f); });
    dz.addEventListener('click', () => input.click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('border-emerald-500', 'bg-emerald-50'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('border-emerald-500', 'bg-emerald-50'); }));
    dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) parseFile(f); });

    // v3.79: share link (/live?join=CODE → the app passes it on) — kept through sign-in
    let linkCode = '';
    try {
      const q = new URLSearchParams(location.search).get('join') || localStorage.getItem(JOIN_KEY) || '';
      if (/^[A-Za-z0-9]{6}$/.test(q)) { linkCode = q.toUpperCase(); localStorage.setItem(JOIN_KEY, linkCode); }
    } catch (e) {}
    const s = session();
    if (!s.email || !s.token) {
      // v3.80: no account → join with name + email (reload mid-game rejoins as the same guest)
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(ROOM_KEY) || 'null'); } catch (e) {}
      const g = guestStored();
      if (saved && saved.guest && /^[A-Z0-9]{6}$/.test(saved.code) && g.email && g.key) {
        guestInfo = g; roomCode = saved.code; wantRole = 'participant'; everJoined = true;
        onlyView('join-view'); connect();
        return;
      }
      if (linkCode) {
        try { localStorage.removeItem(JOIN_KEY); } catch (e) {}
        showGuest(linkCode);
        return;
      }
      showSignin();
      return;
    }
    if (linkCode) {
      try { localStorage.removeItem(JOIN_KEY); sessionStorage.removeItem(ROOM_KEY); } catch (e) {}
      $('whoami').textContent = 'Signed in as ' + (s.profile.fullName || s.email);
      $('join-as').textContent = s.profile.fullName || s.email;
      showJoin(); $('join-code').value = linkCode; joinRoom();
      return;
    }
    $('whoami').textContent = 'Signed in as ' + (s.profile.fullName || s.email);
    $('join-as').textContent = s.profile.fullName || s.email;
    // Reload during a game → rejoin the same room.
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(ROOM_KEY) || 'null'); } catch (e) {}
    if (saved && /^[A-Z0-9]{6}$/.test(saved.code)) {
      roomCode = saved.code; wantRole = saved.want === 'host' ? 'host' : 'participant';
      everJoined = true;                    // treat as a reconnect
      connect();
      return;
    }
    if (location.hash === '#host') showHost();
    else if (location.hash === '#join') showJoin();
    else showRoles();
  }
  // v3.74: the dashboard's "Host a live quiz" button sets #host on the embedded page
  window.addEventListener('hashchange', function () {
    if ((ws && ws.readyState <= 1) || !session().token) return;   // never interrupt a running room
    if (location.hash === '#host') showHost(); else if (location.hash === '#join') showJoin();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  // Exposed for tests only.
  window.__liveQuiz = { WS_BASES, handle, renderBoard, calendarLinks, shareUrl, loadUpcoming, resultsCsv, manageRoom };
})();
