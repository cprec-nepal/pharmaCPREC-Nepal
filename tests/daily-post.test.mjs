// v3.83: daily Facebook "Question of the Day" — TWO posts per day (tools/daily-post.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'os';
import path from 'path';
import * as dp from '../tools/daily-post.mjs';

const list = dp.order(dp.loadPool());

// stable (date, slot) → question, used by several tests
const q = (date, slot = '1') => dp.pickSlot(list, date, slot);

test('pool: public NPC questions with 4 options, a key and an explanation', () => {
  assert.ok(list.length >= 50, 'pool ' + list.length);
  for (const x of list) {
    assert.equal(x.options.length, 4);
    assert.match(x.answer, /^[ABCD]$/);
    assert.ok(x.explanation.length > 0);
  }
});

test('same (date, slot) → same question; the pool is covered exactly once per full cycle', () => {
  assert.deepEqual(q('2027-03-01', '1').q, dp.pickSlot(dp.order(dp.loadPool()), '2027-03-01', '1').q);
  assert.deepEqual(q('2027-03-01', '2').q, dp.pickSlot(dp.order(dp.loadPool()), '2027-03-01', '2').q);
  // Over 2×pool posts (the full global chain) every question is used exactly twice
  // (each question appears at post k and again at k+pool).
  const count = new Map();
  for (let k = 0; k < 2 * list.length; k++) {
    const key = dp.questionAt(list, k).q;
    count.set(key, (count.get(key) || 0) + 1);
  }
  assert.equal(count.size, list.length, 'every pool question appears in the cycle');
  for (const n of count.values()) assert.equal(n, 2, 'each question appears exactly twice per full cycle');
  // The two slots of a day are disjoint halves of the pool.
  const s1 = new Set(), s2 = new Set();
  for (let d = 0; d < list.length; d++) {
    const date = new Date(Date.parse(dp.START + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
    s1.add(q(date, '1').q.q); s2.add(q(date, '2').q.q);
  }
  assert.equal(s1.size, Math.ceil(list.length / 2));
  assert.equal([...s1].filter(x => s2.has(x)).length, 0, 'slots never overlap');
});

test('two posts per day are DIFFERENT questions', () => {
  assert.notDeepEqual(q('2026-12-11', '1').q, q('2026-12-11', '2').q);
});

test('on-demand posts choose fresh questions and keep the same question for workflow retries', () => {
  const date = '2027-01-10';
  const regular = { date, '1': { ...q(date, '1'), fbPostId: 'p1', postedAt: '2027-01-10T01:00:00Z' }, '2': { ...q(date, '2') } };
  const first = dp.pickExtra(list, date, regular, 'scheduled-post-0001');
  assert.equal(first.slot, 'X1');
  assert.notEqual(first.q.q, q(date, '1').q.q);
  assert.notEqual(first.q.q, q(date, '2').q.q);
  assert.equal(first.prev.fbPostId, 'p1');
  const stored = { ...first, id: first.id };
  const second = dp.pickExtra(list, date, { ...regular, extra: [stored] }, 'scheduled-post-0002');
  assert.equal(second.slot, 'X2');
  assert.notEqual(second.q.q, first.q.q);
  assert.deepEqual(dp.pickExtra(list, date, { ...regular, extra: [stored] }, first.id).q, first.q);
});

test('chain: each post reveals the answer of the PREVIOUS post', () => {
  // slot 1 of day D → previous is slot 2 of day D-1
  const a = q('2026-12-11', '1'), b = q('2026-12-10', '2');
  assert.deepEqual(a.prev.q, b.q);
  assert.equal(a.prev.slot, '2');
  assert.equal(a.prev.date, '2026-12-10');
  // slot 2 of day D → previous is slot 1 of day D
  const c = q('2026-12-11', '2'), d = q('2026-12-11', '1');
  assert.deepEqual(c.prev.q, d.q);
  assert.equal(c.prev.date, '2026-12-11');
  assert.equal(c.prev.slot, '1');
  // first post ever has no previous
  assert.equal(q(dp.START, '1').prev, null);
});

test('previous post is taken from the stored record (exact posted question + post id)', () => {
  const prevRec = { date: '2026-12-10', n: 14, '2': { date: '2026-12-10', slot: '2', k: 27, q: { q: 'PrevQ', options: ['w', 'x', 'y', 'z'], answer: 'C', explanation: 'Because.' }, fbPostId: '55_9' } };
  const a = dp.pickSlot(list, '2026-12-11', '1', prevRec);
  assert.equal(a.prev.fbPostId, '55_9');
  assert.equal(a.prev.q.q, 'PrevQ');
  // old --prev file (wrong day) is ignored
  const old = { date: '2026-01-01', n: 1, '2': { q: { q: 'Stale', options: ['w', 'x', 'y', 'z'], answer: 'C' } } };
  assert.notEqual(dp.pickSlot(list, '2026-12-11', '1', old).prev?.q.q, 'Stale');
});

test('dated questions replace the rotation on their slot only (rotation not shifted)', () => {
  const l2 = dp.order({ npc: dp.loadPool().npc, extra: [{ q: 'Festival question?', options: ['a', 'b', 'c', 'd'], answer: 'B', explanation: '', subject: 'X', date: '2027-02-02' }] });
  const l3 = dp.order({ npc: dp.loadPool().npc, extra: [] });
  assert.equal(dp.pickSlot(l2, '2027-02-02', '1').q.q, 'Festival question?');
  assert.notEqual(dp.pickSlot(l2, '2027-02-02', '2').q.q, 'Festival question?', 'special lands on slot 1 only');
  assert.deepEqual(dp.pickSlot(l2, '2027-02-03', '1').q, dp.pickSlot(l3, '2027-02-03', '1').q, 'rotation not shifted');
  // the post right after the festival reveals it (post 2 of the same day)
  assert.equal(dp.pickSlot(l2, '2027-02-02', '2').prev.q.q, 'Festival question?');
});

test('caption: question, options, comment ask, previous-answer reveal, website, email, hashtags', () => {
  const p = q('2026-12-11', '1'), c = dp.caption(p, '2026-12-11');
  assert.ok(c.includes(p.q.q));
  for (const [i, o] of p.q.options.entries()) assert.ok(c.includes('ABCD'[i] + ') ' + o));
  assert.match(c, /Comment the correct answer/);
  assert.ok(c.includes(`Previous answer #14.2: ${p.prev.q.answer})`));
  assert.ok(c.includes('https://aushadhi.cprecnepal.org.np') && c.includes('support@aushadhi.cprecnepal.org.np'));
  assert.match(c, /#CPRECNepal/);
  assert.match(c, /Pharmacy \/ NPC license exam/);
  assert.doesNotMatch(c, /B\.Pharm/i);
  assert.doesNotMatch(dp.caption(q(dp.START, '1'), dp.START), /Previous answer/, 'day 1 has no reveal');
  // slot 2 reveals this day's slot 1
  const p2 = q('2026-12-11', '2'), c2 = dp.caption(p2, '2026-12-11');
  assert.ok(c2.includes(`Previous answer #15.1: ${p2.prev.q.answer})`));
});

test('image html: logo embedded, text escaped, site + email + #N.slot shown', () => {
  const h = dp.html({ n: 3, slot: '1', q: { q: '<img src=x onerror=alert(1)> dose?', options: ['a&b', 'c', 'd', 'e'], answer: 'A' } }, '2027-01-10');
  assert.match(h, /src="data:image\/png;base64,/);
  assert.ok(!h.includes('<img src=x') && h.includes('&lt;img src=x') && h.includes('a&amp;b'));
  assert.ok(h.includes('aushadhi.cprecnepal.org.np') && h.includes('support@aushadhi.cprecnepal.org.np') && h.includes('QUESTION<br>OF THE DAY'));
  assert.ok(h.includes('#3.1'));
  assert.match(h, /Pharmacy · NPC License Exam Prep/);
  assert.doesNotMatch(h, /B\.Pharm/i);
});

test('Nepal date is UTC+5:45', () => {
  assert.equal(dp.nepalToday(new Date('2026-12-01T18:14:00Z')), '2026-12-01');
  assert.equal(dp.nepalToday(new Date('2026-12-01T18:16:00Z')), '2026-12-02');
});

test('Facebook: skipped without secrets, photo upload with them, errors reported', async () => {
  const f = path.join(os.tmpdir(), 'dp-test.png'); fs.writeFileSync(f, Buffer.from([137, 80, 78, 71]));
  assert.equal((await dp.postToFacebook(f, 'hi', {})).skipped, true);
  let seen;
  const r = await dp.postToFacebook(f, 'caption!', { FB_PAGE_ID: '123', FB_PAGE_TOKEN: 'tok' }, async (url, init) => {
    seen = { url, form: init.body }; return { ok: true, json: async () => ({ id: '9', post_id: '123_9' }) };
  });
  assert.equal(r.id, '123_9');
  assert.equal(seen.url, 'https://graph.facebook.com/v21.0/123/photos');
  assert.equal(seen.form.get('message'), 'caption!');
  assert.equal(seen.form.get('access_token'), 'tok');
  assert.ok(seen.form.get('source') instanceof Blob);
  await assert.rejects(dp.postToFacebook(f, 'x', { FB_PAGE_ID: '1', FB_PAGE_TOKEN: 't' }, async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid OAuth access token' } }) })), /Invalid OAuth/);
});

test('publish: posts once per slot, comments the previous post, keeps the post id', async () => {
  const f = path.join(os.tmpdir(), 'dp-pub.png'); fs.writeFileSync(f, Buffer.from([137, 80, 78, 71]));
  const env = { FB_PAGE_ID: '55', FB_PAGE_TOKEN: 'tok' }, calls = [], logs = [];
  const fake = async (url, init) => {
    if (!init) return { ok: true, json: async () => ({ id: '55', name: 'Page' }) };
    calls.push({ url, msg: init.body.get('message') });
    return { ok: true, json: async () => (/photos$/.test(url) ? { id: '1', post_id: '55_2' } : { id: 'c9' }) };
  };
  const today = q('2027-01-10', '1');
  const prevPost = { date: '2027-01-09', slot: '2', k: 2 * (dp.dayNumber('2027-01-09') - 1) + 1, q: list[0], fbPostId: '55_1' };
  const rec = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', slot: '1', today, prevSlot: null, prevPost, env, fetchImpl: fake, log: m => logs.push(m) });
  assert.equal(rec.fbPostId, '55_2');
  assert.equal(rec.answeredPrev, true);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/55/photos');
  assert.equal(calls[1].url, 'https://graph.facebook.com/v21.0/55_1/comments');
  assert.ok(calls[1].msg.startsWith('✅ Correct answer: ' + prevPost.q.answer + ') '));
  // same slot again → not posted twice, id kept
  calls.length = 0;
  const again = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', slot: '1', today, prevSlot: rec, prevPost, env, fetchImpl: fake, log: m => logs.push(m) });
  assert.equal(calls.length, 0); assert.equal(again.fbPostId, '55_2'); assert.ok(logs.some(m => /not posting twice/.test(m)));
  // --force posts again (photo + re-comment the previous answer)
  await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', slot: '1', today, prevSlot: rec, prevPost, env, fetchImpl: fake, force: true, log: () => {} });
  assert.equal(calls.length, 2);
  // a failing answer comment does not fail the slot
  const half = async (url, init) => !init ? { ok: true, json: async () => ({ id: '55' }) } : /photos$/.test(url) ? { ok: true, json: async () => ({ post_id: '55_3' }) } : { ok: false, status: 403, json: async () => ({ error: { message: 'needs pages_manage_engagement' } }) };
  const r3 = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', slot: '1', today, prevSlot: null, prevPost, env, fetchImpl: half, log: m => logs.push(m) });
  assert.equal(r3.fbPostId, '55_3'); assert.ok(logs.some(m => /Could not comment/.test(m)));
  // not connected → nothing sent
  calls.length = 0;
  await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', slot: '1', today, prevSlot: null, prevPost, env: {}, fetchImpl: fake, log: () => {} });
  assert.equal(calls.length, 0);
});

test('fbCreds cleans hand-pasted secrets', async () => {
  const { fbCreds } = await import('../tools/daily-post.mjs');
  const c = fbCreds({ FB_PAGE_ID: ' "1452178794652745](https://developers.facebook.com/x?a=1#)" ', FB_PAGE_TOKEN: ' "EAGabc\n123", ' });
  assert.equal(c.id, '1452178794652745');
  assert.equal(c.token, 'EAGabc123');
  assert.deepEqual(fbCreds({}), { id: '', token: '' });
});

test('pageToken: uses a Page token as is, swaps a personal token for the Page token, explains failures', async () => {
  const { pageToken } = await import('../tools/daily-post.mjs');
  const logs = [];
  const res = (j, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => j });
  // already a Page token
  assert.equal(await pageToken({ FB_PAGE_ID: '77', FB_PAGE_TOKEN: 'P' }, async () => res({ id: '77' }), m => logs.push(m)), 'P');
  // personal token → Page token from me/accounts, with a warning
  const user = async (url) => /me\/accounts/.test(url) ? res({ data: [{ id: '77', name: 'Aushadhi License Hub', access_token: 'PAGETOK' }] }) : res({ id: '999', name: 'Someone' });
  assert.equal(await pageToken({ FB_PAGE_ID: '77', FB_PAGE_TOKEN: 'U' }, user, m => logs.push(m)), 'PAGETOK');
  assert.ok(logs.some(m => /personal token/.test(m) && /Aushadhi License Hub/.test(m)));
  // wrong page id → lists the right one
  await assert.rejects(pageToken({ FB_PAGE_ID: '12', FB_PAGE_TOKEN: 'U' }, user, () => {}), /Aushadhi License Hub = 77/);
  // invalid token
  await assert.rejects(pageToken({ FB_PAGE_ID: '77', FB_PAGE_TOKEN: 'bad' }, async () => res({ error: { message: 'Invalid OAuth access token', code: 190 } }, false), () => {}), /rejected FB_PAGE_TOKEN: Invalid OAuth access token \(code 190/);
});

test('regular post follows the latest actually published extra or earlier slot', () => {
  const date = '2026-12-11';
  const question = q(date, '1').q;
  const rec = { date, '1': { date, slot: '1', q: question, fbPostId: 'first', postedAt: '2026-12-11T01:15:00Z' },
    extra: [{ date, slot: 'X1', q: list[0], fbPostId: 'extra', postedAt: '2026-12-11T03:00:00Z' }] };
  assert.equal(dp.pickSlot(list, date, '2', rec).prev.fbPostId, 'extra');
  assert.equal(dp.pickSlot(list, '2026-12-12', '1', rec).prev.fbPostId, 'extra');
  assert.equal(dp.pickSlot(list, date, '2', { date, '1': { q: question } }).prev, null);
  assert.equal(dp.pickSlot(list, date, '1', { date, '1': rec['1'] }).prev, null);
});

test('scheduled posts select .1 before .2 regardless of cron order', () => {
  const date = '2026-12-17';
  assert.equal(dp.nextScheduledSlot({ date: '2026-12-16', '1': { fbPostId: 'old' } }, date), '1');
  assert.equal(dp.nextScheduledSlot({ date, '1': { q: {} } }, date), '1');
  assert.equal(dp.nextScheduledSlot({ date, '1': { fbPostId: '1' } }, date), '2');
  assert.equal(dp.nextScheduledSlot({ date, '1': { fbPostId: '1' }, '2': { fbPostId: '2' } }, date), null);
  assert.equal(dp.nextScheduledSlot({ date, '2': { fbPostId: '2' } }, date), null);
});
