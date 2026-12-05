#!/usr/bin/env node
/* Aushadhi License Hub — daily "Question of the Day" on TikTok (v3.72)
 *
 * Runs after tools/daily-post.mjs (same workflow, same question):
 *   1. turns daily-post/today.png into a 12-second 1080×1920 video
 *      (daily-post/today.mp4 — also on the daily-post release for posting by hand)
 *   2. sends it to the CPREC TikTok account through TikTok's Content Posting API:
 *        TIKTOK_MODE=inbox  (default) the video lands in the TikTok app's inbox as a
 *                           draft; open the notification, add a sound, paste the
 *                           caption, Post. Works before TikTok's app audit.
 *        TIKTOK_MODE=direct posted straight to the profile with the caption, no taps.
 *                           Public posts need an app that passed TikTok's audit —
 *                           before that TikTok only allows private (SELF_ONLY) posts.
 *   Never twice a day (--force sends again). The record goes into today.json.
 *
 *   node tools/tiktok-post.mjs --dir daily-post --prev prev/today.json [--post] [--force]
 *   node tools/tiktok-post.mjs --connect            # one time: code from tiktok-connect.html
 *   node tools/tiktok-post.mjs --check              # token + account check, no posting
 *
 * Secrets (GitHub → Settings → Secrets → Actions): TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET.
 * Connecting (docs/TIKTOK-AUTOPOST.md) stores the account's refresh token — encrypted
 * with a key made from TIKTOK_CLIENT_SECRET — as tiktok-state.enc on the daily-post
 * release. TikTok may hand out a new refresh token at each renewal; the new one is
 * saved there every day, so nobody has to copy tokens by hand. TIKTOK_REFRESH_TOKEN
 * (optional secret) is used only if that file is missing or cannot be opened.
 * Tokens are never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API = 'https://open.tiktokapis.com';
export const REDIRECT_URI = 'https://aushadhi.cprecnepal.org.np/tiktok-connect.html';
export const VIDEO_SECONDS = 12;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const clean = (v) => String(v || '').trim().replace(/^["'\s]+|["',\s]+$/g, '').replace(/\s+/g, '');

// ---------- encrypted token state (safe to keep on the public release) ----------
const keyFrom = (secret) => crypto.createHash('sha256').update('alh-tiktok-state:' + clean(secret)).digest();
export function sealState(obj, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return 'alh-tt1.' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function openState(text, secret) {
  try {
    const raw = Buffer.from(String(text || '').trim().replace(/^alh-tt1\./, ''), 'base64');
    if (raw.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
  } catch (e) { return null; }
}

export function ttCreds(env = process.env) {
  return { key: clean(env.TIKTOK_CLIENT_KEY), secret: clean(env.TIKTOK_CLIENT_SECRET), refresh: clean(env.TIKTOK_REFRESH_TOKEN) };
}
const mask = (env, v) => { if (v && env.GITHUB_ACTIONS) console.log('::add-mask::' + v); };

// TikTok's own words + log id, so the run annotation says what to fix.
function ttError(j, r) {
  const e = (j && j.error && typeof j.error === 'object') ? j.error : {};
  const code = e.code || (typeof j?.error === 'string' ? j.error : '') || ('HTTP ' + (r && r.status));
  const msg = e.message || j?.error_description || '';
  const hint = {
    invalid_grant: ' — the saved login is no longer valid. Connect the account again (docs/TIKTOK-AUTOPOST.md, Part 5).',
    invalid_client: ' — TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET are wrong (copy them again from the app\'s page on developers.tiktok.com).',
    scope_not_authorized: ' — the account did not allow posting. Connect it again and tick every permission (Part 5).',
    unaudited_client_can_only_post_to_private_accounts: ' — TikTok has not audited the app yet, so it cannot post publicly. Use TIKTOK_MODE=inbox (the default) until the audit passes (Part 8).',
    privacy_level_option_mismatch: ' — the account does not allow that privacy level (before the audit only SELF_ONLY works). Use inbox mode (Part 8).',
    spam_risk_too_many_pending_share: ' — 5 drafts are already waiting in the TikTok inbox. Post or delete them in the TikTok app.',
    spam_risk_too_many_posts: ' — TikTok\'s daily posting limit for the account is reached. It will work again tomorrow.',
    access_token_invalid: ' — the token was refused. Connect the account again (Part 5).',
    url_ownership_unverified: ' — unexpected: this tool uploads the file itself.',
  }[code] || '';
  return `${code}${msg ? ': ' + msg : ''}${e.log_id || j?.log_id ? ` (log id ${e.log_id || j.log_id})` : ''}${hint}`;
}
// Post ids are 19-digit numbers — too big for JSON.parse; keep them as text.
export function parseJson(text) {
  try { return JSON.parse(String(text).replace(/("publicaly?_available_post_id"\s*:\s*\[)([^\]]*)\]/g, (m, a, b) => a + b.replace(/(\d{15,})/g, '"$1"') + ']')); }
  catch (e) { return {}; }
}
async function readJson(r) {
  if (typeof r.text === 'function') return parseJson(await r.text().catch(() => ''));
  return r.json().catch(() => ({}));
}
async function call(fetchImpl, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json; charset=UTF-8'; payload = JSON.stringify(body); }
  const r = await fetchImpl(url, { method: 'POST', headers, body: payload });
  const j = await readJson(r);
  const bad = !r.ok || (typeof j.error === 'string' && j.error) || (j.error && typeof j.error === 'object' && j.error.code && j.error.code !== 'ok');
  if (bad) { const err = new Error(ttError(j, r)); err.code = (j.error && j.error.code) || j.error || ''; throw err; }
  return j;
}

// ---------- OAuth ----------
export function authorizeUrl(clientKey, state, scopes = ['user.info.basic', 'video.upload', 'video.publish']) {
  const q = new URLSearchParams({ client_key: clientKey, scope: scopes.join(','), response_type: 'code', redirect_uri: REDIRECT_URI, state });
  return 'https://www.tiktok.com/v2/auth/authorize/?' + q.toString();
}
// The code from tiktok-connect.html; people may paste the whole address instead.
export function codeFrom(input) {
  let s = String(input || '').trim();
  const m = s.match(/[?&]code=([^&#\s]+)/);
  if (m) s = m[1];
  try { s = decodeURIComponent(s); } catch (e) { /* keep */ }
  return s.replace(/^["'\s]+|["'\s]+$/g, '');
}
function tokenRecord(j, now = Date.now()) {
  if (!j.access_token || !j.refresh_token) throw new Error('TikTok did not return a token' + (j.error ? ': ' + ttError(j) : ''));
  return {
    v: 1, openId: j.open_id || '', scope: String(j.scope || ''), refreshToken: j.refresh_token,
    refreshExpires: new Date(now + (Number(j.refresh_expires_in) || 31536000) * 1000).toISOString(),
    accessToken: j.access_token, accessExpires: new Date(now + (Number(j.expires_in) || 86400) * 1000).toISOString(),
    savedAt: new Date(now).toISOString(),
  };
}
export async function exchangeCode(code, env = process.env, fetchImpl = fetch) {
  const { key, secret } = ttCreds(env);
  if (!key || !secret) throw new Error('Set the TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET secrets first (docs/TIKTOK-AUTOPOST.md, Part 4).');
  const c = codeFrom(code);
  if (!c) throw new Error('No code — open https://aushadhi.cprecnepal.org.np/tiktok-connect.html, connect, and paste the code it shows.');
  mask(env, c);
  const form = { client_key: key, client_secret: secret, code: c, grant_type: 'authorization_code', redirect_uri: env.TIKTOK_REDIRECT_URI || REDIRECT_URI };
  if (env.TIKTOK_CODE_VERIFIER) form.code_verifier = clean(env.TIKTOK_CODE_VERIFIER);
  let j;
  try { j = await call(fetchImpl, API + '/v2/oauth/token/', { form }); }
  catch (e) {
    throw new Error('TikTok refused the code: ' + e.message.replace(/ — the saved login[^]*$/, '') +
      ' — codes work once and only for a few minutes: connect again on tiktok-connect.html and run "Connect TikTok" straight away.');
  }
  const rec = tokenRecord(j); mask(env, rec.accessToken); mask(env, rec.refreshToken);
  return rec;
}
// A fresh access token from the saved state (or the TIKTOK_REFRESH_TOKEN secret).
export async function refresh(state, env = process.env, fetchImpl = fetch, log = console.log) {
  const { key, secret, refresh: fromSecret } = ttCreds(env);
  const tries = [];
  if (state && state.refreshToken) tries.push(['saved login (tiktok-state.enc)', state.refreshToken]);
  if (fromSecret && fromSecret !== (state && state.refreshToken)) tries.push(['TIKTOK_REFRESH_TOKEN secret', fromSecret]);
  if (!tries.length) throw new Error('TikTok account not connected yet — follow docs/TIKTOK-AUTOPOST.md, Part 5 ("Connect TikTok").');
  let last;
  for (const [label, rt] of tries) {
    try {
      const j = await call(fetchImpl, API + '/v2/oauth/token/', { form: { client_key: key, client_secret: secret, grant_type: 'refresh_token', refresh_token: rt } });
      const rec = { ...tokenRecord(j), openId: j.open_id || (state && state.openId) || '' };
      mask(env, rec.accessToken); mask(env, rec.refreshToken);
      if (label !== tries[0][0]) log(`::notice::Used the ${label} (the saved login did not work).`);
      return rec;
    } catch (e) { last = e; }
  }
  throw new Error('TikTok login renewal failed: ' + last.message);
}

// ---------- account info ----------
export async function creatorInfo(token, fetchImpl = fetch) {
  return (await call(fetchImpl, API + '/v2/post/publish/creator_info/query/', { token, body: {} })).data || {};
}
export async function userName(token, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(API + '/v2/user/info/?fields=open_id,display_name', { headers: { Authorization: 'Bearer ' + token } });
    const j = await readJson(r);
    return (j.data && j.data.user && j.data.user.display_name) || '';
  } catch (e) { return ''; }
}

