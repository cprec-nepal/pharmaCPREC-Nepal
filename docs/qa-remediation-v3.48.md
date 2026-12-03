# QA Inspection Report — remediation status (v3.48)

Source: *QA Inspection Report — Aushadhi License Hub* (verdict: Conditional Pass — Remediation Required).
Status key: **Fixed** = done in code and covered by tests · **Partial** = mitigated, limitation documented · **Owner** = needs a CPREC Nepal decision or a settings change outside the repo.

| ID | Finding | Status | What changed / what remains |
|---|---|---|---|
| F-01 | No Privacy Policy | **Fixed** (owner legal review) | `privacy.html`: data collected, purposes, referrals, data residency (Google Sheets/Gmail, GitHub Pages, Google Fonts, ui-avatars), local storage, retention, rights, minors. Linked from footer, sign-in card, registration. |
| F-02 | No Terms of Service | **Fixed** (owner legal review) | `terms.html`; registration requires a ticked acceptance box (front end) **and** `acceptTerms=yes` (backend); time-stamped consent stored in `PendingRequests` › `TermsAccepted`. |
| F-03 | No cookie consent | **Fixed** | The app sets no cookies and loads no trackers; one-time storage notice explains local storage; full detail in the Privacy Policy. |
| F-04 | No admin second factor | **Fixed** | Admin password sign-in returns `otpRequired` and emails a 10-minute one-time code; code-only sign-in is refused for admins who have a password. Create Admin needs a fresh emailed confirmation code (single use, 5 tries). *Admins with no password at all can still use code-only sign-in so the super admins can't be locked out — set a password for both super-admin accounts to get full 2FA.* |
| F-05 | Demo isolation | **Fixed (verified)** | Demo mode never calls the backend; it uses 12 bundled generic sample questions (`DEMO.mcqs`). `getMCQs` now refuses anonymous callers, so nothing live is reachable without an approved account. |
| F-06 | "All" exposes bank | **Fixed / Partial** | "All" capped at 100 (`QUIZ_MAX`); unseen-first rotation across attempts; live sheet bank served only to signed-in users. *Limitation:* the bundled NPC model set and study sets are embedded in the public page by design (instant, offline quiz). Moving them behind login is an owner decision (it would slow first load). |
| F-07 | Screenshot blocking relied on | **Partial (by nature)** | The viewer email + date are now tiled into every rendered PDF page's pixels and over every slide, so any capture is traceable. Browsers cannot stop OS screenshots or phone cameras — the Terms forbid capture and the watermark is the real control. |
| F-08 | Source URL fetchable | **Fixed (verified)** | Uploaded documents live in the Sheet and are only returned by `getPdfChunk`, which requires a valid session token; there is no public file URL. The old public `pdfs/` library was removed earlier. |
| F-09 | No security headers | **Fixed / Owner** | Website: CSP (`default-src 'self'`, `object-src 'none'`, …), `Referrer-Policy` and an anti-framing guard via `<meta>`/script (GitHub Pages cannot send headers). Worker: HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HTTP→HTTPS 301. **Owner:** GitHub › Settings › Pages › tick **Enforce HTTPS** (the API refused this change for the integration); for true HSTS/XFO headers, route the domain through the Cloudflare Worker or Cloudflare's proxy. |
| F-10 | Truncated support email | **Fixed** | The email wraps instead of being cut off (header, sign-in card, footer). |
| F-11 | No footer/copyright | **Fixed** | Footer with © current year, CPREC Nepal, legal links, changelog, support email, version. |
| F-12 | No phone/address/social | **Owner** | Footer reads `SITE_CONTACT` in `index.html` (phone, address, website, Facebook). Fill in the details CPREC Nepal wants public; empty fields stay hidden. |
| F-13 | Referral consent | **Fixed** | Disclosure under the referral field (referrer sees a count only; leave blank to opt out) and in the Privacy Policy. |
| F-14 | No version/changelog | **Fixed** | `APP_VERSION` (footer), `APP_VERSION_` (`?type=diagnose`), `CHANGELOG.md`. |
| F-15 | No MCQ audit trail | **Fixed** | `AuditLog` sheet: date, admin, action, target, JSON snapshot for addMCQ/deleteMCQ (full row before delete), account create/update, approve, block/unblock, publish/delete document. |

## Test cases from the report

| TC | Result |
|---|---|
| TC-AUTH-01 approval before login | Pass — unapproved emails get "pending approval", no code is sent |
| TC-AUTH-02 lockout | Pass — 5 failures → 15-minute lock (v3.47) |
| TC-AUTH-03 code expiry | Pass — sign-in/2FA codes expire after 10 min; single use |
| TC-AUTH-04 demo isolation | Pass — bundled samples only |
| TC-AUTH-05 weak password | Pass — < 8 chars or no letters+numbers rejected (registration passwords are system-generated) |
| TC-RBAC-01/02/04/05 | Pass — admin endpoints check the admin token; Create Admin is super-admin + token + code; pending users have no token |
| TC-RBAC-03 Create Admin 2nd factor | Pass |
| TC-QUIZ-01/02/03 | Pass — cap 100, no overlap while unseen questions remain, least-recently-seen rotation |
| TC-QUIZ-04 history | Pass (v3.47) |
| TC-QUIZ-05 time limit | N/A — quizzes are untimed practice |
| TC-SEC-01/02 headers, HTTPS | Pass via Worker; on GitHub Pages needs "Enforce HTTPS" (owner) |
| TC-SEC-03 script payload encoded | Pass (v3.47) |
| TC-SEC-04 CSRF | Pass by design — no cookies; every state-changing call carries the session token in the body |
| TC-SEC-05 cookie flags | N/A — no cookies |
| TC-DRM-01..05 | Pass except OS screenshot (cannot be prevented; watermark traces it) |

Automated: `node tests/backend.test.cjs` (73), `node tests/worker.test.mjs` (7), `node tests/frontend.e2e.cjs` (31).

## Known remaining items (not in the report's scope or need a larger change)
- Passwords and session tokens are stored in plain text in the Sheet; keep the Sheet private (owner-only sharing).
- Sessions don't expire on their own (they end on sign-out, a new sign-in, or admin "force logout").
- `CodeBackups` keeps a log of sent sign-in codes — they are short-lived now, but restrict access to the Sheet.
- `?type=diagnose` is public (sheet names and headers only, no user data).
- No upload malware scanning (uploads are admin-only, type-sniffed and SHA-256 checked).

Also fixed while testing: in **Register** mode the referral-code field was hidden (the show/hide toggle was inverted), so new users could never enter a code. It now appears together with the terms checkbox.
