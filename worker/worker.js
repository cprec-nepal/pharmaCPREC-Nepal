/**
 * Aushadhi License Hub — Cloudflare Worker reverse proxy (v3.36 → v3.54).
 *
 * Serves the Aushadhi License Hub web app from a custom domain (e.g.
 * aushadhi.cprecnepal.org.np) by proxying the Apps Script deployment.
 * Google Apps Script does not support custom domains natively; this Worker:
 *   1. forwards every request (query string, method, body, headers) upstream;
 *   2. follows Google's redirect chain (script.google.com → googleusercontent.com)
 *      server-side, so the browser never leaves the custom domain;
 *   3. rewrites Google URLs in HTML responses to same-origin, so the client's
 *      fetch(API) calls hit this Worker instead of a CORS-blocked origin;
 *   4. strips CSP / X-Frame-Options and stale length/encoding headers.
 *
 * The upstream deployment ID can be overridden with the UPSTREAM_URL secret.
 * Custom domain: attach aushadhi.cprecnepal.org.np once in the dashboard
 * (Workers & Pages → pharmacprec-nepal → Settings → Domains & Routes) — the
 * proxied DNS record and certificate are created automatically.
 *
 * Brand assets (v3.44): /favicon.ico, /logo.png and /assets/<file>.<png|ico|
 * jpg|webp|svg> are served byte-for-byte from the GitHub repo (main branch),
 * so the logo lives on our own domain, e.g.
 *   https://aushadhi.cprecnepal.org.np/assets/logo-512.png
 * Everything else still goes to Apps Script.
 *
 * Security headers (v3.48, QA F-09): every response carries HSTS, nosniff,
 * Referrer-Policy, Permissions-Policy, X-Frame-Options SAMEORIGIN and a CSP
 * (frame-ancestors 'self' — the Apps Script page frames itself, so DENY
 * would break it). Plain-HTTP requests are 301-redirected to HTTPS. The
 * legal pages (/privacy.html, /terms.html) and /CHANGELOG.md are served
 * from the repo like the brand assets, with a locked-down CSP.
 *
 * v3.49: upstream calls time out after 60 s (504 JSON instead of a hung tab),
 * and API responses carry Cache-Control: no-store so tokens / personal data
 * are never kept by browsers, proxies or the Cloudflare edge.
 *
 * v3.54 — Live Quiz (Cloudflare Durable Object): /live/create and /live/ws
 * route to a LiveRoom Durable Object that hosts real-time multiplayer quiz
 * sessions over hibernatable WebSockets. These routes are handled BEFORE the
 * Apps Script proxy fallthrough; everything else is unchanged. Room state is
 * kept in Durable Object storage (survives hibernation) and every socket must
 * sign in with an Aushadhi session (see liveroom.mjs). The live-quiz page, its
 * scripts/styles/template and /vendor scripts are served from the repo like
 * the other static assets; the page gets its own strict CSP (LIVE_CSP).
 * sw.js and manifest.webmanifest are served the same way, so the installable
 * app keeps working now that the domain is routed through this Worker (PR #73).
 */

import { LiveRoom, INDEX_NAME, verifySession_ } from './liveroom.mjs';
// Re-export so wrangler can bind the Durable Object class declared in wrangler.toml.
export { LiveRoom };

const FALLBACK_UPSTREAM =
  "https://script.google.com/macros/s/AKfycbyE4k4Q_PTPH15abpbEJAOZj803I9eQ0x4KjO-vmz3gVbTUSy4hs1Gir4l0rGiKs-8a/exec";

const ASSET_ORIGIN =
  "https://raw.githubusercontent.com/cprec-nepal/pharmaCPREC-Nepal/main";