// ---------- video ----------
// 1080×1920 (TikTok 9:16): the post image in the middle on a blurred copy of itself,
// with a silent sound track (TikTok handles videos without audio badly).
export function ffmpegArgs(png, mp4, seconds = VIDEO_SECONDS) {
  return ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-t', String(seconds), '-i', png,
    '-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-filter_complex', '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=28:4,eq=brightness=-0.04[bg];' +
      '[0:v]scale=1000:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2-40,format=yuv420p[v]',
    '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-tune', 'stillimage', '-r', '30',
    '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', mp4];
}
export function makeVideo(png, mp4, env = process.env) {
  execFileSync(env.FFMPEG_PATH || 'ffmpeg', ffmpegArgs(png, mp4), { stdio: ['ignore', 'inherit', 'inherit'] });
  return fs.statSync(mp4).size;
}

// TikTok captions: up to 2,200 characters for the API title.
export function ttCaption(cap, max = 2200) {
  let s = String(cap || '').trim();
  if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return s;
}

// ---------- upload ----------
// Whole file in one PUT (our video is ~1 MB; TikTok allows one chunk up to 64 MB).
export async function sendVideo({ token, file, mode = 'inbox', caption = '', privacy = '', fetchImpl = fetch, log = console.log, pollMs = 5000 }) {
  const buf = fs.readFileSync(file), size = buf.length;
  if (size > 64 * 1024 * 1024) throw new Error('Video over 64 MB');
  const source_info = { source: 'FILE_UPLOAD', video_size: size, chunk_size: size, total_chunk_count: 1 };
  let init;
  if (mode === 'direct') {
    const info = await creatorInfo(token, fetchImpl);
    const opts = info.privacy_level_options || [];
    const want = privacy || 'PUBLIC_TO_EVERYONE';
    if (!opts.includes(want)) {
      throw new Error(`TikTok does not allow ${want} for @${info.creator_username || 'the account'} (allowed: ${opts.join(', ') || 'none'}).` +
        (opts.length === 1 && opts[0] === 'SELF_ONLY' ? ' This means the app is not audited yet — use TIKTOK_MODE=inbox (docs/TIKTOK-AUTOPOST.md, Part 8).' : ' Set the TIKTOK_PRIVACY variable to one of the allowed values.'));
    }
    if (info.max_video_post_duration_sec && info.max_video_post_duration_sec < VIDEO_SECONDS) throw new Error(`The account only allows ${info.max_video_post_duration_sec}-second videos.`);
    init = await call(fetchImpl, API + '/v2/post/publish/video/init/', { token, body: {
      post_info: { title: ttCaption(caption), privacy_level: want, disable_comment: !!info.comment_disabled, disable_duet: !!info.duet_disabled, disable_stitch: !!info.stitch_disabled, video_cover_timestamp_ms: 1000 },
      source_info } });
  } else {
    init = await call(fetchImpl, API + '/v2/post/publish/inbox/video/init/', { token, body: { source_info } });
  }
  const { publish_id: publishId, upload_url: uploadUrl } = init.data || {};
  if (!publishId || !uploadUrl) throw new Error('TikTok did not return an upload address');
  const put = await fetchImpl(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size), 'Content-Range': `bytes 0-${size - 1}/${size}` }, body: buf });
  if (!(put.status === 201 || put.ok)) throw new Error(`TikTok refused the video upload (HTTP ${put.status})`);
  // follow processing: inbox → SEND_TO_USER_INBOX; direct → PUBLISH_COMPLETE
  let status = 'PROCESSING_UPLOAD', d = {};
  for (let i = 0; i < 36; i++) {
    await sleep(pollMs);
    d = (await call(fetchImpl, API + '/v2/post/publish/status/fetch/', { token, body: { publish_id: publishId } })).data || {};
    status = d.status || status;
    if (status === 'FAILED') throw new Error('TikTok could not process the video: ' + (d.fail_reason || 'unknown reason') + ` (publish id ${publishId})`);
    if (status === 'SEND_TO_USER_INBOX' || status === 'PUBLISH_COMPLETE') break;
  }
  const postId = (d.publicaly_available_post_id || d.publicly_available_post_id || [])[0];
  return { publishId, status, ...(postId ? { postId: String(postId) } : {}) };
}

