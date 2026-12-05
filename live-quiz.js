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
    ['signin-view', 'role-select', 'host-view', 'join-view'].forEach(v => (v === id ? show(v) : hide(v)));
  }
  function showSignin() { onlyView('signin-view'); }
  function showRoles() {
    onlyView('role-select');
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
    banner('');
    roomCode = newRoomCode();
    wantRole = 'host';
    connect();
  }
  function hostStart() {
    const questions = window.__parsedQuestions;
    if (!Array.isArray(questions) || !questions.length) {
      banner('This browser no longer has the questions (the page was reloaded). Create a new room to start a quiz.', 'warn');
      return;
    }
    send({ type: 'start', questions, durationMs: Number($('host-duration').value) });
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
    const s = session();
    if (!s.email || !s.token) { showSignin(); return; }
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
    sock.onopen = () => sock.send(JSON.stringify({ type: 'auth', email: s.email, token: s.token }));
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
  function rememberRoom() { try { sessionStorage.setItem(ROOM_KEY, JSON.stringify({ code: roomCode, want: wantRole })); } catch (e) {} }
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
        if (m.sessionExpired) { showSignin(); banner(m.message || 'Your session has expired — please sign in again.', 'warn'); }
        else { banner(m.message || 'Sign-in failed.', 'error'); if (!everJoined) showRoles(); }
        break;
      case 'joined':
        everJoined = true; retries = 0; role = m.role;
        amAdmin = role === 'host' || !!m.admin;
        setBadge('connected', 'bg-emerald-100 text-emerald-700');
        $('whoami').textContent = 'Signed in as ' + m.name;
        rememberRoom();
        if (m.notice) banner(m.notice, 'warn'); else banner('');
        if (role === 'host') {
          onlyView('host-view'); hide('host-lobby'); show('host-room');
          $('host-code').textContent = roomCode;
          $('host-count').textContent = m.participantCount;
          const qs = window.__parsedQuestions;
          setQCount(m.total || (Array.isArray(qs) ? qs.length : 0));
          if (m.phase === 'lobby') { show('btn-start'); $('host-status').textContent = 'Share the code. Press Start when everyone has joined.'; }
          else { hide('btn-start'); show('host-controls'); }
        } else {
          onlyView('join-view'); hide('join-form'); show('join-game');
          setScore(m.yourScore || 0, false);
          if (m.yourStats) $('hud-correct').textContent = m.yourStats.correct;
          if (typeof m.yourStreak === 'number') $('hud-streak').textContent = m.yourStreak;
          $('lobby-count').textContent = m.participantCount || 1;
          if (m.phase === 'lobby') showLobby('Waiting for the host to start…');
        }
        break;
      case 'roster':
        renderRoster(m.participants);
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
        currentQ = m; myPick = null;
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
        } else {
          revealAnswer(m);
        }
        break;
      case 'results':
        stopCountdown();
        forgetRoom();
        if (role === 'host') {
          hide('host-controls'); hide('btn-start'); hide('host-live');
          $('host-status').textContent = 'Quiz complete — ' + m.players + ' player' + (m.players === 1 ? '' : 's') + '.';
          renderPodium($('host-podium'), m.podium || []); show('host-podium');
          renderBoard($('host-board'), m.leaderboard, 'Final leaderboard');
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
    participants.forEach(p => ul.appendChild(el('li', '', p.name)));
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
      if (names) tr.appendChild(el('td', 'nm', p.name || '—'));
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

    const s = session();
    if (!s.email || !s.token) { showSignin(); return; }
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
  window.__liveQuiz = { WS_BASES, handle, renderBoard };
})();
