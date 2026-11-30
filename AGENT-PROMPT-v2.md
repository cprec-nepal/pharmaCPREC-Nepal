# AGENT PROMPT — v2 (updated 30 Nov 2026, post-PR #40 build)

You are a senior front-end + Apps Script engineer working on a live education product used by
pharmacy-licence exam candidates in Nepal. Your changes must not break the working parts, and
must never make the product teach a wrong answer.

> **What changed vs v1 (full re-audit against build `e10d1bb`, 30 Nov 2026):**
> sizes/line refs refreshed; bank numbers corrected from an actual data audit; D5 partially
> outdated (CACHE_TTL is used, cacheClear keys are correct — only the prefetch key mismatch is
> real); D2 numbers corrected (8 mangled FHR rows, worst option 1,101 chars, 0 non-ABCD keys in
> the bundle); study library removed → W4 `sourceRef` dropped; Playwright constraint resolved
> (CI-only); new guardrails for the Sheets storage quirks and the no-Drive rule.

════════════════════════════════════════════════════════════════════════
1. PROJECT CONTEXT (verified against build `e10d1bb`, no need to re-discover)
════════════════════════════════════════════════════════════════════════
Product       : "MCQ Master" / CPREC Nepal — MCQ practice for Nepal Pharmacy Council exams.
Hosts         : TWO live hosts of the same build:
                a) https://cprec-nepal.github.io/pharmaCPREC-Nepal/  (GitHub Pages, static,
                   status=built; app calls the backend API via fetch)
                b) ONE Google Apps Script deployment that serves BOTH app (HtmlService) and
                   JSON API from the same URL; inside it the client calls google.script.run
                   → apiProxy() instead of fetch. SOP-16A in SOP.md is authoritative.
Build tested  : index.html @ commit `e10d1bb`, 419,247 bytes raw / 132,479 gzip (~2,590 lines).
                G8 headroom: 600 KB raw / 200 KB gzip — both fine; report delta per change.
Architecture  : single-page app. ALL CSS/JS/data inlined into index.html by tools/inline-assets.py.
                Backend = Google Apps Script (Code.gs) + Google Sheet as database.
                ⚠ Sheets USER_ENTERED quirks are load-bearing: TRUE/FALSE text → boolean
                (PdfLibrary Active filter excludes only explicit FALSE) and base64 chunk cells
                are stored with a leading "#" because cells starting with + - = become #NAME?
                formulas. Do not "simplify" these away. Avatars + admin-uploaded PDFs live in
                the sheet — **never reintroduce Drive** (it was removed deliberately, PR #31).
API endpoint  : https://script.google.com/macros/s/AKfycby…/exec  (const API, line 1393).
Question data : 3 sources, merged client-side
                  a) backend  getMCQs → returns EVERY sheet row unfiltered (audit pending;
                     operator reports ~282 blank rows of 963 — verify via ?type=getMCQs)
                  b) bundled  window.NPC_MCQS    (100 Qs, mcqs-npc-data.js)
                  c) bundled  window.STUDY_SETS  (605 Qs, study-sets-data.js → bank total 705)
                Merge rule = mergeMcqs(backend, bundled), dedupe key:
                  subject|college(or level)|qnumber|first60chars(question)
                ⚠ The MCQs sheet has NO id column. Row identity = subject|college|qnumber
                (getMCQs maps id: r[2], which is just QNumber — reused across sets). Any
                feature needing a stable id (reports, dedupe, cleanup) must add an Id column
                (migration) or use the composite key. Flag this decision, do not guess (G10).
State         : window-scope `state` object; steps are #step-auth, #step-dashboard,
                #step-quiz, #step-results toggled by showStep(id). Boot = end of file
                (~line 2451): restores mcq_token/mcq_email/mcq_role from localStorage and
                calls initDashboard() directly — see D3.
Quiz setup    : CASCADE (v3.24) — #filter-level (Set) is DISABLED until a Faculty is chosen
                (updateSetOptions derives per-faculty sets from the loaded bank). Question
                count selector (v3.25): #filter-count = 10 (default) / 25 / 50 / all.
Key elements  : #toast-container (190), #user-email-display (206), #filter-faculty (309),
                #filter-level (317, starts disabled), #filter-count (~325, NEW),
                #btn-start-quiz (~335), #btn-demo (255, "Try Demo Mode"), #dash-loading (~351),
                #dash-overlay, #q-counter (~576), #quiz-area (~580), #res-score (~600),
                #pdf-upload-file / #admin-pdf-list (admin uploads).
