/**
 * LiveRoom — Cloudflare Durable Object for the Aushadhi live quiz (v3.54).
 *
 * One LiveRoom instance = one live quiz session (a "room"). The room code IS
 * the Durable Object name (env.LIVE_ROOM.idFromName(roomCode)), so every
 * client that knows the code routes to the same instance.
 *
 * Transport: hibernatable WebSockets (state.acceptWebSocket + the
 * webSocketMessage/Close/Error handlers).
 *
 * v3.54 — three fixes over the v3.50 prototype:
 *
 *  1. State survives hibernation. Cloudflare drops an idle Durable Object from
 *     memory (after ~10 s without messages) even while its WebSockets stay
 *     open, then rebuilds it with the constructor on the next message. The
 *     prototype kept the roster, questions and scores only in memory, so a
 *     quiet lobby or a pause between questions wiped them. Now every change is
 *     written to Durable Object storage and loaded back in the constructor;
 *     who-is-who on each socket lives in the socket attachment; the question
 *     timer is a Durable Object alarm instead of setTimeout.
 *
 *  2. Sign-in required. The first message on a socket must be
 *     {type:'auth', email, token} with the person's Aushadhi session. The room
 *     checks it against the Apps Script backend (getProfile — which also
 *     enforces the 30-day / 24-hour session expiry). Hosting additionally
 *     requires an admin session (the admin-only diagnose report). Display
 *     names come from the profile, so nobody can pose as someone else.
 *
 *  3. Answers stay secret until time-up. The answer receipt no longer carries
 *     the correct option (a player could relay it to others); everybody gets
 *     it, with their own result, when the question closes.
 *
 * Privacy: storage holds the questions, each player's display name and score,
 * keyed by a SHA-256 id of the email (the email itself is never stored), and
 * is deleted automatically: 30 min after the results, 10 min after the last
 * person leaves, or 3 h after the last activity.
 *
 * Phase machine: lobby → playing → results.
 *
 * Scoring: correct answer = BASE_POINTS (200) + speed bonus (up to 800,
 * scaled by remaining time). Max 1000 per question.
 *
 * Message protocol (JSON over WebSocket):
 *   Client → Server: auth {email, token} | start {questions, durationMs}
 *                   | answer {index, option} | next | end | leave | ping
 *   Server → Client: hello {needAuth} | auth-failed {message, sessionExpired}
 *                   | joined {role, name, phase, currentIndex, total, participantCount, yourScore, notice}
 *                   | participant-joined {name, count} | participant-left {name, count}
 *                   | host-left | host-back | roster {participants}
 *                   | question {index, total, question, options, durationMs, startTime, remainingMs, answered}
 *                   | answer-ack {index, locked} | answered {count, of}   (host only)
 *                   | time-up {index, total, answer, explanation, leaderboard, dist, answeredCount, players,
 *                   |          yourAnswer, yourCorrect, yourScore, yourRank, yourPoints, yourStreak, yourStats}
 *                   | results {podium, leaderboard, players, total, yourScore, yourRank, yourStats}
 *
 * v3.78 — leaderboards are built per viewer. Rows: {rank, name, you, score,
 * correct, incorrect} (incorrect = wrong + unanswered). Students get `name`
 * only on their own row (null for everybody else); hosts and admins get every
 * name. participant-joined/left carry the name only for admins.
 *                   | room-closed {message} | error {message} | pong
 *
 * v3.79 — scheduled, self-running quizzes.
 *   Client → Server: schedule {questions, durationMs, startAt, title, revealMs, listed}
 *                   | unschedule | start {…, auto, revealMs} (questions optional once scheduled)
 *   Server → Client: scheduled {schedule} | unscheduled; `joined` carries `schedule`;
 *                   time-up carries `nextInMs` when the room runs itself.
 * A scheduled room keeps its questions in storage, starts itself at startAt
 * (alarm), shows each answer for revealMs and moves on, then ends with the
 * results — nobody needs to keep a browser open. Listed rooms appear in an
 * index (a LiveRoom named "__index__", reached only from inside the Worker)
 * that GET /live/ws/upcoming reads.
 *
 * v3.80 — guests. When the host allows it (settings {allowGuests} or the
 * schedule's allowGuests), people with the link can join without an account:
 * auth {guest:true, name, email, key}. `key` is a random secret kept on the
 * guest's device, so nobody else can take over their seat by typing the same
 * email. Guests can never host. Their email is kept in the room (deleted with
 * it) and shown only to the host and admins, so the host can download the
 * results; account holders' emails are still never stored.
 *
 * v3.81 — manage from anywhere. The index keeps every room from the moment it
 * is scheduled (or started) until it is deleted, with a state: scheduled →
 * live → done. GET /live/ws/upcoming still shows only listed, not-yet-started
 * quizzes; POST /live/ws/manage (admins, checked with Apps Script) shows all
 * of them, so any admin on any device can open one. Admins who open a room as
 * host while another admin is hosting become co-hosts (same controls).
 *
 * v3.82 — everyone sees what is on. "Start now" rooms can be listed too
 * (settings {listed, title}): state `open` while waiting for Start. The public
 * list now carries listed rooms that are open, live or scheduled (with
 * `state`), so students can find and join quizzes that are running.
 */

const PHASE_LOBBY = 'lobby';
const PHASE_PLAYING = 'playing';
const PHASE_RESULTS = 'results';

const DEFAULT_QUESTION_MS = 30000;
const BASE_POINTS = 200;
const SPEED_BONUS_MAX = 800;

