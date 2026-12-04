/**
 * LiveRoom — Cloudflare Durable Object for the Aushadhi live quiz (v3.50).
 *
 * One LiveRoom instance = one live quiz session (a "room"). The room code IS
 * the Durable Object name (env.LIVE_ROOM.idFromName(roomCode)), so every
 * client that knows the code routes to the same instance.
 *
 * Transport: hibernatable WebSockets (state.acceptWebSocket + the
 * webSocketMessage/Close/Error handlers). Room state (roster, questions,
 * scores, phase) lives in memory for the life of the active session and is
 * discarded when the room empties — no PII is persisted to durable storage,
 * which is the desired behaviour for a live quiz.
 *
 * Phase machine: lobby → playing → results.
 *
 * Scoring: correct answer = BASE_POINTS (200) + speed bonus (up to 800,
 * scaled by remaining time). Max 1000 per question.
 *
 * Message protocol (JSON over WebSocket):
 *   Client → Server: start {questions, durationMs} | answer {index, option}
 *                   | next | end | leave | ping
 *   Server → Client: joined {sessionId, role, phase, ...}
 *                   | participant-joined {name, count} | participant-left {name, count}
 *                   | host-left | roster {participants}
 *                   | question {index, total, question, options, durationMs, startTime}
 *                   | time-up {index, answer, explanation, leaderboard}
 *                   | answer-ack {index, correct, answer, yourScore}
 *                   | results {podium, leaderboard}
 *                   | error {message} | pong
 */

const PHASE_LOBBY = 'lobby';
const PHASE_PLAYING = 'playing';
const PHASE_RESULTS = 'results';

const DEFAULT_QUESTION_MS = 30000;
const BASE_POINTS = 200;
const SPEED_BONUS_MAX = 800;

