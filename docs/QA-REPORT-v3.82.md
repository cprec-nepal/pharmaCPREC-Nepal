# QA check report — Aushadhi License Hub v3.82

| | |
|---|---|
| **Report date** | 5 December 2026 |
| **Build checked** | `main` @ `0c4d0da` (PR #109, v3.82) |
| **Production** | `https://aushadhi.cprecnepal.org.np` (GitHub Pages + Cloudflare), live-quiz Worker `pharmacprec-nepal`, Apps Script backend |
| **Method** | All automated test suites run locally, CI history reviewed, live probe run on GitHub Actions, real-browser and `curl` checks against production, code review of the Worker / live room |

## 1. Summary

| Area | Result |
|---|---|
| Automated tests (664 checks) | ✅ Pass |
| CI (last 15 runs) | ✅ Pass |
| Live quiz in production (sockets, sign-in, guests, scheduled list) | ✅ Pass |
| Pages, redirects, 404, SEO files, TLS | ✅ Pass |
| Security headers on site pages | ❌ Still missing (Cloudflare setting) |
| Daily Facebook post *schedule* | ❌ Cron has never fired |
| Backend version | ⚠ Production still on 3.65 (redeploy needed) |

**Overall: release v3.82 is working in production.** No bugs found in the v3.82 features. There are 2 high and 3 medium findings. Most are settings or operations, not code bugs.

## 2. Test results

### 2.1 Automated suites (run locally on `0c4d0da`)

| Suite | Passed | Failed |
|---|---:|---:|
| Backend (`backend.test.cjs`) | 250 | 0 |
| Frontend e2e (`frontend.e2e.cjs`) | 140 | 0 |
| Login e2e | 36 | 0 |
| Routes / clean URLs e2e | 49 | 0 |
| QR | 2 | 0 |
| Live client e2e (Live page, Dashboard card, badge) | 74 | 0 |
| Worker (`worker.test.mjs`) | 34 | 0 |
| `node --test` (live room, parser, xlsx, daily post, TikTok) | 79 | 0 (1 skipped†) |
| **Total** | **664** | **0** |

† The TikTok video test needs `ffmpeg`. It is skipped locally and runs in CI.

Build checks: `tools/inline-assets.py` is in sync. `index.html` is 289,679 B, under the 290,000 B limit.

### 2.2 CI

The last 15 runs of **Tests**, **Live quiz check** and **pages-build-deployment** on `main` all succeeded.

### 2.3 Production checks

| Check | Result |
|---|---|
| `/`, `/login`, `/dashboard`, `/live`, `/live-quiz`, `/privacy`, `/terms` | ✅ 200 |
| `/favicon.ico`, `/assets/apple-touch-icon.png`, `/manifest.webmanifest`, `/sitemap.xml`, `/robots.txt`, `/sw.js` | ✅ 200 (old F-09 favicon 404 is now fixed) |
| `assets/live-now.js?v=3.82` served | ✅ |
| Missing page → branded 404 | ✅ 404, title "Page not found \| Aushadhi License Hub — CPREC Nepal" |
| `http://` → `https://` | ✅ 301 |
| TLS | ✅ TLS 1.3, Google Trust Services cert valid to 20 Jan 2027 |
| Email DNS | ✅ MX (Cloudflare), SPF, **DMARC `p=quarantine`** present |
| Cookies on first visit (plain request) | ✅ none |
| Privacy v1.5 / Terms v1.1 text live | ✅ |
| Daily caption (`daily-post/caption.txt`) | ✅ #9, 5 Dec 2026, includes yesterday's answer |

### 2.4 Live quiz (production, real sockets)

| Check | Result |
|---|---|
| WebSocket upgrade on our own domain `wss://aushadhi.cprecnepal.org.np/live/ws` | ✅ 101 |
| WebSocket on `workers.dev` | ✅ 101 |
| Connects even when `*.workers.dev` is blocked | ✅ (uses own domain) |
| `hello` → `auth` handshake | ✅ about 360 ms |
| Host with a fake session is refused | ✅ "User not found", socket closed 4003 |
| Guest refused when the host has not allowed guests | ✅ "This quiz needs an … account", closed 4003 |
| `GET /live/ws/upcoming` (public list) | ✅ 200, `{"quizzes":[]}`, no emails or private rooms leaked |
| `POST /live/ws/manage` without sign-in | ✅ 401 "Sign in as an admin." |
| `/live-quiz` CSP | ✅ strict, nonce-based |
| Dashboard card / ● LIVE badge use the real sign-in key (`mcq_token`) | ✅ confirmed in `index.html` |

## 3. Findings

| # | Severity | Finding | Owner | Recommendation |
|---|---|---|---|---|
| Q-01 | **High** | **The daily Facebook post schedule has never fired.** All 7 runs of `daily-facebook-post.yml` were started by hand. There are 0 `schedule` runs, even though the cron is `15 1 * * *` (07:00 NPT) and the workflow is active. Today's post exists only because of a manual run. | Code | Add a second cron time as a backup. Add a fallback trigger (a Cloudflare Cron Trigger that calls `workflow_dispatch`). Add a "post missed" alert. |
| Q-02 | **High** | **The backend has not been redeployed.** Production Apps Script reports `version 3.65`, so the v3.76 "Export my data" fix is not live. This is the only backend change since 3.65; the live quiz does not depend on it. | **You** | Apps Script → Deploy → Manage deployments → ✏ → *New version* → Deploy. |
| Q-03 | **Medium** | **Cloudflare Rocket Loader is ON for the main page.** Cloudflare rewrites every `<script>` and every `onclick`, adding `if (!window.__cfRLUnblockHandlers) return false;`. Until Rocket Loader finishes, menu clicks do nothing. It also delays the script that adds the CSP and frame-busting, so these protections start late. This is probably why the probe saw `ERR_ABORTED` script requests. | **You** | Cloudflare → *Speed* → *Optimization* → *Content optimization* → **Rocket Loader: Off**. Then purge the cache. |
| Q-04 | **Medium** | **Security headers are still missing on site pages (old F-07 / F-08).** `/`, `/live-quiz` and `/privacy` send no HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy` or `Permissions-Policy`. They do send `access-control-allow-origin: *`. The Worker routes (`/live/ws*`) already send all of these. | **You** | Add the Cloudflare *Transform Rule* (response headers) from `docs/qa-remediation-v3.70.md` → "Cloudflare steps". |
| Q-05 | **Medium** | **No participant cap and no join rate limit in a live room.** If a guest-enabled link leaks, anyone can join with any name and email, and an unlimited number of sockets can join. | Code | Cap each room at about 500 sockets, throttle joins per IP, and reject repeat guest keys. |
| Q-06 | Low | **`/live/ws/upcoming` is not cached.** Every signed-in, visible tab polls it every 30 s, and each poll wakes the index Durable Object. This is fine at today's traffic but grows linearly with users. | Code | Cache it for 10–15 s at the edge (Cache API). |
| Q-07 | Low | **Unknown `/live/ws/*` paths are forwarded to Apps Script.** For example, `GET /live/ws/manage` returns 200 with Google's raw error page after about 1.4 s. `HEAD /live/ws/upcoming` returns 403. | Code | Return a JSON 404 or 405 for any unmatched `/live/ws*` request. |
| Q-08 | Low | **The bare backend URL shows a raw error.** Opening `/exec` without parameters shows "No HTML file named index was found". | Code | Return JSON (or redirect to the site) when `doGet` gets no `type`. |
| Q-09 | Low | **The probe workflow uses Node 20 actions.** `live-probe.yml` still uses `checkout@v4` / `setup-node@v4`, which trigger a deprecation warning. | Code | Bump both to `@v5`. |
| Q-10 | Low | **`robots.txt` has two `User-agent: *` groups.** Cloudflare's managed AI-crawler block is added in front of ours. This is harmless. | **You** (optional) | Leave it, or turn off Cloudflare's *Managed robots.txt* and keep only ours. |
| Q-11 | Info | **Old F-02 (Zaraz / Facebook Pixel) needs a check in a real browser.** A plain request gets no cookies and no tracker code in the HTML. However, Zaraz loads only in real browsers, so this check does not prove it is off. | **You** | Cloudflare → Zaraz: confirm the Facebook Pixel is off, or update the Privacy policy. |
| Q-12 | Info | **Old F-12 (Nepali language toggle)** is still planned. | — | — |

## 4. Recommended next release (v3.83, code)

1. Daily post reliability (Q-01): backup cron, fallback trigger, missed-post alert.
2. Live room safety (Q-05): participant cap and join throttling.
3. Short edge cache for `/live/ws/upcoming` (Q-06).
4. JSON 404 for unknown `/live/ws*` paths (Q-07).
5. JSON reply on the bare `/exec` (Q-08). This needs the same Apps Script redeploy as Q-02.
6. Bump the probe workflow to v5 actions (Q-09).

## 5. Actions for you (no code needed)

| Priority | Action |
|---|---|
| 1 | **Redeploy Apps Script** (Q-02) |
| 2 | **Cloudflare: Rocket Loader off** and purge the cache (Q-03) |
| 3 | **Cloudflare: security-headers Transform Rule** (Q-04 / F-07 / F-08) |
| 4 | Cloudflare Zaraz: confirm the Pixel is off (Q-11 / F-02) |
| 5 | Answer keys: confirm **#10** (Honey → Fructose?) and **#43** (Metoclopramide → D 30 mg) before they post on 6 Dec and 8 Jan; review #14, #20, #40, #54 |
| 6 | Facebook: long-lived token, alerts, second admin, 2FA |
| 7 | GitHub: protect the `main` branch |
| 8 | Search Console, SSL mode "Full (strict)", AI Crawl Control review |
| 9 | Content: Drive master copy; 26 questions still missing explanations |