const MAX_QUESTIONS = 200;
const BOARD_MAX = 100;                 // leaderboard rows sent to clients
const HOST_BOARD_MAX = 2000;           // v3.80: final results to the host (download) carry every row
const ROOM_IDLE_MS = 3 * 3600000;      // wipe 3 h after the last activity
const EMPTY_GRACE_MS = 10 * 60000;     // wipe 10 min after everyone has left
const RESULTS_KEEP_MS = 30 * 60000;    // results stay viewable for 30 min
const AUTH_WINDOW_MS = 20000;          // a socket must sign in within 20 s
const LATE_GRACE_MS = 500;             // answers this late still count (alarm jitter)
const SCHEDULE_MIN_LEAD_MS = 30000;    // v3.79: schedule at least 30 s ahead…
const SCHEDULE_MAX_AHEAD_MS = 60 * 86400000; // …and at most 60 days ahead
const DEFAULT_REVEAL_MS = 8000;        // self-running rooms show each answer for 8 s
export const INDEX_NAME = '__index__'; // the upcoming-quizzes index (never a valid room code)

// Keep in sync with FALLBACK_UPSTREAM in worker.js (env.UPSTREAM_URL wins).
const API_FALLBACK_ =
  "https://script.google.com/macros/s/AKfycbyE4k4Q_PTPH15abpbEJAOZj803I9eQ0x4KjO-vmz3gVbTUSy4hs1Gir4l0rGiKs-8a/exec";

