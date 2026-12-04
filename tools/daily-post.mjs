#!/usr/bin/env node
/* Aushadhi License Hub — daily Facebook "Question of the Day" (v3.66)
 *
 * Makes one 1080×1350 image (Facebook portrait 4:5) with today's question,
 * the four options, "Comment the correct answer", the Aushadhi logo, the
 * website and the support email, plus a ready-to-paste caption that also
 * reveals YESTERDAY's answer with its explanation.
 *
 *   node tools/daily-post.mjs                    # today (Nepal time) → daily-post/
 *   node tools/daily-post.mjs --date 2026-12-25  # any day (same question every time)
 *   node tools/daily-post.mjs --post             # …publish to the Facebook Page (once a day;
 *                                                #    --force posts again) and comment
 *                                                #    yesterday's answer under yesterday's post
 *
 * Questions: the public NPC model set (mcqs-npc-data.js — already bundled in
 * the website), in a fixed seeded order, so the same date always gives the
 * same question and yesterday's answer is known; nothing repeats until the
 * whole set has been used. A question in social/daily-questions.json with a
 * "date" replaces the rotation on that day only (the rotation is not shifted).
 * With --prev <file> (yesterday's today.json) the caption reveals exactly what
 * was posted yesterday, even if it was a special-day question.
 *
 * Publishing (--post) needs two environment variables (GitHub secrets):
 *   FB_PAGE_ID     the numeric Facebook Page id
 *   FB_PAGE_TOKEN  a Page access token with pages_manage_posts
 *                  (+ pages_manage_engagement for the answer comment)
 * Without them the image and caption are still made (download and post by hand).
 *
 * Rendering uses Chrome through puppeteer-core: set CHROME_PATH, or it tries
 * the usual Linux/macOS/Windows locations (GitHub's ubuntu runners have Chrome).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITE = 'aushadhi.cprecnepal.org.np';
export const EMAIL = 'support@aushadhi.cprecnepal.org.np';
export const START = '2026-11-27'; // day #1 of the series
const SEED = 20261201;

// ---------- question pool ----------
export function loadPool(root = ROOT) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'mcqs-npc-data.js'), 'utf8'), ctx);
  const npc = Array.isArray(ctx.window.NPC_MCQS) ? ctx.window.NPC_MCQS : [];
  let extra = [];
  const ef = path.join(root, 'social', 'daily-questions.json');
  if (fs.existsSync(ef)) extra = JSON.parse(fs.readFileSync(ef, 'utf8'));
  const ok = (q) => q && typeof q.q === 'string' && q.q.trim().length >= 8 && q.q.length <= 260 &&
    Array.isArray(q.options) && q.options.length === 4 && q.options.every(o => String(o || '').trim() && String(o).length <= 110) &&
    /^[ABCD]$/.test(String(q.answer || '').trim().toUpperCase());
  const clean = (q) => ({ q: q.q.trim().replace(/[.…]{4,}/g, '……'), options: Array.from(q.options, o => String(o).trim()),
    answer: String(q.answer).trim().toUpperCase(), explanation: String(q.explanation || '').trim(), subject: String(q.subject || 'Pharmacy'),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(String(q.date || '')) ? { date: q.date } : {}) });
  // Only NPC questions with an explanation (their key was checked against it).
  return { extra: extra.filter(q => ok(q) && /^\d{4}-\d{2}-\d{2}$/.test(String(q.date || ''))).map(clean), npc: npc.filter(q => ok(q) && String(q.explanation || '').trim()).map(clean) };
}

function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function order(pool) {
  const a = pool.npc.slice(), rnd = mulberry32(SEED);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  a.special = pool.extra; // dated questions, used on their day only
  return a;
}
export function nepalToday(now = new Date()) {
  return new Date(now.getTime() + (5 * 60 + 45) * 60000).toISOString().slice(0, 10); // UTC+5:45, no DST
}
export function dayNumber(date) { return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(START + 'T00:00:00Z')) / 86400000) + 1; }
const shift = (date, d) => new Date(Date.parse(date + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
export function pick(list, date, prev) {
  const at = (d) => {
    const sp = (list.special || []).find(x => x.date === d);
    if (sp) return sp;
    const n = dayNumber(d);
    return list[((n - 1) % list.length + list.length) % list.length];
  };
  const yd = shift(date, -1);
  const y = prev && prev.date === yd && prev.q && prev.q.options ? prev.q : at(yd);
  return { n: dayNumber(date), q: at(date), y };
}

// ---------- caption ----------
export function caption({ n, q, y }, date) {
  const L = ['A', 'B', 'C', 'D'];
  const pretty = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const lines = [
    `🧠 Question of the Day${n > 0 ? ' #' + n : ''} · ${pretty}`,
    '',
    q.q,
    '',
    ...q.options.map((o, i) => `${L[i]}) ${o}`),
    '',
    '👇 Comment the correct answer (A, B, C or D)! The answer comes with tomorrow\'s question.',
  ];
  if (n > 1 && y) {
    lines.push('', `✅ Yesterday's answer (#${n - 1}): ${y.answer}) ${y.options[L.indexOf(y.answer)]}`);
    if (y.explanation) lines.push(`💡 ${y.explanation}`);
  }
  lines.push('',
    `📚 Practise more B.Pharm / NPC license exam MCQs, mock tests and notes: https://${SITE}`,
    `📧 ${EMAIL}`,
    '',
    '#AushadhiLicenseHub #CPRECNepal #NPC #PharmacyLicenseExam #Pharmacy #Nepal #MCQ #QuestionOfTheDay');
  return lines.join('\n');
}

// ---------- image ----------
const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="#079669" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20"/></svg>';
const MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="#079669" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="M3 6l9 7 9-7"/></svg>';
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function html({ n, q }, date, root = ROOT) {
  const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'assets', 'logo-512.png')).toString('base64');
  const pretty = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const len = q.q.length + q.options.join('').length;
  const qSize = q.q.length > 170 ? 44 : q.q.length > 110 ? 50 : 56;
  const oSize = len > 380 ? 34 : len > 260 ? 37 : 40;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Space+Grotesk:wght@600;700&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1350px}
body{font-family:Inter,'Segoe UI','DejaVu Sans','Liberation Sans',Arial,sans-serif;color:#0f172a;
  background:linear-gradient(160deg,#eef6ff 0%,#f4fbf7 55%,#e9f7f0 100%);position:relative;overflow:hidden}
.bar{position:absolute;left:0;right:0;height:18px;background:linear-gradient(90deg,#1557a5,#079669)}
.top{top:0}.bot{bottom:0}
.blob{position:absolute;border-radius:50%;filter:blur(2px);opacity:.10}
.b1{width:520px;height:520px;background:#1557a5;top:-160px;right:-180px}
.b2{width:460px;height:460px;background:#079669;bottom:-170px;left:-160px}
.wrap{position:absolute;inset:18px 0;padding:46px 64px 0;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:22px}
header img{width:132px;height:132px;border-radius:28px;background:#fff;box-shadow:0 8px 24px rgba(21,87,165,.15)}
.brand{min-width:0}
.brand b{display:block;font:700 42px/1.05 'Space Grotesk',Inter,sans-serif;color:#1557a5;white-space:nowrap}
.brand b span{color:#079669}
.brand i{display:block;font-style:normal;font-size:22px;color:#475569;margin-top:8px;line-height:1.35}
.tag{margin-left:auto;text-align:right}
.tag{flex:0 0 auto}
.tag div{display:inline-block;background:#079669;color:#fff;font-weight:800;font-size:21px;line-height:1.25;letter-spacing:.5px;padding:12px 22px;border-radius:22px;text-align:center}
.tag small{display:block;font-size:20px;color:#64748b;margin-top:10px;font-weight:700;white-space:nowrap}
.card{margin-top:40px;background:#fff;border-radius:36px;padding:44px 48px 40px;box-shadow:0 18px 50px rgba(15,23,42,.10);border:2px solid #e2e8f0;flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;margin-bottom:24px}
.q{font-weight:700;font-size:${qSize}px;line-height:1.25;color:#0f172a}
.opts{margin-top:34px;display:flex;flex-direction:column;gap:20px}
.opt{display:flex;align-items:center;gap:24px;padding:20px 26px;border:3px solid #e2e8f0;border-radius:24px;font-size:${oSize}px;font-weight:600;line-height:1.2;background:#f8fafc}
.opt b{flex:0 0 66px;height:66px;border-radius:18px;background:#1557a5;color:#fff;display:flex;align-items:center;justify-content:center;font:700 36px 'Space Grotesk',Inter,sans-serif}
.cta{margin-top:auto;padding-top:30px;text-align:center;font-weight:800;font-size:38px;color:#079669}
.cta span{color:#1557a5}
footer{display:flex;flex-direction:column;align-items:center;gap:12px;padding-bottom:30px}
footer div{display:flex;align-items:center;gap:14px;background:#fff;border:2px solid #cfe9dd;border-radius:999px;padding:12px 30px;font-weight:700;font-size:28px;color:#065f46;white-space:nowrap}
footer svg{width:30px;height:30px;flex:0 0 30px}
</style></head><body>
<div class="bar top"></div><div class="bar bot"></div><div class="blob b1"></div><div class="blob b2"></div>
<div class="wrap">
  <header><img src="${logo}" alt="">
    <div class="brand"><b>Aushadhi <span>License Hub</span></b><i>by CPREC Nepal<br>B.Pharm · NPC License Exam Prep</i></div>
    <div class="tag"><div>QUESTION<br>OF THE DAY</div><small>${n > 0 ? '#' + n + ' · ' : ''}${esc(pretty)}</small></div></header>
  <div class="card">
    <div class="q">${esc(q.q)}</div>
    <div class="opts">${q.options.map((o, i) => `<div class="opt"><b>${'ABCD'[i]}</b><span>${esc(o)}</span></div>`).join('')}</div>
    <div class="cta">Comment the correct answer <span>A, B, C or D</span> below!</div>
  </div>
  <footer><div>${GLOBE}${SITE}</div><div>${MAIL}${EMAIL}</div></footer>
</div></body></html>`;
}

function findChrome() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  return c.find(p => p && fs.existsSync(p));
}
export async function render(page, outFile) {
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer-core');
  let executablePath = findChrome(), args = ['--no-sandbox', '--font-render-hinting=none'], headless = true;
  if (!executablePath) { // local fallback used by the tests
    const chromium = require('@sparticuz/chromium').default;
    executablePath = await chromium.executablePath();
    args = chromium.args.filter(a => !/single-process|no-zygote/.test(a)); headless = 'shell';
  }
  const browser = await puppeteer.launch({ executablePath, args, headless, defaultViewport: { width: 1080, height: 1350, deviceScaleFactor: 1 } });
  try {
    const p = await browser.newPage();
    await p.setContent(page, { waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {}); // fonts are optional
    await p.evaluate(() => document.fonts && document.fonts.ready);
    // shrink text if a long question would overflow the card
    await p.evaluate(() => {
      const card = document.querySelector('.card');
      for (let k = 0; k < 14 && card.scrollHeight > card.clientHeight + 2; k++) {
        document.querySelectorAll('.q,.opt').forEach(el => { el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * 0.93) + 'px'; });
      }
    });
    await p.screenshot({ path: outFile, type: 'png' });
  } finally { await browser.close(); }
}

// ---------- Facebook ----------
// Secrets pasted by hand often carry spaces, quotes or a copied link — clean them.
export function fbCreds(env = process.env) {
  const id = String(env.FB_PAGE_ID || '').replace(/\(.*$/, '').replace(/\D/g, '');
  const token = String(env.FB_PAGE_TOKEN || '').trim().replace(/^["'\s]+|["',\s]+$/g, '').replace(/^access_token\s*[:=]\s*["']?/i, '').replace(/\s+/g, '');
  return { id, token };
}
// Facebook's own words, plus the code, so the run annotation says what to fix.
function fbError(j, r) {
  const e = (j && j.error) || {};
  return (e.message || ('HTTP ' + r.status)) + (e.code ? ` (code ${e.code}${e.error_subcode ? '/' + e.error_subcode : ''}${e.type ? ', ' + e.type : ''})` : '');
}
export async function postToFacebook(file, message, env = process.env, fetchImpl = fetch) {
  const { id, token } = fbCreds(env);
  if (!id || !token) return { skipped: true, reason: 'FB_PAGE_ID / FB_PAGE_TOKEN not set — image and caption made for posting by hand.' };
  const form = new FormData();
  form.append('source', new Blob([fs.readFileSync(file)], { type: 'image/png' }), path.basename(file));
  form.append('message', message);
  form.append('published', 'true');
  form.append('access_token', token);
  const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(id)}/photos`, { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('Facebook refused the post: ' + fbError(j, r) +
    (/publish_actions/.test(fbError(j, r)) ? ' — FB_PAGE_ID must be the Page id and FB_PAGE_TOKEN the Page\'s own access_token from me/accounts (docs/FACEBOOK-AUTOPOST.md, Part 5).' : ''));
  return { id: j.post_id || j.id };
}

// FB_PAGE_TOKEN must be the Page's own token (me/accounts → access_token).
// People often paste the personal token from Graph API Explorer instead —
// Facebook then answers "publish_actions … deprecated". Detect that and use
// the Page token it unlocks, with a warning to fix the secret.
export async function pageToken(env = process.env, fetchImpl = fetch, log = console.log) {
  const { id, token } = fbCreds(env);
  const get = async (p) => {
    const r = await fetchImpl(`https://graph.facebook.com/v21.0/${p}${p.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(fbError(j, r));
    return j;
  };
  let me;
  try { me = await get('me?fields=id,name'); }
  catch (e) { throw new Error('Facebook rejected FB_PAGE_TOKEN: ' + e.message + ' — make a new token (docs/FACEBOOK-AUTOPOST.md, Parts 4–6).'); }
  if (String(me.id) === id) return token; // already the Page token
  let pages = [];
  try { pages = (await get('me/accounts?fields=id,name,access_token&limit=100')).data || []; } catch (e) { pages = []; }
  const hit = pages.find(x => String(x.id) === id);
  if (!hit || !hit.access_token) {
    throw new Error(`FB_PAGE_TOKEN is a personal token (${me.name || me.id}), not the Page token, and it cannot manage Page ${id || '(FB_PAGE_ID empty)'}.` +
      (pages.length ? ` Pages it can manage: ${pages.map(x => x.name + ' = ' + x.id).join(', ')} — put that id in FB_PAGE_ID.` : ' Give it the pages_show_list + pages_manage_posts permissions, or use the "access_token" from me/accounts.'));
  }
  if (env.GITHUB_ACTIONS) console.log('::add-mask::' + hit.access_token);
  log(`::warning::FB_PAGE_TOKEN is your personal token, not the Page token. Posted as "${hit.name}" using the Page token it unlocks — but personal tokens expire. Replace FB_PAGE_TOKEN with the "access_token" shown for ${hit.name} in me/accounts (docs/FACEBOOK-AUTOPOST.md, Part 5).`);
  return hit.access_token;
}

// Answer for yesterday's post, as a comment under that post.
export function answerComment(y) {
  const L = ['A', 'B', 'C', 'D'];
  return [`✅ Correct answer: ${y.answer}) ${y.options[L.indexOf(y.answer)]}`, y.explanation ? `💡 ${y.explanation}` : '',
    `🧠 Today's Question of the Day is up on our page — try it!`, `📚 https://${SITE}`].filter(Boolean).join('\n\n');
}
export async function commentOnPost(postId, message, env = process.env, fetchImpl = fetch) {
  const form = new FormData();
  form.append('message', message);
  form.append('access_token', fbCreds(env).token);
  const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(postId)}/comments`, { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(fbError(j, r));
  return j.id;
}
// Everything for one day on Facebook: today's photo post (once per day, never
// twice), then the answer as a comment under yesterday's post. Returns the
// record to keep in today.json.
export async function publish({ img, cap, date, today, prev, env = process.env, fetchImpl = fetch, force = false, log = console.log }) {
  const rec = { date, n: today.n, q: today.q };
  if (prev && prev.date === date && prev.fbPostId) rec.fbPostId = prev.fbPostId; // re-run the same day: keep the id
  if (!fbCreds(env).id || !fbCreds(env).token) { log('Facebook not connected (FB_PAGE_ID / FB_PAGE_TOKEN) — download today.png + caption.txt and post by hand.'); return rec; }
  if (rec.fbPostId && !force) { // still check the token, so a renewed token can be confirmed without posting twice
    await pageToken(env, fetchImpl, log);
    log(`Already posted today (${rec.fbPostId}) — not posting twice. Facebook token OK.`); return rec;
  }
  env = { ...env, FB_PAGE_ID: fbCreds(env).id, FB_PAGE_TOKEN: await pageToken(env, fetchImpl, log) };
  const r = await postToFacebook(img, cap, env, fetchImpl);
  rec.fbPostId = r.id; rec.postedAt = new Date().toISOString();
  log(`Posted to Facebook: ${r.id}`);
  const yd = new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  if (prev && prev.date === yd && prev.fbPostId && prev.q) {
    try { log('Answer commented on yesterday\'s post: ' + await commentOnPost(prev.fbPostId, answerComment(prev.q), env, fetchImpl)); rec.answeredPrev = true; }
    catch (e) { log('::warning::Could not comment the answer on yesterday\'s post (needs pages_manage_engagement): ' + e.message); }
  }
  return rec;
}

// ---------- CLI ----------
async function main() {
  const argv = process.argv.slice(2), get = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : ''; };
  const date = get('--date') || nepalToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date must be YYYY-MM-DD');
  const out = path.resolve(get('--out') || path.join(ROOT, 'daily-post'));
  fs.mkdirSync(out, { recursive: true });
  const list = order(loadPool());
  if (!list.length) throw new Error('No questions found');
  let prev = null;
  const pf = get('--prev');
  if (pf && fs.existsSync(pf)) { try { prev = JSON.parse(fs.readFileSync(pf, 'utf8')); } catch (e) { prev = null; } }
  const today = pick(list, date, prev);
  const img = path.join(out, `daily-post-${date}.png`), cap = caption(today, date);
  await render(html(today, date), img);
  fs.writeFileSync(path.join(out, `caption-${date}.txt`), cap + '\n');
  fs.copyFileSync(img, path.join(out, 'today.png'));
  fs.writeFileSync(path.join(out, 'caption.txt'), cap + '\n');
  console.log(`Day #${today.n} (${date}) — pool ${list.length} questions\n${img}\n\n${cap}\n`);
  let rec = { date, n: today.n, q: today.q };
  if (prev && prev.date === date && prev.fbPostId) rec.fbPostId = prev.fbPostId;
  let failed = null;
  if (argv.includes('--post')) {
    try { rec = await publish({ img, cap, date, today, prev, force: argv.includes('--force') }); }
    catch (e) { failed = e; rec.postError = String(e.message || e).slice(0, 300); } // still save today.json + the download files, then fail the run
  }
  // today.json is written last, so it carries the Facebook post id for tomorrow's answer comment
  fs.writeFileSync(path.join(out, 'today.json'), JSON.stringify(rec, null, 1) + '\n');
  if (failed) throw failed;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error('::error::' + String(e.message || e).replace(/\r?\n/g, ' ')); process.exit(1); });
}
