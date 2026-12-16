import test from 'node:test';
import assert from 'node:assert/strict';
import { FacebookPostScheduler, schedulerTime_ } from '../worker/facebook-scheduler.mjs';

class MockStorage {
  values = new Map();
  alarmAt = null;
  async get(k) { return this.values.get(k); }
  async put(k, v) { this.values.set(k, structuredClone(v)); }
  async setAlarm(t) { this.alarmAt = t; }
  async deleteAlarm() { this.alarmAt = null; }
}
function setup(env = { GITHUB_WORKFLOW_TOKEN: 'test-token' }) {
  const state = { storage: new MockStorage() };
  return { state, scheduler: new FacebookPostScheduler(state, env) };
}
const post = (scheduler, body) => scheduler.fetch(new Request('https://scheduler/action', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));

test('Kathmandu time conversion is UTC+05:45 and rejects invalid dates', () => {
  assert.equal(schedulerTime_.parseNptAt('2027-01-01', '07:00'), Date.parse('2027-01-01T01:15:00Z'));
  assert.equal(schedulerTime_.dateNpt(Date.parse('2027-01-01T18:30:00Z')), '2027-01-02');
  assert.ok(Number.isNaN(schedulerTime_.parseNptAt('2027-02-30', '07:00')));
});

test('daily and weekly schedules calculate the next Kathmandu occurrence', () => {
  const after = Date.parse('2027-01-01T00:00:00Z'); // Friday 05:45 NPT
  assert.equal(schedulerTime_.nextRecurringAt({ kind: 'daily', time: '07:00' }, after), Date.parse('2027-01-01T01:15:00Z'));
  assert.equal(schedulerTime_.nextRecurringAt({ kind: 'weekly', time: '07:00', weekday: 5 }, after), Date.parse('2027-01-01T01:15:00Z'));
  assert.equal(schedulerTime_.nextRecurringAt({ kind: 'weekly', time: '07:00', weekday: 5 }, Date.parse('2027-01-01T02:00:00Z')), Date.parse('2027-01-08T01:15:00Z'));
});

test('schedule, list, and cancel a one-time alarm', async () => {
  const { state, scheduler } = setup();
  const at = Date.now() + 60_000;
  let r = await post(scheduler, { action: 'schedule', kind: 'once', at });
  assert.equal(r.status, 201);
  let j = await r.json();
  assert.equal(j.job.status, 'scheduled');
  assert.equal(j.job.kind, 'once');
  assert.ok(Math.abs(state.storage.alarmAt - at) < 100);
  r = await post(scheduler, { action: 'list' });
  j = await r.json();
  assert.equal(j.jobs.length, 1);
  r = await post(scheduler, { action: 'cancel', id: j.jobs[0].id });
  assert.equal(r.status, 200);
  assert.equal((await post(scheduler, { action: 'list' }).then(x => x.json())).jobs.length, 0);
  assert.equal(state.storage.alarmAt, null);
});

test('invalid schedule times and missing GitHub credentials are refused', async () => {
  const { scheduler } = setup({});
  assert.equal((await post(scheduler, { action: 'schedule', kind: 'once', at: Date.now() + 120_000 })).status, 503);
  const valid = setup();
  assert.equal((await post(valid.scheduler, { action: 'schedule', kind: 'weekly', time: '25:00', weekday: 2 })).status, 400);
  assert.equal((await post(valid.scheduler, { action: 'schedule', kind: 'weekly', time: '09:30', weekday: 7 })).status, 400);
  assert.equal((await post(valid.scheduler, { action: 'schedule', kind: 'once', at: Date.now() + 100 * 86400000 })).status, 400);
});

test('alarm dispatches a Facebook-only workflow with a Kathmandu date and unique fresh-question id', async () => {
  const { state, scheduler } = setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/runs?per_page=100')) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  try {
    const at = Date.now() - 1;
    const r = await post(scheduler, { action: 'schedule', kind: 'once', at });
    assert.equal(r.status, 201);
    await scheduler.alarm();
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /actions\/workflows\/daily-facebook-post\.yml\/dispatches$/);
    assert.equal(calls[0].init.headers.authorization, 'Bearer test-token');
    assert.equal(calls[0].body.ref, 'main');
    assert.equal(calls[0].body.inputs.date, new Date(at + 345 * 60000).toISOString().slice(0, 10));
    assert.equal(calls[0].body.inputs.post, 'true');
    assert.equal(calls[0].body.inputs.platforms, 'facebook');
    assert.match(calls[0].body.inputs.schedule_id, /^[A-Za-z0-9_-]+$/);
    assert.equal((await state.storage.get('jobs'))[0].status, 'dispatched');
  } finally { globalThis.fetch = oldFetch; }
});

test('an already queued or running daily-post workflow delays an alarm rather than colliding with it', async () => {
  const { state, scheduler } = setup();
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ workflow_runs: [{ status: 'in_progress' }] }), { status: 200 });
  };
  try {
    await post(scheduler, { action: 'schedule', kind: 'once', at: Date.now() });
    await scheduler.alarm();
    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/runs\?/);
    const [job] = await state.storage.get('jobs');
    assert.equal(job.status, 'scheduled');
    assert.ok(job.nextAt > Date.now());
  } finally { globalThis.fetch = oldFetch; }
});

test('failed dispatch retries after one minute and marks the job failed after the retry cap', async () => {
  const { state, scheduler } = setup();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith('/runs?per_page=100')
    ? new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 })
    : new Response('private details', { status: 500 });
  try {
    await post(scheduler, { action: 'schedule', kind: 'once', at: Date.now() });
    let jobs = await state.storage.get('jobs');
    jobs[0].nextAt = Date.now() - 1;
    await state.storage.put('jobs', jobs);
    await scheduler.alarm();
    jobs = await state.storage.get('jobs');
    assert.equal(jobs[0].status, 'retrying');
    assert.match(jobs[0].lastError, /HTTP 500/);
    assert.ok(state.storage.alarmAt > Date.now());
    jobs[0].retries = 9; jobs[0].nextAt = Date.now() - 1;
    await state.storage.put('jobs', jobs);
    await scheduler.alarm();
    assert.equal((await state.storage.get('jobs'))[0].status, 'failed');
  } finally { globalThis.fetch = oldFetch; }
});

test('a delay across midnight retains the original recurring occurrence date and id', async () => {
  const { state, scheduler } = setup();
  const original = Date.parse('2027-01-01T18:14:00Z'); // 23:59 NPT
  const delayed = original + 120000;
  await state.storage.put('jobs', [{ id: 'daily-id', kind: 'daily', time: '23:59', status: 'scheduled', nextAt: original, createdAt: Date.now() }]);
  const realNow = Date.now, realFetch = globalThis.fetch;
  let now = original, busy = true, dispatched;
  Date.now = () => now;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/runs?')) return new Response(JSON.stringify({ workflow_runs: busy ? [{ status: 'in_progress' }] : [] }));
    dispatched = JSON.parse(init.body).inputs;
    return new Response(null, { status: 204 });
  };
  try {
    await scheduler.alarm();
    now = delayed; busy = false;
    await scheduler.alarm();
    assert.equal(dispatched.date, '2027-01-01');
    assert.equal(dispatched.schedule_id, `daily-id_2027-01-01_${original}`);
    assert.equal((await state.storage.get('jobs'))[0].nextAt, Date.parse('2027-01-02T18:14:00Z'));
  } finally { Date.now = realNow; globalThis.fetch = realFetch; }
});
