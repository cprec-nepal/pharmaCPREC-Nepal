#!/usr/bin/env node
// Full health check of the live Aushadhi site (HTTP, TLS, DNS, version, backend,
// security headers, browser console). Usage: node tools/site-check.mjs [site]
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import tls from 'node:tls';
import dns from 'node:dns/promises';

const SITE = (process.argv[2] || 'https://aushadhi.cprecnepal.org.np').replace(/\/+$/, '');
const HOST = new URL(SITE).host;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const out = [];
const log = (...a) => { const s = a.join(' '); out.push(s); console.log(s); };
const problems = [];
const bad = (s) => { problems.push(s); log('  ✖ ' + s); };
const good = (s) => log('  ✔ ' + s);
const repo = (f) => readFileSync(f, 'utf8');
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 12);

async function get(path, { ua = UA, redirect = 'manual', method = 'GET' } = {}) {
  const t = Date.now();
  try {
    const r = await fetch(path.startsWith('http') ? path : SITE + path, { method, redirect, headers: { 'user-agent': ua, accept: '*/*' } });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, h: r.headers, buf, ms: Date.now() - t, url: r.url };
  } catch (e) { return { status: 0, err: String(e.cause || e), ms: Date.now() - t, h: new Headers(), buf: Buffer.alloc(0) }; }
}

// ── 1. DNS + TLS ───────────────────────────────────────────────────────────
log('== DNS / TLS');
try { log('  A    ' + (await dns.resolve4(HOST)).join(', ')); } catch (e) { bad('DNS A lookup failed: ' + e.code); }
try { log('  AAAA ' + (await dns.resolve6(HOST)).join(', ')); } catch { log('  AAAA (none)'); }
try { log('  CNAME ' + (await dns.resolveCname(HOST)).join(', ')); } catch { log('  CNAME (none / flattened by proxy)'); }
await new Promise((res) => {
  const s = tls.connect({ host: HOST, port: 443, servername: HOST, timeout: 10000 }, () => {
    const c = s.getPeerCertificate();
    const days = Math.round((new Date(c.valid_to) - Date.now()) / 864e5);
    log(`  cert: ${c.subject && c.subject.CN} · issuer ${c.issuer && (c.issuer.O || c.issuer.CN)} · expires ${c.valid_to} (${days} days) · ${s.getProtocol()}`);
    if (!s.authorized) bad('TLS certificate not trusted: ' + s.authorizationError); else if (days < 14) bad(`TLS certificate expires in ${days} days`); else good('TLS certificate valid');
    s.end(); res();
  });
  s.on('error', (e) => { bad('TLS connect failed: ' + e.message); res(); });
  s.on('timeout', () => { bad('TLS connect timeout'); s.destroy(); res(); });
});

// ── 2. HTTPS redirect ──────────────────────────────────────────────────────
log('== HTTP → HTTPS');
{ const r = await get('http://' + HOST + '/');
  const loc = r.h.get('location') || '';
  if ([301, 302, 307, 308].includes(r.status) && loc.startsWith('https://')) good(`http:// redirects (${r.status} → ${loc})`); else bad(`http:// answered ${r.status} ${loc}`); }

