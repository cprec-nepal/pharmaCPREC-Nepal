# Deploying Aushadhi License Hub on Cloudflare (private, single-origin)

This repo now runs the **entire site from one Cloudflare Worker** — no GitHub
Pages, no Cloudflare Pages. Static files are bundled into the Worker deployment
and served by the Worker itself, so the source is **never fetched from public
GitHub at runtime** and the GitHub repo can stay private.

What the Worker does (see `worker/worker.js`):

| Request | Handled by |
| --- | --- |
| `/live/*` | LiveRoom Durable Object (real-time quiz) |
| `/class/config`, `/class/classes`, `/class/ticket` | Live Class (v3.87): settings, scheduled classes, join tickets for the classroom at livestream.cprecnepal.org.np |
| `/admin/facebook-posts` | Admin-only Facebook post scheduler (v3.88): now, one-time, daily, weekly; alarms are held by a Durable Object and dispatched to GitHub Actions |
| Static files (css/js/images, `live-quiz.html`, legal/stub pages, `manifest`, `sw.js`, `vendor/*`, `assets/*`, `*.xlsx`) | bundled **Static Assets** (served by the Worker) |
| `/`, app routes like `/login`, and `/index.html` | bundled app shell |
| `/api` | proxied to the Apps Script web app |

The Worker serves `index.html` directly, avoiding the Google HtmlService wrapper.
The site calls the same-origin `/api` endpoint, which the Worker proxies to Apps Script.

---

## Prerequisites

- **Cloudflare account** that owns the `cprecnepal.org.np` zone (or ask the
  owner to add you). The custom domain `aushadhi.cprecnepal.org.np` lives there.
- **Node.js 18+** and `wrangler`:
  ```bash
  npm install -g wrangler      # or: npx wrangler@latest --version
  wrangler login               # opens a browser; authenticates this machine
  ```
- The **Apps Script web-app URL** (the `AKfy…/exec` URL). It is the public
  backend endpoint — not a secret. The Worker already falls back to a built-in
  copy, so this step is optional.

## 1. (Optional) Set the upstream as an encrypted secret

```bash
wrangler secret put UPSTREAM_URL
# paste: https://script.google.com/macros/s/AKfy…/exec
```
If you skip this, `worker/worker.js` uses its built-in `FALLBACK_UPSTREAM`.

## 2. Deploy

```bash
wrangler deploy
```

## 2b. Live Class (v3.87) — one-time secret

`/class` embeds the CPREC Nepal classroom (`livestream.cprecnepal.org.np`) and signs students in with a short-lived ticket. Both sides must share one secret:

```bash
openssl rand -hex 32                           # copy the output
wrangler secret put LIVESTREAM_TICKET_SECRET   # paste it here
```

Put the **same** value in the classroom server's `.env` as `AUSHADHI_TICKET_SECRET`, next to `AUSHADHI_ORIGINS=https://aushadhi.cprecnepal.org.np`, and restart it (classroom repo `cprec-nepal/livestream`, v1.8+; see its README, "Aushadhi License Hub integration"). Without the secret, `/class` still works as a guest page — students type their name in the classroom.

Non-secret settings live in `wrangler.toml` under `[vars]`: `LIVESTREAM_ORIGIN`, `CLASS_ACCESS` (`everyone` | `signedin` | `premium`) and `CLASS_DEFAULT_ROOM`.

## 2c. Facebook post alarms (v3.88)

The Admin → Daily Facebook post card can publish a fresh question now, once at a selected date/time, or on a daily/weekly Kathmandu-time schedule. For this to run automatically:

1. Create a **fine-grained GitHub PAT** limited to this repository with **Actions: Read and write** permission.
2. From this repo, run `wrangler secret put GITHUB_WORKFLOW_TOKEN` and paste the PAT at the prompt. Do not put it in `wrangler.toml`, the frontend, or Git.
3. Deploy with `wrangler deploy`. Keep the existing `FB_PAGE_ID` and `FB_PAGE_TOKEN` in GitHub Actions secrets; the browser and Worker never receive those Facebook credentials.