export class LiveRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    /** @type {Map<string, {ws:object|null, name:string, role:'host'|'participant', score:number, answered:boolean, lastOption:number|null, lastCorrect:boolean|null}>} */
    this.sessions = new Map();
    this.hostId = null;
    this.questions = [];
    this.currentIndex = -1;
    this.phase = PHASE_LOBBY;
    this.questionDurationMs = DEFAULT_QUESTION_MS;
    this.questionStartTs = 0;
    this.questionTimer = null;
  }

  // ── HTTP fetch: health/info + WebSocket upgrade ──
  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') === 'websocket') {
      return this.connect_(request, url);
    }
    if (url.pathname.endsWith('/info')) {
      return json_({
        phase: this.phase,
        participants: this.participantCount_(),
        hostPresent: !!this.hostId,
        currentIndex: this.currentIndex,
        total: this.questions.length,
      });
    }
    return json_({ error: 'not found' }, 404);
  }

  // ── WebSocket connect ──
  async connect_(request, url) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const sessionId = randId_(8);
    const role = (url.searchParams.get('role') || 'participant') === 'host' ? 'host' : 'participant';
    const name = sanitizeName_(url.searchParams.get('name') || 'Anonymous');

    this.state.acceptWebSocket(server);
    server.serializeAttachment({ sessionId, role, name });

    if (role === 'host') {
      if (this.hostId) {
        // A host already exists — demote this connection to participant.
        server.serializeAttachment({ sessionId, role: 'participant', name });
        this.addParticipant_(sessionId, server, name);
        this.send_(server, { type: 'error', message: 'A host is already in this room; joining as participant.' });
      } else {
        this.hostId = sessionId;
        this.sessions.set(sessionId, { ws: server, name, role: 'host', score: 0, answered: false, lastOption: null, lastCorrect: null });
        this.send_(server, {
          type: 'joined', sessionId, role: 'host', phase: this.phase,
          currentIndex: this.currentIndex, total: this.questions.length,
          participantCount: this.participantCount_(),
        });
        this.sendRoster_(server);
      }
    } else {
      this.addParticipant_(sessionId, server, name);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  addParticipant_(sessionId, ws, name) {
    // Reconnect by name: if a participant session with this name exists AND its
    // ws is null (truly disconnected), revive it with the new socket so the
    // candidate keeps their score and current question state. If a live socket
    // already holds that name, fall through and create a fresh session instead
    // of hijacking the active connection.
    const existing = this.findSessionByName_(name);
    if (existing && this.phase !== PHASE_RESULTS) {
      const s = this.sessions.get(existing.sessionId);
      if (!s.ws) {
        s.ws = ws;
      this.send_(ws, {
        type: 'joined', sessionId: existing.sessionId, role: 'participant', phase: this.phase,
        currentIndex: this.currentIndex, total: this.questions.length,
        participantCount: this.participantCount_(), yourScore: s.score,
      });
      if (this.phase === PHASE_PLAYING) {
        const q = this.questions[this.currentIndex];
        if (q) {
          const remaining = Math.max(0, this.questionStartTs + this.questionDurationMs - Date.now());
          this.send_(ws, {
            type: 'question', index: this.currentIndex, total: this.questions.length,
            question: q.question, options: q.options, durationMs: this.questionDurationMs,
            startTime: this.questionStartTs, remainingMs: remaining,
          });
        }
      }
      return;
      }
    }
    this.sessions.set(sessionId, { ws, name, role: 'participant', score: 0, answered: false, lastOption: null, lastCorrect: null });
    this.broadcast_({ type: 'participant-joined', name, count: this.participantCount_() }, ws);
    this.send_(ws, {
      type: 'joined', sessionId, role: 'participant', phase: this.phase,
      currentIndex: this.currentIndex, total: this.questions.length,
      participantCount: this.participantCount_(),
    });
  }

  // ── Hibernatable WebSocket handlers ──
  async webSocketMessage(ws, msg) {
    let data;
    try { data = JSON.parse(msg); } catch { return; }
    const att = ws.deserializeAttachment();
    if (!att) return;
    switch (data.type) {
      case 'start':   this.handleStart_(att, data); break;
      case 'answer':  this.handleAnswer_(att, data); break;
      case 'next':    this.handleNext_(att); break;
      case 'end':     this.handleEnd_(att); break;
      case 'leave':   try { ws.close(1000, 'leave'); } catch {} break;
      case 'ping':    this.send_(ws, { type: 'pong' }); break;
      default:        this.send_(ws, { type: 'error', message: 'unknown message: ' + data.type });
    }
  }

  async webSocketClose(ws) { this.removeSocket_(ws); }
  async webSocketError(ws, err) { console.error('LiveRoom ws error:', err); this.removeSocket_(ws); }

  removeSocket_(ws) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    if (att.role === 'host') {
      if (this.hostId === att.sessionId) {
        this.hostId = null;
        this.broadcast_({ type: 'host-left' });
      }
    } else {
      const s = this.sessions.get(att.sessionId);
      if (s) {
        s.ws = null; // drop the socket ref but keep the session (reconnect-by-name)
        this.broadcast_({ type: 'participant-left', name: s.name, count: this.participantCount_() });
      }
    }
  }

  // ── Host actions ──
  handleStart_(att, data) {
    const ws = this.findWs_(att.sessionId);
    if (att.role !== 'host') return this.send_(ws, { type: 'error', message: 'only the host can start' });
    if (this.phase !== PHASE_LOBBY) return this.send_(ws, { type: 'error', message: 'quiz already started' });
    const qs = Array.isArray(data.questions) ? data.questions : [];
    if (!qs.length) return this.send_(ws, { type: 'error', message: 'no questions provided' });
    this.questions = qs.map(normalizeQuestion_);
    this.questionDurationMs = clamp_(Number(data.durationMs) || DEFAULT_QUESTION_MS, 5000, 120000);
    this.phase = PHASE_PLAYING;
    this.currentIndex = 0;
    for (const s of this.sessions.values()) {
      if (s.role === 'participant') { s.score = 0; s.answered = false; s.lastOption = null; s.lastCorrect = null; }
    }
    this.sendQuestion_();
  }

  handleNext_(att) {
    if (att.role !== 'host') return;
    if (this.phase !== PHASE_PLAYING) return;
    this.currentIndex += 1;
    if (this.currentIndex >= this.questions.length) { this.endQuiz_(); return; }
    this.sendQuestion_();
  }

  handleEnd_(att) {
    if (att.role !== 'host') return;
    this.endQuiz_();
  }

  endQuiz_() {
    if (this.phase === PHASE_RESULTS) return;
    if (this.questionTimer) { clearTimeout(this.questionTimer); this.questionTimer = null; }
    this.phase = PHASE_RESULTS;
    const lb = this.leaderboard_();
    this.broadcast_({ type: 'results', podium: lb.slice(0, 3), leaderboard: lb });
  }

  // ── Participant answers ──
  handleAnswer_(att, data) {
    if (this.phase !== PHASE_PLAYING) return;
    const s = this.sessions.get(att.sessionId);
    if (!s || s.role !== 'participant' || s.answered) return;
    const option = Number(data.option);
    if (data.index !== this.currentIndex) return;
    const q = this.questions[this.currentIndex];
    if (!q || option < 0 || option >= q.options.length) return;
    s.answered = true;
    s.lastOption = option;
    const correct = option === q.answer;
    s.lastCorrect = correct;
    if (correct) {
      const elapsed = Date.now() - this.questionStartTs;
      const remaining = Math.max(0, this.questionDurationMs - elapsed);
      s.score += BASE_POINTS + Math.round((remaining / this.questionDurationMs) * SPEED_BONUS_MAX);
    }
    this.send_(s.ws, { type: 'answer-ack', index: this.currentIndex, correct, answer: q.answer, yourScore: s.score });
    // Early advance once every participant has answered.
    const participants = [...this.sessions.values()].filter(x => x.role === 'participant');
    if (participants.length > 0 && participants.every(x => x.answered)) {
      this.timeUp_();
    }
  }

  // ── Question lifecycle ──
  sendQuestion_() {
    const q = this.questions[this.currentIndex];
    if (!q) { this.endQuiz_(); return; }
    for (const s of this.sessions.values()) {
      if (s.role === 'participant') { s.answered = false; s.lastOption = null; s.lastCorrect = null; }
    }
    this.questionStartTs = Date.now();
    this.broadcast_({
      type: 'question',
      index: this.currentIndex,
      total: this.questions.length,
      question: q.question,
      options: q.options,
      durationMs: this.questionDurationMs,
      startTime: this.questionStartTs,
    });
    if (this.questionTimer) clearTimeout(this.questionTimer);
    this.questionTimer = setTimeout(() => this.timeUp_(), this.questionDurationMs);
  }

  timeUp_() {
    if (this.phase !== PHASE_PLAYING) return;
    if (this.questionTimer) { clearTimeout(this.questionTimer); this.questionTimer = null; }
    const q = this.questions[this.currentIndex];
    this.broadcast_({
      type: 'time-up',
      index: this.currentIndex,
      answer: q.answer,
      explanation: q.explanation || null,
      leaderboard: this.leaderboard_(),
    });
  }

  // ── Helpers ──
  participantCount_() {
    let n = 0;
    for (const s of this.sessions.values()) if (s.role === 'participant' && s.ws) n++;
    return n;
  }
  findSessionByName_(name) {
    for (const [id, s] of this.sessions) {
      if (s.role === 'participant' && s.name === name) return { sessionId: id };
    }
    return null;
  }
  findWs_(sessionId) {
    const s = this.sessions.get(sessionId);
    if (s && s.ws) return s.ws;
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.sessionId === sessionId) return ws;
    }
    return null;
  }
  leaderboard_() {
    return [...this.sessions.values()]
      .filter(s => s.role === 'participant')
      .map(s => ({ name: s.name, score: s.score }))
      .sort((a, b) => b.score - a.score);
  }
  sendRoster_(ws) {
    this.send_(ws, {
      type: 'roster',
      participants: [...this.sessions.values()]
        .filter(s => s.role === 'participant')
        .map(s => ({ name: s.name, score: s.score })),
    });
  }
  send_(ws, msg) {
    if (!ws) return;
    try { ws.send(JSON.stringify(msg)); } catch {}
  }
  broadcast_(msg, excludeWs) {
    const payload = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) {
      if (ws === excludeWs) continue;
      try { ws.send(payload); } catch {}
    }
  }
}

// ── pure helpers (exported for unit testing) ──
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
export function sanitizeName_(raw) {
  const s = String(raw).trim().slice(0, 40);
  return s || 'Anonymous';
}
export function normalizeQuestion_(q) {
  return {
    question: String(q.question || '').slice(0, 500),
    options: Array.isArray(q.options) ? q.options.map(o => String(o).slice(0, 300)) : [],
    answer: Number(q.answer) | 0,
    explanation: q.explanation ? String(q.explanation).slice(0, 1000) : null,
  };
}
export function clamp_(v, min, max) { return Math.max(min, Math.min(max, v)); }
export const LiveRoomConfig = { BASE_POINTS, SPEED_BONUS_MAX, DEFAULT_QUESTION_MS };
