/**
 * Aushadhi License Hub — Cloudflare Worker (v3.36 → v3.86).
 *
 * SINGLE ORIGIN FOR THE WHOLE SITE (v3.86)
 * ─────────────────────────────────────────
 * This Worker now serves the entire aushadhi.cprecnepal.org.np site — there is
 * no GitHub Pages / Cloudflare Pages behind it. Every request is handled here:
 *
 *   1. /live/*  → LiveRoom Durable Object (real-time multiplayer quiz).
 *   2. Static assets (css, js, images, the live-quiz / legal / stub pages,
 *      manifest, sw.js, vendor scripts, xlsx template, …) are served from the
 *      ASSETS binding. Those files are UPLOADED WITH THE DEPLOYMENT (see the
 *      [assets] block in wrangler.toml + .assetsignore) — they are NEVER
 *      fetched from public GitHub at runtime, so the source stays private to
 *      the deployment.
 *   3. The app shell is bundled and served directly; /api is proxied to the
 *      Apps Script web app. This avoids proxying Google's HtmlService wrapper.
 *
 * The upstream Apps Script URL can be overridden with the UPSTREAM_URL secret
 * (`wrangler secret put UPSTREAM_URL`). See CLOUDFLARE-DEPLOY.md.
 *
 * Security headers (v3.48, QA F-09): every response carries HSTS, nosniff,
 * Referrer-Policy, Permissions-Policy, X-Frame-Options SAMEORIGIN and a CSP.
 * Plain-HTTP requests are 301-redirected to HTTPS. API / proxied responses
 * carry Cache-Control: no-store so tokens / personal data are never cached.
 */

import { LiveRoom, INDEX_NAME, verifySession_ } from './liveroom.mjs';
// Re-export so wrangler can bind the Durable Object class declared in wrangler.toml.
export { LiveRoom };

const FALLBACK_UPSTREAM =
  "https://script.google.com/macros/s/AKfycbyE4k4Q_PTPH15abpbEJAOZj803I9eQ0x4KjO-vmz3gVbTUSy4hs1Gir4l0rGiKs-8a/exec";

const APP_CSP = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests";
const STATIC_CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// The live-quiz page runs only its own same-origin scripts and talks to /live/ws.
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
  return null; // not a live route → fall through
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

    // Live Quiz (v3.54): handle /live/* before static assets or the proxy.
    const liveResp = await handleLive_(request, env, url);
    if (liveResp) return liveResp;

    // Serve the application shell directly. Proxying Google's HtmlService
    // wrapper breaks its sandbox bootstrap when its resource URLs are rewritten.
    // API calls use /api and must bypass the asset binding.
    const appPath = /^\/(?:index\.html|(?:login|dashboard|settings|history|study|materials|live|quiz|results)(?:\.html)?|admin(?:\/(?:users|questions|library|codes))?(?:\.html)?)?\/?$/;
    if (env.ASSETS && (request.method === "GET" || request.method === "HEAD") &&
        !url.searchParams.has("type") && appPath.test(url.pathname)) {
      // Cloudflare's auto-trailing-slash mode canonicalizes /index.html to /.
      const shellUrl = new URL('/', url.origin);
      const shell = await env.ASSETS.fetch(new Request(shellUrl, { method: request.method }));
      if (shell.ok) {
        const headers = securityHeaders_(new Headers(shell.headers));
        headers.set('cache-control', 'no-cache');
        return new Response(request.method === 'HEAD' ? null : shell.body, { status: shell.status, headers });
      }
      return new Response('Application shell unavailable', { status: 503, headers: securityHeaders_(new Headers({ 'cache-control': 'no-store' })) });
    }

    // v3.86: serve bundled static assets. These files were uploaded with the
    // deployment (assets.directory in wrangler.toml + .assetsignore), so we
    // never touch public GitHub at runtime — the source stays private. Only
    // The application shell is handled above.
    if (env.ASSETS && url.pathname !== "/api" && !url.searchParams.has("type") && (request.method === "GET" || request.method === "HEAD")) {
      try {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status < 400) {
          const headers = new Headers(asset.headers);
          const p = url.pathname;
          const csp =
            p === "/live-quiz.html" || p === "/live-quiz" ? LIVE_CSP :
            p === "/sw.js" ? SW_CSP :
            STATIC_CSP;
          securityHeaders_(headers, csp);
          if (!headers.has("cache-control")) headers.set("cache-control", "public, max-age=3600");
          return new Response(request.method === "HEAD" ? null : asset.body, { status: asset.status, headers });
        }
      } catch (_) { /* fall through to the Apps Script proxy */ }
    }

    // Proxy API requests and other non-asset requests to Apps Script.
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


    const headers = new Headers(resp.headers);
    headers.delete("content-security-policy");
    headers.delete("x-frame-options");
    securityHeaders_(headers);
    // We re-serialize the (decompressed) body — upstream length/encoding lie.
    headers.delete("content-length");
    headers.delete("content-encoding");
    if (!headers.get("content-type")) headers.set("content-type", ct || "text/html; charset=utf-8");
    // API replies (query string / POST / JSON) are personal — never cache them.
    if (url.pathname === "/api" || url.search || request.method !== "GET" || !ct.includes("text/html")) headers.set("cache-control", "no-store");

    return new Response(respBody, { status: resp.status, headers });
  }
};
