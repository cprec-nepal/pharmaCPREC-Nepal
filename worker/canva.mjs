/**
 * canva.mjs — Canva Connect (REST API) bridge for the admin Flyer editor (v3.91).
 *
 * WHAT THIS IS
 * ────────────
 * The flyer is composed in the browser (assets/flyer-editor.js) on a <canvas>,
 * with the QR code drawn locally from vendor/qrcode.min.js. Canva cannot be
 * driven from that page: the page's CSP has no canva.com in connect-src, and
 * Canva's token endpoint refuses browser clients by CORS policy. So the only
 * calls to api.canva.com happen here, in the Worker, using the admin's own
 * OAuth authorisation.
 *
 * ROUTES (all under /canva/, JSON + no-store; nothing is logged)
 *   GET  /canva/status    → {enabled, clientId, scopes, redirect} (never the secret)
 *   GET  /canva/auth      → 302 to Canva's consent screen (OAuth 2.0 + PKCE, S256)
 *   GET  /canva/callback  → exchanges the code, stores tokens in httpOnly cookies
 *   POST /canva/design    → admin-only: {title,width,height,image(dataURL)}
 *                           → uploads the PNG as a Canva asset, creates a design
 *                             of the same size holding it, returns {editUrl}
 *
 * NOTHING HERE IS PUBLIC UNTIL THE OWNER CONFIGURES AN APP. The Worker needs
 *   wrangler secret put CANVA_CLIENT_ID      (Developer Portal → Credentials)
 *   wrangler secret put CANVA_CLIENT_SECRET  (shown once when you generate it)
 * plus the redirect URL https://aushadhi.cprecnepal.org.np/canva/callback and the
 * scopes asset:write + design:content:write enabled on the integration. Without
 * those secrets every /canva/* route answers 501 {enabled:false} and the admin UI
 * falls back to downloading Canva-ready files. See docs/CANVA-FLYER.md.
 *
 * Cookie notes: tokens live in httpOnly, SameSite=Lax cookies scoped to Path=/canva
 * (Secure everywhere except the loopback dev origin, where WebKit would drop them),
 * so page scripts can never read them and they are not sent to any
 * other origin. Access tokens expire in ~4 h; the single-use refresh token is
 * rotated on every refresh and rewritten to the cookie. There is no server-side
 * store (no KV binding in this project), so one Canva account per browser.
 */

const CANVA_API = 'https://api.canva.com/rest/v1';
const CANVA_AUTHORIZE = 'https://www.canva.com/api/oauth/authorize';
const CANVA_TOKEN = CANVA_API + '/oauth/token';
const DEFAULT_SCOPES = 'asset:write design:content:write';
const PKCE_COOKIE = 'canva_pkce';
const TOK_COOKIE = 'canva_tok';
const MAX_IMAGE_B64 = 6 * 1024 * 1024;          // ~4.5 MB PNG ceiling for a flyer
const JOB_TIMEOUTS = [300, 500, 700, 900, 1200, 1500, 2000, 2500, 3000, 3000, 3000, 3000];

