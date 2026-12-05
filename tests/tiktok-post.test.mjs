// v3.72: daily Question of the Day on TikTok (tools/tiktok-post.mjs) — no network, TikTok is mocked
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as tt from '../tools/tiktok-post.mjs';

const ENV = { TIKTOK_CLIENT_KEY: ' awkey123 ', TIKTOK_CLIENT_SECRET: '"sec-ret-456"' };
const quiet = () => {};

// A fake TikTok: records calls, answers like the real API.
function fakeTikTok({ privacy = ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'], refreshFail = false, newRefresh = 'rt-2', statuses = ['PROCESSING_UPLOAD', 'SEND_TO_USER_INBOX'] } = {}) {
  const calls = [];
  let st = 0;
  const json = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body).replace('"POSTID"', '7300000000000000001') });
  const f = async (url, opt = {}) => {
    const u = String(url), body = opt.body;
    calls.push({ url: u, method: opt.method, headers: opt.headers || {}, body: typeof body === 'string' ? body : (body ? '[binary ' + body.length + ']' : '') });
    if (u.endsWith('/v2/oauth/token/')) {
      const p = new URLSearchParams(body);
      if (p.get('client_key') !== 'awkey123' || p.get('client_secret') !== 'sec-ret-456') return json(400, { error: 'invalid_client', error_description: 'bad client' });
      if (p.get('grant_type') === 'refresh_token' && (refreshFail || p.get('refresh_token') === 'dead')) return json(400, { error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.', log_id: 'L1' });
      if (p.get('grant_type') === 'authorization_code' && p.get('code') !== 'good-code') return json(400, { error: 'invalid_grant', error_description: 'Authorization code is expired.' });
      return json(200, { access_token: 'act.secret', expires_in: 86400, open_id: 'oid', refresh_token: newRefresh, refresh_expires_in: 31536000, scope: 'user.info.basic,video.upload,video.publish', token_type: 'Bearer' });
    }
    if (u.endsWith('/creator_info/query/')) return json(200, { data: { creator_username: 'cprecnepal', creator_nickname: 'CPREC Nepal', privacy_level_options: privacy, comment_disabled: false, duet_disabled: false, stitch_disabled: true, max_video_post_duration_sec: 600 }, error: { code: 'ok', message: '' } });
    if (u.endsWith('/inbox/video/init/') || u.endsWith('/publish/video/init/')) {
      const b = JSON.parse(body);
      if (u.endsWith('/publish/video/init/') && !privacy.includes(b.post_info.privacy_level)) return json(403, { error: { code: 'privacy_level_option_mismatch', message: 'no', log_id: 'L2' } });
      return json(200, { data: { publish_id: 'v_inbox_file~v2.1', upload_url: 'https://open-upload.tiktokapis.com/video/?upload_id=1&upload_token=x' }, error: { code: 'ok' } });
    }
    if (u.startsWith('https://open-upload.tiktokapis.com/')) return { ok: true, status: 201, json: async () => ({}) };
    if (u.endsWith('/status/fetch/')) { const s = statuses[Math.min(st++, statuses.length - 1)]; return json(200, { data: { status: s, ...(s === 'FAILED' ? { fail_reason: 'file_format_check_failed' } : {}), ...(s === 'PUBLISH_COMPLETE' ? { publicaly_available_post_id: ['POSTID'] } : {}) }, error: { code: 'ok' } }); }
    if (u.includes('/v2/user/info/')) return json(200, { data: { user: { display_name: 'CPREC Nepal' } }, error: { code: 'ok' } });
    return json(404, { error: { code: 'not_found', message: u } });
  };
  f.calls = calls;
  return f;
}
function day(rec = { date: '2026-12-05', n: 9, q: { q: 'Q?', options: ['a', 'b', 'c', 'd'], answer: 'A' } }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-'));
  fs.writeFileSync(path.join(dir, 'today.json'), JSON.stringify(rec));
  fs.writeFileSync(path.join(dir, 'caption.txt'), '🧠 Question of the Day #9\n\nQ?\n\n#AushadhiLicenseHub');
  fs.writeFileSync(path.join(dir, 'today.mp4'), Buffer.alloc(4096, 7));
  return dir;
}

test('saved login: encrypted, opens only with the same client secret', () => {
  const s = { refreshToken: 'rt-1', openId: 'oid' };
  const box = tt.sealState(s, 'sec-ret-456');
  assert.match(box, /^alh-tt1\./);
  assert.ok(!box.includes('rt-1'));
  assert.deepEqual(tt.openState(box, ' "sec-ret-456" '), s, 'pasted secrets are cleaned');
  assert.equal(tt.openState(box, 'other'), null);
  assert.equal(tt.openState('garbage', 'sec-ret-456'), null);
});

test('connect page link and pasted code', () => {
  const u = new URL(tt.authorizeUrl('awkey123', 'st8'));
  assert.equal(u.origin + u.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://aushadhi.cprecnepal.org.np/tiktok-connect.html');
  assert.equal(u.searchParams.get('scope'), 'user.info.basic,video.upload,video.publish');
  assert.equal(tt.codeFrom('  abc*1!xyz '), 'abc*1!xyz');
  assert.equal(tt.codeFrom('https://aushadhi.cprecnepal.org.np/tiktok-connect.html?code=abc%2A1%21xyz&scopes=x&state=s'), 'abc*1!xyz');
  // the page and its script exist, with a strict CSP and no referrer
  const html = fs.readFileSync(new URL('../tiktok-connect.html', import.meta.url), 'utf8');
  assert.match(html, /script-src 'self'/);
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /noindex/);
  const js = fs.readFileSync(new URL('../assets/tiktok-connect.js', import.meta.url), 'utf8');
  assert.match(js, /history\.replaceState/);
  assert.match(js, /alh_tt_state/);
});

test('connect: code → login; a used/expired code explains what to do', async () => {
  const f = fakeTikTok();
  const rec = await tt.exchangeCode('good-code', ENV, f);
  assert.equal(rec.refreshToken, 'rt-2');
  assert.equal(new URLSearchParams(f.calls[0].body).get('redirect_uri'), tt.REDIRECT_URI);
  await assert.rejects(tt.exchangeCode('old', ENV, f), /work once[^]*Connect TikTok/);
  await assert.rejects(tt.exchangeCode('x', {}, f), /TIKTOK_CLIENT_KEY/);
});

test('renewal: saved login first, then the TIKTOK_REFRESH_TOKEN secret; clear error when both fail', async () => {
  const notes = [];
  const r = await tt.refresh({ refreshToken: 'dead' }, { ...ENV, TIKTOK_REFRESH_TOKEN: 'rt-1' }, fakeTikTok(), (m) => notes.push(m));
  assert.equal(r.refreshToken, 'rt-2');
  assert.match(notes.join(), /TIKTOK_REFRESH_TOKEN secret/);
  await assert.rejects(tt.refresh(null, ENV, fakeTikTok()), /not connected yet/);
  await assert.rejects(tt.refresh({ refreshToken: 'x' }, ENV, fakeTikTok({ refreshFail: true })), /invalid_grant[^]*Connect the account again/);
});

test('not connected: no secrets → nothing sent, no failure', async () => {
  const f = fakeTikTok(), logs = [];
  const out = await tt.run({ dir: day(), post: true, env: {}, fetchImpl: f, log: (m) => logs.push(m), video: false });
  assert.equal(f.calls.length, 0);
  assert.equal(out.rec.tiktok, undefined);
  assert.match(logs.join(), /post by hand/);
});

test('inbox mode (default): one PUT of the whole video, waits for SEND_TO_USER_INBOX, keeps the new login', async () => {
  const f = fakeTikTok(), saved = [];
  const out = await tt.run({ dir: day(), post: true, env: ENV, fetchImpl: f, log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0, onState: (s) => saved.push(s) });
  assert.equal(out.rec.tiktok.mode, 'inbox');
  assert.equal(out.rec.tiktok.status, 'SEND_TO_USER_INBOX');
  assert.equal(saved[0].refreshToken, 'rt-2');
  assert.equal(saved[0].accessToken, undefined, 'the access token is never stored');
  const init = f.calls.find(c => c.url.endsWith('/inbox/video/init/'));
  assert.deepEqual(JSON.parse(init.body), { source_info: { source: 'FILE_UPLOAD', video_size: 4096, chunk_size: 4096, total_chunk_count: 1 } });
  assert.equal(init.headers.Authorization, 'Bearer act.secret');
  const put = f.calls.find(c => c.method === 'PUT');
  assert.equal(put.headers['Content-Range'], 'bytes 0-4095/4096');
  assert.equal(put.headers['Content-Type'], 'video/mp4');
  assert.ok(!f.calls.some(c => c.url.endsWith('/creator_info/query/')), 'inbox needs no creator info');
});

test('never twice a day, but the login is still renewed; --force sends again', async () => {
  const dir = day(), prev = { date: '2026-12-05', tiktok: { publishId: 'p1', status: 'SEND_TO_USER_INBOX' } }, logs = [];
  const f = fakeTikTok(), saved = [];
  const out = await tt.run({ dir, prev, post: true, env: ENV, fetchImpl: f, log: (m) => logs.push(m), state: { refreshToken: 'rt-1' }, video: false, onState: (s) => saved.push(s) });
  assert.equal(out.rec.tiktok.publishId, 'p1');
  assert.ok(!f.calls.some(c => c.method === 'PUT'));
  assert.equal(saved.length, 1);
  assert.match(logs.join(), /not sending twice/);
  const f2 = fakeTikTok();
  const out2 = await tt.run({ dir, prev, post: true, force: true, env: ENV, fetchImpl: f2, log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 });
  assert.equal(out2.rec.tiktok.publishId, 'v_inbox_file~v2.1');
  // yesterday's record does not count for today
  const f3 = fakeTikTok();
  await tt.run({ dir, prev: { ...prev, date: '2026-12-04' }, post: true, env: ENV, fetchImpl: f3, log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 });
  assert.ok(f3.calls.some(c => c.method === 'PUT'));
});

test('direct mode: caption + allowed privacy; an unaudited app (SELF_ONLY only) gets a clear message', async () => {
  const f = fakeTikTok({ statuses: ['PROCESSING_UPLOAD', 'PUBLISH_COMPLETE'] });
  const out = await tt.run({ dir: day(), post: true, env: { ...ENV, TIKTOK_MODE: 'direct' }, fetchImpl: f, log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 });
  assert.equal(out.rec.tiktok.mode, 'direct');
  assert.equal(out.rec.tiktok.status, 'PUBLISH_COMPLETE');
  assert.equal(out.rec.tiktok.postId, '7300000000000000001');
  const init = JSON.parse(f.calls.find(c => c.url.endsWith('/publish/video/init/')).body);
  assert.equal(init.post_info.privacy_level, 'PUBLIC_TO_EVERYONE');
  assert.match(init.post_info.title, /Question of the Day #9/);
  assert.equal(init.post_info.disable_stitch, true, 'follows the account settings');
  await assert.rejects(tt.run({ dir: day(), post: true, env: { ...ENV, TIKTOK_MODE: 'direct' }, fetchImpl: fakeTikTok({ privacy: ['SELF_ONLY'] }), log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 }),
    /not audited yet[^]*TIKTOK_MODE=inbox/);
  const f4 = fakeTikTok({ privacy: ['SELF_ONLY'] });
  const own = await tt.run({ dir: day(), post: true, env: { ...ENV, TIKTOK_MODE: 'direct', TIKTOK_PRIVACY: 'self_only' }, fetchImpl: f4, log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 });
  assert.equal(own.rec.tiktok.publishId, 'v_inbox_file~v2.1');
});

test('TikTok processing failure is reported with the reason', async () => {
  await assert.rejects(tt.run({ dir: day(), post: true, env: ENV, fetchImpl: fakeTikTok({ statuses: ['FAILED'] }), log: quiet, state: { refreshToken: 'rt-1' }, video: false, pollMs: 0 }),
    /file_format_check_failed/);
});

test('caption fits TikTok (2,200 characters)', () => {
  assert.equal(tt.ttCaption('short'), 'short');
  const long = tt.ttCaption('word '.repeat(1000));
  assert.ok(long.length <= 2200 && long.endsWith('…'));
});

function ffmpeg() {
  const p = process.env.FFMPEG_PATH || 'ffmpeg';
  try { execFileSync(p, ['-version'], { stdio: 'ignore' }); return p; } catch (e) { return ''; }
}
test('video: 1080×1920, 12 s, H.264 + AAC (skipped without ffmpeg)', { skip: !ffmpeg() && 'ffmpeg not installed' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttv-')), png = path.join(dir, 'in.png'), mp4 = path.join(dir, 'out.mp4');
  execFileSync(ffmpeg(), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0xeef6ff:s=1080x1350', '-frames:v', '1', png]);
  const size = tt.makeVideo(png, mp4, { FFMPEG_PATH: ffmpeg() });
  assert.ok(size > 1000 && size < 20 * 1024 * 1024, 'size ' + size);
  let info = '';
  try { execFileSync(ffmpeg(), ['-i', mp4], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { info = String(e.stderr); }
  assert.match(info, /Duration: 00:00:12\.0/);
  assert.match(info, /h264.*1080x1920/);
  assert.match(info, /Audio: aac/);
});