export class LiveRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env || {};
    // Tests inject a fake verifier; production asks the Apps Script backend.
    this.verify = this.env.__verifyForTests ||
      ((email, token, wantAdmin) => verifySession_(this.env, email, token, wantAdmin));
    this.now = () => Date.now();
    this.reset_();
    const load = () => this.load_();
    this.ready = state.blockConcurrencyWhile ? state.blockConcurrencyWhile(load) : load();
  }

  reset_() {
    this.meta = {
      phase: PHASE_LOBBY, currentIndex: -1, total: 0,
      durationMs: DEFAULT_QUESTION_MS, startTs: 0, deadline: 0,
      hostPid: null, expiresAt: 0,
      code: '', title: '', scheduledAt: 0, auto: false, revealMs: DEFAULT_REVEAL_MS, nextAt: 0, listed: false,
      allowGuests: false, startedAt: 0,
    };
    this.questions = [];
    /** @type {Map<string, {name:string, score:number, answered:boolean, lastOption:number|null, lastCorrect:boolean|null}>} */
    this.people = new Map();
  }

  // ── storage ──
  async load_() {
    const st = this.state.storage;
    if (!st) return;
    const meta = await st.get('meta');
    if (!meta) return;
    Object.assign(this.meta, meta);
    const qs = await st.list({ prefix: 'q:' });
    this.questions = [...qs.keys()].sort().map(k => qs.get(k));
    const ps = await st.list({ prefix: 'p:' });
    for (const [k, v] of ps) this.people.set(k.slice(2), v);
  }
  saveMeta_() { return this.state.storage.put('meta', this.meta); }
  savePerson_(pid) {
    const p = this.people.get(pid);
    return p ? this.state.storage.put('p:' + pid, p) : null;
  }
  async putMany_(entries) {
    const keys = Object.keys(entries);
    for (let i = 0; i < keys.length; i += 128) {          // storage.put() takes ≤128 keys per call
      const chunk = {};
      for (const k of keys.slice(i, i + 128)) chunk[k] = entries[k];
      await this.state.storage.put(chunk);
    }
  }

  // ── sockets ──
  sockets_() { return this.state.getWebSockets(); }
  authed_(exclude) {
    const out = [];
    for (const ws of this.sockets_()) {
      if (ws === exclude) continue;
      const a = ws.deserializeAttachment();
      if (a && a.pid && !a.replaced && !a.gone) out.push([ws, a]);
    }
    return out;
  }
  onlineParticipants_(exclude) {
    return [...new Set(this.authed_(exclude).filter(([, a]) => a.role === 'participant').map(([, a]) => a.pid))];
  }
  participantCount_(exclude) { return this.onlineParticipants_(exclude).length; }
  hostOnline_(exclude) {
    return this.authed_(exclude).some(([, a]) => a.role === 'host');      // v3.81: any host or co-host
  }

  // ── HTTP fetch: health/info + WebSocket upgrade ──
  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') === 'websocket') {
      return this.connect_(request, url);
    }
    if (url.pathname.startsWith('/index/')) return this.indexFetch_(request, url);
    if (url.pathname.endsWith('/info')) {
      return json_({
        phase: this.meta.phase,
        participants: this.participantCount_(),
        hostPresent: this.hostOnline_(),
        currentIndex: this.meta.currentIndex,
        total: this.meta.total,
      });
    }
    return json_({ error: 'not found' }, 404);
  }

  // ── WebSocket connect ──
  async connect_(request, url) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    await this.accept_(server, url.searchParams.get('role'), url.searchParams.get('room'));
    return new Response(null, { status: 101, webSocket: client });
  }

  // Everything after the upgrade (split out so tests can drive it with a mock socket).
  async accept_(ws, wantRole, code) {
    await this.ready;
    code = String(code || '').toUpperCase();
    ws.serializeAttachment({ want: wantRole === 'host' ? 'host' : 'participant', at: this.now(), code: /^[A-Z0-9]{6}$/.test(code) ? code : '' });
    this.send_(ws, { type: 'hello', needAuth: true });
    await this.armAlarm_();
  }

  // ── Hibernatable WebSocket handlers ──
  async webSocketMessage(ws, msg) {
    await this.ready;
    let data;
    try { data = JSON.parse(msg); } catch { return; }
    if (!data || typeof data !== 'object') return;
    const att = ws.deserializeAttachment() || {};
    if (data.type === 'ping') return this.send_(ws, { type: 'pong' });
    if (data.type === 'auth') return this.handleAuth_(ws, att, data);
    if (!att.pid || att.replaced) return this.send_(ws, { type: 'error', message: 'Sign in first.' });
    switch (data.type) {
      case 'start':   return this.handleStart_(ws, att, data);
      case 'answer':  return this.handleAnswer_(ws, att, data);
      case 'next':    return this.handleNext_(ws, att);
      case 'end':     return this.handleEnd_(ws, att);
      case 'schedule':   return this.handleSchedule_(ws, att, data);
      case 'settings':   return this.handleSettings_(ws, att, data);
      case 'unschedule': return this.handleUnschedule_(ws, att);
      case 'leave':   try { ws.close(1000, 'leave'); } catch {} return;
      default:        return this.send_(ws, { type: 'error', message: 'unknown message: ' + String(data.type).slice(0, 20) });
    }
  }

  async webSocketClose(ws) { await this.ready; await this.removeSocket_(ws); }
  async webSocketError(ws, err) { console.error('LiveRoom ws error:', err); await this.ready; await this.removeSocket_(ws); }

  async removeSocket_(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.gone) return;                                  // close + error can both fire
    try { ws.serializeAttachment(Object.assign({}, att, { gone: true })); } catch {}
    try { ws.close(1000, 'bye'); } catch {}
    if (att.pid && !att.replaced) {
      const stillHere = this.authed_(ws).some(([, a]) => a.pid === att.pid);
      if (!stillHere) {
        if (att.role === 'host') {
          if (!this.hostOnline_(ws)) this.broadcast_({ type: 'host-left' }, ws);
        } else {
          this.notify_({ type: 'participant-left', name: att.name, count: this.participantCount_(ws) }, ws);
          this.sendRosterToHost_(ws);
        }
      }
    }
    const runsItself = (this.meta.phase === PHASE_LOBBY && this.meta.scheduledAt) || (this.meta.phase === PHASE_PLAYING && this.meta.auto);
    if (this.meta.expiresAt && !this.authed_(ws).length && !runsItself) {
      this.meta.expiresAt = Math.min(this.meta.expiresAt, this.now() + EMPTY_GRACE_MS);
      await this.saveMeta_();
    }
    await this.armAlarm_(ws);
  }

  // ── Sign-in ──
  async handleAuth_(ws, att, data) {
    if (att.pid || att.authing || att.refused) return;
    if (data.guest) return this.handleGuestAuth_(ws, att, data);
    const email = String(data.email || '').trim().toLowerCase().slice(0, 254);
    const token = String(data.token || '').slice(0, 256);
    if (!email || !token) return this.refuse_(ws, 'Sign in to Aushadhi License Hub first.');
    ws.serializeAttachment(Object.assign({}, att, { authing: true }));
    let v;
    try { v = await this.verify(email, token, att.want === 'host'); }
    catch (e) { v = { ok: false, message: 'Could not check your sign-in — please try again.' }; }
    if (!v || !v.ok) return this.refuse_(ws, (v && v.message) || 'Sign-in failed.', v && v.expired);
    if (att.want === 'host' && !v.isAdmin) {
      return this.refuse_(ws, 'Only admins can host a live quiz. Choose "Join a quiz" instead.');
    }
    // v3.59: when the owner makes Live Quiz premium, players need Live Quiz access (admins never locked).
    if (att.want !== 'host' && v.liveLocked) {
      return this.refuse_(ws, 'Live Quiz is premium. Redeem an access code on your dashboard (Premium access) to join.');
    }

    const pid = await pidOf_(email);
    const name = sanitizeName_(v.name || email.split('@')[0]);
    return this.admit_(ws, att, { pid, name, isAdmin: !!v.isAdmin });
  }

  // v3.80: guest sign-in — full name + email, no account (host must allow guests)
  async handleGuestAuth_(ws, att, data) {
    if (att.want === 'host') return this.refuse_(ws, 'Sign in with an admin account to host.');
    if (!this.meta.allowGuests) return this.refuse_(ws, 'This quiz needs an Aushadhi License Hub account. Sign in to join.', false, { guestsClosed: true });
    const name = String(data.name || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
    const email = String(data.email || '').trim().toLowerCase();
    const key = String(data.key || '');
    if (name.length < 2 || name.length > 60 || !/\p{L}/u.test(name)) return this.refuse_(ws, 'Enter your full name (2–60 letters).', false, { guestInput: true });
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return this.refuse_(ws, 'Enter a valid email address.', false, { guestInput: true });
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return this.refuse_(ws, 'Reload the page and try again.');
    const pid = await pidOf_('guest:' + email);
    const keyHash = await pidOf_('guest-key:' + key);
    const p = this.people.get(pid);
    if (p && p.keyHash && p.keyHash !== keyHash) {
      return this.refuse_(ws, 'This email is already playing in this quiz on another device. Use your own email.', false, { guestInput: true });
    }
    return this.admit_(ws, att, { pid, name: sanitizeName_(name), isAdmin: false, guest: { email, keyHash } });
  }

  // Seat a signed-in person (account holder or guest) in the room.
  async admit_(ws, att, { pid, name, isAdmin, guest }) {
    const v = { isAdmin };
    if (att.code && !this.meta.code) this.meta.code = att.code;
    let role = 'participant', notice = null;
    if (this.meta.hostPid === pid) {
      role = 'host';                                       // the host never plays in their own room
    } else if (att.want === 'host') {
      // only verified admins get here (handleAuth refuses others); v3.81: a second admin becomes co-host
      role = 'host';
      if (!this.hostOnline_(ws)) this.meta.hostPid = pid;
      else notice = 'Another admin is also managing this room — you are co-host with the same controls.';
    }
    const hostWasOnline = this.hostOnline_(ws);

    // One connection per person: a new tab or device takes over from the old one.
    for (const [other, a] of this.authed_(ws)) {
      if (a.pid === pid) {
        try { other.serializeAttachment(Object.assign({}, a, { replaced: true })); } catch {}
        this.send_(other, { type: 'error', message: 'You opened this quiz in another window.' });
        try { other.close(4001, 'Opened in another window'); } catch {}
      }
    }
    ws.serializeAttachment({ pid, role, name, admin: !!v.isAdmin, guest: !!guest });

    let p = null;
    if (role === 'participant') {
      p = this.people.get(pid);
      if (!p) { p = { name, score: 0, answered: false, lastOption: null, lastCorrect: null, correct: 0, wrong: 0, missed: 0, streak: 0, lastPoints: 0 }; this.people.set(pid, p); }
      else p.name = name;
      if (guest) Object.assign(p, { guest: true, email: guest.email, keyHash: guest.keyHash });
      await this.savePerson_(pid);
    }
    this.meta.expiresAt = this.meta.phase === PHASE_RESULTS
      ? Math.max(this.meta.expiresAt, this.now() + 5 * 60000)
      : this.keepUntil_(this.now() + ROOM_IDLE_MS);
    await this.saveMeta_();

    this.send_(ws, {
      type: 'joined', role, name, phase: this.meta.phase, admin: role === 'host' || !!v.isAdmin,
      currentIndex: this.meta.currentIndex, total: this.meta.total,
      participantCount: this.participantCount_(), yourScore: p ? p.score : 0, notice,
      yourStats: p ? statsOf_(p) : null, yourStreak: p ? p.streak || 0 : null,
      schedule: this.scheduleInfo_(), auto: !!this.meta.auto, guest: !!guest,
      allowGuests: role === 'host' || v.isAdmin ? !!this.meta.allowGuests : undefined,
      listed: role === 'host' ? !!this.meta.listed : undefined, title: this.meta.title || '',
    });
    if (this.meta.phase === PHASE_LOBBY && !this.meta.scheduledAt && this.meta.listed) await this.indexPut_('open');   // keep an open room listed while people come
    if (role === 'host') {
      this.sendRoster_(ws);
      if (!hostWasOnline) this.broadcast_({ type: 'host-back' }, ws);
    } else {
      this.notify_({ type: 'participant-joined', name, count: this.participantCount_() }, ws);
      this.sendRosterToHost_();
    }
    // Late joiners / reconnects catch up with the current screen.
    if (this.meta.phase === PHASE_PLAYING) {
      const q = this.questions[this.meta.currentIndex];
      if (q) this.send_(ws, this.questionMsg_(q, p));
      if (q && !this.meta.deadline) this.send_(ws, this.timeUpMsg_(q, { role, pid }));   // between questions
    } else if (this.meta.phase === PHASE_RESULTS) {
      this.send_(ws, this.resultsMsg_({ role, pid }));
    }
    await this.armAlarm_();
  }

  refuse_(ws, message, expired, extra) {
    this.send_(ws, Object.assign({ type: 'auth-failed', message, sessionExpired: !!expired }, extra || {}));
    try { ws.serializeAttachment({ refused: true }); } catch {}
    try { ws.close(4003, 'Sign-in refused'); } catch {}
  }

  // ── Host actions ──
  async handleStart_(ws, att, data) {
    if (att.role !== 'host') return this.send_(ws, { type: 'error', message: 'only the host can start' });
    if (this.meta.phase !== PHASE_LOBBY) return this.send_(ws, { type: 'error', message: 'quiz already started' });
    let qs = cleanQuestions_(data.questions);
    // v3.79: a scheduled room already holds its questions — "Start now" needs none
    if (!qs.length && this.meta.scheduledAt && this.questions.length) qs = this.questions;
    if (!qs.length) return this.send_(ws, { type: 'error', message: 'no questions provided' });
    if (data.durationMs) this.meta.durationMs = clamp_(Number(data.durationMs) || DEFAULT_QUESTION_MS, 5000, 120000);
    if ('auto' in data) this.meta.auto = !!data.auto;
    if (data.revealMs) this.meta.revealMs = clamp_(Number(data.revealMs) || DEFAULT_REVEAL_MS, 3000, 30000);
    await this.begin_(qs);
  }

  // v3.79: start the quiz (host's Start, or the schedule alarm)
  async begin_(qs) {
    this.meta.scheduledAt = 0;
    this.meta.startedAt = this.now();
    this.questions = qs;
    const entries = {};
    qs.forEach((q, i) => { entries[qkey_(i)] = q; });
    for (const [pid, p] of this.people) {
      Object.assign(p, { score: 0, answered: false, lastOption: null, lastCorrect: null, correct: 0, wrong: 0, missed: 0, streak: 0, lastPoints: 0 });
      entries['p:' + pid] = p;
    }
    await this.putMany_(entries);
    this.meta.total = qs.length;
    this.meta.phase = PHASE_PLAYING;
    this.meta.currentIndex = 0;
    await this.indexPut_('live');
    await this.sendQuestion_();
  }

  async handleNext_(ws, att) {
    if (att.role !== 'host') return;
    if (this.meta.phase !== PHASE_PLAYING) return;
    this.meta.currentIndex += 1;
    if (this.meta.currentIndex >= this.meta.total) return this.endQuiz_();
    await this.sendQuestion_();
  }

  // ── v3.79: scheduling ──
  async handleSchedule_(ws, att, data) {
    if (att.role !== 'host') return this.send_(ws, { type: 'error', message: 'only the host can schedule' });
    if (this.meta.phase !== PHASE_LOBBY) return this.send_(ws, { type: 'error', message: 'quiz already started' });
    let qs = cleanQuestions_(data.questions);
    if (!qs.length && this.meta.scheduledAt) qs = this.questions;        // only moving the time / title
    if (!qs.length) return this.send_(ws, { type: 'error', message: 'no questions provided' });
    const now = this.now(), startAt = Math.round(Number(data.startAt) || 0);
    if (startAt < now + SCHEDULE_MIN_LEAD_MS) return this.send_(ws, { type: 'error', message: 'Pick a start time at least 1 minute from now.' });
    if (startAt > now + SCHEDULE_MAX_AHEAD_MS) return this.send_(ws, { type: 'error', message: 'Pick a start time within the next 60 days.' });
    this.questions = qs;
    const entries = {};
    qs.forEach((q, i) => { entries[qkey_(i)] = q; });
    const old = await this.state.storage.list({ prefix: 'q:' });
    for (const k of old.keys()) if (!(k in entries)) await this.state.storage.delete(k);
    await this.putMany_(entries);
    Object.assign(this.meta, {
      total: qs.length, scheduledAt: startAt, auto: true,
      title: cleanTitle_(data.title) || 'Live quiz',
      durationMs: clamp_(Number(data.durationMs) || DEFAULT_QUESTION_MS, 5000, 120000),
      revealMs: clamp_(Number(data.revealMs) || DEFAULT_REVEAL_MS, 3000, 30000),
      listed: data.listed !== false,
    });
    if ('allowGuests' in data) this.meta.allowGuests = !!data.allowGuests;
    this.meta.expiresAt = this.keepUntil_(now + ROOM_IDLE_MS);
    await this.saveMeta_();
    await this.indexPut_('scheduled');
    this.broadcast_({ type: 'scheduled', schedule: this.scheduleInfo_() });
    await this.armAlarm_();
  }
  async handleSettings_(ws, att, data) {
    if (att.role !== 'host') return this.send_(ws, { type: 'error', message: 'only the host can change settings' });
    if ('allowGuests' in data) this.meta.allowGuests = !!data.allowGuests;
    if ('listed' in data) this.meta.listed = !!data.listed;              // v3.82: also for "Start now" rooms
    if ('title' in data && this.meta.phase === PHASE_LOBBY) this.meta.title = cleanTitle_(data.title);
    await this.saveMeta_();
    await this.indexSync_();                                             // keep the lists in step
    this.sendToHost_({ type: 'settings', allowGuests: !!this.meta.allowGuests, listed: !!this.meta.listed, title: this.meta.title || '' });
  }
  async handleUnschedule_(ws, att) {
    if (att.role !== 'host' || this.meta.phase !== PHASE_LOBBY || !this.meta.scheduledAt) return;
    this.meta.scheduledAt = 0;
    this.meta.auto = false;
    this.meta.expiresAt = this.now() + ROOM_IDLE_MS;
    this.meta.listed = false;                                            // cancelled → off the public list (the host can list it again)
    await this.saveMeta_();
    await this.indexSync_();
    this.broadcast_({ type: 'unscheduled' });
    await this.armAlarm_();
  }
  scheduleInfo_() {
    if (!this.meta.scheduledAt) return null;
    return {
      code: this.meta.code, title: this.meta.title, startAt: this.meta.scheduledAt,
      startsInMs: Math.max(0, this.meta.scheduledAt - this.now()), total: this.meta.total,
      durationMs: this.meta.durationMs, revealMs: this.meta.revealMs, listed: !!this.meta.listed,
      allowGuests: !!this.meta.allowGuests,
    };
  }
  // a scheduled room must not be cleaned up before it has run
  keepUntil_(t) {
    return this.meta.phase === PHASE_LOBBY && this.meta.scheduledAt ? Math.max(t, this.meta.scheduledAt + ROOM_IDLE_MS) : t;
  }
  index_() {
    const ns = this.env.LIVE_ROOM;
    return ns && this.meta.code ? ns.get(ns.idFromName(INDEX_NAME)) : null;
  }
  // v3.81: every room is in the index from scheduling/start until it is deleted
  // v3.82: where this room belongs in the index right now
  async indexSync_() {
    const m = this.meta;
    const st = m.phase === PHASE_PLAYING ? 'live' : m.phase === PHASE_RESULTS ? 'done' : m.scheduledAt ? 'scheduled' : m.listed ? 'open' : '';
    if (st) await this.indexPut_(st); else await this.indexRemove_();
  }
  async indexPut_(state) {
    const ix = this.index_(); if (!ix) return;
    const m = this.meta, now = this.now();
    const until = state === 'scheduled' ? m.scheduledAt + ROOM_IDLE_MS
      : state === 'open' ? Math.max(m.expiresAt || 0, now + ROOM_IDLE_MS)
      : state === 'live' ? now + m.total * (m.durationMs + (m.revealMs || DEFAULT_REVEAL_MS) + 5000) + ROOM_IDLE_MS
      : m.expiresAt || now + RESULTS_KEEP_MS;
    const e = {
      code: m.code, title: m.title || 'Live quiz', startAt: state === 'scheduled' ? m.scheduledAt : m.startedAt || now,
      total: m.total, durationMs: m.durationMs, listed: state !== 'done' && !!m.listed, state, until,
      allowGuests: !!m.allowGuests,
    };
    try { await ix.fetch('https://index/index/put', { method: 'POST', body: JSON.stringify(e) }); } catch (err) { console.error('index put', err); }
  }
  async indexRemove_() {
    const ix = this.index_(); if (!ix) return;
    try { await ix.fetch('https://index/index/remove', { method: 'POST', body: JSON.stringify({ code: this.meta.code }) }); } catch (err) { console.error('index remove', err); }
  }
  // The index instance: upcoming listed quizzes, keyed by room code.
  async indexFetch_(request, url) {
    const st = this.state.storage, now = this.now();
    if (url.pathname === '/index/put' && request.method === 'POST') {
      const e = await request.json();
      if (!/^[A-Z0-9]{6}$/.test(e.code || '')) return json_({ error: 'bad code' }, 400);
      const state = ['open', 'scheduled', 'live', 'done'].includes(e.state) ? e.state : 'scheduled';
      await st.put('i:' + e.code, {
        code: e.code, title: String(e.title || '').slice(0, 80), startAt: Number(e.startAt) || 0, total: Number(e.total) || 0,
        durationMs: Number(e.durationMs) || 0, listed: e.listed !== false && state !== 'done', state,
        until: Number(e.until) || 0, allowGuests: !!e.allowGuests,
      });
      return json_({ ok: true });
    }
    if (url.pathname === '/index/remove' && request.method === 'POST') {
      const e = await request.json();
      await st.delete('i:' + String(e.code || ''));
      return json_({ ok: true });
    }
    if (url.pathname === '/index/list') {
      // public: listed rooms that are open, live or still to come (v3.82); ?all=1 (admins, via /live/ws/manage): every room
      const everything = url.searchParams.get('all') === '1';
      const all = await st.list({ prefix: 'i:' }), out = [];
      for (const [k, e0] of all) {
        const e = Object.assign({ state: 'scheduled', listed: true }, e0);                // v3.79 entries
        const until = e.until || e.startAt + 60000;
        if (until < now) { await st.delete(k); continue; }                               // room gone → forget it
        if (!everything && !(e.listed && (e.state === 'live' || e.state === 'open' || (e.state === 'scheduled' && e.startAt >= now - 60000)))) continue;
        const row = Object.assign({}, e, { startsInMs: e.startAt - now });
        if (!everything) { delete row.until; delete row.allowGuests; delete row.listed; }
        out.push(row);
      }
      const order = { live: 0, open: 1, scheduled: 2, done: 3 };
      out.sort((a, b) => (order[a.state] - order[b.state]) || (a.state === 'done' ? b.startAt - a.startAt : a.startAt - b.startAt));
      return json_({ quizzes: out.slice(0, everything ? 100 : 50) });
    }
    return json_({ error: 'not found' }, 404);
  }

  async handleEnd_(ws, att) {
    if (att.role !== 'host') return;
    await this.endQuiz_();
  }

  async endQuiz_() {
    if (this.meta.phase === PHASE_RESULTS) return;
    this.meta.phase = PHASE_RESULTS;
    this.meta.deadline = 0;
    this.meta.nextAt = 0;
    this.meta.expiresAt = this.now() + RESULTS_KEEP_MS;
    await this.saveMeta_();
    await this.indexPut_('done');
    for (const [ws, a] of this.authed_()) this.send_(ws, this.resultsMsg_(a));
    await this.armAlarm_();
  }

  // ── Participant answers ──
  async handleAnswer_(ws, att, data) {
    if (this.meta.phase !== PHASE_PLAYING || !this.meta.deadline) return;
    if (att.role !== 'participant') return;
    const p = this.people.get(att.pid);
    if (!p || p.answered) return;
    if (data.index !== this.meta.currentIndex) return;
    const q = this.questions[this.meta.currentIndex];
    const option = Number(data.option);
    if (!q || !Number.isInteger(option) || option < 0 || option >= q.options.length) return;
    const now = this.now();
    if (now > this.meta.deadline + LATE_GRACE_MS) return;
    p.answered = true;
    p.lastOption = option;
    p.lastCorrect = option === q.answer;
    p.lastPoints = 0;
    if (p.lastCorrect) {
      const remaining = clamp_(this.meta.deadline - now, 0, this.meta.durationMs);
      p.lastPoints = BASE_POINTS + Math.round((remaining / this.meta.durationMs) * SPEED_BONUS_MAX);
      p.score += p.lastPoints;
      p.correct = (p.correct || 0) + 1;
      p.streak = (p.streak || 0) + 1;
    } else {
      p.wrong = (p.wrong || 0) + 1;
      p.streak = 0;
    }
    await this.savePerson_(att.pid);
    this.send_(ws, { type: 'answer-ack', index: this.meta.currentIndex, locked: true });
    const online = this.onlineParticipants_();
    const done = online.filter(pid => this.people.get(pid) && this.people.get(pid).answered).length;
    this.sendToHost_({ type: 'answered', count: done, of: online.length });
    // Close the question early once everyone still connected has answered.
    if (online.length && done === online.length) await this.timeUp_();
  }

  // ── Question lifecycle ──
  async sendQuestion_() {
    const q = this.questions[this.meta.currentIndex];
    if (!q) return this.endQuiz_();
    const changed = {};
    for (const [pid, p] of this.people) {
      if (p.answered || p.lastOption !== null || p.lastCorrect !== null || p.lastPoints) {
        Object.assign(p, { answered: false, lastOption: null, lastCorrect: null, lastPoints: 0 });
        changed['p:' + pid] = p;
      }
    }
    await this.putMany_(changed);
    const now = this.now();
    this.meta.startTs = now;
    this.meta.nextAt = 0;
    this.meta.deadline = now + this.meta.durationMs;
    this.meta.expiresAt = now + ROOM_IDLE_MS;
    await this.saveMeta_();
    for (const [ws, a] of this.authed_()) this.send_(ws, this.questionMsg_(q, a.role === 'participant' ? this.people.get(a.pid) : null));
    await this.armAlarm_();
  }

  async timeUp_() {
    if (this.meta.phase !== PHASE_PLAYING || !this.meta.deadline) return;
    this.meta.deadline = 0;
    this.meta.expiresAt = this.now() + ROOM_IDLE_MS;
    if (this.meta.auto) this.meta.nextAt = this.now() + this.meta.revealMs;   // v3.79: runs itself
    await this.saveMeta_();
    // v3.78: everyone in the room who did not answer gets an "incorrect" (unanswered)
    const changed = {};
    for (const [pid, p] of this.people) {
      if (!p.answered) { p.missed = (p.missed || 0) + 1; p.streak = 0; p.lastPoints = 0; changed['p:' + pid] = p; }
    }
    await this.putMany_(changed);
    const q = this.questions[this.meta.currentIndex];
    for (const [ws, a] of this.authed_()) this.send_(ws, this.timeUpMsg_(q, a));
    await this.armAlarm_();
  }

  questionMsg_(q, p) {
    return {
      type: 'question', index: this.meta.currentIndex, total: this.meta.total,
      question: q.question, options: q.options, durationMs: this.meta.durationMs,
      startTime: this.meta.startTs, remainingMs: Math.max(0, this.meta.deadline - this.now()),
      answered: !!(p && p.answered), players: this.participantCount_(),
      yourScore: p ? p.score : null, yourStreak: p ? p.streak || 0 : null,
    };
  }
  timeUpMsg_(q, a) {
    const ranked = this.ranked_();
    const p = a.role === 'participant' ? this.people.get(a.pid) : null;
    const dist = q.options.map(() => 0);
    let answeredCount = 0;
    for (const x of this.people.values()) if (x.answered && x.lastOption !== null && x.lastOption < dist.length) { dist[x.lastOption]++; answeredCount++; }
    return {
      type: 'time-up', index: this.meta.currentIndex, total: this.meta.total,
      answer: q.answer, explanation: q.explanation || null,
      leaderboard: this.boardFor_(ranked, a), dist, answeredCount, players: ranked.length,
      yourAnswer: p ? p.lastOption : null, yourCorrect: p ? !!p.lastCorrect : null,
      yourScore: p ? p.score : null, yourRank: p ? ranked.findIndex(r => r.pid === a.pid) + 1 : null,
      yourPoints: p ? p.lastPoints || 0 : null, yourStreak: p ? p.streak || 0 : null, yourStats: p ? statsOf_(p) : null,
      nextInMs: this.meta.auto && this.meta.nextAt ? Math.max(0, this.meta.nextAt - this.now()) : null,
    };
  }
  resultsMsg_(a) {
    const ranked = this.ranked_();
    const p = a.role === 'participant' ? this.people.get(a.pid) : null;
    const board = this.boardFor_(ranked, a, true);
    return {
      type: 'results', podium: board.slice(0, 3), leaderboard: board, players: ranked.length, total: this.meta.total,
      yourScore: p ? p.score : null, yourRank: p ? ranked.findIndex(r => r.pid === a.pid) + 1 : null, yourStats: p ? statsOf_(p) : null,
    };
  }
  // v3.78: names only for hosts/admins; a student sees their own name and the numbers of everybody else
  // v3.80: hosts/admins also see who is a guest and the guest's email; the host gets every row (results download)
  boardFor_(ranked, a, full) {
    const admin = a.role === 'host' || !!a.admin;
    return ranked.slice(0, full && admin ? HOST_BOARD_MAX : BOARD_MAX).map((r, i) => {
      const row = {
        rank: i + 1, name: admin || r.pid === a.pid ? r.name : null, you: r.pid === a.pid,
        score: r.score, correct: r.correct, incorrect: r.incorrect,
      };
      if (admin) { row.guest = !!r.guest; row.email = r.guest ? r.email : null; }
      return row;
    });
  }

  // ── Alarm: question deadline, sign-in timeout and room clean-up ──
  async armAlarm_(exclude) {
    const st = this.state.storage;
    if (!st || !st.setAlarm) return;
    const times = [];
    if (this.meta.phase === PHASE_PLAYING && this.meta.deadline) times.push(this.meta.deadline);
    if (this.meta.phase === PHASE_PLAYING && this.meta.auto && this.meta.nextAt) times.push(this.meta.nextAt);
    if (this.meta.phase === PHASE_LOBBY && this.meta.scheduledAt) times.push(this.meta.scheduledAt);
    if (this.meta.expiresAt) times.push(this.meta.expiresAt);
    for (const ws of this.sockets_()) {
      if (ws === exclude) continue;
      const a = ws.deserializeAttachment() || {};
      if (!a.pid && a.at && !a.refused && !a.gone) times.push(a.at + AUTH_WINDOW_MS);
    }
    if (!times.length) { if (st.deleteAlarm) await st.deleteAlarm(); return; }
    const t = Math.min(...times);
    if ((await st.getAlarm()) !== t) await st.setAlarm(t);
  }

  async alarm() {
    await this.ready;
    const now = this.now();
    for (const ws of this.sockets_()) {
      const a = ws.deserializeAttachment() || {};
      if (!a.pid && !a.authing && a.at && now - a.at >= AUTH_WINDOW_MS) {
        this.send_(ws, { type: 'auth-failed', message: 'Sign-in timed out.' });
        try { ws.serializeAttachment({ refused: true }); ws.close(4003, 'Sign-in timed out'); } catch {}
      }
    }
    if (this.meta.expiresAt && now >= this.meta.expiresAt) return this.wipe_();
    if (this.meta.phase === PHASE_LOBBY && this.meta.scheduledAt && now >= this.meta.scheduledAt && this.questions.length) {
      await this.begin_(this.questions);                                  // v3.79: scheduled start
    } else if (this.meta.phase === PHASE_PLAYING && this.meta.deadline && now >= this.meta.deadline) {
      await this.timeUp_();
    } else if (this.meta.phase === PHASE_PLAYING && this.meta.auto && !this.meta.deadline && this.meta.nextAt && now >= this.meta.nextAt) {
      this.meta.nextAt = 0;
      this.meta.currentIndex += 1;
      if (this.meta.currentIndex >= this.meta.total) await this.endQuiz_(); else await this.sendQuestion_();
    }
    await this.armAlarm_();
  }

  async wipe_() {
    if (this.meta.code) await this.indexRemove_();
    for (const ws of this.sockets_()) {
      this.send_(ws, { type: 'room-closed', message: 'This live quiz room has closed.' });
      try { ws.serializeAttachment({ refused: true }); ws.close(4000, 'Room closed'); } catch {}
    }
    await this.state.storage.deleteAll();
    try { await this.state.storage.deleteAlarm(); } catch {}
    this.reset_();
  }

  // ── Helpers ──
  ranked_() {
    return [...this.people.entries()]
      .map(([pid, p]) => ({ pid, name: p.name, score: p.score, correct: p.correct || 0, incorrect: (p.wrong || 0) + (p.missed || 0), guest: !!p.guest, email: p.guest ? p.email : null }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }
  // names of joiners/leavers go to admins only (v3.78)
  notify_(msg, excludeWs) {
    for (const [ws, a] of this.authed_(excludeWs)) {
      const admin = a.role === 'host' || !!a.admin;
      this.send_(ws, admin ? msg : Object.assign({}, msg, { name: undefined }));
    }
  }
  sendRoster_(ws) {
    const online = new Set(this.onlineParticipants_());
    this.send_(ws, {
      type: 'roster',
      participants: this.ranked_().filter(r => online.has(r.pid)).map(r => Object.assign(boardRow_(r), { guest: r.guest, email: r.email })),
    });
  }
  sendRosterToHost_(exclude) {
    for (const [ws, a] of this.authed_(exclude)) if (a.role === 'host') this.sendRoster_(ws);
  }
  sendToHost_(msg) {
    for (const [ws, a] of this.authed_()) if (a.role === 'host') this.send_(ws, msg);
  }
  send_(ws, msg) {
    if (!ws) return;
    try { ws.send(JSON.stringify(msg)); } catch {}
  }
  broadcast_(msg, excludeWs) {
    const payload = JSON.stringify(msg);
    for (const [ws] of this.authed_(excludeWs)) {
      try { ws.send(payload); } catch {}
    }
  }
}

// ── Session check against the Apps Script backend ──
// getProfile validates email + token (and the v3.51 session expiry); the
// admin-only diagnose report is returned with `sheets` only for admins.
export async function verifySession_(env, email, token, wantAdmin, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const base = (env && env.UPSTREAM_URL) || API_FALLBACK_;
  const call = async (type) => {
    const url = base + '?' + new URLSearchParams({ type, email, token }).toString();
    try {
      const r = await doFetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
      return JSON.parse(await r.text());
    } catch (e) {
      return { success: false, message: 'The sign-in service did not answer — please try again.' };
    }
  };
  const p = await call('getProfile');
  if (!p || !p.success || !p.profile) {
    return { ok: false, expired: !!(p && p.sessionExpired), message: (p && p.message) || 'Sign-in failed.' };
  }
  // v3.78: the profile says whether this account is an admin (players too: admins see names)
  let isAdmin = !!(p.profile.accessAdmin || p.profile.role === 'Admin');
  if (wantAdmin && !isAdmin) {
    const d = await call('diagnose');
    isAdmin = !!(d && d.success && d.sheets);
  }
  return { ok: true, name: p.profile.fullName || email.split('@')[0], isAdmin, liveLocked: !!p.profile.liveLocked };
}

// ── pure helpers (exported for unit testing) ──
export async function pidOf_(email) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('aushadhi-live:' + email));
  return [...new Uint8Array(d)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}
function qkey_(i) { return 'q:' + String(i).padStart(4, '0'); }
function boardRow_(r) { return { name: r.name, score: r.score }; }
function statsOf_(p) { return { correct: p.correct || 0, incorrect: (p.wrong || 0) + (p.missed || 0), wrong: p.wrong || 0, unanswered: p.missed || 0 }; }
export function json_(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
export function randId_(n) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  for (let i = 0; i < n; i++) s += chars[a[i] % chars.length];
  return s;
}
function cleanTitle_(t) { return String(t || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80); }
export function sanitizeName_(raw) {
  const s = String(raw).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
  return s || 'Anonymous';
}
export function cleanQuestions_(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_QUESTIONS).map(normalizeQuestion_)
    .filter(q => q.question && q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length);
}
export function normalizeQuestion_(q) {
  q = q || {};
  return {
    question: String(q.question || '').slice(0, 500),
    options: Array.isArray(q.options) ? q.options.slice(0, 6).map(o => String(o).slice(0, 300)) : [],
    answer: Number(q.answer) | 0,
    explanation: q.explanation ? String(q.explanation).slice(0, 1000) : null,
  };
}
export function clamp_(v, min, max) { return Math.max(min, Math.min(max, v)); }
export const LiveRoomConfig = { BASE_POINTS, SPEED_BONUS_MAX, DEFAULT_QUESTION_MS, ROOM_IDLE_MS, EMPTY_GRACE_MS, RESULTS_KEEP_MS, AUTH_WINDOW_MS, MAX_QUESTIONS };
export { API_FALLBACK_ };