// ---------- one day ----------
export async function run({ dir, prev = null, post = false, force = false, env = process.env, fetchImpl = fetch, log = console.log, state = null, video = true, pollMs, onState = null }) {
  const png = path.join(dir, 'today.png'), mp4 = path.join(dir, 'today.mp4'), jf = path.join(dir, 'today.json');
  const rec = fs.existsSync(jf) ? JSON.parse(fs.readFileSync(jf, 'utf8')) : {};
  const date = rec.date || '';
  if (video) log(`Video for TikTok: ${mp4} (${Math.round(makeVideo(png, mp4, env) / 1024)} KB, ${VIDEO_SECONDS} s, 1080×1920)`);
  const out = { rec, newState: null };
  if (prev && prev.date === date && prev.tiktok && prev.tiktok.publishId) rec.tiktok = prev.tiktok; // re-run the same day
  if (!post) return out;
  const { key, secret } = ttCreds(env);
  if (!key || !secret) { log('TikTok not connected (TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET) — download today.mp4 + caption.txt and post by hand.'); return out; }
  const tok = await refresh(state, env, fetchImpl, log);
  out.newState = { ...tok, accessToken: undefined, accessExpires: undefined };
  if (onState) onState(out.newState); // saved at once: a renewed refresh token must survive a failed upload
  const days = Math.round((Date.parse(tok.refreshExpires) - Date.now()) / 86400000);
  if (days < 30) log(`::warning::The TikTok login ends in ${days} days — connect the account again (docs/TIKTOK-AUTOPOST.md, Part 5).`);
  if (rec.tiktok && rec.tiktok.publishId && !force) { log(`Already sent to TikTok today (${rec.tiktok.publishId}, ${rec.tiktok.status}) — not sending twice. TikTok login OK.`); return out; }
  const mode = String(env.TIKTOK_MODE || 'inbox').trim().toLowerCase() === 'direct' ? 'direct' : 'inbox';
  const cap = fs.existsSync(path.join(dir, 'caption.txt')) ? fs.readFileSync(path.join(dir, 'caption.txt'), 'utf8') : '';
  const r = await sendVideo({ token: tok.accessToken, file: mp4, mode, caption: cap, privacy: String(env.TIKTOK_PRIVACY || '').trim().toUpperCase(), fetchImpl, log, ...(pollMs !== undefined ? { pollMs } : {}) });
  rec.tiktok = { mode, ...r, at: new Date().toISOString() };
  if (mode === 'inbox') log(`Sent to the TikTok inbox (${r.publishId}, ${r.status}). Open TikTok → notification "Your video is ready" → add a sound, paste caption.txt → Post.`);
  else log(`Posted to TikTok (${r.publishId}, ${r.status}${r.postId ? ', post ' + r.postId : ''}).`);
  return out;
}