const ASSET_PATH = /^\/(?:favicon\.ico|logo\.png|privacy\.html|terms\.html|CHANGELOG\.md|assets\/[A-Za-z0-9._-]+\.(?:png|ico|jpe?g|webp|svg|js)|manifest\.webmanifest|sw\.js|live-quiz\.(?:html|js|css)|live-quiz-template\.xlsx|quiz-parser\.js|xlsx-rows\.js|vendor\/[A-Za-z0-9._-]+\.js)$/;
const CLEAN_PATHS = { "/live-quiz": "/live-quiz.html", "/privacy": "/privacy.html", "/terms": "/terms.html" };
const ASSET_TYPES = {
  png: "image/png", ico: "image/x-icon", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", svg: "image/svg+xml",
  html: "text/html; charset=utf-8", md: "text/plain; charset=utf-8",
  js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

const APP_CSP = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests";
const STATIC_CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// v3.54: the live-quiz page runs only its own same-origin scripts and talks to /live/ws.
// v3.74: framed by our own dashboard (Live Quiz panel), so frame-ancestors 'self'.
const LIVE_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss://aushadhi.cprecnepal.org.np wss://pharmacprec-nepal.mthapaliya0512.workers.dev https://pharmacprec-nepal.mthapaliya0512.workers.dev; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
// The service worker's own fetches (network-first, same-origin) are governed by its response CSP.
const SW_CSP = "default-src 'none'; connect-src 'self'; script-src 'self'";
function securityHeaders_(headers, csp) {
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
  headers.set("x-frame-options", "SAMEORIGIN");
  headers.set("content-security-policy", csp || APP_CSP);
  return headers;
}

// Stream a repo image unchanged (never .text() — that corrupts binary data).
async function serveAsset_(request, path) {
  // v3.58: keep the ?v= release tag so the edge cache (keyed by URL) never serves an old copy after a release.
  const upstream = await fetch(ASSET_ORIGIN + path + new URL(request.url).search, {
    method: request.method,
    cf: { cacheTtl: 3600, cacheEverything: true }
  });
  if (!upstream.ok) return new Response("Not found", { status: 404 });
  const ext = path.split(".").pop().toLowerCase();
  const headers = new Headers({
    "content-type": ASSET_TYPES[ext] || "application/octet-stream",
    "cache-control": "public, max-age=3600",
    "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff"
  });
  securityHeaders_(headers, path === "/live-quiz.html" ? LIVE_CSP : path === "/sw.js" ? SW_CSP : STATIC_CSP);
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
}

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const MAX_HOPS = 6;
const UPSTREAM_TIMEOUT_MS = 60000;

// ── Live Quiz routes (v3.54) ──────────────────────────────────────────────
// 6-char room code, collision-resistant enough for small-scale live sessions.
function generateRoomCode_() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[a[i] % chars.length];
  return s;
}
const LIVE_ROOM_RE = /^[A-Z0-9]{6}$/;

