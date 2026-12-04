// v3.66: daily Facebook "Question of the Day" (tools/daily-post.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as dp from '../tools/daily-post.mjs';

const list = dp.order(dp.loadPool());

test('pool: public NPC questions with 4 options, a key and an explanation', () => {
  assert.ok(list.length >= 50, 'pool ' + list.length);
  for (const q of list) {
    assert.equal(q.options.length, 4);
    assert.match(q.answer, /^[ABCD]$/);
    assert.ok(q.explanation.length > 0);
  }
});

test('same date → same question; no repeats inside one cycle', () => {
  assert.deepEqual(dp.pick(list, '2027-03-01').q, dp.pick(dp.order(dp.loadPool()), '2027-03-01').q);
  const seen = new Set();
  for (let d = 0; d < list.length; d++) {
    const date = new Date(Date.parse(dp.START + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
    seen.add(dp.pick(list, date).q.q);
  }
  assert.equal(seen.size, list.length);
});

test("yesterday's answer = what was posted yesterday", () => {
  const y = dp.pick(list, '2027-01-09').q, t = dp.pick(list, '2027-01-10');
  assert.deepEqual(t.y, y);
  const special = { date: '2027-01-09', n: 44, q: { q: 'Special?', options: ['w', 'x', 'y', 'z'], answer: 'C', explanation: 'Because.' } };
  assert.equal(dp.pick(list, '2027-01-10', special).y.q, 'Special?');
  assert.notEqual(dp.pick(list, '2027-01-11', special).y.q, 'Special?', 'old --prev file ignored');
});

test('dated questions replace the rotation on their day only', () => {
  const l2 = dp.order({ npc: dp.loadPool().npc, extra: [{ q: 'Festival question?', options: ['a', 'b', 'c', 'd'], answer: 'B', explanation: '', subject: 'X', date: '2027-02-02' }] });
  assert.equal(dp.pick(l2, '2027-02-02').q.q, 'Festival question?');
  assert.deepEqual(dp.pick(l2, '2027-02-03').q, dp.pick(list, '2027-02-03').q);
  assert.equal(dp.pick(l2, '2027-02-03').y.q, 'Festival question?');
});

test('caption: question, options, comment ask, answer reveal, website, email, hashtags', () => {
  const p = dp.pick(list, '2027-01-10'), c = dp.caption(p, '2027-01-10');
  assert.ok(c.includes(p.q.q));
  for (const [i, o] of p.q.options.entries()) assert.ok(c.includes('ABCD'[i] + ') ' + o));
  assert.match(c, /Comment the correct answer/);
  assert.ok(c.includes(`Yesterday's answer (#${p.n - 1}): ${p.y.answer})`));
  assert.ok(c.includes('https://aushadhi.cprecnepal.org.np') && c.includes('support@aushadhi.cprecnepal.org.np'));
  assert.match(c, /#CPRECNepal/);
  assert.doesNotMatch(dp.caption(dp.pick(list, dp.START), dp.START), /Yesterday/, 'day 1 has no reveal');
});

test('image html: logo embedded, text escaped, site + email shown', () => {
  const h = dp.html({ n: 3, q: { q: '<img src=x onerror=alert(1)> dose?', options: ['a&b', 'c', 'd', 'e'], answer: 'A' } }, '2027-01-10');
  assert.match(h, /src="data:image\/png;base64,/);
  assert.ok(!h.includes('<img src=x') && h.includes('&lt;img src=x') && h.includes('a&amp;b'));
  assert.ok(h.includes('aushadhi.cprecnepal.org.np') && h.includes('support@aushadhi.cprecnepal.org.np') && h.includes('QUESTION<br>OF THE DAY'));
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

test('publish: posts once a day, comments yesterday\'s answer, keeps the post id', async () => {
  const f = path.join(os.tmpdir(), 'dp-pub.png'); fs.writeFileSync(f, Buffer.from([137, 80, 78, 71]));
  const env = { FB_PAGE_ID: '55', FB_PAGE_TOKEN: 'tok' }, calls = [], logs = [];
  const fake = async (url, init) => { if (!init) return { ok: true, json: async () => ({ id: '55', name: 'Page' }) }; calls.push({ url, msg: init.body.get('message') }); return { ok: true, json: async () => (/photos$/.test(url) ? { id: '1', post_id: '55_2' } : { id: 'c9' }) }; };
  const today = dp.pick(list, '2027-01-10');
  const prev = { date: '2027-01-09', n: 44, q: today.y, fbPostId: '55_1' };
  const rec = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', today, prev, env, fetchImpl: fake, log: m => logs.push(m) });
  assert.equal(rec.fbPostId, '55_2');
  assert.equal(rec.answeredPrev, true);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/55/photos');
  assert.equal(calls[1].url, 'https://graph.facebook.com/v21.0/55_1/comments');
  assert.ok(calls[1].msg.startsWith('✅ Correct answer: ' + today.y.answer + ') '));
  // same day again → not posted twice, id kept
  calls.length = 0;
  const again = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', today, prev: rec, env, fetchImpl: fake, log: m => logs.push(m) });
  assert.equal(calls.length, 0); assert.equal(again.fbPostId, '55_2'); assert.ok(logs.some(m => /not posting twice/.test(m)));
  // --force posts again
  await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', today, prev: rec, env, fetchImpl: fake, force: true, log: () => {} });
  assert.equal(calls.length, 1);
  // a failing answer comment does not fail the day
  const half = async (url, init) => !init ? { ok: true, json: async () => ({ id: '55' }) } : /photos$/.test(url) ? { ok: true, json: async () => ({ post_id: '55_3' }) } : { ok: false, status: 403, json: async () => ({ error: { message: 'needs pages_manage_engagement' } }) };
  const r3 = await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', today, prev, env, fetchImpl: half, log: m => logs.push(m) });
  assert.equal(r3.fbPostId, '55_3'); assert.ok(logs.some(m => /Could not comment/.test(m)));
  // not connected → nothing sent
  calls.length = 0;
  await dp.publish({ img: f, cap: 'cap', date: '2027-01-10', today, prev, env: {}, fetchImpl: fake, log: () => {} });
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
