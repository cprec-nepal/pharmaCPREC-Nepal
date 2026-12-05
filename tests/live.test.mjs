/**
 * LiveRoom unit tests (v3.54).
 *
 * Drives the real Durable Object code (accept_ → webSocketMessage → alarm)
 * against a mock DurableObjectState with working storage + alarms and mock
 * WebSockets. `hibernate()` throws the object away and builds a new one on the
 * same state — exactly what Cloudflare does to an idle hibernatable Durable
 * Object — to prove the room survives it.
 *
 *   node --test tests/live.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { LiveRoom, LiveRoomConfig, verifySession_, normalizeQuestion_, API_FALLBACK_, INDEX_NAME } from '../worker/liveroom.mjs';
import { readFileSync } from 'node:fs';

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

// ── Mock storage (Durable Object storage API subset) ──
function mockStorage() {
  const m = new Map();
  let alarmAt = null;
  return {
    _map: m,
    get alarmAt() { return alarmAt; },
    async get(k) { return clone(m.get(k)); },
    async put(k, v) {
      if (typeof k === 'object') { const keys = Object.keys(k); assert.ok(keys.length <= 128, 'put() ≤ 128 keys'); for (const kk of keys) m.set(kk, clone(k[kk])); }
      else m.set(k, clone(v));
    },
    async delete(k) { return m.delete(k); },
    async list({ prefix = '' } = {}) {
      return new Map([...m.keys()].filter(k => k.startsWith(prefix)).sort().map(k => [k, clone(m.get(k))]));
    },
    async deleteAll() { m.clear(); },
    async setAlarm(t) { alarmAt = t; },
    async getAlarm() { return alarmAt; },
    async deleteAlarm() { alarmAt = null; },
  };
}

// ── Mock WebSocket: records sent messages, carries a (serialised) attachment ──
function mockWs() {
  const ws = {
    _att: null, closed: false, closeCode: null, __sent: [],
    send(msg) { if (this.closed) throw new Error('closed'); this.__sent.push(msg); },
    close(code) { if (!this.closed) { this.closed = true; this.closeCode = code; } },
    serializeAttachment(att) { this._att = clone(att); },
    deserializeAttachment() { return clone(this._att); },
  };
  return ws;
}

function mockState() {
  const sockets = [];
  return {
    storage: mockStorage(),
    acceptWebSocket(ws) { sockets.push(ws); },
    getWebSockets() { return sockets.filter(s => !s.closed); },
    blockConcurrencyWhile(fn) { return fn(); },
  };
}

// Fake Apps Script session check: token must be 'tok-<email>'.
const USERS = {
  'admin@cprecnepal.org.np': { name: 'Admin One', admin: true },
  'admin2@cprecnepal.org.np': { name: 'Admin Two', admin: true },
  'sita@example.com': { name: 'Sita Sharma', admin: false },
  'ram@example.com': { name: 'Ram Thapa', admin: false },
  'hari@example.com': { name: 'Hari KC', admin: false },
  'locked@example.com': { name: 'Locked Student', admin: false, liveLocked: true },
};
const verifyCalls = [];
async function fakeVerify(email, token, wantAdmin) {
  verifyCalls.push({ email, wantAdmin });
  const u = USERS[email];
  if (!u) return { ok: false, message: 'User not found' };
  if (token === 'expired') return { ok: false, expired: true, message: 'Your session has expired — please sign in again.' };
  if (token !== 'tok-' + email) return { ok: false, message: 'Unauthorized' };
  return { ok: true, name: u.name, isAdmin: u.admin, liveLocked: !!u.liveLocked };
}

let T = 1_700_000_000_000;
async function makeRoom() {
  const state = mockState();
  const env = { __verifyForTests: fakeVerify };
  const room = new LiveRoom(state, env);
  room.now = () => T;
  await room.ready;
  return room;
}
// Cloudflare evicted the idle object; the next event builds a fresh one on the same state.
async function hibernate(room) {
  const fresh = new LiveRoom(room.state, room.env);
  fresh.now = () => T;
  await fresh.ready;
  return fresh;
}

async function connect(room, email, { role = 'participant', token, code } = {}) {
  const ws = mockWs();
  room.state.acceptWebSocket(ws);
  await room.accept_(ws, role, code);
  await room.webSocketMessage(ws, JSON.stringify({ type: 'auth', email, token: token === undefined ? 'tok-' + email : token }));
  return ws;
}
const msgs = (ws) => ws.__sent.map(JSON.parse);
const last = (ws, type) => msgs(ws).filter(m => !type || m.type === type).at(-1);
const send = (room, ws, obj) => room.webSocketMessage(ws, JSON.stringify(obj));
const clear = (...wss) => wss.forEach(w => { w.__sent.length = 0; });

const QUESTIONS = [
  { question: 'Q1', options: ['a', 'b', 'c', 'd'], answer: 1, explanation: 'why 1' },
  { question: 'Q2', options: ['a', 'b', 'c', 'd'], answer: 0, explanation: 'why 0' },
  { question: 'Q3', options: ['a', 'b', 'c', 'd'], answer: 3 },
];

// ──────────────────────────────────────────────────────────────────────
test('nothing works before sign-in; bad and expired tokens are refused', async () => {
  const room = await makeRoom();
  const ws = mockWs(); room.state.acceptWebSocket(ws);
  await room.accept_(ws, 'participant');
  assert.equal(last(ws).type, 'hello');
  await send(room, ws, { type: 'answer', index: 0, option: 1 });
  assert.match(last(ws, 'error').message, /Sign in first/);

  const bad = await connect(room, 'sita@example.com', { token: 'wrong' });
  assert.equal(last(bad, 'auth-failed').message, 'Unauthorized');
  assert.equal(bad.closeCode, 4003);

  const exp = await connect(room, 'sita@example.com', { token: 'expired' });
  assert.equal(last(exp, 'auth-failed').sessionExpired, true);

  const none = await connect(room, 'nobody@example.com');
  assert.equal(last(none, 'auth-failed').message, 'User not found');
});

test('display name comes from the profile, not from the client', async () => {
  const room = await makeRoom();
  const ws = await connect(room, 'Sita@Example.com '.trim().toLowerCase());
  const j = last(ws, 'joined');
  assert.equal(j.role, 'participant');
  assert.equal(j.name, 'Sita Sharma');
});

test('only admins can host', async () => {
  const room = await makeRoom();
  const ws = await connect(room, 'sita@example.com', { role: 'host' });
  assert.match(last(ws, 'auth-failed').message, /Only admins can host/);
  assert.equal(verifyCalls.at(-1).wantAdmin, true);
  const h = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  assert.equal(last(h, 'joined').role, 'host');
});

test('premium Live Quiz: a player without access is refused with a clear message (v3.59)', async () => {
  const room = await makeRoom();
  const ws = await connect(room, 'locked@example.com');
  assert.match(last(ws, 'auth-failed').message, /Live Quiz is premium/);
  assert.equal(ws.closeCode, 4003);
  const ok = await connect(room, 'sita@example.com');
  assert.equal(last(ok, 'joined').role, 'participant');
  const v = await verifySession_({}, 'x@y.z', 't', false, async () => ({ text: async () => JSON.stringify({ success: true, profile: { fullName: 'X', liveLocked: true } }) }));
  assert.equal(v.liveLocked, true);
});

test('v3.81: a second admin who opens the room as host is co-host (same controls); players are told only when no host is left', async () => {
  const room = await makeRoom();
  const h1 = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  const h2 = await connect(room, 'admin2@cprecnepal.org.np', { role: 'host' });
  assert.equal(last(h2, 'joined').role, 'host');
  assert.match(last(h2, 'joined').notice, /co-host/);
  assert.equal(last(sita, 'host-back'), undefined, 'no "host is back" while a host was there');
  assert.equal(last(h2, 'roster').participants.length, 1, 'co-host sees the players');
  await send(room, h2, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  assert.equal(last(sita, 'question').question, 'Q1', 'co-host can start');
  h1.close(1000); await room.webSocketClose(h1);
  assert.equal(last(sita, 'host-left'), undefined, 'co-host still there → players not told the host left');
  await send(room, h2, { type: 'end' });
  assert.ok(last(h2, 'results'), 'co-host can end');
  await room.webSocketClose(h2); h2.close(1000);
  assert.ok(last(sita, 'host-left'), 'last host gone → players told');
  const stu = await connect(room, 'ram@example.com', { role: 'host' });
  assert.match(last(stu, 'auth-failed').message, /Only admins/, 'students can never co-host');
  h1.close(1000); await room.webSocketClose(h1);
  const h3 = await connect(room, 'admin2@cprecnepal.org.np', { role: 'host' });
  assert.equal(last(h3, 'joined').role, 'host');
});

test('full game: scoring, answer kept secret until time-up, per-player results', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  const ram = await connect(room, 'ram@example.com');
  assert.deepEqual(last(host, 'roster').participants.map(p => p.name).sort(), ['Ram Thapa', 'Sita Sharma']);

  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  const q = last(sita, 'question');
  assert.equal(q.question, 'Q1');
  assert.equal(q.answer, undefined, 'question does not carry the answer');
  assert.equal(q.remainingMs, 30000);
  assert.equal(room.state.storage.alarmAt, T + 30000, 'deadline alarm armed');

  T += 10000;                                         // 20 s left → 200 + round(20/30*800)=733
  await send(room, sita, { type: 'answer', index: 0, option: 1 });
  const ack = last(sita, 'answer-ack');
  assert.equal(ack.locked, true);
  assert.equal(ack.answer, undefined, 'receipt does not reveal the correct option');
  assert.equal(ack.correct, undefined);
  assert.deepEqual(last(host, 'answered'), { type: 'answered', count: 1, of: 2 });

  await send(room, ram, { type: 'answer', index: 0, option: 2 });   // everyone answered → early time-up
  const tu = last(sita, 'time-up');
  assert.equal(tu.answer, 1);
  assert.equal(tu.yourCorrect, true);
  assert.equal(tu.yourScore, 733);
  assert.equal(tu.yourRank, 1);
  assert.equal(last(ram, 'time-up').yourCorrect, false);
  assert.equal(last(ram, 'time-up').yourRank, 2);
  assert.equal(last(host, 'time-up').yourScore, null);

  await send(room, host, { type: 'end' });
  const r = last(ram, 'results');
  // v3.78: a student sees numbers for everybody and a name only on their own row
  assert.deepEqual(r.podium, [
    { rank: 1, name: null, you: false, score: 733, correct: 1, incorrect: 0 },
    { rank: 2, name: 'Ram Thapa', you: true, score: 0, correct: 0, incorrect: 1 },
  ]);
  assert.equal(r.yourRank, 2);
  assert.equal(r.players, 2);
  assert.equal(r.total, 3);
  assert.deepEqual(r.yourStats, { correct: 0, incorrect: 1, wrong: 1, unanswered: 0 });
  for (const row of r.leaderboard) assert.deepEqual(Object.keys(row).sort(), ['correct', 'incorrect', 'name', 'rank', 'score', 'you'], 'no ids or emails on the board');
  assert.ok(!JSON.stringify(r).includes('Sita'), "another student's name never reaches a student");
  assert.deepEqual(last(sita, 'results').leaderboard.map(x => x.name), ['Sita Sharma', null]);
  assert.deepEqual(last(host, 'results').leaderboard.map(x => x.name), ['Sita Sharma', 'Ram Thapa'], 'the host sees every name');
  assert.equal(last(host, 'results').yourStats, null);
});

test('v3.78: names only for admins; correct / incorrect / unanswered counted; answer spread', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  const ram = await connect(room, 'ram@example.com');
  const adm = await connect(room, 'admin2@cprecnepal.org.np');           // an admin playing as a participant
  assert.equal(last(adm, 'joined').admin, true);
  assert.equal(last(sita, 'joined').admin, false);
  assert.equal(last(sita, 'participant-joined').name, undefined, 'students are not told who joined');
  assert.equal(last(sita, 'participant-joined').count, 3);
  assert.equal(last(adm, 'participant-joined'), undefined);
  assert.equal(last(host, 'participant-joined').name, 'Admin Two');

  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, sita, { type: 'answer', index: 0, option: 1 });       // right, 1000
  await send(room, ram, { type: 'answer', index: 0, option: 2 });        // wrong
  T += 30000; await room.alarm();                                        // admin2 never answers
  let tu = last(sita, 'time-up');
  assert.deepEqual(tu.dist, [0, 1, 1, 0]);
  assert.equal(tu.answeredCount, 2);
  assert.equal(tu.total, 3);
  assert.equal(tu.yourPoints, 1000);
  assert.equal(tu.yourStreak, 1);
  assert.deepEqual(tu.yourStats, { correct: 1, incorrect: 0, wrong: 0, unanswered: 0 });
  assert.deepEqual(last(adm, 'time-up').yourStats, { correct: 0, incorrect: 1, wrong: 0, unanswered: 1 });
  assert.deepEqual(tu.leaderboard.map(x => x.name), ['Sita Sharma', null, null]);
  assert.deepEqual(last(adm, 'time-up').leaderboard.map(x => x.name), ['Sita Sharma', 'Admin Two', 'Ram Thapa'], 'admins playing see names');

  await send(room, host, { type: 'next' });
  assert.equal(last(sita, 'question').yourStreak, 1);
  await send(room, sita, { type: 'answer', index: 1, option: 0 });       // right again
  await send(room, ram, { type: 'answer', index: 1, option: 0 });
  await send(room, adm, { type: 'answer', index: 1, option: 3 });
  tu = last(sita, 'time-up');
  assert.equal(tu.yourStreak, 2);
  assert.equal(last(ram, 'time-up').yourStreak, 1);

  await send(room, host, { type: 'end' });
  const rows = last(ram, 'results').leaderboard;
  assert.deepEqual(rows.map(x => [x.rank, x.correct, x.incorrect, x.you]), [[1, 2, 0, false], [2, 1, 1, true], [3, 0, 2, false]]);
  assert.deepEqual(last(adm, 'results').yourStats, { correct: 0, incorrect: 2, wrong: 1, unanswered: 1 });
  assert.equal(last(sita, 'error'), undefined);
});

test('alarm closes a question when time runs out', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await connect(room, 'ram@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 20000 });
  await send(room, sita, { type: 'answer', index: 0, option: 1 });
  assert.equal(last(sita, 'time-up'), undefined, 'still open: Ram has not answered');
  T += 20000;
  await room.alarm();
  assert.equal(last(sita, 'time-up').answer, 1);
  assert.equal(last(host, 'time-up').index, 0);
});

test('HIBERNATION: lobby, mid-question and between questions — nothing is lost', async () => {
  let room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  const ram = await connect(room, 'ram@example.com');

  T += 60000; room = await hibernate(room);           // quiet lobby for a minute
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  assert.equal(last(sita, 'question').question, 'Q1', 'players still in the room after hibernation');
  assert.equal(last(ram, 'question').question, 'Q1');

  T += 15000;
  await send(room, sita, { type: 'answer', index: 0, option: 1 });       // 200 + 400 = 600
  room = await hibernate(room);                                          // mid-question
  await send(room, sita, { type: 'answer', index: 0, option: 1 });       // double answer still refused
  T += 15000; room = await hibernate(room);
  await room.alarm();                                                    // deadline alarm on a fresh object
  assert.equal(last(sita, 'time-up').yourScore, 600);
  assert.equal(last(ram, 'time-up').yourCorrect, false);

  T += 120000; room = await hibernate(room);          // host reads the explanation for two minutes
  await send(room, host, { type: 'next' });
  assert.equal(last(ram, 'question').question, 'Q2');
  await send(room, ram, { type: 'answer', index: 1, option: 0 });        // 30 s left → 1000
  await send(room, sita, { type: 'answer', index: 1, option: 3 });
  room = await hibernate(room);
  await send(room, host, { type: 'end' });
  const r = last(sita, 'results');
  assert.deepEqual(r.leaderboard, [
    { rank: 1, name: null, you: false, score: 1000, correct: 1, incorrect: 1 },
    { rank: 2, name: 'Sita Sharma', you: true, score: 600, correct: 1, incorrect: 1 },
  ], 'counts survive hibernation');
  assert.equal(r.yourRank, 2);
});

test('reconnect keeps the score and catches up; a second tab replaces the first', async () => {
  let room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await connect(room, 'ram@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, sita, { type: 'answer', index: 0, option: 1 });       // 1000
  sita.close(1006); await room.webSocketClose(sita);
  assert.equal(last(host, 'participant-left').name, 'Sita Sharma');
  T += 5000; room = await hibernate(room);
  const back = await connect(room, 'sita@example.com');
  assert.equal(last(back, 'joined').yourScore, 1000);
  const q = last(back, 'question');
  assert.equal(q.question, 'Q1');
  assert.equal(q.answered, true, 'already answered — cannot answer again');
  assert.equal(q.remainingMs, 25000);

  const tab2 = await connect(room, 'sita@example.com');
  assert.equal(back.closeCode, 4001, 'old tab closed');
  assert.equal(last(tab2, 'joined').yourScore, 1000);
});

test('reconnect between questions shows the question and its result', async () => {
  let room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, sita, { type: 'answer', index: 0, option: 2 });          // only player → early time-up
  sita.close(1001); await room.webSocketClose(sita);
  room = await hibernate(room);
  const back = await connect(room, 'sita@example.com');
  const types = msgs(back).map(m => m.type);
  assert.deepEqual(types.slice(types.indexOf('joined')), ['joined', 'question', 'time-up']);
  assert.equal(last(back, 'question').remainingMs, 0);
  assert.equal(last(back, 'time-up').yourAnswer, 2);
  assert.equal(last(back, 'time-up').yourCorrect, false);
});

test('the host never scores in their own room', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  host.close(1006); await room.webSocketClose(host);
  const again = await connect(room, 'admin@cprecnepal.org.np', { role: 'participant' });
  assert.equal(last(again, 'joined').role, 'host');
});

test('late answers (after deadline + grace) are ignored; wrong index / bad option ignored', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await connect(room, 'ram@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 10000 });
  await send(room, sita, { type: 'answer', index: 1, option: 1 });
  await send(room, sita, { type: 'answer', index: 0, option: 9 });
  await send(room, sita, { type: 'answer', index: 0, option: '1x' });
  assert.equal(last(sita, 'answer-ack'), undefined);
  T += 10000 + LiveRoomConfig.AUTH_WINDOW_MS;         // well past deadline, alarm not yet run
  await send(room, sita, { type: 'answer', index: 0, option: 1 });
  assert.equal(last(sita, 'answer-ack'), undefined, 'late answer refused');
});

test('participants cannot control the quiz', async () => {
  const room = await makeRoom();
  await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await send(room, sita, { type: 'start', questions: QUESTIONS });
  assert.match(last(sita, 'error').message, /only the host/);
  await send(room, sita, { type: 'next' });
  await send(room, sita, { type: 'end' });
  assert.equal(room.meta.phase, 'lobby');
});

test('start validates and caps questions', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  await send(room, host, { type: 'start', questions: [] });
  assert.match(last(host, 'error').message, /no questions/);
  await send(room, host, { type: 'start', questions: [{ question: '', options: ['a', 'b'], answer: 0 }, { question: 'x', options: ['a'], answer: 0 }, { question: 'y', options: ['a', 'b'], answer: 5 }] });
  assert.match(last(host, 'error').message, /no questions/);
  const many = Array.from({ length: 300 }, (_, i) => ({ question: 'Q' + i, options: ['a', 'b', 'c', 'd'], answer: i % 4 }));
  await send(room, host, { type: 'start', questions: many });
  assert.equal(room.meta.total, LiveRoomConfig.MAX_QUESTIONS);
  assert.equal((await room.state.storage.list({ prefix: 'q:' })).size, 200);
  const fresh = await hibernate(room);
  assert.equal(fresh.questions[150].question, 'Q150', 'questions reload in order (zero-padded keys)');
});

test('privacy: no email is stored; storage is wiped after everyone leaves', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  const dump = JSON.stringify([...room.state.storage._map]);
  assert.ok(!dump.includes('@'), 'no email in storage');
  assert.ok(!dump.includes('tok-'), 'no token in storage');
  assert.ok(dump.includes('Sita Sharma'));

  await send(room, host, { type: 'end' });
  sita.close(1000); await room.webSocketClose(sita);
  host.close(1000); await room.webSocketClose(host);
  assert.equal(room.state.storage.alarmAt, T + LiveRoomConfig.EMPTY_GRACE_MS);
  T += LiveRoomConfig.EMPTY_GRACE_MS;
  await room.alarm();
  assert.equal(room.state.storage._map.size, 0, 'storage deleted');
  assert.equal(room.state.storage.alarmAt, null);
});

test('results stay 30 min, then the room closes even with sockets open', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS });
  await send(room, host, { type: 'end' });
  T += LiveRoomConfig.RESULTS_KEEP_MS;
  await room.alarm();
  assert.equal(last(sita, 'room-closed').type, 'room-closed');
  assert.equal(sita.closeCode, 4000);
  assert.equal(room.state.storage._map.size, 0);
});

test('a socket that never signs in is closed after 20 s', async () => {
  const room = await makeRoom();
  const ws = mockWs(); room.state.acceptWebSocket(ws);
  await room.accept_(ws, 'participant');
  assert.equal(room.state.storage.alarmAt, T + LiveRoomConfig.AUTH_WINDOW_MS);
  T += LiveRoomConfig.AUTH_WINDOW_MS;
  await room.alarm();
  assert.equal(ws.closeCode, 4003);
  assert.equal(room.state.storage.alarmAt, null);
});

test('verifySession_: getProfile for identity, diagnose `sheets` for admin, errors handled', async () => {
  const seen = [];
  const reply = (obj) => ({ text: async () => JSON.stringify(obj) });
  const fake = (map) => async (url) => {
    const u = new URL(url); seen.push(u);
    return reply(map[u.searchParams.get('type')]);
  };
  let v = await verifySession_({}, 'sita@example.com', 't', false, fake({ getProfile: { success: true, profile: { fullName: 'Sita Sharma' } } }));
  assert.deepEqual(v, { ok: true, name: 'Sita Sharma', isAdmin: false, liveLocked: false });
  assert.equal(seen.at(-1).origin + seen.at(-1).pathname, API_FALLBACK_);
  assert.equal(seen.at(-1).searchParams.get('email'), 'sita@example.com');
  assert.equal(seen.length, 1, 'no admin check for players');

  v = await verifySession_({ UPSTREAM_URL: 'https://example.org/exec' }, 'a@b.c', 't', true, fake({ getProfile: { success: true, profile: { fullName: 'A' } }, diagnose: { success: true, version: '3.52', sheets: {} } }));
  assert.equal(v.isAdmin, true);
  assert.equal(seen.at(-1).host, 'example.org');
  v = await verifySession_({}, 'a@b.c', 't', true, fake({ getProfile: { success: true, profile: { fullName: 'A' } }, diagnose: { success: true, version: '3.52', message: 'Backend OK. Sign in as an admin…' } }));
  assert.equal(v.isAdmin, false, 'anonymous diagnose reply (no sheets) is not admin');
  // v3.78: getProfile's accessAdmin marks admins (players too, so they see names) without a diagnose call
  let n0 = seen.length;
  v = await verifySession_({}, 'boss@b.c', 't', false, fake({ getProfile: { success: true, profile: { fullName: 'Boss', accessAdmin: true, role: 'Admin' } } }));
  assert.equal(v.isAdmin, true);
  v = await verifySession_({}, 'boss@b.c', 't', true, fake({ getProfile: { success: true, profile: { fullName: 'Boss', accessAdmin: true } } }));
  assert.equal(v.isAdmin, true);
  assert.equal(seen.length - n0, 2, 'one getProfile each, no diagnose');
  v = await verifySession_({}, 'stu@b.c', 't', false, fake({ getProfile: { success: true, profile: { fullName: 'Stu', accessAdmin: false, role: 'User' } } }));
  assert.equal(v.isAdmin, false);
  v = await verifySession_({}, 'a@b.c', 't', false, fake({ getProfile: { success: false, sessionExpired: true, message: 'expired' } }));
  assert.deepEqual(v, { ok: false, expired: true, message: 'expired' });
  v = await verifySession_({}, 'a@b.c', 't', false, async () => { throw new Error('net'); });
  assert.equal(v.ok, false);
  assert.match(v.message, /did not answer/);
});

test('API fallback URL matches worker.js', () => {
  const w = readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8');
  assert.ok(w.includes(JSON.stringify(API_FALLBACK_)), 'FALLBACK_UPSTREAM in worker.js equals API_FALLBACK_');
});

test('normalizeQuestion_ caps lengths and option count', () => {
  const q = normalizeQuestion_({ question: 'x'.repeat(900), options: Array(9).fill('o'.repeat(400)), answer: '2', explanation: 'e' });
  assert.equal(q.question.length, 500);
  assert.equal(q.options.length, 6);
  assert.equal(q.options[0].length, 300);
  assert.equal(q.answer, 2);
});

// ── v3.79: scheduled, self-running quizzes ──────────────────────────────
// Rooms and the upcoming-quiz index talk through a fake LIVE_ROOM namespace.
async function makeWorld() {
  const objs = new Map();
  const env = { __verifyForTests: fakeVerify };
  env.LIVE_ROOM = {
    idFromName: (n) => n,
    get: (id) => ({ fetch: async (url, init) => (await obj(id)).fetch(new Request(url, init)) }),
  };
  async function obj(name) {
    if (!objs.has(name)) { const r = new LiveRoom(mockState(), env); r.now = () => T; await r.ready; objs.set(name, r); }
    return objs.get(name);
  }
  const list = async () => (await (await obj(INDEX_NAME)).fetch(new Request('https://index/index/list'))).json();
  return { env, obj, list };
}

test('v3.79 schedule: validated, listed, kept alive with nobody online, starts itself, runs itself, ends', async () => {
  const world = await makeWorld();
  let room = await world.obj('SCH123');
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host', code: 'SCH123' });
  const startAt = T + 2 * 3600000;

  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 5000 });
  assert.match(last(host, 'error').message, /at least 1 minute/);
  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 90 * 86400000 });
  assert.match(last(host, 'error').message, /60 days/);
  const sita0 = await connect(room, 'sita@example.com', { code: 'SCH123' });
  await send(room, sita0, { type: 'schedule', questions: QUESTIONS, startAt });
  assert.match(last(sita0, 'error').message, /only the host/);

  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt, title: 'Pharmacology mock', durationMs: 20000, revealMs: 5000 });
  const sc = last(host, 'scheduled').schedule;
  assert.deepEqual([sc.code, sc.title, sc.startAt, sc.total, sc.durationMs, sc.revealMs, sc.startsInMs], ['SCH123', 'Pharmacology mock', startAt, 3, 20000, 5000, 7200000]);
  assert.equal(last(sita0, 'scheduled').schedule.title, 'Pharmacology mock', 'people already in the lobby see it');
  let up = await world.list();
  assert.deepEqual(up.quizzes.map(q => [q.code, q.title, q.total, q.startsInMs]), [['SCH123', 'Pharmacology mock', 3, 7200000]]);
  assert.equal(room.state.storage.alarmAt, startAt, 'alarm armed for the start');

  // everybody leaves; the room must survive until it has run
  for (const w of [host, sita0]) { w.close(1000); await room.webSocketClose(w); }
  assert.ok(room.meta.expiresAt > startAt, 'not cleaned up before the start');
  T += 3600000; room = await hibernate(room);

  // a student opens the share link an hour early
  const sita = await connect(room, 'sita@example.com', { code: 'SCH123' });
  const j = last(sita, 'joined');
  assert.equal(j.phase, 'lobby');
  assert.equal(j.schedule.startsInMs, 3600000);
  assert.equal(j.schedule.title, 'Pharmacology mock');
  const ram = await connect(room, 'ram@example.com', { code: 'SCH123' });

  T = startAt; await room.alarm();                                       // start time: no host online
  const q1 = last(sita, 'question');
  assert.equal(q1.question, 'Q1');
  assert.equal(q1.durationMs, 20000);
  assert.deepEqual((await world.list()).quizzes.map(q => [q.code, q.state]), [['SCH123', 'live']], 'v3.82: a listed quiz stays on the public list while it runs, marked live');

  await send(room, sita, { type: 'answer', index: 0, option: 1 });
  await send(room, ram, { type: 'answer', index: 0, option: 0 });       // all answered → time-up
  const tu = last(sita, 'time-up');
  assert.equal(tu.nextInMs, 5000, 'tells players when the next question comes');
  assert.equal(room.state.storage.alarmAt, T + 5000);
  T += 5000; room = await hibernate(room); await room.alarm();          // moves on by itself
  assert.equal(last(sita, 'question').question, 'Q2');
  T += 20000; await room.alarm();                                       // nobody answers → time-up
  assert.equal(last(ram, 'time-up').index, 1);
  T += 5000; await room.alarm();
  assert.equal(last(ram, 'question').question, 'Q3');
  T += 20000; await room.alarm();
  T += 5000; await room.alarm();                                        // after the last one → results
  const r = last(sita, 'results');
  assert.equal(r.total, 3);
  assert.deepEqual(r.yourStats, { correct: 1, incorrect: 2, wrong: 0, unanswered: 2 });
});

test('v3.79 schedule: unlisted rooms stay off the list; move the time; cancel; start now; wipe unlists', async () => {
  const world = await makeWorld();
  const room = await world.obj('PRV234');
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host', code: 'PRV234' });
  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 600000, listed: false });
  assert.equal(last(host, 'scheduled').schedule.listed, false);
  assert.deepEqual((await world.list()).quizzes, [], 'private (link-only) quiz is not listed');

  await send(room, host, { type: 'schedule', startAt: T + 1200000, listed: true, title: 'Moved' });   // questions kept
  assert.equal(last(host, 'scheduled').schedule.total, 3);
  assert.deepEqual((await world.list()).quizzes.map(q => q.title), ['Moved']);

  await send(room, host, { type: 'unschedule' });
  assert.ok(last(host, 'unscheduled'));
  assert.deepEqual((await world.list()).quizzes, []);
  assert.equal(room.meta.auto, false);

  await send(room, host, { type: 'schedule', startAt: T + 600000 });
  assert.match(last(host, 'error').message, /no questions/, 'after cancelling, questions must be loaded again');
  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 600000 });
  await send(room, host, { type: 'start' });                            // "Start now" with the stored questions
  assert.equal(last(host, 'question').question, 'Q1');
  assert.deepEqual((await world.list()).quizzes.map(q => q.state), ['live'], 'v3.82: listed → shown as live');
  await send(room, host, { type: 'end' });
  assert.deepEqual((await world.list()).quizzes, [], 'finished quizzes leave the public list');

  const room2 = await world.obj('GON345');
  const h2 = await connect(room2, 'admin@cprecnepal.org.np', { role: 'host', code: 'GON345' });
  await send(room2, h2, { type: 'schedule', questions: QUESTIONS, startAt: T + 600000 });
  assert.equal((await world.list()).quizzes.length, 1);
  await room2.wipe_();
  assert.deepEqual((await world.list()).quizzes, [], 'a wiped room is unlisted');
});

test('v3.79: auto-advance also works for a quiz started now; host Next skips the pause', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  const sita = await connect(room, 'sita@example.com');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 10000, auto: true, revealMs: 4000 });
  T += 10000; await room.alarm();
  assert.equal(last(sita, 'time-up').nextInMs, 4000);
  await send(room, host, { type: 'next' });
  assert.equal(last(sita, 'question').question, 'Q2');
  T += 10000; await room.alarm();
  T += 4000; await room.alarm();
  assert.equal(last(sita, 'question').question, 'Q3');
  // manual quizzes never move on by themselves
  const room2 = await makeRoom();
  const h2 = await connect(room2, 'admin@cprecnepal.org.np', { role: 'host' });
  const s2 = await connect(room2, 'sita@example.com');
  await send(room2, h2, { type: 'start', questions: QUESTIONS, durationMs: 10000 });
  T += 10000; await room2.alarm();
  assert.equal(last(s2, 'time-up').nextInMs, null);
  T += 60000; await room2.alarm();
  assert.equal(last(s2, 'question').question, 'Q1');
});

test('v3.79 index endpoint: rejects bad codes, drops past entries, sorted by time', async () => {
  const world = await makeWorld();
  const ix = await world.obj(INDEX_NAME);
  const put = (e) => ix.fetch(new Request('https://index/index/put', { method: 'POST', body: JSON.stringify(e) }));
  assert.equal((await put({ code: 'bad', startAt: T + 1 })).status, 400);
  await put({ code: 'BBB222', title: 'Later', startAt: T + 7200000, total: 5 });
  await put({ code: 'AAA111', title: 'Sooner', startAt: T + 3600000, total: 5 });
  await put({ code: 'OLD000', title: 'Past', startAt: T - 3600000, total: 5 });
  assert.deepEqual((await world.list()).quizzes.map(q => q.code), ['AAA111', 'BBB222']);
});

// ── v3.80: guests with the link (full name + email, no account) ──────────
async function guest(room, name, email, key = 'k'.repeat(20) + email.length) {
  const ws = mockWs();
  room.state.acceptWebSocket(ws);
  await room.accept_(ws, 'participant');
  await room.webSocketMessage(ws, JSON.stringify({ type: 'auth', guest: true, name, email, key }));
  return ws;
}

test('v3.80 guests: only when the host allows it; checked name/email; never host; no session check', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  assert.equal(last(host, 'joined').allowGuests, false, 'guests are off until the host turns them on');
  let g = await guest(room, 'Gita Rai', 'gita@mail.com');
  assert.equal(last(g, 'auth-failed').guestsClosed, true);
  assert.equal(g.closeCode, 4003);

  const sita = await connect(room, 'sita@example.com');
  await send(room, sita, { type: 'settings', allowGuests: true });
  assert.match(last(sita, 'error').message, /only the host/);
  await send(room, host, { type: 'settings', allowGuests: true });
  assert.equal(last(host, 'settings').allowGuests, true);

  const calls = verifyCalls.length;
  g = await guest(room, '  Gita   Rai ', 'Gita@Mail.com');
  const j = last(g, 'joined');
  assert.equal(j.role, 'participant');
  assert.equal(j.guest, true);
  assert.equal(j.name, 'Gita Rai', 'spaces tidied');
  assert.equal(j.allowGuests, undefined, 'room settings are not sent to players');
  assert.equal(verifyCalls.length, calls, 'guests are not checked against the account backend');
  const r = last(host, 'roster').participants.find(p => p.name === 'Gita Rai');
  assert.deepEqual([r.guest, r.email], [true, 'gita@mail.com'], 'host sees the guest and their email');
  assert.equal(last(sita, 'participant-joined').name, undefined, 'students still see no names');

  for (const [name, email, msg] of [['G', 'g@mail.com', /full name/], ['12345', 'g@mail.com', /full name/], ['Ok Name', 'not-an-email', /valid email/], ['Ok Name', 'a@b', /valid email/]]) {
    const bad = await guest(room, name, email);
    assert.match(last(bad, 'auth-failed').message, msg, name + ' / ' + email);
    assert.equal(last(bad, 'auth-failed').guestInput, true);
  }
  const noKey = mockWs(); room.state.acceptWebSocket(noKey); await room.accept_(noKey, 'participant');
  await send(room, noKey, { type: 'auth', guest: true, name: 'Ok Name', email: 'ok@mail.com', key: 'short' });
  assert.match(last(noKey, 'auth-failed').message, /Reload/);

  const gh = mockWs(); room.state.acceptWebSocket(gh); await room.accept_(gh, 'host');
  await send(room, gh, { type: 'auth', guest: true, name: 'Sneaky Host', email: 'x@mail.com', key: 'k'.repeat(20) });
  assert.match(last(gh, 'auth-failed').message, /admin account to host/);
});

test('v3.80 guests: nobody can take over a seat with the same email; the same device can rejoin', async () => {
  let room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  await send(room, host, { type: 'settings', allowGuests: true });
  const g = await guest(room, 'Gita Rai', 'gita@mail.com', 'device-key-AAAAAAAAAA');
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, g, { type: 'answer', index: 0, option: 1 });             // 1000
  const thief = await guest(room, 'Not Gita', 'gita@mail.com', 'other-key-BBBBBBBBBBB');
  assert.match(last(thief, 'auth-failed').message, /already playing/);
  assert.equal(last(g, 'error'), undefined, 'the real guest was not kicked');

  g.close(1006); await room.webSocketClose(g);
  room = await hibernate(room);
  const back = await guest(room, 'Gita Rai', 'gita@mail.com', 'device-key-AAAAAAAAAA');
  assert.equal(last(back, 'joined').yourScore, 1000, 'same device: seat and score kept');
  // a guest's email never matches an account seat
  const acct = await connect(room, 'sita@example.com');
  assert.equal(last(acct, 'joined').yourScore, 0);
});

test('v3.80 guests: results — host gets every row with guest emails; students see no names or emails', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 120000, allowGuests: true });
  assert.equal(last(host, 'scheduled').schedule.allowGuests, true, 'guests can be allowed when scheduling');
  const g = await guest(room, 'Gita Rai', 'gita@mail.com');
  const sita = await connect(room, 'sita@example.com');
  T += 120000; await room.alarm();
  await send(room, g, { type: 'answer', index: 0, option: 1 });
  await send(room, sita, { type: 'answer', index: 0, option: 0 });
  await send(room, host, { type: 'end' });
  const hr = last(host, 'results').leaderboard;
  assert.deepEqual(hr.map(x => [x.name, x.guest, x.email]), [['Gita Rai', true, 'gita@mail.com'], ['Sita Sharma', false, null]], 'account emails are never stored or sent');
  const sr = last(sita, 'results');
  assert.ok(!JSON.stringify(sr).includes('gita'), 'no guest name or email reaches students');
  for (const row of sr.leaderboard) assert.deepEqual(Object.keys(row).sort(), ['correct', 'incorrect', 'name', 'rank', 'score', 'you']);
  assert.equal(last(g, 'results').yourRank, 1);
  const stored = JSON.stringify([...(await room.state.storage.list({ prefix: '' })).values()]);
  assert.ok(stored.includes('gita@mail.com') && !stored.includes('sita@example.com'), 'only the guest email is stored');
});

test('v3.80: the host results carry more than 100 rows (download); players get the top 100', async () => {
  const room = await makeRoom();
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host' });
  await send(room, host, { type: 'settings', allowGuests: true });
  const some = [];
  for (let i = 0; i < 120; i++) some.push(await guest(room, 'Guest Number ' + 'abcdefghijklmnopqrstuvwxyz'[i % 26] + i, 'g' + i + '@mail.com', 'key-' + String(i).padStart(16, '0')));
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, host, { type: 'end' });
  assert.equal(last(host, 'results').leaderboard.length, 120);
  assert.equal(last(some[0], 'results').leaderboard.length, 100);
});

// ── v3.81: manage from anywhere — the index follows a room until it is deleted ──
test('v3.81 index: scheduled → live → done → gone; public list unchanged; link-only kept for admins', async () => {
  const world = await makeWorld();
  const all = async () => (await (await world.obj(INDEX_NAME)).fetch(new Request('https://index/index/list?all=1'))).json();
  const pub = await world.obj('PUB111');
  const h1 = await connect(pub, 'admin@cprecnepal.org.np', { role: 'host', code: 'PUB111' });
  await send(pub, h1, { type: 'schedule', questions: QUESTIONS, startAt: T + 3600000, title: 'Public one', durationMs: 10000, revealMs: 3000 });
  const lo = await world.obj('LNK222');
  const h2 = await connect(lo, 'admin@cprecnepal.org.np', { role: 'host', code: 'LNK222' });
  await send(lo, h2, { type: 'schedule', questions: QUESTIONS, startAt: T + 7200000, title: 'Link only', listed: false, allowGuests: true });
  const now = await world.obj('NOW333');
  const h3 = await connect(now, 'admin@cprecnepal.org.np', { role: 'host', code: 'NOW333' });

  assert.deepEqual((await world.list()).quizzes.map(q => q.code), ['PUB111'], 'public list: listed + upcoming only');
  assert.deepEqual(Object.keys((await world.list()).quizzes[0]).sort(), ['code', 'durationMs', 'startAt', 'startsInMs', 'state', 'title', 'total'], 'public rows: + state only (no guests flag, no expiry)');
  let a = (await all()).quizzes;
  assert.deepEqual(a.map(q => [q.code, q.state, q.listed, q.allowGuests]), [['PUB111', 'scheduled', true, false], ['LNK222', 'scheduled', false, true]], 'admins: link-only too; a lobby nobody scheduled is not listed');

  await send(now, h3, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  a = (await all()).quizzes;
  assert.deepEqual(a.map(q => [q.code, q.state]), [['NOW333', 'live'], ['PUB111', 'scheduled'], ['LNK222', 'scheduled']], 'quizzes started now appear as live, first');

  for (const w of [h1, h2, h3]) { w.close(1000); }
  await pub.webSocketClose(h1); await lo.webSocketClose(h2); await now.webSocketClose(h3);
  T += 3600000; await pub.alarm();                                         // scheduled start, nobody online
  a = (await all()).quizzes;
  assert.equal(a.find(q => q.code === 'PUB111').state, 'live', 'self-started quiz → live');
  assert.equal((await world.list()).quizzes.find(q => q.code === 'PUB111').state, 'live', 'v3.82: …and shown to everyone as live');
  const sita = await connect(pub, 'sita@example.com', { code: 'PUB111' });
  // run it to the end by itself
  for (let i = 0; i < 12 && pub.meta.phase !== 'results'; i++) { T = Math.max(T, (await pub.state.storage.getAlarm()) || T); await pub.alarm(); }
  assert.equal(pub.meta.phase, 'results');
  a = (await all()).quizzes;
  assert.ok(!(await world.list()).quizzes.some(q => q.code === 'PUB111'), 'finished → off the public list');
  const done = a.find(q => q.code === 'PUB111');
  assert.equal(done.state, 'done');
  assert.equal(done.until, pub.meta.expiresAt, 'kept while the results are');

  // an admin on another device presses Manage after the end → host, gets the full results
  const adm = await connect(pub, 'admin2@cprecnepal.org.np', { role: 'host', code: 'PUB111' });
  assert.equal(last(adm, 'joined').role, 'host');
  assert.ok(last(adm, 'results').leaderboard.length >= 1, 'results for the download');

  // the room is deleted → gone from the admins' list
  T = pub.meta.expiresAt + 1; for (const w of [sita, adm]) { w.close(1000); await pub.webSocketClose(w); } await pub.alarm();
  assert.ok(!(await all()).quizzes.some(q => q.code === 'PUB111'), 'deleted room → forgotten');
  // unschedule removes it too; the guests switch updates the entry
  const h2b = await connect(lo, 'admin@cprecnepal.org.np', { role: 'host', code: 'LNK222' });
  await send(lo, h2b, { type: 'settings', allowGuests: false });
  assert.equal((await all()).quizzes.find(q => q.code === 'LNK222').allowGuests, false);
  await send(lo, h2b, { type: 'unschedule' });
  assert.ok(!(await all()).quizzes.some(q => q.code === 'LNK222'));
});

test('v3.81 index: entries whose room vanished are dropped after their time', async () => {
  const world = await makeWorld();
  const ix = await world.obj(INDEX_NAME);
  const put = (e) => ix.fetch(new Request('https://index/index/put', { method: 'POST', body: JSON.stringify(e) }));
  await put({ code: 'LIV111', startAt: T - 60000, state: 'live', until: T + 1000 });
  await put({ code: 'DED222', startAt: T - 600000, state: 'done', until: T - 1 });
  await put({ code: 'BAD333', startAt: T + 60000, state: 'weird', until: T + 999999, listed: true });
  const a = (await (await world.obj(INDEX_NAME)).fetch(new Request('https://index/index/list?all=1'))).json();
  assert.deepEqual((await a).quizzes.map(q => [q.code, q.state]), [['LIV111', 'live'], ['BAD333', 'scheduled']]);
});

// ── v3.82: everyone sees what is on — open ("Start now") and live rooms on the public list ──
test('v3.82 "Start now" rooms: listed + title via settings → open → live → gone; unlisted stay private', async () => {
  const world = await makeWorld();
  const room = await world.obj('OPN111');
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host', code: 'OPN111' });
  assert.equal(last(host, 'joined').listed, false);
  await send(room, host, { type: 'settings', listed: true, title: '  Class   test \u0007', allowGuests: true });
  assert.deepEqual([last(host, 'settings').listed, last(host, 'settings').title], [true, 'Class test']);
  let pub = (await world.list()).quizzes;
  assert.deepEqual(pub.map(q => [q.code, q.state, q.title]), [['OPN111', 'open', 'Class test']], 'open room is on the public list');
  const sita = await connect(room, 'sita@example.com', { code: 'OPN111' });
  assert.equal(last(sita, 'joined').listed, undefined, 'players are not sent the room settings');
  assert.equal(last(sita, 'joined').title, 'Class test');
  const priv = await world.obj('PRV222');
  const h2 = await connect(priv, 'admin@cprecnepal.org.np', { role: 'host', code: 'PRV222' });
  await send(priv, h2, { type: 'settings', listed: false, allowGuests: true });
  await send(priv, h2, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  await send(room, host, { type: 'start', questions: QUESTIONS, durationMs: 30000 });
  pub = (await world.list()).quizzes;
  assert.deepEqual(pub.map(q => [q.code, q.state]), [['OPN111', 'live']], 'running listed room → live; unlisted one stays private');
  await send(room, host, { type: 'settings', title: 'Too late' });
  assert.equal(last(host, 'settings').title, 'Class test', 'title fixed once started');
  await send(room, host, { type: 'settings', listed: false });
  assert.deepEqual((await world.list()).quizzes, [], 'host can hide a running quiz');
  await send(room, host, { type: 'settings', listed: true });
  await send(room, host, { type: 'end' });
  assert.deepEqual((await world.list()).quizzes, [], 'finished → gone from the public list');
  await send(room, sita, { type: 'settings', listed: true });
  assert.match(last(sita, 'error').message, /only the host/);
});

test('v3.82 public list order: live, open, then scheduled (soonest first); cancelled schedule leaves it', async () => {
  const world = await makeWorld();
  const ix = await world.obj(INDEX_NAME);
  const put = (e) => ix.fetch(new Request('https://index/index/put', { method: 'POST', body: JSON.stringify(e) }));
  await put({ code: 'SCH222', startAt: T + 7200000, state: 'scheduled', until: T + 9e6, listed: true });
  await put({ code: 'SCH111', startAt: T + 3600000, state: 'scheduled', until: T + 9e6, listed: true });
  await put({ code: 'OPN333', startAt: T - 60000, state: 'open', until: T + 9e6, listed: true });
  await put({ code: 'LIV444', startAt: T - 600000, state: 'live', until: T + 9e6, listed: true });
  await put({ code: 'DON555', startAt: T - 600000, state: 'done', until: T + 9e6, listed: true });
  await put({ code: 'HID666', startAt: T - 600000, state: 'live', until: T + 9e6, listed: false });
  assert.deepEqual((await world.list()).quizzes.map(q => q.code), ['LIV444', 'OPN333', 'SCH111', 'SCH222']);

  const room = await world.obj('CAN777');
  const host = await connect(room, 'admin@cprecnepal.org.np', { role: 'host', code: 'CAN777' });
  await send(room, host, { type: 'schedule', questions: QUESTIONS, startAt: T + 600000 });
  assert.ok((await world.list()).quizzes.some(q => q.code === 'CAN777'));
  await send(room, host, { type: 'unschedule' });
  assert.ok(!(await world.list()).quizzes.some(q => q.code === 'CAN777'), 'cancelled → not shown as open');
});
