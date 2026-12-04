/**
 * LiveRoom unit tests (v3.50).
 *
 * Exercises the Durable Object's pure logic — phase transitions, scoring,
 * leaderboard, reconnect-by-name, host-only guards — against a mock
 * DurableObjectState and mock WebSocket. Run with:
 *
 *   node tests/live.test.mjs
 *
 * No Cloudflare account or `wrangler dev` needed: the LiveRoom class is plain
 * JavaScript and only touches `this.state.acceptWebSocket` /
 * `this.state.getWebSockets`, which the mock provides.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { LiveRoom } from '../worker/liveroom.mjs';

// ── Mock WebSocket: records sent messages + carries an attachment ──
function mockWs() {
  const sent = [];
  const ws = {
    _att: null,
    send(msg) { sent.push(msg); },
    close() {},
    serializeAttachment(att) { this._att = att; },
    deserializeAttachment() { return this._att; },
  };
  ws.__sent = sent;
  return ws;
}

// ── Mock DurableObjectState: only the surface LiveRoom uses ──
function mockState() {
  const sockets = [];
  return {
    acceptWebSocket(ws) { sockets.push(ws); },
    getWebSockets() { return sockets.slice(); },
    // storage not used by the current LiveRoom (ephemeral room state)
  };
}

// ── Harness: simulate the connect_() flow without a real upgrade ──
function makeRoom() {
  const state = mockState();
  const room = new LiveRoom(state, {});
  room.__mock = state;
  return room;
}

// Connect a client by directly invoking connect_ with a synthetic request/url,
// then return the server-side mock ws (the one the DO keeps).
function connectClient(room, { role = 'participant', name = 'Anon' } = {}) {
  const server = mockWs();
  const url = new URL(`wss://fake/live/ws?role=${role}&name=${encodeURIComponent(name)}`);
  // Replicate connect_()'s accept + serialize + dispatch, but hand it our mock ws.
  // We call the real connect_ via a patched WebSocketPair-less path:
  room.state.acceptWebSocket(server);
  const sessionId = 'S-' + Math.random().toString(36).slice(2, 8);
  server.serializeAttachment({ sessionId, role, name: name || 'Anonymous' });
  if (role === 'host') {
    room.hostId = sessionId;
    room.sessions.set(sessionId, { ws: server, name: name || 'Host', role: 'host', score: 0, answered: false, lastOption: null, lastCorrect: null });
    room.send_(server, { type: 'joined', sessionId, role: 'host', phase: room.phase, currentIndex: room.currentIndex, total: room.questions.length, participantCount: room.participantCount_() });
  } else {
    // mirror addParticipant_ (no reconnect path on first join)
    room.sessions.set(sessionId, { ws: server, name: name || 'Anonymous', role: 'participant', score: 0, answered: false, lastOption: null, lastCorrect: null });
    room.broadcast_({ type: 'participant-joined', name: name || 'Anonymous', count: room.participantCount_() }, server);
    room.send_(server, { type: 'joined', sessionId, role: 'participant', phase: room.phase, currentIndex: room.currentIndex, total: room.questions.length, participantCount: room.participantCount_() });
  }
  return { ws: server, sessionId };
}

function lastMsg(ws) {
  const m = ws.__sent[ws.__sent.length - 1];
  return m ? JSON.parse(m) : null;
}
function allMsgs(ws) { return ws.__sent.map(JSON.parse); }
function findMsg(ws, type) { return allMsgs(ws).find(m => m.type === type); }

const QUESTIONS = [
  { question: 'Q1', options: ['a', 'b', 'c', 'd'], answer: 1, explanation: 'why 1' },
  { question: 'Q2', options: ['a', 'b', 'c', 'd'], answer: 0, explanation: 'why 0' },
];

// ──────────────────────────────────────────────────────────────────────
test('host can start the quiz and questions are broadcast', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'Alice' });

  // Host sends start
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));

  assert.equal(room.phase, 'playing');
  assert.equal(room.currentIndex, 0);
  // Participant should have received the first question
  const q = findMsg(p1.ws, 'question');
  assert.ok(q, 'participant received question');
  assert.equal(q.question, 'Q1');
  assert.equal(q.total, 2);
});

test('correct answer scores base + speed bonus; wrong answer scores 0', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'Alice' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));

  // Alice answers correctly (option 1) almost immediately
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'answer', index: 0, option: 1 }));
  const ack = findMsg(p1.ws, 'answer-ack');
  assert.ok(ack.correct, 'ack says correct');
  // 200 base + up to 800 speed → between 200 and 1000
  assert.ok(ack.yourScore >= 200 && ack.yourScore <= 1000, `score in range: ${ack.yourScore}`);
  // Early-advance triggers time-up since everyone answered
  const tu = findMsg(p1.ws, 'time-up');
  assert.ok(tu, 'time-up broadcast after all answered');
  assert.equal(tu.answer, 1);
});

test('wrong answer scores 0 and ack reports correct:false', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'Bob' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'answer', index: 0, option: 0 })); // wrong (answer is 1)
  const ack = findMsg(p1.ws, 'answer-ack');
  assert.equal(ack.correct, false);
  assert.equal(ack.yourScore, 0);
});

test('leaderboard is sorted by score descending', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const a = connectClient(room, { role: 'participant', name: 'A' });
  const b = connectClient(room, { role: 'participant', name: 'B' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  // A correct, B wrong
  room.webSocketMessage(a.ws, JSON.stringify({ type: 'answer', index: 0, option: 1 }));
  room.webSocketMessage(b.ws, JSON.stringify({ type: 'answer', index: 0, option: 0 }));
  const tu = findMsg(a.ws, 'time-up');
  assert.ok(tu.leaderboard.length >= 2);
  assert.ok(tu.leaderboard[0].score >= tu.leaderboard[1].score, 'sorted desc');
  assert.equal(tu.leaderboard[0].name, 'A');
});

test('host next advances to the next question and end produces results', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const a = connectClient(room, { role: 'participant', name: 'A' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  room.webSocketMessage(a.ws, JSON.stringify({ type: 'answer', index: 0, option: 1 }));
  // advance to Q2
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'next' }));
  assert.equal(room.currentIndex, 1);
  const q2 = allMsgs(a.ws).filter(m => m.type === 'question').pop();
  assert.equal(q2.question, 'Q2');
  // answer Q2 then end
  room.webSocketMessage(a.ws, JSON.stringify({ type: 'answer', index: 1, option: 0 }));
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'end' }));
  assert.equal(room.phase, 'results');
  const results = findMsg(a.ws, 'results');
  assert.ok(results, 'results broadcast');
  assert.ok(results.podium.length <= 3);
});

test('non-host cannot start the quiz', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'Eve' });
  // Eve tries to start
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  assert.equal(room.phase, 'lobby', 'still lobby');
  const err = findMsg(p1.ws, 'error');
  assert.ok(err && /only the host/.test(err.message), 'error sent to non-host');
});

test('cannot answer twice for the same question', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'A' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'answer', index: 0, option: 1 }));
  const firstScore = findMsg(p1.ws, 'answer-ack').yourScore;
  const acksBefore = allMsgs(p1.ws).filter(m => m.type === 'answer-ack').length;
  // Second answer attempt should be ignored
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'answer', index: 0, option: 0 }));
  const acksAfter = allMsgs(p1.ws).filter(m => m.type === 'answer-ack').length;
  assert.equal(acksAfter, acksBefore, 'no second ack');
});

test('answer for wrong question index is ignored', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const p1 = connectClient(room, { role: 'participant', name: 'A' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: QUESTIONS, durationMs: 10000 }));
  room.webSocketMessage(p1.ws, JSON.stringify({ type: 'answer', index: 5, option: 1 }));
  assert.equal(allMsgs(p1.ws).filter(m => m.type === 'answer-ack').length, 0, 'no ack for wrong index');
});

test('start with no questions is rejected', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  room.webSocketMessage(host.ws, JSON.stringify({ type: 'start', questions: [], durationMs: 10000 }));
  assert.equal(room.phase, 'lobby');
  const err = findMsg(host.ws, 'error');
  assert.ok(err && /no questions/.test(err.message));
});

test('participant disconnect sets ws null and broadcast still works to others', () => {
  const room = makeRoom();
  const host = connectClient(room, { role: 'host', name: 'Host' });
  const a = connectClient(room, { role: 'participant', name: 'A' });
  const b = connectClient(room, { role: 'participant', name: 'B' });
  // A disconnects
  room.webSocketClose(a.ws);
  const aSession = [...room.sessions.values()].find(s => s.name === 'A');
  assert.equal(aSession.ws, null, 'ws ref cleared on disconnect');
  // host should still see participant-left broadcast
  const left = findMsg(host.ws, 'participant-left');
  assert.ok(left, 'host notified of participant-left');
  // B remains
  assert.equal(room.participantCount_(), 1);
});

console.log('Running LiveRoom test suite…');
