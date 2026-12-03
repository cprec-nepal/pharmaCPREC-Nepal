# Changelog — Aushadhi License Hub (CPREC Nepal)

The running build number appears in the site footer (`vX.YY`), in `APP_VERSION`
(`index.html`) and `APP_VERSION_` (`Code.gs`, reported by `?type=diagnose`).
Full engineering detail for every release lives in the change log table at the
end of [`SOP.md`](SOP.md).

## v3.49 — 2026-11-27 · Privacy, security & smoothness
- **Question banks no longer public:** `mcqs.xlsx`, `mcqs-npc.csv` and `mcqs-npc.json` removed from the website/repository (and from git history); masters live in CPREC's private Google Drive. `.gitignore` blocks spreadsheets, CSV, PDFs and decks.
- **Self-service privacy (Settings › Your data & privacy):** export all my data (JSON), remove my referral link, delete my account (emailed 6-digit code). Deletion erases profile, history, requests and logs; the audit log keeps only a SHA-256 code.
- **Automatic retention:** sign-in code log 30 days, denied sign-ins 90 days, activity 180 days; IP/location on registration requests blanked after 90 days.
- **Authenticator-app 2FA for admins** (RFC 6238 TOTP): set up in Settings; replaces the emailed code at admin sign-in and for Create Admin.
- **Reliability:** the write lock result is now checked (busy server → retryable "busy" reply, never a silent concurrent write); request timeouts in the app (45 s / 120 s uploads) and Worker (60 s → 504 JSON); API responses `Cache-Control: no-store`.
- **Smoothness:** quiz progress saved after every answer with **Resume quiz**; scores that fail to save (offline/busy) are queued on the device and synced automatically; busy spinners on server buttons.
- **Installable app (PWA):** `manifest.webmanifest` + network-first `sw.js` (offline shell; never caches API calls).

## v3.48 — 2026-11-27 · QA inspection remediation
Response to *QA Inspection Report — Aushadhi License Hub* (findings F-01…F-15).
- **Legal:** Privacy Policy (`privacy.html`) and Terms of Service (`terms.html`) published; acceptance (with 18+/guardian confirmation) is required at registration and recorded in `PendingRequests` › `TermsAccepted`.
- **Referral disclosure** on the registration form; storage notice (no cookies/trackers; local storage only).
- **Admin 2FA:** admin password sign-in now also requires an emailed one-time code; Create Admin requires a fresh confirmation code emailed to the super admin.
- **Sign-in codes expire after 10 minutes** (approval-email codes: 7 days); weak passwords rejected (8+ characters, letters and numbers).
- **Question bank:** `getMCQs` now requires a signed-in session; "All" is capped at 100 questions; repeat attempts rotate through unseen questions first.
- **Audit log:** new `AuditLog` sheet records MCQ add/delete (with full snapshot), account create/update, approvals, blocks and document publish/delete.
- **Watermark:** viewer email + date tiled into every rendered PDF page and over every slide.
- **Security headers:** CSP + referrer policy + anti-framing on the website; HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy and HTTP→HTTPS redirect in the Cloudflare Worker.
- **Footer** with © year, legal links, changelog, support email, version; support email no longer truncates on small screens.

## v3.47 — 2026-11-27 · Pre-launch security audit
Admin-creation lock-down, one-time codes + brute-force lockout, XSS escaping, formula-injection guard, credentials over POST, Worker POST redirect fix, automated tests (`tests/`).

## v3.33 – v3.46
Answer review, study-library uploads with SHA-256 integrity, in-app PPTX viewer, branded emails, single support address, domain-hosted logos, BIMI assets and the mail signature. See `SOP.md`.