// ---------- CLI ----------
async function main() {
  const argv = process.argv.slice(2), get = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : ''; };
  const env = process.env, { secret } = ttCreds(env);
  const stateIn = get('--state-in') || 'tt/tiktok-state.enc', stateOut = get('--state-out') || 'tiktok-state.enc';
  let state = null;
  if (secret && fs.existsSync(stateIn)) {
    state = openState(fs.readFileSync(stateIn, 'utf8'), secret);
    if (!state) console.log('::warning::tiktok-state.enc could not be opened (TIKTOK_CLIENT_SECRET changed?) — trying the TIKTOK_REFRESH_TOKEN secret.');
  }
  const save = (s) => { if (s) { fs.writeFileSync(stateOut, sealState(s, secret) + '\n'); console.log('Saved the (encrypted) TikTok login for tomorrow.'); } };

  if (argv.includes('--connect')) {
    const rec = await exchangeCode(env.TIKTOK_CODE || get('--code'), env);
    const name = await userName(rec.accessToken);
    let info = {};
    try { info = await creatorInfo(rec.accessToken); } catch (e) { console.log('::warning::' + e.message); }
    save({ ...rec, accessToken: undefined, accessExpires: undefined });
    console.log(`Connected TikTok account: ${name || info.creator_nickname || '?'}${info.creator_username ? ' (@' + info.creator_username + ')' : ''}`);
    console.log(`Permissions: ${rec.scope || '?'}  ·  login valid until ${rec.refreshExpires.slice(0, 10)}`);
    console.log(`Privacy levels allowed for direct posts: ${(info.privacy_level_options || []).join(', ') || '?'}`);
    if (!/video\.upload|video\.publish/.test(rec.scope)) console.log('::warning::No posting permission was granted — connect again and allow everything.');
    console.log('::notice::TikTok connected. The daily run sends the video every morning at 07:00.');
    return;
  }
  if (argv.includes('--check')) {
    const tok = await refresh(state, env);
    save({ ...tok, accessToken: undefined, accessExpires: undefined });
    const info = await creatorInfo(tok.accessToken).catch(e => ({ err: e.message }));
    console.log(`TikTok login OK: ${info.creator_nickname || '?'} (@${info.creator_username || '?'}); permissions ${tok.scope}; privacy options ${(info.privacy_level_options || []).join(', ')}${info.err ? '; ' + info.err : ''}`);
    return;
  }
  const dir = path.resolve(get('--dir') || 'daily-post');
  let prev = null;
  const pf = get('--prev');
  if (pf && fs.existsSync(pf)) { try { prev = JSON.parse(fs.readFileSync(pf, 'utf8')); } catch (e) { prev = null; } }
  let out, failed = null;
  try { out = await run({ dir, prev, post: argv.includes('--post'), force: argv.includes('--force'), env, state, onState: save }); }
  catch (e) { failed = e; }
  if (out) {
    fs.writeFileSync(path.join(dir, 'today.json'), JSON.stringify(out.rec, null, 1) + '\n');
  } else if (failed) {
    const jf = path.join(dir, 'today.json');
    try { const rec = JSON.parse(fs.readFileSync(jf, 'utf8')); rec.tiktokError = String(failed.message).slice(0, 300); fs.writeFileSync(jf, JSON.stringify(rec, null, 1) + '\n'); } catch (e) { /* keep */ }
  }
  if (failed) throw failed;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error('::error::' + String(e.message || e).replace(/\r?\n/g, ' ')); process.exit(1); });
}