async function handleLive_(request, env, url) {
  const path = url.pathname;
  // POST /live/create → mint a room code (the DO is created lazily on first connect)
  if (path === '/live/create' && request.method === 'POST') {
    const roomCode = generateRoomCode_();
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    securityHeaders_(headers);
    return new Response(JSON.stringify({ roomCode }), { status: 200, headers });
  }
  // GET /live/ws?room=XXXXXX&role=host|participant → WebSocket upgrade → LiveRoom DO
  // (the first message on the socket must be {type:'auth', email, token})
  if (path === '/live/ws' && request.headers.get('Upgrade') === 'websocket') {
    const roomCode = (url.searchParams.get('room') || '').toUpperCase();
    if (!LIVE_ROOM_RE.test(roomCode)) {
      const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      securityHeaders_(headers);
      return new Response(JSON.stringify({ error: 'invalid room code' }), { status: 400, headers });
    }
    if (!env.LIVE_ROOM) {
      const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      securityHeaders_(headers);
      return new Response(JSON.stringify({ error: 'live quiz not configured (LIVE_ROOM binding missing in wrangler.toml)' }), { status: 500, headers });
    }
    const id = env.LIVE_ROOM.idFromName(roomCode);
    const stub = env.LIVE_ROOM.get(id);
    // Forward the original request (query string carries role + name) to the DO,
    // which performs the actual WebSocketPair upgrade.
    return stub.fetch(request);
  }
  // v3.79: GET /live/ws/upcoming → listed scheduled quizzes (title, time, code). Under
  // /live/ws so it also works on our own domain (the Worker route is /live/ws*).
  if (path === '/live/ws/upcoming' && (request.method === 'GET' || request.method === 'OPTIONS')) {
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    securityHeaders_(headers);
    const origin = request.headers.get('Origin') || '';
    if (/^https:\/\/aushadhi\.cprecnepal\.org\.np$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      headers.set('access-control-allow-origin', origin);
      headers.set('vary', 'Origin');
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (!env.LIVE_ROOM) return new Response(JSON.stringify({ quizzes: [] }), { status: 200, headers });
    const stub = env.LIVE_ROOM.get(env.LIVE_ROOM.idFromName(INDEX_NAME));
    const r = await stub.fetch('https://index/index/list');
    return new Response(await r.text(), { status: 200, headers });
  }
  // v3.81: POST /live/ws/manage {email, token} → every open room (scheduled, live, finished,
  // link-only too) for admins on any device. The session is checked with Apps Script;
  // the body is text/plain so the browser sends it without a CORS preflight.
  if (path === '/live/ws/manage' && (request.method === 'POST' || request.method === 'OPTIONS')) {
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    securityHeaders_(headers);
    const origin = request.headers.get('Origin') || '';
    if (/^https:\/\/aushadhi\.cprecnepal\.org\.np$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      headers.set('access-control-allow-origin', origin);
      headers.set('vary', 'Origin');
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const out = (obj, status) => new Response(JSON.stringify(obj), { status, headers });
    let body = {};
    try { body = JSON.parse((await request.text()).slice(0, 2000)) || {}; } catch (e) {}
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254), token = String(body.token || '').slice(0, 256);
    if (!email || !token) return out({ error: 'Sign in as an admin.' }, 401);
    const v = await (env.__verifyForTests || ((e, t, a) => verifySession_(env, e, t, a)))(email, token, true);
    if (!v || !v.ok) return out({ error: (v && v.message) || 'Sign-in failed.', sessionExpired: !!(v && v.expired) }, 401);
    if (!v.isAdmin) return out({ error: 'Only admins can manage live quizzes.' }, 403);
    if (!env.LIVE_ROOM) return out({ quizzes: [] }, 200);
    const stub = env.LIVE_ROOM.get(env.LIVE_ROOM.idFromName(INDEX_NAME));
    const r = await stub.fetch('https://index/index/list?all=1');
    return new Response(await r.text(), { status: 200, headers });
  }
  return null; // not a live route → fall through to Apps Script proxy
}
// ── end Live Quiz routes ──────────────────────────────────────────────────

export default {
  async fetch(request, env) {
    const upstream = env.UPSTREAM_URL || FALLBACK_UPSTREAM;
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return new Response(null, { status: 301, headers: securityHeaders_(new Headers({ location: url.toString() })) });
    }
    // v3.73: clean addresses — /live-quiz, /privacy, /terms are the same pages without ".html"
    if ((request.method === "GET" || request.method === "HEAD") && CLEAN_PATHS[url.pathname]) {
      return serveAsset_(request, CLEAN_PATHS[url.pathname]);
    }
    if ((request.method === "GET" || request.method === "HEAD") && ASSET_PATH.test(url.pathname)) {
      return serveAsset_(request, url.pathname);
    }
    // Live Quiz (v3.54): handle /live/create and /live/ws before the Apps Script fallthrough.
    const liveResp = await handleLive_(request, env, url);
    if (liveResp) return liveResp;

    const target = new URL(upstream);
    target.search = url.search;

    // Buffer the body once (URLSearchParams chunk uploads are ~MBs) so it can
    // be re-sent across redirect hops — a consumed stream cannot be reused.
    const body = ["GET", "HEAD"].includes(request.method)
      ? undefined
      : await request.arrayBuffer();

    const deadline = Date.now() + UPSTREAM_TIMEOUT_MS;
    let current = target;
    let resp = null;
    let method = request.method;
    let sendBody = body;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const init = { method, headers: request.headers, redirect: "manual" };
      if (sendBody) init.body = sendBody;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.max(1000, deadline - Date.now()));
      init.signal = ctl.signal;
      try {
        resp = await fetch(current.toString(), init);
      } catch (e) {
        return new Response(JSON.stringify({ success: false, timeout: true, message: "The server took too long to respond — please try again." }), {
          status: 504,
          headers: securityHeaders_(new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }))
        });
      } finally {
        clearTimeout(timer);
      }
      if (!REDIRECT_CODES.has(resp.status)) break;
      const loc = resp.headers.get("Location");
      if (!loc) break;
      current = new URL(loc, current);
      // Browser semantics: 301/302/303 after a POST continue as a body-less
      // GET (Apps Script's doPost answers via a 302 to a GET-only echo URL).
      if ([301, 302, 303].includes(resp.status) && method !== "GET" && method !== "HEAD") {
        method = "GET";
        sendBody = undefined;
      }
    }

    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    let respBody = await resp.text();
    if (ct.includes("text/html")) {
      // Same-origin rewrite: the client keeps `const API = "<script.google…>",`,
      // but with the origin stripped the URL becomes relative and every API
      // call lands back on this Worker — no CORS, no client changes needed.
      respBody = respBody
        .replace(/https:\/\/script\.google\.com\/macros\/s\/[^"'<\s\\]+/g, "")
        .replace(/https:\/\/script\.google\.com/g, "")
        .replace(/https:\/\/script\.googleusercontent\.com/g, "");
    }

    const headers = new Headers(resp.headers);
    headers.delete("content-security-policy");
    headers.delete("x-frame-options");
    securityHeaders_(headers);
    // We re-serialize the (decompressed) body — upstream length/encoding lie.
    headers.delete("content-length");
    headers.delete("content-encoding");
    if (!headers.get("content-type")) headers.set("content-type", ct || "text/html; charset=utf-8");
    // API replies (query string / POST / JSON) are personal — never cache them.
    if (url.search || request.method !== "GET" || !ct.includes("text/html")) headers.set("cache-control", "no-store");

    return new Response(respBody, { status: resp.status, headers });
  }
};
