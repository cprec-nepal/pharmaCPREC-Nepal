# Aushadhi License Hub — hosted logo URLs

Every logo file lives in this repo and is published on our own domain,
**aushadhi.cprecnepal.org.np**. Update a file on `main` and the URL serves the
new version (allow up to ~1 hour for caches).

| URL | Size | Use it for |
|---|---|---|
| `https://aushadhi.cprecnepal.org.np/assets/logo-1024.png` | 1024×1024 | Hi-res full logo (posters, documents, social uploads) |
| `https://aushadhi.cprecnepal.org.np/assets/logo-512.png` | 512×512 | App icon / apple-touch-icon |
| `https://aushadhi.cprecnepal.org.np/logo.png` | 256×256 | Small full logo |
| `https://aushadhi.cprecnepal.org.np/assets/logo-mark-128.png` | 128×128 | Cross + leaf symbol only |
| `https://aushadhi.cprecnepal.org.np/assets/logo-profile-800.png` | 800×800 | Circle-safe profile picture (Gmail, Facebook, WhatsApp) |
| `https://aushadhi.cprecnepal.org.np/assets/og-image.png` | 1200×630 | Link-preview card (already in `index.html` `og:image`) |
| `https://aushadhi.cprecnepal.org.np/assets/mail-signature-banner.png` | 1200×260 | Gmail signature banner (`docs/mail-signature.html`) |
| `https://aushadhi.cprecnepal.org.np/favicon.ico` | 16–64 | Browser tab icon |

Master artwork: `AUSHADHI LOGO.png` (2000×2000, repo root).

## How it is served

Two paths both work, so the URLs above stay valid whichever one owns the DNS
record for `aushadhi.cprecnepal.org.np`:

1. **GitHub Pages** — the repo's `CNAME` file publishes `main` at the domain.
   DNS: `CNAME aushadhi → cprec-nepal.github.io` (Cloudflare: **DNS only**, grey
   cloud), then GitHub → Settings → Pages → tick **Enforce HTTPS**.
2. **Cloudflare Worker** (`worker/worker.js`) — if the domain is attached to the
   Worker, it serves `/favicon.ico`, `/logo.png` and `/assets/*.png|ico|jpg|webp|svg`
   byte-for-byte from GitHub (`raw.githubusercontent.com/…/main`), and sends every
   other request to Apps Script. Redeploy the Worker after merging (or let
   Workers Builds do it).

Check: open `https://aushadhi.cprecnepal.org.np/assets/logo-512.png` — you
should see the logo, not the app.