The token lets the Worker check whether the post workflow is already queued/running and dispatch it when an alarm fires. The Durable Object stores the one-time and recurring schedule. GitHub Actions builds the new-question image and posts it with its existing Facebook secrets. Runs may start a little after the selected time if another post workflow is active. The scheduler is admin-session protected; failed dispatches retry and appear in the Admin schedule list.

`wrangler.toml` declares:

- `[assets]` → uploads the repo (minus `.assetsignore`) as Static Assets.
- `routes = [{ pattern = "aushadhi.cprecnepal.org.np/*", zone_name = "cprecnepal.org.np" }]`
  → routes the **whole domain** to this Worker. Ensure a proxied DNS record
  exists for the hostname; a Worker route does not create one.
- `[[durable_objects.bindings]]` + `[[migrations]]` → the LiveRoom and FacebookPostScheduler Durable Objects.

## 3. Decommission GitHub Pages (it is no longer the origin)

1. GitHub repo → **Settings → Pages** → set *Source* to **None** (or delete the
   `CNAME`/GitHub Pages config). Leaving it on just serves a duplicate copy.
2. **Settings → General → Change visibility → Make private** so the source
   (including the `.gs` backend and question banks) is not public. This is safe
   now because the Worker no longer fetches the repo at runtime.

> The repo must still be reachable by **you / your CI** for `wrangler deploy`
> (it reads files locally), but it does not need to be public.

## 4. Verify

- `https://aushadhi.cprecnepal.org.np/` loads the app; sign-in works
  (the same-origin `/api` proxy works correctly).
- `https://aushadhi.cprecnepal.org.np/live-quiz` loads the standalone quiz SPA.
- `https://aushadhi.cprecnepal.org.np/class` lists the scheduled classes; a signed-in student joins with their own name.
- Admin → Daily Facebook post lists schedule controls; test a one-time alarm a few minutes ahead and confirm its GitHub Actions run posts to the Page.
- Create a live quiz → `wss://aushadhi.cprecnepal.org.np/live/ws` connects.
- `https://aushadhi.cprecnepal.org.np/robots.txt` and `…/sitemap.xml` serve.
- Dev sanity check locally: `wrangler dev` (uses `.dev.vars` if present).

## Privacy / secrets checklist

- [x] No API keys / tokens are committed anywhere in the repo (only the public
      Apps Script web-app URL, which the frontend must know).
- [x] Static assets are bundled into the deployment — **no `raw.githubusercontent`
      fetch at runtime** (the old behaviour).
- [x] `.gitignore` excludes `.dev.vars`, `.env*`, `.wrangler/`. Never commit
      `.dev.vars`; use `wrangler secret put` for production values.
- [x] `mcqs-npc-data.js` / `study-sets-data.js` (question banks) are excluded
      from the served assets via `.assetsignore`.
- [ ] Make the GitHub repo **private** (step 3.2) — done in the GitHub UI.

## Rollback

```bash
wrangler rollback          # revert to the previous Worker version
```
To bring GitHub Pages back as the origin, re-enable it in repo Settings and
remove/adjust the `routes` entry in `wrangler.toml` (or set it back to
`aushadhi.cprecnepal.org.np/live/ws*`).

## Notes / behaviour changes vs. the old setup

- The old Worker served some assets from `raw.githubusercontent.com` at runtime.
  That fetch is gone — assets come from the deployment bundle.
- `/CHANGELOG.md` is no longer served (it is excluded by `.assetsignore`); hit
  the GitHub repo for history. Everything the site actually needs is bundled.
- With `run_worker_first = true`, **every** request invokes the Worker (static
  assets are then served from the ASSETS binding). For this low-traffic site
  that is the simplest way to keep our CSP/security headers on every response
  and full privacy control in one place. If you later want assets served
  edge-side without the Worker, switch to a selective `run_worker_first` list
  and move CSP into the `[assets] headers` config.