// ── tiny helpers (exported for tests) ────────────────────────────────────
export function b64url(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function cookies_(request) {
  const out = {};
  for (const part of String(request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const cookie = (name, value, maxAge, path, secure) =>
  `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=${path || '/canva'}; HttpOnly;${secure === false ? '' : ' Secure;'} SameSite=Lax`;

async function sha256b64url(text) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return b64url(h);
}

export async function pkcePair_() {
  const v = b64url(crypto.getRandomValues(new Uint8Array(64)));       // 86 chars, RFC 7636 §4.1
  return { verifier: v, challenge: await sha256b64url(v) };
}

export function config_(env) {
  const id = (env && env.CANVA_CLIENT_ID) || '';
  const secret = (env && env.CANVA_CLIENT_SECRET) || '';
  return {
    enabled: !!(id && secret),
    clientId: id,
    secret: secret,
    scopes: String((env && env.CANVA_SCOPES) || DEFAULT_SCOPES).trim(),
  };
}

export function authorizeUrl_(cfg, redirectUri, challenge, state) {
  const u = new URL(CANVA_AUTHORIZE);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', cfg.clientId);
  u.searchParams.set('scope', cfg.scopes);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 's256');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

function readTokens_(request) {
  const raw = cookies_(request)[TOK_COOKIE];
  if (!raw) return null;
  let t = null;
  try { t = JSON.parse(raw); } catch (e) { return null; }
  if (!t || !t.access) return null;
  return t;                                             // {access, refresh, expiresAt(ms)}
}

async function postToken_(cfg, form) {
  const res = await fetch(CANVA_TOKEN, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'authorization': 'Basic ' + btoa(cfg.clientId + ':' + cfg.secret),
    },
    body: new URLSearchParams(form).toString(),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j && (j.error_description || j.error || j.message)) || ('Canva token error ' + res.status));
  return j;
}

/** Access token, refreshed once if it is close to expiry (refresh tokens are single-use). */
export async function accessToken_(cfg, tokens, now) {
  if (!tokens) return null;
  if (tokens.expiresAt - 60000 > (now || Date.now()) || !tokens.refresh) return tokens.access;
  const j = await postToken_(cfg, { grant_type: 'refresh_token', refresh_token: tokens.refresh });
  return j.access_token || null;
}

async function canvaFetch_(path, token, init) {
  const res = await fetch(CANVA_API + path, Object.assign({}, init, {
    headers: Object.assign({ authorization: 'Bearer ' + token }, (init && init.headers) || {}),
  }));
  const j = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((j && (j.message || j.error)) || ('Canva API error ' + res.status));
    err.code = j && j.code; err.status = res.status;
    throw err;
  }
  return j;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Upload PNG bytes to the admin's Canva library and return the asset id.
 * POST /asset-uploads takes the raw bytes with a base64 name in a header, and
 * answers with an async job; the finished job carries `asset.id`.
 */
export async function uploadAsset_(token, name, bytes) {
  const started = await canvaFetch_('/asset-uploads', token, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      'asset-upload-metadata': JSON.stringify({ name_base64: btoa(name) }),
    },
    body: bytes,
  });
  const jobId = (started.job && started.job.id) || started.id || started.job_id;
  if (!jobId) throw new Error('Canva did not return an upload job id');
  const assetIdOf = (j) => (j.job && j.job.status) || j.status;
  let job = started;
  for (const wait of JOB_TIMEOUTS) {
    if (assetIdOf(job) === 'success') break;
    if (assetIdOf(job) === 'failed') throw new Error('Canva rejected the image upload' + (job.job && job.job.code ? ' (' + job.job.code + ')' : ''));
    await sleep(wait);
    job = await canvaFetch_('/asset-uploads/' + encodeURIComponent(jobId), token, { method: 'GET' });
  }
  const assetId = (job.asset && job.asset.id) || job.asset_id;
  if (!assetId) throw new Error('Canva upload did not finish in time — try again');
  return assetId;
}

/** Create a design of exactly width × height holding the uploaded image, return the edit URL. */
export async function createDesign_(token, { title, width, height, assetId }) {
  const j = await canvaFetch_('/designs', token, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'type_and_asset',
      design_type: { type: 'custom', width: width, height: height },
      asset_id: assetId,
      title: String(title || 'Aushadhi live quiz flyer').slice(0, 255),
    }),
  });
  const urls = (j.design && j.design.urls) || {};
  return { editUrl: urls.edit_url || null, viewUrl: urls.view_url || null, id: j.design && j.design.id };
}

