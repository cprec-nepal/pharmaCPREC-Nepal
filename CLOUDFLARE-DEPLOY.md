# Deploying Aushadhi License Hub on Cloudflare (private, single-origin)

This repo now runs the **entire site from one Cloudflare Worker** — no GitHub
Pages, no Cloudflare Pages. Static files are bundled into the Worker deployment
and served by the Worker itself, so the source is **never fetched from public
GitHub at runtime** and the GitHub repo can stay private.

What the Worker does (see `worker/worker.js`):

| Request | Handled by |
| --- | --- |
| `/live/*` | LiveRoom Durable Object (real-time quiz) |
| Static files (css/js/images, `live-quiz.html`, legal/stub pages, `manifest`, `sw.js`, `vendor/*`, `assets/*`, `*.xlsx`) | bundled **Static Assets** (served by the Worker) |
| `/` and everything else (app shell, `google.script.run` API, clean URLs like `/login`) | proxied to the Apps Script web app |

`index.html` is intentionally **excluded** from the static assets (`.assetsignore`),
because it is the Apps Script app shell and must be proxied — serving it
statically would break `google.script.run`.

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

`wrangler.toml` declares:

- `[assets]` → uploads the repo (minus `.assetsignore`) as Static Assets.
- `routes = [{ pattern = "aushadhi.cprecnepal.org.np/*", zone_name = "cprecnepal.org.np" }]`
  → routes the **whole domain** to this Worker and auto-creates the proxied DNS
  record + TLS certificate on first deploy.
- `[[durable_objects.bindings]]` + `[[migrations]]` → the LiveRoom class.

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
  (`google.script.run` proxied correctly).
- `https://aushadhi.cprecnepal.org.np/live-quiz` loads the standalone quiz SPA.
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