// ── 3. Pages and files ─────────────────────────────────────────────────────
log('== Pages and files (status · ms · bytes · type · cache)');
const PAGES = ['/', '/login', '/dashboard', '/quiz', '/history', '/results', '/study', '/materials', '/settings', '/admin', '/admin/users', '/live', '/live-quiz', '/privacy', '/terms', '/index.html', '/privacy.html'];
const FILES = ['/sw.js', '/manifest.webmanifest', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/apple-touch-icon.png', '/logo.png', '/assets/logo-512.png', '/tailwind.css', '/live-quiz.js', '/live-quiz.css', '/quiz-parser.js', '/xlsx-rows.js', '/resources-data.js', '/study-sets-data.js', '/mcqs-npc-data.js'];
const slow = [];
for (const p of [...PAGES, ...FILES]) {
  let r = await get(p, { redirect: 'follow' });
  const line = `${String(r.status).padEnd(3)} ${String(r.ms).padStart(5)}ms ${String(r.buf.length).padStart(8)}B  ${(r.h.get('content-type') || '').split(';')[0].padEnd(24)} ${r.h.get('cf-cache-status') || '-'}  ${p}${r.url && !r.url.endsWith(p) ? '  → ' + r.url.replace(SITE, '') : ''}`;
  log('  ' + line);
  if (r.status !== 200) bad(`${p} answered ${r.status || r.err}`);
  if (r.ms > 3000) slow.push(`${p} ${r.ms}ms`);
}
if (slow.length) bad('slow responses: ' + slow.join(', '));
{ const r = await get('/this-page-does-not-exist-' + Date.now());
  if (r.status === 404 && /Page not found/.test(r.buf)) good('unknown address → 404 page'); else log(`  · unknown address → ${r.status} (${r.buf.length} B)`); }
{ const r = await get('/live', { ua: 'curl/8.5.0' });
  log(`  · /live with a command-line user agent → ${r.status} ${r.h.get('server') || ''} (browsers get ${(await get('/live')).status})`); }

// ── 4. Deployed version = repo version ─────────────────────────────────────
log('== Version');
const repoVer = (repo('index.html').match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
const repoBackVer = (repo('Code.gs').match(/const APP_VERSION_ = "([\d.]+)"/) || [])[1];
const repoCache = (repo('sw.js').match(/const CACHE = '([^']+)'/) || [])[1];
{ const r = await get('/', { redirect: 'follow' });
  const live = (r.buf.toString().match(/const APP_VERSION = '([\d.]+)'/) || [])[1];
  log(`  website: live ${live} · repo ${repoVer}`);
  live === repoVer ? good('website version matches the repo') : bad(`website shows v${live}, repo is v${repoVer}`); }
{ const r = await get('/sw.js');
  const live = (r.buf.toString().match(/const CACHE = '([^']+)'/) || [])[1];
  live === repoCache ? good(`service worker cache ${live}`) : bad(`service worker cache ${live}, repo ${repoCache}`); }
for (const f of ['sw.js', 'live-quiz.js', 'quiz-parser.js', 'tailwind.css', 'manifest.webmanifest']) {
  const r = await get('/' + f);
  const a = sha(r.buf), b = sha(readFileSync(f));
  a === b ? good(`${f} identical to repo`) : bad(`${f} differs from repo (live ${a}, repo ${b})`);
}

// ── 5. Backend (Apps Script) ───────────────────────────────────────────────
log('== Backend (Apps Script)');
const API = (repo('index.html').match(/const API = "([^"]+)"/) || [])[1];
{ const r = await get(API + '?type=diagnose', { redirect: 'follow' });
  let j = null; try { j = JSON.parse(r.buf.toString()); } catch {}
  log(`  ${r.status} ${r.ms}ms ${j ? JSON.stringify(j).slice(0, 300) : r.buf.toString().slice(0, 200).replace(/\s+/g, ' ')}`);
  if (!j || !j.success) bad('backend diagnose did not answer success');
  else {
    good('backend answers');
    j.version === repoBackVer ? good(`backend version ${j.version} matches Code.gs`) : bad(`backend runs v${j.version}, Code.gs in repo is v${repoBackVer} (Apps Script not redeployed?)`);
    j.googleSignIn ? good('Google sign-in configured in backend') : bad('backend: Google sign-in not configured');
  }
  if (r.ms > 5000) bad(`backend slow (${r.ms}ms)`); }

// ── 6. Live quiz server ────────────────────────────────────────────────────
log('== Live quiz server');
{ const ws = (repo('live-quiz.html').match(/name="live-server" content="([^"]+)"/) || [])[1];
  const r = await get(ws + '/', { redirect: 'follow' });
  log(`  ${ws}/ → ${r.status}`); }

// ── 7. Security headers ────────────────────────────────────────────────────
log('== Security headers on /');
{ const r = await get('/', { redirect: 'follow' });
  for (const k of ['strict-transport-security', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'server', 'cf-cache-status', 'cache-control', 'age', 'last-modified'])
    log(`  ${k}: ${(r.h.get(k) || '(none)').slice(0, 160)}`);
  const html = r.buf.toString();
  log('  meta CSP: ' + (/http-equiv="Content-Security-Policy"/i.test(html) ? 'present' : 'none'));
  log('  Cloudflare injected: ' + [/cdn-cgi\/scripts\/[^"]*email-decode/.test(html) && 'email-obfuscation', /cloudflareinsights|cdn-cgi\/rum/.test(html) && 'web-analytics', /rocket-loader/.test(html) && 'rocket-loader'].filter(Boolean).join(', ') || 'nothing'); }

// ── 8. Real browser ────────────────────────────────────────────────────────
log('== Browser (Chrome, desktop + phone)');
try {
  const puppeteer = (await import('puppeteer')).default;
  const b = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  for (const [label, vp, path] of [['desktop', { width: 1366, height: 800 }, '/'], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }, '/'], ['desktop', { width: 1366, height: 800 }, '/privacy'], ['desktop', { width: 1366, height: 800 }, '/terms'], ['desktop', { width: 1366, height: 800 }, '/dashboard'], ['desktop', { width: 1366, height: 800 }, '/live-quiz?standalone']]) {
    const p = await b.newPage(); await p.setViewport(vp);
    const issues = [];
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') issues.push(`console.${m.type()}: ${m.text().slice(0, 220)}`); });
    p.on('pageerror', (e) => issues.push('JS error: ' + String(e).slice(0, 220)));
    p.on('requestfailed', (r) => issues.push(`request failed: ${r.url().slice(0, 110)} ${r.failure() && r.failure().errorText}`));
    p.on('response', (r) => { if (r.status() >= 400) issues.push(`HTTP ${r.status()}: ${r.url().slice(0, 110)}`); });
    const t = Date.now();
    let st = 0; try { const r = await p.goto(SITE + path, { waitUntil: 'networkidle2', timeout: 30000 }); st = r && r.status(); } catch (e) { issues.push('load: ' + e.message); }
    await new Promise((r) => setTimeout(r, 1500));
    const info = await p.evaluate(() => {
      const vis = (id) => { const e = document.getElementById(id); return !!e && e.offsetParent !== null; };
      return { title: document.title, path: location.pathname, footer: (document.body.innerText.match(/v\d+\.\d+/) || [''])[0],
        signIn: vis('step-auth'), google: !!document.querySelector('#g-signin, .g_id_signin, iframe[src*="accounts.google.com"], [id*="google" i]'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 2, textLen: document.body.innerText.trim().length };
    }).catch((e) => ({ err: String(e) }));
    log(`  [${label}] ${path} → ${st} in ${Date.now() - t}ms · now at ${info.path} · "${(info.title || '').slice(0, 60)}" · footer ${info.footer || '-'} · sign-in card ${info.signIn ? 'shown' : 'no'} · Google button ${info.google ? 'yes' : 'no'} · ${info.textLen} chars${info.overflowX ? ' · ⚠ sideways scroll' : ''}`);
    const real = issues.filter((s) => !/cdn-cgi\/rum|cloudflareinsights/.test(s));
    const cf = issues.length - real.length;
    real.forEach((s) => bad(`${path} [${label}] ${s}`));
    if (cf) log(`    · ${cf} message(s) from Cloudflare Web Analytics being blocked by the CSP (harmless)`);
    if (info.overflowX) bad(`${path} [${label}] page scrolls sideways`);
    await p.close();
  }
  await b.close();
} catch (e) { bad('browser check could not run: ' + e.message); }

log('');
log(problems.length ? `RESULT: ${problems.length} problem(s)` : 'RESULT: all checks passed');
problems.forEach((p) => log('  - ' + p));
import('node:fs').then((fs) => fs.writeFileSync('site-check.txt', out.join('\n') + '\n'));