// ── route handler ────────────────────────────────────────────────────────
export async function handleCanva_(request, env, url, securityHeaders_, verifySession) {
  if (!url.pathname.startsWith('/canva/')) return null;
  const headers = securityHeaders_(new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }));
  const out = (obj, status = 200, extra) => {
    if (extra) extra.forEach((v, k) => headers.append(k, v));
    return new Response(JSON.stringify(obj), { status, headers });
  };
  const cfg = config_(env);
  const redirectUri = url.origin + '/canva/callback';
  // A Secure cookie is dropped by WebKit when it is set over plain http, which would make the
  // OAuth state check impossible under `wrangler dev`. Production is https, so this only relaxes
  // the loopback dev origin.
  const insecureDev = url.protocol !== 'https:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  const ck = (name, value, maxAge, path) => cookie(name, value, maxAge, path, !insecureDev);
  const route = url.pathname.slice(7);

  if (route === 'status') {
    return out({ enabled: cfg.enabled, clientId: cfg.enabled ? cfg.clientId : null,
      scopes: cfg.scopes, redirect: redirectUri,
      connected: !!readTokens_(request),
      help: cfg.enabled ? null : 'Add CANVA_CLIENT_ID and CANVA_CLIENT_SECRET as Worker secrets to enable "Send to Canva".' });
  }

  if (!cfg.enabled) return out({ enabled: false, error: 'Canva is not configured for this deployment.' }, 501);

  if (route === 'auth') {
    const { verifier, challenge } = await pkcePair_();
    const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
    return new Response(null, { status: 302, headers: securityHeaders_(new Headers({
      location: authorizeUrl_(cfg, redirectUri, challenge, state),
      'cache-control': 'no-store',
      'set-cookie': ck(PKCE_COOKIE, JSON.stringify({ v: verifier, s: state, r: redirectUri }), 600, '/canva'),
    })) });
  }

  if (route === 'callback') {
    const jar = cookies_(request);
    let pkce = null;
    try { pkce = JSON.parse(jar[PKCE_COOKIE] || 'null'); } catch (e) {}
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const back = (q) => new Response(null, { status: 302, headers: securityHeaders_(new Headers({
      location: '/admin/flyer?' + q, 'cache-control': 'no-store',
      'set-cookie': [ck(PKCE_COOKIE, '', 0, '/canva/callback'), ck(PKCE_COOKIE, '', 0, '/canva')].join(', '),
    })) });
    if (!code) return back('canva=denied');
    if (!pkce || !pkce.s || pkce.s !== state) return back('canva=badstate');       // CSRF check
    let tokens;
    try {
      tokens = await postToken_(cfg, { grant_type: 'authorization_code', code: code, code_verifier: pkce.v, redirect_uri: redirectUri });
    } catch (e) {
      return back('canva=error&msg=' + encodeURIComponent(String(e.message || e).slice(0, 120)));
    }
    const at = Number(tokens.expires_in || 3600) * 1000;
    const payload = JSON.stringify({ access: tokens.access_token, refresh: tokens.refresh_token || null,
      expiresAt: Date.now() + at });
    const h = securityHeaders_(new Headers({ location: '/admin/flyer?canva=connected', 'cache-control': 'no-store' }));
    h.append('set-cookie', ck(TOK_COOKIE, payload, Math.max(300, Math.floor(at / 1000))));
    h.append('set-cookie', ck(PKCE_COOKIE, '', 0, '/canva'));
    return new Response(null, { status: 302, headers: h });
  }

  if (route === 'logout') {
    return out({ ok: true }, 200, new Headers({ 'set-cookie': ck(TOK_COOKIE, '', 0, '/canva') }));
  }

  if (route === 'design') {
    if (request.method !== 'POST') return out({ error: 'Method not allowed' }, 405);
    let body = {};
    try { body = JSON.parse((await request.text()).slice(0, MAX_IMAGE_B64 + 4096)) || {}; } catch (e) { return out({ error: 'Invalid JSON body' }, 400); }
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    const token = String(body.token || '').slice(0, 256);
    if (!email || !token) return out({ error: 'Sign in as an admin.' }, 401);
    const v = await verifySession(email, token, false);
    if (!v || !v.ok) return out({ error: (v && v.message) || 'Sign-in failed.' }, 401);
    if (!v.isAdmin) return out({ error: 'Only admins can send designs to Canva.' }, 403);

    const dataUrl = String(body.image || '');
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) return out({ error: 'Send the flyer as a PNG or JPEG data URL.' }, 400);
    if (m[2].length > MAX_IMAGE_B64) return out({ error: 'Image too large for Canva hand-off.' }, 413);
    const width = Number(body.width), height = Number(body.height);
    if (!(width >= 40 && width <= 8000 && height >= 40 && height <= 8000 && width * height <= 25e6)) {
      return out({ error: 'Canva custom designs need sides of 40–8000 px and an area under 25,000,000 px.' }, 400);
    }
    const stored = readTokens_(request);
    if (!stored) return out({ error: 'Connect your Canva account first.', needAuth: true }, 401);
    let at = null;
    try { at = await accessToken_(cfg, stored, Date.now()); } catch (e) {
      return out({ error: 'Canva session expired — connect again.', needAuth: true }, 401);
    }
    if (!at) return out({ error: 'Connect your Canva account again.', needAuth: true }, 401);
    const name = String(body.title || 'Aushadhi live quiz flyer').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 46);
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    const respond = (obj, status) => {
      const h = new Headers();
      if (obj && obj._setCookie) { h.set('set-cookie', ck(TOK_COOKIE, obj._setCookie, obj._maxAge || 3600, '/canva')); delete obj._setCookie; delete obj._maxAge; }
      return out(obj, status, h);
    };
    try {
      const assetId = await uploadAsset_(at, name, bytes);
      const design = await createDesign_(at, { title: name, width: width, height: height, assetId: assetId });
      if (!design.editUrl) return respond({ error: 'Canva created the design but returned no edit link.' }, 502);
      return respond({ ok: true, editUrl: design.editUrl, viewUrl: design.viewUrl, designId: design.id,
        note: 'Canva places the flyer as one image layer — move or replace it in the editor.' });
    } catch (e) {
      if (e && e.status === 401) return respond({ error: 'Canva rejected the token — connect again.', needAuth: true }, 401);
      return respond({ error: 'Canva: ' + String(e && e.message || e).slice(0, 180) }, 502);
    }
  }

  return out({ error: 'Unknown Canva route' }, 404);
}
