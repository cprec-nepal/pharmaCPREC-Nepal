/**
 * live-quiz.js — client for the Aushadhi live quiz (v3.54).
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
        setBadge('connected', 'bg-emerald-100 text-emerald-700');
        $('whoami').textContent = 'Signed in as ' + m.name;
        rememberRoom();
        if (m.notice) banner(m.notice, 'warn'); else banner('');
        if (role === 'host') {
          onlyView('host-view'); hide('host-lobby'); show('host-room');
          $('host-code').textContent = roomCode;
          $('host-count').textContent = m.participantCount;
          if (m.phase === 'lobby') { show('btn-start'); $('host-status').textContent = 'Share the code. Press Start when everyone has joined.'; }
          else { hide('btn-start'); show('host-controls'); }
        } else {
          onlyView('join-view'); hide('join-form'); show('join-game');
          $('join-score').textContent = m.yourScore || 0;
          if (m.phase === 'lobby') showLobby('Waiting for the host to start…');
        }
        break;
      case 'roster':
        renderRoster(m.participants);
        break;
      case 'participant-joined':
      case 'participant-left':
        if (role === 'host') $('host-count').textContent = m.count;
        break;
      case 'host-left':
        if (role === 'participant') banner('The host disconnected — waiting for them to come back…', 'warn');
        break;
      case 'host-back':
        if (role === 'participant') banner('');
        break;
      case 'question':
        currentQ = m; myPick = null;
        if (role === 'host') {
          hide('btn-start'); hide('host-controls');
          $('host-status').textContent = 'Question ' + (m.index + 1) + ' of ' + m.total + ' — waiting for answers…';
          $('host-board').innerHTML = '';
        } else {
          renderQuestion(m);
        }
        startCountdown(m.remainingMs != null ? m.remainingMs : m.durationMs);
        break;
      case 'answered':
        if (role === 'host') $('host-status').textContent = 'Question ' + (currentQ ? currentQ.index + 1 : '') + ' — ' + m.count + ' of ' + m.of + ' answered';
        break;
      case 'answer-ack':
        if (role === 'participant') {
          lockOptions();
          feedback('Answer locked in — wait for the timer.', 'bg-slate-100 text-slate-700');
        }
        break;
      case 'time-up':
        stopCountdown();
        $('q-timer').textContent = '0';
        if (role === 'host') {
          const last = currentQ && m.index + 1 >= currentQ.total;
          $('btn-next').textContent = last ? 'Show final results →' : 'Next question →';
          $('host-status').textContent = 'Question ' + (m.index + 1) + ' closed. Correct answer: ' + letter(m.answer) + (m.explanation ? ' — ' + m.explanation : '');
          renderBoard($('host-board'), m.leaderboard.slice(0, 10));
          show('host-controls');
        } else {
          revealAnswer(m);
        }
        break;
      case 'results':
        stopCountdown();
        forgetRoom();
        if (role === 'host') {
          hide('host-controls'); hide('btn-start');
          $('host-status').textContent = 'Quiz complete — ' + m.players + ' player' + (m.players === 1 ? '' : 's') + '.';
          renderBoard($('host-board'), m.leaderboard);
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
  function renderRoster(participants) {
    const ul = $('host-roster');
    ul.innerHTML = '';
    participants.forEach(p => { const li = document.createElement('li'); li.textContent = p.name; ul.appendChild(li); });
    $('host-count').textContent = participants.length;
  }
  function renderBoard(ol, board) {
    ol.innerHTML = '';
    board.forEach(p => {
      const li = document.createElement('li');
      const b = document.createElement('span'); b.className = 'font-medium'; b.textContent = p.name;
      li.appendChild(b); li.appendChild(document.createTextNode(' — ' + p.score));
      ol.appendChild(li);
    });
  }
  function showLobby(text) {
    hide('join-question'); hide('join-results'); show('join-lobby');
    $('join-lobby-text').textContent = text;
  }
  function feedback(text, cls) {
    const el = $('q-feedback');
    el.className = 'text-sm rounded-lg p-3 mt-4 ' + cls;
    el.textContent = text;
  }
  function renderQuestion(m) {
    show('join-question'); hide('join-lobby'); hide('join-results'); hide('q-feedback');
    $('q-index').textContent = m.index + 1;
    $('q-total').textContent = m.total;
    $('q-text').textContent = m.question;
    const opts = $('q-options');
    opts.innerHTML = '';
    m.options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'w-full text-left bg-white border-2 border-slate-200 rounded-xl px-4 py-3 font-medium hover:border-emerald-400 hover:bg-emerald-50 transition';
      b.textContent = letter(i) + '. ' + opt;
      b.addEventListener('click', () => {
        if (myPick !== null) return;
        myPick = i;
        b.classList.add('ring-2', 'ring-slate-400');
        send({ type: 'answer', index: m.index, option: i });
      });
      opts.appendChild(b);
    });
    if (m.answered) { lockOptions(); feedback('You already answered this question — wait for the timer.', 'bg-slate-100 text-slate-700'); }
  }
  function lockOptions() { document.querySelectorAll('#q-options button').forEach(b => { b.disabled = true; }); }
  function revealAnswer(m) {
    lockOptions();
    document.querySelectorAll('#q-options button').forEach((b, i) => {
      b.classList.remove('ring-slate-400', 'hover:border-emerald-400', 'hover:bg-emerald-50');
      if (i === m.answer) b.classList.add('ring-2', 'ring-emerald-500', 'bg-emerald-50');
      else if (i === m.yourAnswer) b.classList.add('ring-2', 'ring-red-400', 'bg-red-50');
      else b.classList.add('opacity-50');
    });
    if (typeof m.yourScore === 'number') $('join-score').textContent = m.yourScore;
    const head = m.yourAnswer == null ? 'Time is up — no answer.' : m.yourCorrect ? 'Correct!' : 'Not this time — the answer was ' + letter(m.answer) + '.';
    const rank = m.yourRank ? ' You are #' + m.yourRank + ' with ' + m.yourScore + ' points.' : '';
    feedback(head + rank + (m.explanation ? ' ' + m.explanation : ''),
      m.yourCorrect ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200');
  }
  function renderResults(m) {
    hide('join-question'); hide('join-lobby'); show('join-results');
    $('results-score').textContent = m.yourScore || 0;
    $('results-rank').textContent = m.yourRank ? 'Rank ' + m.yourRank + ' of ' + m.players : '';
    renderBoard($('results-board'), m.leaderboard);
  }

  // Countdown runs on this device's clock from the server's "time left" (no clock-skew issues).
  function startCountdown(remainingMs) {
    stopCountdown();
    const end = performance.now() + remainingMs;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - performance.now()) / 1000));
      $('q-timer').textContent = left;
      if (left <= 0) { stopCountdown(); return; }
      countdownTimer = setTimeout(tick, 250);
    };
    tick();
  }
  function stopCountdown() { if (countdownTimer) { clearTimeout(countdownTimer); countdownTimer = null; } }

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
  window.__liveQuiz = { WS_BASES, handle };
})();
