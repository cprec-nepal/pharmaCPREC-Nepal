# QA remediation — v3.70 (report QA-AUDIT-ALH-2026-12, audited v3.69, 4–5 Dec 2026)

Status of all 14 findings. **Code** = fixed in the repo (v3.70, covered by `tests/frontend.e2e.cjs`, checks named `QA F-xx`). **Cloudflare** = a dashboard setting; it can't be changed from the code. The steps are below.

| ID | Sev. | Finding | Status | What changed / what to do |
|---|---|---|---|---|
| F-01 | High | Demo Mode: Finish never shows results; stuck on the last question | ✅ Code | `finishQuiz` now always switches to the results screen. Before, demo users and 0-answer finishes were left on the quiz. New **✕ Exit** on the quiz screen returns to the dashboard and keeps progress for *Resume quiz*. |
| F-02 | High | Facebook Pixel cookie (`cfz_facebook-pixel`) via Cloudflare Zaraz while the site says "no cookies or trackers" | ⚠ Cloudflare — owner decision | **Option A (recommended, keeps the promise):** Cloudflare → *Zaraz* → *Tools configuration* → Facebook Pixel → **Disable** (or delete), then **Publish**. If no other Zaraz tool is needed, turn Zaraz off. Cloudflare Web Analytics is cookieless and fine. **Option B:** keep the Pixel. The notice and Privacy Policy section 5 must then disclose it and ask for consent first. Tell the developer before turning it on. Check: browse the site, then DevTools → Application → Cookies → no `cfz_*` cookie. |
| F-03 | Med | Pinch-zoom disabled | ✅ Code | Viewport is `width=device-width, initial-scale=1`. |
| F-04 | Med | No visible keyboard focus | ✅ Code | Global `outline:none` removed. A 3 px `:focus-visible` ring is shown on keyboard focus only (main app and Live Quiz). |
| F-05 | Med | Quiz options are click-only `div`s | ✅ Code | Options are `<button>`s: Tab plus Enter/Space work. Answered options are `aria-disabled`, with spoken "(correct answer)" / "(your answer, wrong)". Exam picks use `aria-pressed`. A polite live region announces "Correct!" or "Wrong. The correct answer is B." Focus stays on the picked option. |
| F-06 | Med | Buttons, links and muted text below 4.5:1 | ✅ Code | Accent `#059669` → `#047857` (about 5.2:1), muted `#64748b` → `#475569` (about 7:1), primary button gradient `#047857 → #065f46`. Privacy/Terms links `#079b73` → `#047857`, footer → `#4b5563`. The 404 page is updated to match. |
| F-07 | Med | Missing HSTS, nosniff, Permissions-Policy, Referrer-Policy and CSP headers | ⚠ Cloudflare | See **Cloudflare steps** below. |
| F-08 | Low | `access-control-allow-origin: *` on every response | ⚠ Cloudflare | GitHub Pages always sends it, so Cloudflare must remove it (same rule as F-07). |
| F-09 | Low | `/favicon.ico` 404 | ⚠ Cloudflare cache | `favicon.ico` has been in the repo since v3.44 and GitHub Pages serves it. The 404 is almost certainly an old copy cached by Cloudflare. Cloudflare → *Caching* → *Configuration* → **Custom Purge** → URL `https://aushadhi.cprecnepal.org.np/favicon.ico`. A root `apple-touch-icon.png` was also added, since iOS asks for it by convention. |
| F-10 | Low | Toasts cover the header on mobile; no dismiss button | ✅ Code | At most 2 toasts at once (oldest removed). Each has a **×** button and `role=status/alert`. On phones they appear just below the header. |
| F-11 | Low | Unused dark-theme CSS | ✅ Code | The dark palette is removed; one light palette lives in `:root`. |
| F-12 | Med | English only | 🗓 Planned | Not done in this release, because it touches every screen. Proposal: an EN / नेपाली toggle covering navigation, buttons, help text and messages. Questions stay in English, as in the NPC exam. About 250 strings; needs a Nepali reviewer. |
| F-13 | Low | Demo ends on reload | ✅ Code | Demo mode is remembered for the tab (`sessionStorage`), so a reload continues the demo. Signing out clears it. |
| F-14 | Low | apple-touch-icon is 512 px | ✅ Code | New 180×180 `assets/apple-touch-icon.png` with `sizes="180x180"`. |
| F-15 | Info | 284 KB HTML shell | Noted | 81 KB over the wire. Moving admin-only screens out of the shell is a future option. |
| — | — | CSP allows `raw.githubusercontent.com` | Kept on purpose | It is the fallback source for the vendored PDF viewer, QR and ZIP libraries, and for study PDFs, used when the local copy fails. |

## Cloudflare steps (F-07, F-08), about 10 minutes

Cloudflare dashboard → the `cprecnepal.org.np` zone.

1. **HSTS:** *SSL/TLS* → *Edge Certificates* → **HTTP Strict Transport Security (HSTS)** → Enable.
   - Max-Age: **6 months**
   - Include subdomains: **on**, only if *every* `*.cprecnepal.org.np` subdomain serves HTTPS; otherwise leave it off
   - Preload: off
   - No-Sniff header: **on** (this adds `X-Content-Type-Options: nosniff`)
2. **Other headers:** *Rules* → *Transform Rules* → **Modify Response Header** → *Create rule*.
   - Name: `Aushadhi security headers`
   - When: *Custom filter* → Hostname **equals** `aushadhi.cprecnepal.org.np`
   - Then:
     - **Set static** `Referrer-Policy` = `strict-origin-when-cross-origin`
     - **Set static** `Permissions-Policy` = `camera=(), microphone=(), geolocation=(), payment=(), usb=()`
     - **Set static** `Content-Security-Policy` = `frame-ancestors 'none'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests`
     - **Set static** `X-Frame-Options` = `DENY`
     - **Remove** `access-control-allow-origin` (F-08)
   - **Deploy**
3. **Check:** wait a minute, then run `curl -sI https://aushadhi.cprecnepal.org.np/`. The headers above should be present, with no `access-control-allow-origin`. Alternatively use https://securityheaders.com.

The header CSP above only adds the rules a meta tag cannot express (`frame-ancestors`). The full script and style policy stays in the page's meta tag, so nothing in the app breaks.

## Re-test checklist (report Appendix C)

| # | Check | v3.70 |
|---|---|---|
| 1 | Demo: answer all → Finish | Results + *Review answers* + *Back to Dashboard* ✅ |
| 2 | Cookies after browsing | Depends on F-02 (Zaraz) |
| 3 | Pinch-zoom | ✅ |
| 4 | Tab through login and sidebar | Focus ring ✅ |
| 5 | Quiz by keyboard only | Tab + Enter/Space ✅ |
| 6 | Contrast | ≥ 4.5:1 ✅ |
| 7 | Response headers | After the Cloudflare steps |
| 8 | `/favicon.ico` | After the cache purge |
| 9 | Several toasts on mobile | Max 2, below the header, dismissible ✅ |
| 10 | Reload during demo | Demo continues ✅ |