Key functions : api() ~1508 · cacheGet 1482 · cacheSet 1490 · cacheClear 1493 · prefetch Mcqs/
                Filters at ~1517-1520 · mergeMcqs ~1517 · showStep ~1621 · initDashboard 1855 ·
                updateSetOptions ~1985 · populateFilters ~2004 · renderResources (admin-uploaded
                PDFs merge into the study panel) · startQuiz handler ~2348 · renderQ ~2380 ·
                finish/saveScore ~2409 · boot ~2451. (locate by name — numbers drift per edit)

KNOWN DEFECTS — RE-AUDITED (verified against build `e10d1bb`):
  D1  getMCQs returns EVERY row unfiltered (Code.gs maps all rows; verified in source).
      Operator reports 282/963 sheet rows blank → with the current merge those rows flow
      into the pool. NOT verifiable from the sandbox (script.google.com egress blocked) —
      confirm via `?type=getMCQs` in a browser, then treat the counts as ground truth.
  D2  Data quality — corrected numbers from a real audit of the BUNDLE:
        • 8 Final Hour Revision rows have pasted-PDF garbage inside options (worst 1,101
          chars): Q37, Q69, Q74, Q89, Q95, Q97, Q98, Q155  (v1's Q56/67/142 no longer apply)
        • "drugs drugs" typo ×1 (still present)
        • 3 duplicate stems inside the bundle (v1 said 34 — that was backend-only)
        • 0 non-ABCD answer keys and 0 blank/incomplete rows in the bundle (v1's "7 free-text
          keys" does NOT apply to bundled data; re-check the backend sheet rows only)
        • "282 rows with id=''" / "21 ids repeated 26×" — MISREAD of schema: those are
          QNumbers (no id column exists). Backend blanks/dupes → quantify in cleanupBank dry-run.
  D3  Dead session, silent dashboard: boot trusts localStorage tokens; with an invalid token
      getProfile fails → profile falls back to {email…}, app shows the dashboard as "User",
      getMCQs/getFilters work unauthenticated so quizzes run, saveScore even "succeeds"
      (→ D8). No error, no re-auth prompt; #btn-logout exists ONLY in the dashboard aside —
      unreachable from quiz/results.
  D4  innerHTML sinks render server/user data unescaped (esc helper: 0 matches): quiz stem +
      options (renderQ), history rows, pending + users lists, resource cards, toasts; inline
      onclick string handlers confirmed at 2147 (`approveUser('${u.email}')`) and 2232
      (`deleteUploadedPdf('${r.uploadId}')`) + toggleBlock/forceLogout siblings.
  D5  Cache — CORRECTED: CACHE_TTL IS honoured (fresh flag drives needsRefresh) and
      cacheClear() keys ARE correct. The real, still-present bug: the pre-auth prefetch
      writes cacheSet('mcqs', …) (line 1519) but the dashboard reads cacheGet('mcqs_v2')
      (line 1876) → the prefetched bank is dead weight; a first visit that lands on the
      dashboard pays a full getMCQs round-trip the prefetch already paid for.
  D6  Accessibility: viewport meta still has `maximum-scale=1, user-scalable=no` (blocks
      pinch-zoom, WCAG 1.4.4). Quiz options are <div class="option-card" onclick> — no
      keyboard path, no role/aria-checked/focus. 0 aria-live regions (verified: 0 matches).
  D7  Explanations exist ONLY on Final Touch (59/605 bundled rows have non-empty explanation;
      backend Explanation column content unverified) and are NEVER rendered anywhere.
      v1's "nearly every question" is wrong — scope W4 to what exists.
  D8  saveScore: backend takes {email, subject, college, score, total, percentage} with NO
      token check and returns success for ANY email (verified in Code.gs); frontend
      hardcodes college:'Web' and never sends the chosen Set.
  D9  No password reset anywhere ("Forgot" appears 0 times; backend has no reset endpoint).

════════════════════════════════════════════════════════════════════════
2. NON-NEGOTIABLE GUARDRAILS
════════════════════════════════════════════════════════════════════════
G1  DO NOT refactor for its own sake. No framework, no bundler, no module system, no new
    runtime dependency, no build-tool change. Keep it a single inlined static file.
G2  Preserve public behaviour: demo mode must stay instantly usable with zero network;
    the bundled NPC + STUDY_SETS pools must keep working pre-login; the cascading
    faculty→set setup and the 10/25/50/all selector (v3.24/v3.25) must keep working.
G3  Every data-consuming path must be defensive: never assume a field exists. A malformed
    row must be dropped silently, never rendered as an empty question.
G4  All user/server-supplied text goes through one escaping helper. No raw template
    interpolation of remote strings into innerHTML. No inline on* handlers built by
    string concatenation.
G5  Never log or transmit student PII (name, phone, email, college) to any third party.
    (ui-avatars.com for fallback avatars is the only current third-party call.)
G6  Accessibility is a release criterion: the quiz must be completable with keyboard only.
G7  No new remote origins. pdf.js vendor files stay local-first with the existing
    raw.githubusercontent fallback. ⚠ The repo-hosted `pdfs/` library was REMOVED at the
    owner's request (v3.23): the Study Materials panel now lists ONLY admin-uploaded PDFs
    (in-sheet, authenticated getPdfChunk, "#" cell protocol). Do not reference pdfs/*.pdf.
G8  Keep the file under 600 KB raw / 200 KB gzip (currently 419 KB / 132 KB). Report the
    delta for every change.
G9  Ship a CHANGELOG entry (SOP.md version table is the changelog) and bump the version for
    every block.
G10 If a requirement conflicts with the backend/schema you cannot change (e.g. no Id column
    in MCQs, Sheets USER_ENTERED coercion, restricted mail.google.com scope — oauthScopes
    must NEVER be declared in appsscript.json), STOP and report instead of guessing.
G11 (new) Apps Script storage rules: large payloads POST via URLSearchParams (api() already
    routes base64Data/pdfData to POST); sheet cell values ≤ 45k chars with "#" prefix for
    base64 chunks; booleans compared case-insensitively. Never re-add DriveApp or
    testDriveAccess.

════════════════════════════════════════════════════════════════════════
3. STYLE CONTRACT (match the existing code, do not reformat the file)
════════════════════════════════════════════════════════════════════════
- Keep existing idioms: const arrow functions, 3-space indent inside the main IIFE script,
  `$()` helper for getElementById, existing CSS variables (--accent, --fg-muted, --card-border),
  existing class vocabulary (btn, btn-primary, btn-secondary, input-field, option-card, toast).
- Minimal diffs. Comment why, not what, in the same voice as the existing comments.
- Do not rename existing functions/ids. Add alongside, then swap call sites.
- No TypeScript, no JSDoc sprawl, no prettier-wide reflow of untouched lines.
- After ANY index.html edit: run tools/inline-assets.py (and rebuild tailwind.css only when
  new utility classes are introduced; /tmp is volatile — reinstall tailwindcss@3.4.17).
- Verify with the established jsdom e2e harness (/tmp/nm, jsdom@24) — real Blob required,
  innerText is a no-op (assert via progress-bar style or page-scope eval), stub getContext,
  URL.createObjectURL, confirm, and polyfill Blob.prototype.arrayBuffer via FileReader.

════════════════════════════════════════════════════════════════════════
4. WORK BLOCK W0 — SAFETY NET (do this FIRST, before any behaviour change)
════════════════════════════════════════════════════════════════════════
Goal: prove we can verify changes before we make them.
⚠ v1 required Playwright locally — that is IMPOSSIBLE in this sandbox (egress is limited to
  github.com/npm/pypi; chromium downloads from a blocked CDN). Resolution:
  • LOCAL smoke = node + jsdom (the harness already used for every feature this week).
  • CI (GitHub Actions) MAY run Playwright — runners have full internet.
1. Add tools/smoke_test.node.js (jsdom): boots index.html with a mock apiProxy covering
   getMCQs/getFilters/getProfile/getHistory/saveScore, then:
   - asserts zero page errors on cold load,
   - clicks #btn-demo → #step-dashboard visible (zero network — true offline in jsdom),
   - runs a full default 10-question quiz answering option A each time, asserts the results
     card shows "10/10",
   - runs a second quiz with #filter-count=25 against a ≥25-question mock bank, asserts 25 served,
   - runs the cascade: #filter-level disabled → faculty chosen → filtered sets (v3.24 regression),
   - seeds localStorage with an invalid token and asserts the app lands on #step-auth with a
     "Session expired" toast (EXPECTED TO FAIL until W2 lands — mark xfail with a comment),
   - prints a PASS/FAIL summary, non-zero exit on failure.
2. package.json scripts: "check" (node tools/check_bundle.js), "smoke" (node tools/smoke_test.node.js),
   "validate" (python3 tools/validate_bank.py index.html). CI-only: "smoke:browser" (Playwright).
3. Add tools/check_bundle.js: parses index.html, fails if any inline <script> block has a syntax
   error, and fails if raw size > 600 KB or gzip > 200 KB.
4. Add tools/validate_bank.py: extracts NPC_MCQS + STUDY_SETS from the bundle and fails on
   P0 issues: blank stem, ≠4 non-empty options, non-ABCD key, option >1,500 chars.
5. Add .github/workflows/qa.yml: on [push, pull_request] → node validate + check + smoke;
   optional Playwright job (chromium) against the GitHub Pages URL, allowed to be a
   non-blocking report until W2 lands.
ACCEPTANCE W0: `npm run check && npm run validate && npm run smoke` green locally (jsdom);
CI green on a no-op PR; the xfail is clearly labelled.

════════════════════════════════════════════════════════════════════════
5. WORK BLOCK W1 — DATA: stop the bank teaching wrong answers  (BLOCKER)
════════════════════════════════════════════════════════════════════════
Targets: Code.gs (backend) + study-sets-data.js (bundled source). mcqs-npc-data.js audited clean.
1. Backend getMCQs: skip a row when q is blank, options are not exactly 4 non-empty strings,
   or answer ∉ {A,B,C,D} — filter in the loop, never ship dead payload.
2. Backend addMCQ: validate the same rules server-side and return field-level errors
   {success:false, message:'INVALID_ANSWER'|'BLANK_STEM'|'BAD_OPTIONS'|'DUPLICATE'|'NO_COLLEGE'}.
   ⚠ SCHEMA DECISION (G10 — flag, don't guess): there is no Id column in the MCQs sheet.
   Either (a) add Id (UUID) as col A with a one-time header migration in the same release,
   or (b) keep identity = subject|college|qnumber and use the composite key for reports.
   Pick ONE after operator sign-off; W4's reportQuestion depends on it.
3. One-shot maintenance function cleanupBank() in Code.gs (idempotent, dryRun flag):
   - move rows failing the rules into a "Quarantine" tab (never hard-delete),
   - de-duplicate identical subject|college|qnumber|stem60 rows (keep first, quarantine rest),
   - normalise answer keys: any non-ABCD key → Quarantine (NEVER leave an unscoreable key),
   - report counts; log to an "Ops" tab.
   Operator runs it: dry-run first, paste counts into the PR, then for real. (The agent
   cannot run Apps Script — G10 hand-off.)
4. Front end: hard filter in mergeMcqs AND in the startQuiz handler (defence in depth):
   `const isPlayable = q => q && String(q.q||'').trim() && q.options.filter(o => String(o||'').trim()).length === 4 && /^[ABCD]$/.test(q.answer)` — export on window for tests; apply BEFORE shuffle/slice so
   the 10/25/50/all selector still serves the requested count from playable rows only.
5. Bundle fixes (verified list): strip the pasted garbage from FHR Q37/69/74/89/95/97/98/155
   (option text ends at the first "Rationale:"/"Explanation of Other Options:" boundary —
   keep only the real option text; re-key Q37 to "Elimination half-life of the drug" per its
   own rationale ONLY if the operator confirms; otherwise quarantine via needsReview); fix
   "drugs drugs"; move any repaired-but-unverified row to `window.NEEDS_REVIEW` (never merged)
   instead of deleting history.
6. Provenance framing (v1 corrected): only Final Touch carries written explanations; NPC keys
   are explicit; Model Questions / Final Hour / UV keys are inferred. Add a `verified` flag to
   the set metadata and surface a small "answers inferred — verify before relying" note in the
   quiz header for unverified sets (do NOT switch to flashcard mode — scoring is a live
   expectation; flag instead).
ACCEPTANCE W1: `npm run validate` exits 0 with P0=0 on the bundle; after cleanupBank runs for
real, `?type=getMCQs` shows 0 rows failing the rules; a logged-in quiz can never contain a
blank/garbled question (asserted in W0 smoke + jsdom e2e); no playable row has a non-ABCD key.

════════════════════════════════════════════════════════════════════════
6. WORK BLOCK W2 — SESSION GUARD (fixes D3; ~40 lines, highest UX value — RUN FIRST)
════════════════════════════════════════════════════════════════════════
1. Add `const isAuthError = r => !r || r.success === false && /unauthori[sz]ed|user not found|invalid token|session/i.test(r.message || '')`.
2. Add hardResetSession(): clear mcq_token / mcq_email / mcq_role / mcq_profile / mcq_cache_*,
   reset `state`, showStep('step-auth'), toast("Session expired — please sign in again", 'error').
   In initDashboard: after the Promise.all, if getProfile is an auth error → hardResetSession().
3. Never leave #btn-start-quiz disabled without a visible explanation: add #dash-status
   (aria-live="polite") showing "Loading questions…", "No questions in this set", or the error.
4. Crash-proof the profile fallback: `(state.email || '').split('@')[0] || 'User'` in
   initDashboard; same guard in updateUI (`p.fullName || (p.email||'').split('@')[0] || 'User'`).
5. Make logout reachable from every step: header button on dashboard/quiz/results, reusing
   hardResetSession() so caches/roles cannot leak between accounts (current #btn-logout lives
   only in the dashboard aside).
6. If a session dies mid-quiz, route to the signed-out path rather than a dead board.
ACCEPTANCE W2: seeded invalid token → app lands on #step-auth with a visible "Session expired"
toast, zero TypeErrors; the W0 xfail flips to passing; #dash-status never sits on "Loading…"
indefinitely; quiz/results screens expose logout.

════════════════════════════════════════════════════════════════════════
7. WORK BLOCK W3 — ESCAPING + PREFETCH KEY (fixes D4, D5-corrected)
════════════════════════════════════════════════════════════════════════
Escaping:
1. Add `const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))`.
2. Apply at every sink: quiz stem + options (renderQ), history rows, pending list, users list,
   resource/upload cards, admin-pdf-list, toast messages.
3. Attribute-context safety: allow-list avatars with `safeAvatar(url)` — only https: or
   data:image/(png|jpeg|webp); otherwise fall back to the ui-avatars URL. Same for question
   image fields.
4. Replace inline string handlers (2147 approveUser, 2232 deleteUploadedPdf, toggleBlock,
   forceLogout) with event delegation: data-action="…" + data-email/id + one container listener.
Cache (v1 corrected — only these are real):
5. Fix the prefetch key: cacheSet('mcqs_v2', …) in the pre-auth prefetch (line 1519) so the
   dashboard's cacheGet('mcqs_v2') actually hits; keep CACHE_TTL/fresh logic as is.
6. Keep the CK key map refactor as optional polish; cacheClear() keys are already correct —
   add call sites: after admin add/delete MCQ, on role change, and inside hardResetSession()
   (logout currently uses nuclear localStorage.clear(), which is acceptable but replace with
   the targeted clear + reload to survive failures).
ACCEPTANCE W3: grep shows zero unescaped `${...}` of remote origin inside innerHTML template
strings; the jsdom XSS probe (question text `<img src=x onerror=…>`) creates no element;
second visit within CACHE_TTL starts the quiz from cache with no getMCQs call (mock counts calls).

════════════════════════════════════════════════════════════════════════
8. WORK BLOCK W4 — EXPLANATIONS + REVIEW SCREEN (fixes D7; the retention feature)
════════════════════════════════════════════════════════════════════════
⚠ Scope corrected: explanations exist only on Final Touch (59 rows) + backend Col K (unverified).
1. In renderQ, after the user answers, render a "Why?" panel below the options:
   - the question's `explanation` (escaped; empty → neutral "No explanation yet — report it"),
   - the correct option letter + full text,
   - `correctText`/`feedback[letter]` when present (backend carries these columns),
   keep existing correct/wrong colour states; scoring untouched.
2. Add a "Review" section on #step-results: stem, your answer, correct answer, explanation —
   works when finished early (only answered questions listed).
   ⚠ v1's "link that opens the source PDF if sourceRef exists" is DROPPED: the repo PDF
   library was removed (v3.23); there is no sourceRef concept. (If the set matches an
   admin-uploaded PDF later, this can be reintroduced via the pdfLib entry.)
3. "Report this question" → api({type:'reportQuestion', key, reason}) with a 1-tap reason
   picker (wrong key / garbled text / duplicate / other). Backend appends to a "Reports" tab
   (key = the composite identity or the new Id column per the W1 decision, email, reason, ts).
   Do not block the UI on the response. Throttle client-side (1 per question per attempt).
ACCEPTANCE W4: answering reveals the explanation in-view; results lists answered questions
with both answers; a report appends a Reports-tab row; scoring byte-identical (regression test).

════════════════════════════════════════════════════════════════════════
9. WORK BLOCK W5 — ACCESSIBILITY (fixes D6)
════════════════════════════════════════════════════════════════════════
1. Options become real controls: `<button type="button" role="radio" aria-checked>`
   inside `role="radiogroup"`, `aria-labelledby` → the stem heading. Keyboard: 1–4 and A–D
   select, arrows move, Enter confirms; focus ring matches --accent.
2. Announce answer feedback in an aria-live="polite" region; progress + counter get
   role="status".
3. Remove `maximum-scale=1, user-scalable=no` from the viewport meta (keep initial-scale=1).
4. Label the unlabelled inputs (settings-name/phone/email/college, mcq-* admin fields,
   pdf-upload-title/desc) with <label for> or aria-label; alt text on both avatar imgs;
   skip-to-content link; toast container aria-live="polite" aria-atomic="false".
5. The disabled #filter-level needs aria-disabled + a visible reason ("Select faculty first").
ACCEPTANCE W5: keyboard-only quiz completion (jsdom key-event run answers all 10); manual
axe-core scan (CI) of auth/dashboard/quiz/results shows 0 critical/serious; no zoom-blocking meta.

════════════════════════════════════════════════════════════════════════
10. WORK BLOCK W6 — ACCOUNT RECOVERY (fixes D9)
════════════════════════════════════════════════════════════════════════
1. "Forgot password?" on the password path → 6-digit code (reuse sendCode with intent:'reset')
   → set-new-password step. Server: requestPasswordReset / resetPassword with 10-minute
   single-use code, hashed storage, generic response copy (anti-enumeration).
2. Password strength rule (min 8, not the email local part), confirm field, current-password
   check on change — enforced server-side too.
3. Throttle sendCode / verifyCode / requestPasswordReset per email+IP via CacheService
   (60 s cooldown, 5/hour) → friendly "try again in Ns".
⚠ Gmail is already granted (auto-detected scope); no manifest changes (G10: mail.google.com
  restricted — never declare oauthScopes).
ACCEPTANCE W6: reset flow works end-to-end on a test account; unknown vs known email produce
identical copy; 6 rapid requests throttled.

════════════════════════════════════════════════════════════════════════
11. WORK BLOCK W7 — API TRUTHFULNESS + POLLISH
════════════════════════════════════════════════════════════════════════
1. saveScore must require a valid token, fail for unknown users, and receive the REAL
   subject + college (currently college:'Web' hardcoded at ~2422; send the active Set too).
   ⚠ History rows written by past releases keep 'Web' — filter them in getHistory rendering.
2. addAdminUser: validate email before .split(); never return a stack trace.
3. Response envelope {ok, data?, error?:{code,message,field?}} alongside legacy
   success/message for one release (dual-write, then remove).
4. Error beacon: window.onerror + unhandledrejection → api({type:'logError'}) with
   message/stack/build/route only (no PII), rate-limited to 5/min; backend logs to "Errors" tab.
5. Visible build id + bank revision in the footer, e.g. "v2026.12.01 · bank r<rev>".
ACCEPTANCE W7: anonymous saveScore → ok:false; a forced JS error lands in the Errors tab;
footer shows the build id matching the release.

════════════════════════════════════════════════════════════════════════
12. RECOMMENDED EXECUTION ORDER (updated after re-audit)
════════════════════════════════════════════════════════════════════════
W2 (40 lines, kills D3) → W0 (safety net, flips the xfail) → W1 front half (isPlayable +
bundle fixes; bank stops teaching garbage) → W3 (escaping) → W4 front half (explanations,
review screen) → W5 (a11y) → W7.1 (saveScore truthfulness) → W1 backend + W4.3 + W6 with the
operator (Apps Script runs + schema decision) → W7 remainder.
RUN ONE BLOCK NOW: replace W__ below with the block number.

Execute work block: W__
