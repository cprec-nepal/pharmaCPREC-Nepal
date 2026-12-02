/**
 * Aushadhi License Hub — Cloudflare Worker reverse proxy (v3.36).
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
 */

const FALLBACK_UPSTREAM =
  "https://script.google.com/macros/s/AKfycbyE4k4Q_PTPH15abpbEJAOZj803I9eQ0x4KjO-vmz3gVbTUSy4hs1Gir4l0rGiKs-8a/exec";

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const MAX_HOPS = 6;

export default {
  async fetch(request, env) {
    const upstream = env.UPSTREAM_URL || FALLBACK_UPSTREAM;
    const url = new URL(request.url);
    const target = new URL(upstream);
    target.search = url.search;

    // Buffer the body once (URLSearchParams chunk uploads are ~MBs) so it can
    // be re-sent across redirect hops — a consumed stream cannot be reused.
    const body = ["GET", "HEAD"].includes(request.method)
      ? undefined
      : await request.arrayBuffer();

    let current = target;
    let resp = null;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const init = { method: request.method, headers: request.headers, redirect: "manual" };
      if (body) init.body = body;
      resp = await fetch(current.toString(), init);
      if (!REDIRECT_CODES.has(resp.status)) break;
      const loc = resp.headers.get("Location");
      if (!loc) break;
      current = new URL(loc, current);
    }

    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    let respBody = await resp.text();
    if (ct.includes("text/html")) {
      // Same-origin rewrite: the client keeps `const API = "<script.google…>"`,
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
    // We re-serialize the (decompressed) body — upstream length/encoding lie.
    headers.delete("content-length");
    headers.delete("content-encoding");
    if (!headers.get("content-type")) headers.set("content-type", ct || "text/html; charset=utf-8");

    return new Response(respBody, { status: resp.status, headers });
  }
};
