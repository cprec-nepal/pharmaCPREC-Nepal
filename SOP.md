# Standard Operating Procedure (SOP)
## Aushadhi License Hub — CPREC Nepal
### User Workflow: Authentication → Dashboard → Quiz → Results

| Field | Detail |
|---|---|
| **System** | Aushadhi License Hub \| CPREC Nepal — hosted at `aushadhi.cprecnepal.org.np` (`index.html` + `Code.gs`) |
| **Document Title** | SOP for End-User Workflow |
| **Version** | 3.0 |
| **Effective Date** | 27 November 2026 |
| **Owner** | CPREC Nepal |
| **Applies To** | Students, Faculty, and Administrators using the Aushadhi License Hub web application |
| **Backend** | Google Apps Script Web App — `Code.gs` (`doGet`/`doPost` → `handleRequest`) |
| **Frontend** | Single-page application — `index.html` (HTML + Tailwind CSS + Vanilla JS) — includes Admin UI (SOP-14–16) |
| **Data Store** | Google Sheets (9 sheets) + Google Drive (avatar folder) + GmailApp (OTP/approval emails) |

---

## 1. Purpose

This SOP defines the standard, step-by-step procedure for completing the core workflow in Aushadhi License Hub:

> **Authenticate → Configure Quiz → Attempt Quiz → View Results → Manage Profile**

It ensures consistent, error-free use by students and support staff, and provides a single reference for training, onboarding, and troubleshooting.

## 2. Scope

**In scope:**
- User registration (request → admin approval → credentials email), login (OTP & password), and demo access
- Dashboard navigation (Overview / Settings / History)
- Quiz setup with Faculty and Set filters
- Quiz attempt, navigation, scoring, and result submission
- Profile update, avatar upload (Google Drive), password change, and referral sharing
- Admin workflow: pending approvals, user management, MCQ management, blocking / force-logout
- Backend deployment and sheet maintenance (`Code.gs`)

**Out of scope:**
- Google account / Workspace administration
- Server hosting beyond Google Apps Script

## 3. Roles & Responsibilities

| Role | Responsibilities |
|---|---|
| **Student / User** | Register (request access), login, attempt quizzes, maintain own profile, share referral code |
| **Faculty / Trainer** | Guide students through SOP; verify quiz results in History |
| **Administrator** | Approve/reject pending users, manage users (block / force-logout), add/delete MCQs, resolve access issues |
| **Super Admin** | Create other admins (`addAdminUser`); hardcoded in `isSuperAdmin()` in `Code.gs` — only these emails can add admins |

## 4. System Overview

```
┌──────────────┐    HTTPS GET (query params)    ┌─────────────────────────┐
│  index.html  │ ─────────────────────────────▶ │ Google Apps Script API  │
│  (Frontend)  │ ◀───────────────────────────── │ Code.gs: doGet/doPost   │
└──────┬───────┘                                │ → handleRequest()       │
       │ localStorage: mcq_token, mcq_email     └───────────┬─────────────┘
       ▼                                                    │
┌──────────────┐                              ┌─────────────┼─────────────┐
│  Browser     │                              ▼             ▼             ▼
└──────────────┘                        Google Sheets   Google Drive   GmailApp
  Demo fallback: bundled DEMO data      (9 sheets)      (avatars)      (OTP / approval)
  (12 sample MCQs)                      SS_ID in Code.gs
```

**Key facts:**
- No build step. Open `index.html` in any modern browser.
- Session persists via `localStorage` (`mcq_token`, `mcq_email`) until Logout.
- If the backend is unreachable, the app falls back to bundled demo questions and notifies the user via toast.
- All API calls are `GET` requests with query parameters (`type=...`).

### 4.1 API Reference (Backend Contract)

| `type` Parameter | Purpose | Key Parameters | Auth |
|---|---|---|---|
| `registerUser` | **Request** account (→ PendingRequests, admin approval required) | `email`, `referralCode`, `ip` | No |
| `sendCode` | Send OTP to email (60s throttle) | `email`, `ip` | No |
| `verifyCode` | Verify OTP **or** password login → returns `token`, `role` | `email`, `code`, `method=password` (optional) | No |
| `getProfile` | Fetch user profile | `email`, `token` | Token |
| `getMCQs` | Fetch question bank | — | No |
| `getFilters` | Fetch Faculty (`subjects`) / Set (`colleges`) lists | — | No |
| `uploadAvatar` | Upload photo to Drive, returns URL | `email`, `token`, `base64Data`, `mimeType` | Token |
| `updateProfile` | Save profile / password | `email`, `token`, `fullName`, `phone`, `college`, `newPassword` | Token |
| `applyReferral` | Credit referrer (wired in Settings → Apply Referral) | `email`, `token`, `code` | Token |
| `getHistory` | Fetch own quiz history (newest first) | `email`, `token` | Token |
| `saveScore` | Persist quiz result → QuizHistory | `email`, `subject`, `college`, `score`, `total`, `percentage` | No |
| `getPendingUsers` | List Pending requests | `email`, `token` | **Admin** |
| `approveUser` | Approve user, generate password+code, email credentials | `email`, `token`, `targetEmail` | **Admin** |
| `getUsers` | List all users (status, online, role, avatar) | `email`, `token` | **Admin** |
| `toggleBlock` | Block / unblock user | `email`, `token`, `targetEmail` | **Admin** |
| `forceLogout` | Clear user's token (kick session) | `email`, `token`, `targetEmail` | **Admin** |
| `addMCQ` | Add question to MCQs sheet | `email`, `token`, `subject`, `college`, `qnumber`, `question`, `optionA-D`, `answer`, … | **Admin** |
| `deleteMCQ` | Delete question by `qnumber` | `email`, `token`, `qnumber` | **Admin** |
| `addAdminUser` | Create new admin (both sheets) | `email`, `token`, `newEmail`, `fullName`, `role`, `password` | **Super Admin only** |
| `uploadPdfChunk` | Store one base64 part of an admin-uploaded PDF (PdfChunks sheet) | `email`, `token`, `id`, `part`, `pdfData` (≤500,000 chars) | **Admin** |
| `uploadPdfFinalize` | Verify all parts arrived, register in PdfLibrary (publish) | `email`, `token`, `id`, `name`, `category`, `desc`, `sizeBytes`, `parts`, `partChars` | **Admin** |
| `getPdfLibrary` | List active admin-uploaded PDFs | `email`, `token` | Token |
| `getPdfChunk` | Fetch one base64 part of an uploaded PDF | `email`, `token`, `id`, `part` | Token |
| `deletePdf` | Deactivate an uploaded PDF + purge its chunk rows | `email`, `token`, `id` | **Admin** |

---

## 5. Prerequisites

1. Modern browser (Chrome / Edge / Firefox / Safari) with JavaScript enabled.
2. Internet connection (required for live login and question loading; demo mode works offline after page load).
3. Valid email address for registration / OTP login.
4. (Optional) Referral code from an existing user for registration credit.

---

## 6. Workflow Overview

```mermaid
flowchart TD
    A[Open index.html] --> B{Session exists?<br/>localStorage token}
    B -- Yes --> C[initDashboard]
    B -- No --> D[STEP 1: Auth Screen]
    D --> D1{Choose path}
    D1 -- Register --> D2[Enter email + referral → registerUser]
    D1 -- OTP Login --> D3[Enter email → sendCode → Enter OTP → verifyCode]
    D1 -- Password Login --> D4[Enter email + password → verifyCode method=password]
    D1 -- Demo --> D5[Demo Mode - bundled data]
    C & D2 & D3 & D4 & D5 --> E[STEP 2: Dashboard]
    E --> E1[Select Faculty / Set filters]
    E1 --> F[Click Start Quiz]
    F --> G[STEP 3: Quiz - 10 shuffled questions]
    G --> H{Answer each question}
    H --> I[Prev / Next navigation]
    I --> J[Finish → confirm if unanswered]
    J --> K[saveScore - if not demo]
    K --> L[STEP 4: Results - Score / Total / %]
    L --> E
    E --> M[Settings / History / Logout]
```

**Screen / Step Map (in code):**

| Step ID | Section ID | Description |
|---|---|---|
| Step 1 | `step-auth` | Login / Register / Demo |
| Step 2 | `step-dashboard` | Overview, Settings, History panels |
| Step 3 | `step-quiz` | Question-by-question attempt |
| Step 4 | `step-results` | Final score display |

---

## 7. Detailed Procedures

### SOP-01 — User Registration (Request → Admin Approval)

**When:** A new user needs an account. **Registration does NOT create an account instantly** — it creates a *pending request* that an Admin must approve (SOP-14).

1. On the Auth screen, click **“New user? Register”** (`btn-toggle-mode`).
   - Referral field appears; mode switches to `register`; method resets to OTP.
2. Enter a valid **email** in `auth-email` (must match `^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.(com|org|edu|net|gov|np|org\.np)$`).
3. (Optional) Enter **Referral Code** in `auth-referral` — stored in PendingRequests Col F for later credit.
4. Click **“Request Access”** (`btn-auth-action`).
5. Backend `registerUser` checks:
   - Email not already in `EmailVerifications` → else “Email already registered.”
   - No existing non-approved pending row → else “Request already pending approval.”
   - Appends row to `PendingRequests`: `[Date, Email, IP, Location, "Pending", ReferralCode]`.
6. Observe toast: “Request sent to Admin. Please wait for approval email.”
7. **Wait for approval email** from `no-reply@mcqs.cprecnepal.org.np` containing generated password + temporary code (sent by Admin via SOP-14).
8. After approval, log in using SOP-02 (OTP) or SOP-03 (password from approval email).

> **Note:** Registration does not auto-login. Always complete a login step after registering.

---

### SOP-02 — Login via OTP (Email Code)

**When:** Default login method. No password required.

1. Ensure mode is **Login** and method is **OTP** (button reads “Continue with Email”).
   - If not, click **“Login with Password”** toggle to switch back to OTP.
2. Enter **email** → click **“Continue with Email”**.
3. System calls `sendCode`. On success:
   - OTP modal (`modal-back`) opens.
   - Toast: “Code sent to your email”.
4. Enter the **6-digit code** in `input-otp` → click **Verify** (`btn-verify-otp`).
5. System calls `verifyCode` with `email` + `code`.
6. On success:
   - Token saved to `localStorage` (`mcq_token`, `mcq_email`).
   - `initDashboard()` loads profile + questions.
   - Toast: “Welcome back!”
7. On failure: toast shows backend message (e.g., expired/invalid code). Re-request a new code from Step 2.

---

### SOP-03 — Login via Password

**When:** User has an existing password set via Profile Settings.

1. On Auth screen, click **“Login with Password”** (`btn-toggle-method`).
   - Password field (`auth-password-group`) appears; button text changes to “Login”.
2. Enter **email** and **password**.
3. Click **Login**.
4. System calls `verifyCode` with `method=password`.
5. On success: token stored, dashboard loads (same as SOP-02, Step 6).
6. On failure: toast shows error. Verify password or switch to OTP login.

---

### SOP-04 — Demo Mode (No Account Required)

**When:** Training, evaluation, or backend is unavailable.

1. On Auth screen, click **“Try Demo Mode”** (`btn-demo`).
2. System sets `state.demo = true`, loads bundled `DEMO` profile and 12 sample MCQs (Pharmacy / Nursing / Public Health / Biology).
3. Dashboard loads immediately; toast: “Demo mode — sample questions loaded”.
4. **Important:** In demo mode:
   - No backend calls are made for profile/questions.
   - Scores are **not** saved (`saveScore` is skipped).
   - Use only for practice and demonstration.

---

### SOP-05 — Dashboard Navigation

After successful login, the Dashboard (`step-dashboard`) is displayed.

1. **Sidebar panels** (click to switch):
   - **Dashboard / Overview** (`panel-overview`) — Stats: Quizzes taken, Average Score, Referrals.
   - **Settings** (`panel-settings`) — Profile & referral management (SOP-09, SOP-10).
   - **History** (`panel-history`) — Past attempts (SOP-11).
2. **Header:** User badge (avatar + name) — click to jump to Settings. App is light-mode only (no theme toggle).
3. **Quiz Setup** section is always visible in the sidebar (SOP-06).

---

### SOP-06 — Quiz Setup & Filtering

**When:** Preparing to start a quiz.

1. In the sidebar **Quiz Setup** section:
   - **Faculty** (`filter-faculty`) — Select a subject (e.g., Pharmacy, Nursing) or leave "All Faculties".
   - **Set** (`filter-level`) — **Disabled until a Faculty is selected**; once a Faculty is chosen it lists **only the sets available for that faculty** (e.g., Pharmacy → NPC, Model Questions, Final Hour Revision…), or leave "All Sets" to mix them.
2. Filters are populated from:
   - Live backend via `getFilters` (faculty list), **or**
   - Derived locally from loaded questions (`populateFilters()` / `updateSetOptions()`) if backend is unavailable.
3. Changing the Faculty clears the Set choice and repopulates the Set list; if a filter is active, **Reset** appears — click to clear both (Set returns to the disabled "Select faculty first" state).
4. **Questions** (`filter-count`) — choose the attempt length: **10** (default) / **25** / **50** / **All available**. If the filtered bank has fewer questions than requested, all available are served.
5. Click **Start Quiz** (`btn-start-quiz`).
   - System filters questions, applies **Fisher-Yates shuffle**, and serves the selected count (progress bar, counter, and scoring all follow the actual attempt length).
   - If no questions match: toast "No questions found" — change filters and retry.

> **Rule:** The Set filter is applied when questions carry a `level` field (demo data) **or** a `college` field (live backend, e.g. NPC), so both demo and live sets filter correctly. The Set list is always derived from the loaded question bank per faculty (v3.24 cascade).

---

### SOP-07 — Taking a Quiz

**Screen:** `step-quiz`

1. **Question display:** Counter (“Question X of Y”), progress bar, and “X/Y answered” indicator.
2. **Answering:**
   - Click an option card (A / B / C / D).
   - Correct answer turns **green**; wrong selection turns **red** with correct answer highlighted.
   - Answer is locked for that question (cannot change after selection).
   - Score increments immediately if correct.
3. **Navigation:**
   - **Prev** — Go to previous question (disabled on Question 1).
   - **Next** — Go to next question. Enabled only after answering current question; disabled on last question.
   - **Finish** — End quiz at any time (see SOP-08).
4. Repeat until all questions are answered or you choose to finish early.

---

### SOP-08 — Finishing & Viewing Results

1. Click **Finish** (`btn-q-finish`).
2. If not all questions answered:
   - Confirmation dialog: “You've answered X of Y questions. Finish anyway?”
   - Click **OK** to submit, **Cancel** to continue.
3. **Submitting state:** the results screen appears immediately with a spinner ("Submitting your results…") while the score is saved via `saveScore`; Finish is disabled to prevent double submits. The score card replaces the spinner when saving completes (a failure toast shows if the connection drops — the score is still displayed locally).
4. System calculates: `Score`, `Total`, `Percentage = (Score/Total) × 100`.
5. If **not** in demo mode: `saveScore` runs during the submitting state (step 3); demo mode skips straight to the score card.
6. **Results screen** (`step-results`) displays: `Score/Total (Percentage%)`.
7. Click **“Back to Dashboard”** to return to Overview and start another quiz.

---

### SOP-09 — Profile & Settings Update

**Screen:** `panel-settings`

1. Click **Settings** in sidebar (or user badge in header).
2. **Avatar:**
   - Click camera icon → select image file (`avatar-upload`).
   - File is read as Base64 and sent via `uploadAvatar`.
   - On success: avatar updates in header and settings; toast “Photo updated!”.
3. **Edit fields:**
   - Full Name (`settings-name`)
   - Phone (`settings-phone`, e.g., +977...)
   - College/Organization (`settings-college`)
   - Email (`settings-email`) — **read-only**, cannot be changed here.
4. **Password (optional):** Enter new password in `pass-new` to set/change it.
5. Click **Save Changes** (`btn-save-profile`).
   - System calls `updateProfile`.
   - On success: UI refreshes, password field clears, toast “Profile saved!”.
   - On failure: toast shows error; correct and retry.

---

### SOP-10 — Referral Code Sharing

1. In Settings, scroll to **Referral Section**.
2. Your code is shown in `referral-code-display`.
3. Click **Copy** icon (`copyReferral()`) — code copied to clipboard; toast “Code copied!”.
4. Share the code with friends. When they register with your code (SOP-01), you earn referral credit (tracked in Overview → Referrals).

---

### SOP-11 — History Review

1. Click **History** in sidebar.
2. Panel (`panel-history`) lists past quiz attempts (loaded from backend profile/history data).
3. If empty: “No history found.”
4. Use History to review performance before attempting new quizzes.

---

### SOP-12 — Logout & Session Management

1. Click **Logout** — sidebar (`btn-logout`) **or the header icon (`btn-logout-top`), which is available on every step (dashboard/quiz/results)**.
2. Both exits go through `hardResetSession()`: `mcq_token` / `mcq_email` / `mcq_role` / `mcq_profile` and the question/filter caches are removed, `state` is reset (role, admin flag, profile, bank, quiz, pdfLib), and the app returns to the Auth screen — caches/roles can never leak between accounts. The sidebar exit additionally reloads for a pristine boot.
3. **Expired/invalid session (v3.26):** if `getProfile` or `saveScore` returns an auth error (`isAuthError` — message matches unauthorized / user not found / invalid token / session; plain network failures do NOT match), `hardResetSession()` runs automatically: the user lands on Auth with a "Session expired — please sign in again" toast, including mid-quiz (Finish routes to sign-out instead of a dead results board). No more silent dashboards stuck as "User".
4. **Auto-login:** On page load, if `mcq_token` + `mcq_email` exist in `localStorage`, the app skips Auth and goes directly to Dashboard (`initDashboard()`); a dead token is now caught by step 3 within one round-trip.
5. **`#dash-status` (aria-live="polite"):** shows "Loading questions…", "No questions available — check your connection", or "No questions in this set — change filters" — Start Quiz is never disabled/quiet without a visible explanation.

> **Security note:** Always logout on shared/public computers. Tokens are stored in browser local storage — do not share devices without logging out.

---

### SOP-13 — Theme (Light Only)

- The app is **light mode only**. The dark/light toggle has been removed.
- `<body class="light-mode">` is hardcoded in `index.html`; no user action can switch themes.
- To re-enable dark mode in future, restore the `theme-toggle` button + JS handler (see git history).

---

## 7A. Backend & Admin Procedures (Code.gs)

> Admin UI is built into `index.html` (sidebar → **Admin**, visible only when `role === 'Admin'`).
> All admin calls require a valid Admin `token` (checked by `isAdmin()` against `AdminSettings` + `EmailVerifications`).
> Role is returned by `verifyCode`, stored in `localStorage` (`mcq_role`), and restored on auto-login.

### SOP-14 — Admin: Review & Approve Pending Users

**When:** New registration requests arrive in `PendingRequests`.

1. Call `getPendingUsers` with Admin `email` + `token`.
   - Returns all rows where Status = `Pending` (`date`, `email`, `ip`, `location`).
2. Verify the request (email domain, IP/location if needed). Reject by leaving Status as-is or manually editing the sheet.
3. To approve, call `approveUser` with `email`, `token`, `targetEmail`.
   - Backend verifies a `Pending` row exists and user does not already exist in `EmailVerifications`.
   - Generates: 6-digit `code`, 8-char `password` (`generatePassword()`), referral code (`generateReferralCode()`).
   - Appends user to `EmailVerifications` (20-col standard row, Role=`User`, Status=`Pending`).
   - Sets Pending row Status → `Approved`.
   - Emails credentials via `GmailApp.sendEmail` from `no-reply@mcqs.cprecnepal.org.np` (subject: “Account Approved - CPREC Nepal”).
4. User receives password + temporary code and logs in via SOP-02 / SOP-03.
5. On success toast: “User approved and credentials sent.”

### SOP-15 — Admin: User Management

| Action | Endpoint | Effect |
|---|---|---|
| List users | `getUsers` | Returns email, status, blocked flag, login count, Online/Offline, activity, role, avatar |
| Block / Unblock | `toggleBlock` | Toggles `EmailVerifications` Col G between `Blocked` and empty. Blocked users cannot `sendCode` or `verifyCode`. |
| Force logout | `forceLogout` | Clears Token (Col E) and sets Online=`No`. User must re-login. |
| Create admin | `addAdminUser` | **Super Admin only** (`isSuperAdmin()`). Appends to both `AdminSettings` and `EmailVerifications`. |

**Procedure:** Authenticate as Admin → call endpoint with `email`, `token`, `targetEmail` → verify toast / sheet change.

### SOP-16 — Admin: MCQ Management

1. **Add:** Call `addMCQ` with Admin credentials + `subject`, `college` (= Set), `qnumber`, `question`, `optionA–D`, `answer` (A/B/C/D), optional `image`, `explanation`, `correctText`, `fbA–D`.
   - Appends 16-col row to `MCQs` sheet.
2. **Delete:** Call `deleteMCQ` with `qnumber`.
   - Deletes first matching row in `MCQs`.
3. Verify via `getMCQs` / `getFilters` that the question and its Faculty/Set appear.

> **Sheet mapping (MCQs):** Col A=Subject/Faculty, B=College/Set, C=QNumber/ID, D=Question, E–H=Options A–D, I=Answer, J=Image, K=Explanation, L=CorrectText, M–P=Feedback A–D.
> Frontend “Set” filter maps to `college` (Col B) in live mode; demo data uses `level`.

### SOP-16A — Hosting: ONE Apps Script deployment = whole app (recommended)

**Unified setup (preferred):** a single Apps Script project contains BOTH files —
1. `Code.gs` (repo version — its `doGet` serves the JSON API when `?type=…` is present, and the app page itself otherwise) and
2. an HTML file named **`index`** (paste the repo `index.html`).

Deploy it once (*Execute as: Me*, *Who has access: Anyone*). That `/exec` URL **is the complete app**:
- opening it shows the app,
- the app's API calls go through `google.script.run → apiProxy()` — **no URL configuration at all**, so creating new deployments or new URLs can never break it again,
- `?type=getFilters` / `?type=diagnose` still work for the isolation tests (SOP-17).

**Static hosting (alternative):** upload the full repo set (index.html + data .js + vendor/ + pdfs/ + tailwind.css + logo.png); the app then calls the backend via `const API` (keep it pointed at the backend deployment — currently the `AKfycbyE4k4Q…` URL).

**Update checklist (either mode):** paste new `Code.gs` + new `index.html` → Save → run once for permissions → *Manage deployments → Edit → New version → Deploy*.

### SOP-16B — Legacy: Static vs Google Apps Script HtmlService (file-by-file)

**`index.html` is fully self-contained** (Tailwind, logo data-URI, NPC + study-set bundles, and the resources registry are INLINED — see `tools/inline-assets.py`). This is required because **Google Apps Script HtmlService serves only the single HTML file** — external `.js`/`.css`/`.pdf` files referenced by the page will not load there, which silently empties the quiz bank ("No questions found").

- **Apps Script hosting:** paste `index.html` as an HTML file in the project and serve via `HtmlService.createHtmlOutputFromFile('index').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)` — nothing else to upload. PDFs and the PDF.js engine load from the GitHub repo over CORS (`raw.githubusercontent.com`), so the secure viewer works here too.
- **Static hosting (GitHub Pages / any web server):** upload `index.html` + `logo.png` + `tailwind.css` + `vendor/` + `pdfs/` + the three data `.js` files; the local copies are tried first and GitHub is the fallback.
- **After editing data/CSS files:** run `python3 tools/inline-assets.py` to refresh the inline blocks in `index.html`, then redeploy/re-upload. The quiz MCQ cache key was bumped to `mcqs_v2` when the bundles moved inline, so old caches cannot hide the new sets.

### SOP-17 — Backend Deployment (Google Apps Script)

1. Open the Apps Script project linked to the spreadsheet (`SS_ID` in `Code.gs`).
2. Replace `Code.gs` content with the repo version (`Code.gs` in this repository). ⚠️ Do **not** redeploy an older copy — it silently loses `getHistory`, referral auto-credit, and pending-aware `sendCode`.
3. **Deploy → Manage deployments → Edit → New version** (do NOT create a new deployment if you want to keep the same `/exec` URL used in `index.html` → `const API`).
4. Set: *Execute as: Me*, *Who has access: Anyone*.
5. Authorize scopes on first run (Sheets, Drive, Gmail).
6. Test: open `…/exec?type=getFilters` in browser → expect `{"success":true,"subjects":[…],"colleges":[…]}`. Also test `…/exec?type=getMCQs` → expect the question list.
7. Update `const API` in `index.html` only if the deployment URL changes.

**App not loading after deployment — checklist (in order of likelihood):**

| # | Cause | Symptom | Fix |
|---|---|---|---|
| 1 | Created a **new deployment** (new URL) | Every request fails; toasts "Network Error" / "Couldn't load questions" | Use *Manage deployments → Edit → New version* to keep the URL, **or** update `const API` in `index.html` to the new `/exec` URL |
| 2 | *Who has access* ≠ **Anyone** | Browser test URL shows a Google sign-in page, not JSON | Redeploy with *Who has access: Anyone* |
| 3 | *Execute as* ≠ **Me** | Visitors asked to authorize / get error page | Redeploy with *Execute as: Me* |
| 4 | New code **not published as a new version** | `/exec` still serves old code | *Manage deployments → Edit → Version: New version → Deploy* |
| 5 | Not **re-authorized** after pasting new code | Error page at `/exec` | Run any function in the editor once → complete *Review permissions* |
| 6 | Spreadsheet **missing sheets** (`MCQs`, `EmailVerifications`, `CodeBackups`, `UserActivity`) | Every request returns `{success:false, error: TypeError…}` | Use repo `Code.gs` — it auto-creates all 9 sheets with headers |
| 7 | `MCQs` sheet **empty** | No live questions (bundled NPC set still works after merge of the instant-load PR) | Load the bank: SOP-23 (paste `mcqs-npc.csv` into the MCQs sheet) |
| 8 | Frontend copy is **outdated** | No NPC bundle / old API URL / old cache behavior | Serve the latest `index.html` **and** `mcqs-npc-data.js` from the repo root together |
| 9 | Gmail alias not configured | `sendCode` returns "Email failed to send." | Configure `no-reply@mcqs.cprecnepal.org.np` as a *Send mail as* alias on the deploying Google account, or change the sender in `Code.gs` |
| **Drive permission missing** (`DriveApp.getFolderById` denied / अनुमति error on avatar upload) | Apps Script never granted the Drive OAuth scope | Copy repo `appsscript.json` into the project (Project Settings → Show manifest), then in the editor **run any function once** → *Review permissions* → Allow (grant Drive) → **Deploy → Edit → New version → Deploy**. `uploadAvatar` now returns this exact instruction in its error message. |

**60-second isolation test:** open `…/exec?type=getFilters` in a browser.
- **JSON appears** → backend is fine; the problem is the frontend (`const API` URL mismatch, outdated `index.html`, or the app hosted without `mcqs-npc-data.js`).
- **Sign-in page / error page /Apps Script error** → backend deployment settings (rows 2–5) or spreadsheet (row 6).

**Sheet-structure check (v3.51: admin session required for the full report — anonymous calls return only `version`):** open `…/exec?type=diagnose&email=<admin>&token=<token>` (token = `mcq_token` in the browser's local storage after an admin sign-in) → returns the spreadsheet name plus every sheet's row count and headers (`{"success":true,"spreadsheet":"…","sheets":{"MCQs":{"rows":101,…}, …}}`). Use it to confirm:
- the script is opening the **right spreadsheet** (`spreadsheet` name matches yours),
- which sheets exist and whether they contain **data rows** (`rows` > 1),
- headers are in the **expected order** (e.g. `MCQs` = Subject, College, QNumber, Question, … — matches Appendix B).

If `diagnose` shows `rows: 0` on a sheet you expected to be filled (e.g. `MCQs` after pasting the NPC CSV), the paste went into the wrong spreadsheet or was never saved — re-do it on the spreadsheet named in the `diagnose` response.

### SOP-18 — Avatar Upload (Sheet data URI — no Drive required)

> **Design change (v3.16):** avatars are stored **inside the `EmailVerifications` sheet itself** (Col P) as `data:image/jpeg;base64,…` — **no DriveApp and no Drive OAuth scope needed**. This removes the recurring "Drive permission missing" authorization problem entirely, and avatars are only served to authenticated profile fetches (more private than shared Drive files). The `drive` scope was removed from `appsscript.json` accordingly.
>
> **Manifest note (v3.17):** `appsscript.json` intentionally contains **no `oauthScopes` key** — Google **auto-detects** scopes from the code (Sheets + GmailApp; no Drive). Do **not** add `oauthScopes` manually: `https://mail.google.com` is on Google's restricted list and is **rejected** when declared in a manifest (`Invalid "oauthScopes" value`), and pinning other scopes can silently block newly needed ones. If the manifest ever causes validation errors, delete `appsscript.json` from the project (⋮ menu next to the file) — auto-detection takes over.

1. User selects an image in Settings (SOP-09) → frontend validates type (JPG/PNG/WebP), **center-crops to 256×256, compresses to JPEG ~85% (≈15 KB → ~20 KB base64)** via canvas, and sends it via `uploadAvatar` (POST form data on static hosting; `google.script.run → apiProxy` on Apps Script hosting — no size limits).
2. Backend validates the payload (≤45,000 chars), stores the data URI in Col P (Index 15), and returns it.
3. Frontend updates the header + settings avatars and the profile cache instantly; `getProfile` serves it on future logins. The 256px source keeps each cell well under the 50,000-character sheet limit.

> Legacy note: earlier versions stored Drive links (`…/thumbnail?id=…` or the deprecated `uc?export=view`) — existing rows keep working, new uploads use data URIs.


### SOP-19 — Referral Credit

1. Referral code is auto-generated per user (`NAME + 4-digit`, e.g., `MANI1234`) and stored in `EmailVerifications` Col S.
2. Registration stores the used code in `PendingRequests` Col F.
3. **Auto-credit on approval:** `approveUser` reads the referral code from the pending row and credits the referrer (logs to `Referrals`, increments Col T).
4. **Manual apply:** Logged-in users can enter a code in Settings → *Apply a Referral Code* → `applyReferral` validates, logs, increments, rejects self-referral.
5. Frontend copy/share flow is SOP-10; Overview → Referrals shows live `referralsCount` from `getProfile`.

### SOP-20 — Security & Locking Rules

- Every request runs under `LockService.getScriptLock().tryLock(10000)` — concurrent writes are serialized; do not remove.
- Token validation: `getProfile` / `updateProfile` / `uploadAvatar` compare sheet Token (Col E) to supplied `token`.
- Blocked accounts (`Blocked` in Col G) are rejected at `sendCode` and `verifyCode`.
- OTP throttle: `sendCode` enforces 60-second gap using last-sent Date (Col D).
- Passwords are stored in plain text in Sheets (Col O / AdminSettings Col F) — **restrict spreadsheet sharing to Admins only**; never share the sheet publicly.
- `isSuperAdmin()` is hardcoded — to add a Super Admin, edit `Code.gs` and redeploy (SOP-17).


### SOP-21 — Admin UI Walkthrough (Frontend)

**When:** Logged in as Admin (`role === 'Admin'`).

1. Sidebar shows **Admin** button with pending-count badge. Click to open `panel-admin`.
2. **Pending Approvals:** list from `getPendingUsers`. Click **Approve** per user → confirm → `approveUser` → credentials emailed. List refreshes automatically.
3. **Users:** list from `getUsers` (avatar, role, online status, logins). Per user:
   - **Block / Unblock** → `toggleBlock`
   - **Force Logout** → `forceLogout` (confirm first)
4. **Add MCQ:** fill Subject, College/Set, Q Number, Question, Options A–D, Answer, optional Image/Explanation/CorrectText/Feedback → **Add MCQ** → `addMCQ`. Form clears and quiz filters refresh.
5. **Delete MCQ:** enter Q Number → **Delete** → confirm → `deleteMCQ`.
6. **Create Admin (Super Admin only):** visible only if your email is in `SUPER_ADMINS` (mirrors `isSuperAdmin()` in `Code.gs`). Enter email, name, role, password → **Create Admin** → `addAdminUser`. Backend rejects non-Super-Admins regardless of UI visibility.
7. **Refresh All** reloads pending + users.

### SOP-22 — History & Dashboard Stats (Live)

1. On login, frontend calls `getHistory` (token-validated, own rows only, newest first) and renders:
   - **Overview:** Quizzes = history count, Avg Score = mean of `percentage`, Referrals = `referralsCount` from `getProfile`.
   - **History panel:** each attempt shows Subject, Date, College/Set, `Score/Total (Percentage%)`.
2. **Refresh** button in History reloads via `getHistory`.
3. Demo mode: history is empty; stats show 0.

### SOP-23 — Admin: Load the NPC Question Bank (Pharmacy / NPC)

**One-time setup** so candidates can take exams from the 100-question NPC bank (master files `mcqs-npc.json` / `mcqs-npc.csv` — kept in CPREC Nepal's private Drive since v3.49; they are no longer in the public repo).

1. Open your private copy of `mcqs-npc.csv` (Drive) → **Select All → Copy**.
2. Open the backend spreadsheet (`SS_ID` in `Code.gs`) → **MCQs** sheet.
3. Paste starting at **row 2, columns A–P** (Subject, College, QNumber, Question, OptionA–D, Answer, Image, Explanation, CorrectText, FeedbackA–D). Do not overwrite the header row.
4. Verify the paste: 101 rows total (header + 100), Subject = `Pharmacy`, College = `NPC`, QNumber 1–100, Answer ∈ {A, B, C, D}.
5. Verify in the app: reload Dashboard → Faculty dropdown shows **Pharmacy**, Set dropdown shows **NPC**; Start Quiz with Faculty = Pharmacy, Set = NPC returns questions.
6. **Answer key caution:** the source PDF has explanations but no key; answers were inferred (see `mcqs-npc-README.md`). Spot-check before publishing — especially questions listed in the README as inferred without an explanation.
7. Alternative for single questions: Admin UI → Add MCQ (SOP-16 / SOP-21). Bulk endpoint is a future enhancement.

> **Rule:** Never edit `Answer`/`CorrectText` directly in the app for the NPC set without also updating the private master JSON/CSV (and `mcqs-npc-data.js` if the bundled set changes).

### SOP-25 — Study Materials Panel (PDFs: Host, View, Download, Quiz-link)

**What it gives users:** a **Study Materials** sidebar panel listing every PDF resource as a card (title, category, pages) with **Open** (in-app viewer — fetches the PDF and renders it inside a modal via blob URL) and **Download** (direct file link), plus category filter chips.

**Adding a resource (repo workflow):** drop the PDF into `pdfs/` + append one entry in `resources-data.js` + re-inline (`tools/inline-assets.py`) + redeploy. **For direct in-app uploads without a redeploy, see SOP-26.**

**Admin-uploaded resources (SOP-26):** entries published from the Admin Panel are stored in the backend spreadsheet and merged into this panel at runtime — they render with an *uploaded · size* badge and stream through the authenticated API into the same secure viewer (no public file URL at all).

**Model set → playable quiz pipeline:** when a model-set PDF arrives, parse its MCQs into the standard schema (`subject` = faculty, `college` = set name, QNumber, options, answer, explanation), add them to the `MCQs` sheet (SOP-23) and/or a bundled data file (Appendix performance §5) — the Set filter then makes them quizable (SOP-24). Record the source PDF in `pdfs/` and link it with the `quiz` field.

**Current resource set (v3.23 — built-ins REMOVED):** the 11 repo-hosted PDFs previously listed here (NPC booklet, Model Questions, Final Hour Revision, Social Pharmacy, UV Spectroscopy, syllabus, Final Touch book, One Liners Note 1, Last Minute Pharmacist, NPC Act, Consumer Protection Act) were **deleted at the owner's request** — `pdfs/` is gone and `STUDY_RESOURCES` is empty. The panel now lists **only admin-uploaded PDFs (SOP-26)**. Files remain recoverable from git history (`d368db7`) if ever needed. The **quiz banks are unaffected** — they are bundled in `study-sets-data.js` / the MCQs sheet, not read from PDFs.

**Answer-key provenance:** Social Pharmacy answers are explicit in the source PDF; NPC and Final Touch Ch.1 questions carry **written explanations** per item; Model Questions / Final Hour Revision / UV Spectroscopy answers were **inferred** from subject knowledge — verify before publishing. "B pharm sample.pdf" is content-identical to "Model Questions — Pharmacists" and is not hosted separately.

**Final Touch book pipeline:** the source book PDF was removed from the repo (v3.23) at the owner's request, but its Chapter 1 quiz set (59 MCQs with inferred answers + explanations) remains bundled — Set: **Final Touch**.

**Content protection (best-effort, browser-enforceable):**
- No download buttons and no file URL in the UI: documents are fetched as bytes and rendered **page-by-page to a `<canvas>`** via PDF.js (`vendor/pdf.min.js`, lazy-loaded on first open; `vendor/pdf.worker.min.js`). There is no PDF viewer toolbar and no blob/file URL to save.
- Right-click (context menu) and text selection are disabled inside the viewer; **printing is blocked** (`@media print` hides the entire app).
- **PrintScreen interception**: clipboard is overwritten with a notice and a warning toast + brief shield is shown.
- **Focus-loss shield**: whenever the window/app loses focus or the tab is hidden (Snipping Tool, tab switch, screen-record start), a full-cover "content hidden" overlay is shown until focus returns.
- **Watermark**: every page displays the reader's name/email at low opacity, deterring re-sharing of captured images.
- **Adjustable viewing**: zoom in/out buttons (+/−, 50–300%), fit-width reset (↺), **Ctrl+scroll** wheel zoom, keyboard `+`/`-`/`0`; zoomed pages scroll inside the viewer; zoom resets to fit-width on each new document.

**Honest limitations (state these to stakeholders):** browsers cannot truly block screenshots — a phone photo of the screen always works, and a determined user with DevTools can extract the bytes fetched over the network. Since v3.23 no repo-hosted PDFs exist, so uploaded PDFs (in-sheet, authenticated fetch only) have no directly reachable URL even on static hosting.

### SOP-26 — Admin: Upload PDFs & PPTX Decks to the Study Library (In-Sheet Storage, No Drive)

**What it gives admins:** publish new study **PDFs or PowerPoint decks (.pptx)** directly from the **Admin Panel → Study Library Uploads** — no repo edit, no redeploy. Files are stored **inside the backend spreadsheet** (same philosophy as avatars in SOP-18): the client splits the file into base64 parts (500,000 chars ≈ 375 KB each), each part lands in a `PdfChunks` row (split across 45,000-char cells — the sheet cell limit), and `uploadPdfFinalize` verifies completeness before registering the document in `PdfLibrary`. Both sheets auto-create on first run; `?type=diagnose` lists them.

**Steps:**
1. Log in as an Admin → **Admin Panel** → *Study Library Uploads*.
2. Choose a **PDF or PPTX (≤ 10 MB)** — the title auto-fills from the filename; adjust **Title**, **Category** (Notes / Model Sets / Syllabus / Law & Policy), optional description. **Legacy binary .ppt is NOT supported** — save it as .pptx or export to PDF first.
3. **Upload PDF** → the progress bar tracks each part ("Uploading part 2 / 8…") → **Done ✓** toast; the entry appears below with size + part count.
4. Users see the card in **Study Materials** immediately (marked *uploaded · size*) and open it in the secure viewer: parts stream through the authenticated API (`getPdfLibrary` / `getPdfChunk`) and are reassembled in the browser. **PDFs render via PDF.js canvas; PPTX decks render slide-by-slide** — the kind is sniffed from magic bytes (`%PDF` vs `PK` zip header), so no type column exists in the sheet and old uploads keep working. **No public file URL exists**, an improvement over the old repo-hosted PDFs.
5. **Delete** deactivates the entry (Active → FALSE) and purges its chunk rows.

**Rules & limits:**
- PDFs and .pptx only (MIME + extension check), ≤ 10 MB. A 5 MB file ≈ 13 parts; uploads take seconds.
- **PPTX rendering (v3.27, slide-turn UX v3.28):** a minimal OOXML engine (JSZip vendored in `vendor/`, local-first + GitHub fallback — same pattern as pdf.js) parses slide order from `presentation.xml` and renders each slide as a positioned layer: text runs (size/bold/color/align), shape fills, and embedded pictures. Tables/charts/SmartArt degrade to their extracted text. **It is not pixel-perfect** — complex decks should be exported to PDF first for faithful rendering. **Decks show ONE slide at a time** (PowerPoint-style turns, not a continuous scroll): a dedicated **‹ Previous / Slide N of M / Next ›** bar sits under the viewer (bound-disabled at the ends), the header ‹ › buttons and keyboard arrows drive the same turns, zoom scales the current slide, media blob URLs are revoked on close. The deck bar is hidden for PDFs, whose behavior is unchanged.
- Upload/delete are admin-only (`isAdmin` token check); reading requires any logged-in token — demo mode has no access.
- Replacing a file = delete + re-upload (every upload gets a unique id).
- An interrupted upload fails safely at finalize ("part N missing — retry the upload"); incomplete runs leave no broken entries, and orphan chunk rows are purged on delete.
- **Bulk cleanup:** to remove **all** uploaded entries at once (e.g., pre-v3.21 uploads whose cells Sheets already mangled), run `deleteAllUploadedPdfs` once from the Apps Script editor (function dropdown → Run ▶). It wipes every `PdfLibrary`/`PdfChunks` data row, keeps the headers, and is **not** reachable through the web API. Per-entry removal stays in the Admin Panel (SOP-26 steps above).
- **Sheets USER_ENTERED coercion (two hotfixes):** Sheets parses appended values like typed input. `appendRow("TRUE")` stores a **boolean** (v3.20: Active filter must exclude only explicit FALSE), and base64 chunk cells **starting with `+`, `-` or `=`** are parsed as **formulas** and stored as `#NAME?` errors, corrupting the reassembled base64 (v3.21: every chunk cell is stored with a leading `#` — not in the base64 alphabet, so the reader strips it unambiguously; legacy unprefixed rows are still read raw, but rows already mangled by Sheets must be deleted and re-uploaded).
- Honest limits (mirror SOP-25): screenshots/phone photos remain impossible to truly block; chunk data lives in the sheet, so very large libraries grow the spreadsheet (10M-cell limit is far away).

### SOP-26A — Super Admin: Premium Access Codes (v3.59)

0. **Master switch:** the top of Admin → Access codes shows **Access codes: ON/OFF**. OFF makes everything free (ticks and codes are kept); turn it ON to start charging.
1. **Choose what is paid:** Admin → **Access codes** → *Premium content*. Tick Live Quiz, quiz sets or study materials. Unticked = free. Nothing is premium until ticked.
2. **Take payment offline** (cash, eSewa, Khalti, bank) and note the buyer/reference.
3. **Create codes:** (left menu → **Access codes**, super admins only) pick *Single* (one student per code) or *Batch* (one code, many seats for a class/college), what it unlocks, how many days access lasts after redeeming, a label (buyer / payment ref) and optionally a last redeem date → **Create codes**.
4. **Copy or Download CSV immediately** — codes are stored hashed and cannot be shown again.
5. **Send the code** to the buyer. They sign in → Overview → *Premium access* → enter the code → **Redeem code**.
6. **Track / cancel:** *Codes created* shows seats used and who redeemed. **Cancel code** blocks new redemptions; a second question lets you also remove the access already given (refund / shared code), otherwise it stays until it expires.
8. **Testing as a student:** use a private window or a different browser, never the same tab you used as admin.
7. **Lost code:** cancel it and issue a new one. Records are in the `AccessCodes` and `Redemptions` sheets and the AuditLog.

### SOP-26B — Super Admin: Usage & Sales Dashboard (v3.65)

1. Admin → **Usage & sales** (top of the Admin panel, super admins only).
2. Read the tiles:
   - **Students:** active means signed in or finished a quiz.
   - **Quizzes:** includes the 14-day chart.
   - **Access codes:** seats sold vs redeemed, and students with premium now.
3. The numbers are cached for 5 minutes. Press **Refresh** to recount now.
4. Leaderboard opt-outs are in EmailVerifications column V (`LeaderboardHidden` = `Yes`).

### SOP-27 — Facebook "Question of the Day" (v3.88: twice daily plus on-demand alarms)

> **Complete SOP** (roles, daily sequence, setup, daily/weekly checks, special-day questions, manual operations, token renewal and leaks, troubleshooting, pause/stop, records, quality checklist): [`docs/SOP-DAILY-FACEBOOK-POST.md`](docs/SOP-DAILY-FACEBOOK-POST.md). Facebook connection click by click: [`docs/FACEBOOK-AUTOPOST.md`](docs/FACEBOOK-AUTOPOST.md).
>
> **TikTok (v3.72):** the same run also makes a 12-second 1080×1920 video (`today.mp4`) of the latest slot and sends it to the CPREC TikTok account — as a draft in the TikTok inbox (default), or posted directly after TikTok's app review (`TIKTOK_MODE=direct`). Secrets `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`; connect once with `tiktok-connect.html` + workflow *Connect TikTok*. Click by click: [`docs/TIKTOK-AUTOPOST.md`](docs/TIKTOK-AUTOPOST.md).

**On-demand (v3.88):** In Admin → Daily Facebook post, publish a fresh question immediately, schedule a one-time post, or set a daily/weekly alarm in Kathmandu time. Pending alarms can be canceled. Requires a Cloudflare Worker `GITHUB_WORKFLOW_TOKEN` secret (fine-grained GitHub token with Actions read/write); Facebook Page credentials remain in GitHub Actions secrets. Full setup and operation: [`docs/SOP-DAILY-FACEBOOK-POST.md`](docs/SOP-DAILY-FACEBOOK-POST.md).

**What happens twice a day (07:00 and 17:00 Nepal time):** GitHub Actions runs *Daily Facebook post* (`.github/workflows/daily-facebook-post.yml` → `tools/daily-post.mjs`). Each run is one **slot** — morning (`#N.1`) or evening (`#N.2`) — with a different question:

1. It makes `today-1.png`/`caption-1.txt` (morning) or `today-2.png`/`caption-2.txt` (evening), plus the latest-slot `today.png`/`caption.txt` (question, options A–D, "Comment the correct answer", logo, website, email). The caption reveals the **previous post's** answer and explanation.
2. It puts them on the GitHub release **daily-post**. The latest-slot links never change:
   - https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/today.png
   - https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/caption.txt
   - Per-slot: `today-1.png`/`caption-1.txt` and `today-2.png`/`caption-2.txt`
3. If the secrets below are set, it posts to the Facebook Page — **never twice in the same slot** — and **comments the previous post's answer** under that previous post ("✅ Correct answer: B) … 💡 explanation"). The morning post answers the previous evening's question; the evening post answers that morning's question.
4. If Facebook refuses, the run fails with Facebook's message and GitHub emails the repo admins. The image and caption are still on the download links, so you can post by hand that day.

**Post by hand:**
1. Admin panel → *Daily Facebook post* → **Download image** and **Caption text**.
2. Facebook Page → Create post → add the photo → paste the caption → Post.
3. Optionally schedule the posts for the week in Meta Business Suite.

**Post automatically (one-time setup, about 15 minutes, by the Page admin)** — the full click-by-click guide with troubleshooting is in [`docs/FACEBOOK-AUTOPOST.md`](docs/FACEBOOK-AUTOPOST.md):
1. Go to https://developers.facebook.com → **My Apps → Create app** → type *Business* (or "Other → Business"). Name it e.g. "Aushadhi daily post".
2. In **Tools → Graph API Explorer**, choose the app and select *Get User Access Token* with the permissions **pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_engagement** (the last one lets it comment the answer). Generate it and log in as a Page admin.
3. Make the token long-lived:
   - Open **Access Token Debugger → Extend Access Token** to get a 60-day user token.
   - In the Explorer, call `GET /me/accounts` with it.
   - Copy your Page's `id` and `access_token`. A Page token obtained from a long-lived user token does not expire unless the password or permissions change.
4. On GitHub, open the repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - `FB_PAGE_ID` = the Page id
   - `FB_PAGE_TOKEN` = the Page access token
5. Test it: **Actions → Daily Facebook post → Run workflow**, tick *Also post to Facebook*. The run log shows `Posted: <id>`.
6. If Facebook refuses, the run fails with Facebook's message, e.g. an expired token. Repeat steps 2–4.

**Notes:**
- The scheduled run posts automatically once the secrets exist. A manual run only posts when the box is ticked, and it skips a day that was already posted unless *Post again* is ticked.
- GitHub pauses scheduled workflows in a repository with no commits for 60 days. Re-enable it in the Actions tab if that happens.
- Questions come from the public NPC model set, in a fixed order with no repeats until all have been used.
- For a special day, add a dated question to `social/daily-questions.json` (`social/README.md`). It is public, so never put premium questions there.
- Preview a day locally: `npm i --no-save puppeteer-core && node tools/daily-post.mjs --date 2026-12-25` (needs Chrome; output goes to `daily-post/`).

### SOP-28 — Live Class (CPREC Nepal classroom, v3.87)

**What it is:** `/class` on Aushadhi embeds the CPREC Nepal classroom (`livestream.cprecnepal.org.np`, repo `cprec-nepal/livestream`) and signs students in automatically. The menu item **Live Class** opens it; `/class?room=<room>` opens a room directly.

**Student:**
1. Sign in to Aushadhi → menu → **Live Class** (or open `/class`).
2. Pick a scheduled class (**Join now** / **Open**) or type the room code your instructor gave you.
3. The classroom opens inside the page and joins you with your Aushadhi name — nothing to type. If the instructor has not started yet, it says so and keeps trying every 30 seconds.
4. **Leave** returns to the class list. **Open in new tab** opens the classroom site itself (instructors host there).

**Who may join** (`CLASS_ACCESS` in `wrangler.toml`):

| Value | Who |
|---|---|
| `everyone` (default) | Signed-in students join with their own name; visitors who are not signed in type a name in the classroom |
| `signedin` | An Aushadhi account is required |
| `premium` | An account with Live Quiz access (access code) is required |

**One-time setup (owner):**
1. Generate a secret: `openssl rand -hex 32`.
2. Aushadhi Worker: `wrangler secret put LIVESTREAM_TICKET_SECRET` (paste it) → `wrangler deploy`.
3. Classroom server (`.env`): `AUSHADHI_ORIGINS=https://aushadhi.cprecnepal.org.np` and `AUSHADHI_TICKET_SECRET=<the same secret>` → restart. Add `REQUIRE_AUSHADHI_TICKET=true` to stop students typing names at all.
4. Check: `/class` lists the scheduled classes, and a signed-in student joins with their own name.

Until steps 2–3 are done, `/class` still works as a guest page (the name is typed in the classroom).

**What is shared:** the student's display name and a pseudonym (a hash of the email) — never the email, phone number or college. The ticket lasts 2 minutes, is for one room, and can be used once.

**Instructors:** host from the classroom site as before (instructor code); the embedded page hides the host controls.

### SOP-24 — Candidate: Taking an Exam from the NPC Bank (Pharmacy / NPC)

> **v3.65:**
> - **Mode → Timed exam** gives 1 minute per question with answers hidden until the end, and submits automatically when time runs out.
> - **My Study** shows progress by subject, *Practice my mistakes*, bookmarks (☆ during a quiz) and the weekly leaderboard.

**When:** Sitting a practice exam from the NPC question collection.

1. **Login** (SOP-02 OTP / SOP-03 password; demo mode does **not** contain NPC questions).
2. On the Dashboard, in **Quiz Setup**:
   - **Faculty** → select `Pharmacy`.
   - **Set** → select `NPC`.
   - Click **Reset** first if filters were left over from a previous session.
3. Click **Start Quiz**. The system takes all Pharmacy/NPC questions, **Fisher-Yates shuffles** them, and serves **10 questions per attempt** (the bank has 100, so repeated attempts draw different questions). The NPC model set is **bundled with the app** (`mcqs-npc-data.js`) and cached locally, so it is quiz-ready **instantly** — no wait for the backend.
4. **Answer each question** (SOP-07): click an option card — correct turns green, wrong turns red with the correct answer highlighted; the answer locks. Use **Prev/Next** to navigate; there is **no time limit**.
5. **Finish** (SOP-08): confirm if questions remain unanswered. Score is saved via `saveScore` with Subject = `Pharmacy` and appears on the Results screen as `X/10 (Z%)`.
6. **Review:** the attempt appears in **History** (Subject Pharmacy, Set/College shown, score, date). Each row's percentage feeds the Overview average.
7. **Repeat:** return to Dashboard and Start Quiz again for a fresh random 10 questions from the bank.
8. If **“No questions found”** appears: the NPC bank has not been loaded into the MCQs sheet yet — admin must complete SOP-23 first.

---

## 8. End-to-End Workflow Checklist (Quick Reference)

| # | Action | Screen | Success Indicator |
|---|---|---|---|
| 1 | Open app | Auth | Welcome screen visible |
| 2 | Register (if new) → Admin approves (SOP-14) | Auth → Email | “Request sent to Admin” → approval email with password+code |
| 3 | Login (OTP/Password/Demo) | Auth → Dashboard | “Welcome back!” / Dashboard loads |
| 4 | Select Faculty/Set | Dashboard sidebar | Filters selected; Start Quiz enabled |
| 5 | Start Quiz | Quiz | Question 1 displayed; progress bar at 10% |
| 6 | Answer all questions | Quiz | Green/red feedback; X/Y answered updates |
| 7 | Finish Quiz | Quiz → Results | Score shown as `X/Y (Z%)` |
| 8 | Review History (optional) | Dashboard → History | Past attempts listed |
| 9 | Update Profile (optional) | Dashboard → Settings | “Profile saved!” toast |
| 10 | Logout | Sidebar | Returns to Auth screen |

**NPC exam quick path (SOP-23/24):** Admin pastes `mcqs-npc.csv` into MCQs sheet → candidate logs in → Faculty `Pharmacy` + Set `NPC` → Start Quiz → 10 random NPC questions → Finish → Score in History.

---

## 9. Troubleshooting

| Problem | Likely Cause | Action |
|---|---|---|
| “Email required” / “Password required” | Empty field | Enter required field and retry |
| “Code sent” but no email received | Spam / delay / wrong email | Check spam folder; re-request code; verify email spelling |
| OTP verification fails | Expired / incorrect code | Request a fresh code (SOP-02, Step 2) |
| “Couldn't load questions — using sample set” | Backend unreachable | Check internet; app auto-falls back to demo questions — retry later for live set |
| “No questions found” on Start Quiz | Filters too narrow | Clear Faculty/Set filters or click Reset |
| Next button disabled | Current question unanswered | Select an option first |
| Finish asks for confirmation | Unanswered questions remain | Answer remaining or confirm to submit partial attempt |
| Profile save fails | Network / invalid token | Check connection; re-login if session expired |
| Avatar upload fails | File too large / unsupported type | Use JPG/PNG; try a smaller image |
| Stuck on Auth after login | Token not saved | Clear cache, re-login; check browser allows localStorage |
| Scores not appearing in History | Demo mode or saveScore failure | Use live login (not demo); check backend logs |
| “No questions found” with Faculty=Pharmacy, Set=NPC | NPC bank not loaded yet | Admin: complete SOP-23 (paste `mcqs-npc.csv` into MCQs sheet) |
| Set filter (NPC) does not narrow questions | Old cached question data (pre-fix) | Refresh page / clear 5-min cache; the Set filter now matches `college` too |
| Duplicate NPC questions after re-paste | CSV pasted twice | Delete duplicate rows (QNumber 1–100 per NPC) or clear and re-paste |

---

## 10. Compliance & Quality Checks

- [ ] User is authenticated before accessing Dashboard/Quiz.
- [ ] Quiz questions are shuffled (Fisher-Yates) — no fixed order.
- [ ] Answers are locked after selection; correct/wrong feedback is immediate.
- [ ] Score is calculated as `correct / total` and saved only in live mode.
- [ ] Email field in Settings is read-only.
- [ ] Logout clears session token.
- [ ] Demo mode never writes to backend.

---

## 11. Appendix — File & State Reference

**Files:** `index.html` + `tailwind.css` (pre-compiled) + `logo.png` (256px optimized) + `mcqs-npc-data.js` (bundled NPC model set, auto-generated from `mcqs-npc.json`)
**Tailwind rebuild (after editing classes in `index.html`):** `npx tailwindcss -i input.css -o tailwind.css --minify` (config in `tailwind.config.js`)
**Performance (instant load):**
0. **Fetching display:** while the dashboard revalidates (profile/history/MCQs), a centered "Fetching your data…" spinner overlay is shown (non-blocking — the bundled sets keep the quiz startable); it disappears when fresh data lands.
1. **Bundled model exam set** — `mcqs-npc-data.js` (Pharmacy/NPC, 100 MCQs) ships with the page; the quiz is startable before any backend call.
2. **Pre-auth prefetch** — `getMCQs` + `getFilters` are fetched while the user is still on the login screen (public endpoints).
3. **Stale-while-revalidate cache** — `localStorage` (`mcq_cache_mcqs`/`mcq_cache_filters`) seeds the dashboard instantly (24 h "fresh" window; stale data still renders, then revalidates). Dashboard loads profile/MCQs/filters/history in parallel (`Promise.all`).
4. **Merge rule** — backend questions override the bundle by key `subject|college|qnumber`; the bundle fills gaps and keeps the set available when the backend is slow/offline. Prefetch promises are consumed once, so Add/Delete MCQ always triggers a fresh fetch.
5. **Regenerating the bundle:** after editing your private `mcqs-npc.json`, rebuild `mcqs-npc-data.js` with the same entry shape (`{ q, options[4], answer, subject, college, qnumber, explanation }`) — `window.NPC_MCQS = [...]`.

**Global State (`state` object):**
```js
{
  mode: 'login' | 'register',
  method: 'otp' | 'password',
  email: string,
  token: string,
  demo: boolean,
  profile: { email, fullName, phone, college, avatar, referralCode },
  mcqs: Array<{ q, options[4], answer: 'A'|'B'|'C'|'D', subject, level }>,
  quiz: { index, data[], answers{}, score }
}
```

**Demo Data:** 12 bundled MCQs across Pharmacy, Nursing, Public Health, Biology (Sets 1–3).

**Toast Notifications:** Used for all success/error feedback (top-right, auto-dismiss 4s).

---


### Appendix B — Google Sheets Schema (Code.gs)

| Sheet | Purpose | Key Columns |
|---|---|---|
| `EmailVerifications` | User accounts (source of truth) | A:Email, B:Code, C:Status, D:Date, E:Token, F:LoginCount, G:Blocked, H:Online, I:Activity, J:Role, K:FullName, L:LoginTime, M:LastActive, N:Duration, O:Password, P:Avatar, Q:Phone, R:College, S:RefCode, T:RefCount |
| `MCQs` | Question bank | A:Subject, B:College/Set, C:QNumber, D:Question, E–H:Options, I:Answer, J:Image, K:Explanation, L:CorrectText, M–P:Feedback |
| `PendingRequests` | Registration queue | A:Date, B:Email, C:IP, D:Location, E:Status, F:ReferralCode |
| `AdminSettings` | Admin accounts | A:Email, B:FullName, C:Status, D:Role, E:Token, F:Password, G:CreatedOn |
| `QuizHistory` | Score log | A:Date, B:Email, C:Subject, D:College, E:Score, F:Total, G:Percentage |
| `Referrals` | Referral log | A:Date, B:Referrer, C:ReferredEmail, D:Status |
| `CodeBackups` | OTP audit backup | A:Email, B:Code, C:Date, D:—, E:IP, F:Location |
| `DeniedLogins` | Failed / unregistered attempts | A:Date, B:IP, C:Location, D:Reason |
| `UserActivity` | Login activity log | A:Date, B:Email, C:Action, D:IP, E:Location, F:Token |

**Config in `Code.gs`:** `SS_ID` (Spreadsheet ID), `DRIVE_FOLDER_ID` (Avatar folder), sender `no-reply@mcqs.cprecnepal.org.np`, Super Admins in `isSuperAdmin()`.

## 12. Revision History

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-11-27 | CPREC Nepal | Initial SOP based on `index.html` workflow |
| 2.0 | 2026-11-27 | CPREC Nepal | Added backend (`Code.gs`): admin approval flow, user/MCQ management, Drive avatars, referrals, sheet schema, deployment SOP |
| 3.0 | 2026-11-27 | CPREC Nepal | Added Admin UI + referral/history wiring in `index.html`; backend: `getHistory`, referral auto-credit on approval, pending-aware `sendCode` |
| 3.1 | 2026-11-27 | CPREC Nepal | Added SOP-23 (admin: load NPC bank from GitHub) and SOP-24 (candidate: take NPC exam); Set filter now matches `college` (live) as well as `level` (demo); NPC troubleshooting rows |
| 3.2 | 2026-11-27 | CPREC Nepal | Instant model-exam load: bundled `mcqs-npc-data.js` (Pharmacy/NPC), pre-auth prefetch of public MCQs/filters, stale-while-revalidate localStorage cache (24 h fresh window), backend-over-bundle merge; SOP-24 + Appendix updated |
| 3.3 | 2026-11-27 | CPREC Nepal | Deployment hardening: `Code.gs` auto-creates all 9 sheets incl. headers (fresh-spreadsheet TypeError fix); SOP-17 "app not loading" checklist + 60-second isolation test |
| 3.4 | 2026-11-27 | CPREC Nepal | Study Materials panel: sidebar entry, resource cards with category filters, in-app PDF viewer (blob modal) + downloads, `resources-data.js` registry, `pdfs/` folder (NPC booklet seeded); SOP-25 |
| 3.5 | 2026-11-27 | CPREC Nepal | Full resource library: 10 PDFs hosted (syllabus, model sets, notes, law); 4 new quiz sets bundled in `study-sets-data.js` — Social Pharmacy 52 (explicit keys), Model Questions 275, Final Hour Revision 204, UV Spectroscopy 15 (inferred keys); SOP-25 resource table |
| 3.6 | 2026-11-27 | CPREC Nepal | Secure viewer: PDF.js canvas rendering (no downloads/toolbar), print + PrintScreen + context-menu blocking, focus-loss shield, per-user watermark; vendor/ added; SOP-25 protection model + limitations |
| 3.7 | 2026-11-27 | CPREC Nepal | Self-contained `index.html` (inlined Tailwind, logo data-URI, NPC + study-set bundles, resources registry) for Apps Script HtmlService hosting; remote PDF/PDF.js loading from GitHub with local-first fallback; cache key `mcqs_v2`; `tools/inline-assets.py`; SOP-16A |
| 3.8 | 2026-11-27 | CPREC Nepal | Unified single-URL hosting: `doGet` serves app + API from one deployment, `apiProxy` + `google.script.run` makes API calls URL-independent; `const API` → AKfycbyE4k4Q… deployment; SOP-16A rewritten |
| 3.9 | 2026-11-27 | CPREC Nepal | Instant user badge (profile cached at login, hydrated pre-paint); secure PDF viewer made adjustable: zoom buttons, Ctrl+wheel, keyboard shortcuts, fit-width reset, scrollable canvas; SOP-25 |
| 3.10 | 2026-11-27 | CPREC Nepal | Quiz submitting state: results screen shows a "Submitting your results…" spinner while `saveScore` runs; Finish disabled during save; failure toast on save error; SOP-08 updated |
| 3.11 | 2026-11-27 | CPREC Nepal | New quiz set **Final Touch** (59 MCQs from the preparation book Ch.1, inferred answers + written explanations); bank now 705 questions; Final Touch card quiz-linked; SOP-25 pipeline note |
| 3.12 | 2026-11-27 | CPREC Nepal | Avatar fix: real client-side square-crop resize (256px JPEG ≈15 KB), Drive thumbnail URL (uc?export=view deprecated/broken), previous avatar trashed on re-upload, input cleared + type validation; SOP-18 rewritten |
| 3.13 | 2026-11-27 | CPREC Nepal | Avatar uploads use POST transport (fixes "Network Error" from oversized GET URLs); clearer backend-out-of-sync error; "Fetching your data…" overlay during dashboard load; SOP-18/Appendix updated |
| 3.14 | 2026-11-27 | CPREC Nepal | Drive authorization fix: `appsscript.json` manifest with explicit oauthScopes (Sheets + Drive + Gmail) shipped; uploadAvatar returns step-by-step re-auth instructions on permission errors; SOP-17 troubleshooting row + SOP-18 prerequisite |
| 3.15 | 2026-11-27 | CPREC Nepal | `testDriveAccess()` helper added — forces the Drive consent prompt and logs DRIVE OK / STILL BLOCKED; SOP-18 grant procedure includes the unverified-app (Advanced → unsafe) step |
| 3.16 | 2026-11-27 | CPREC Nepal | Avatars decoupled from Drive: stored as data URIs in the sheet (Col P), Drive scope removed from `appsscript.json`, size guard (45 KB), `testDriveAccess` removed; SOP-18 rewritten — no authorization steps needed |
| 3.17 | 2026-11-27 | CPREC Nepal | Manifest: `oauthScopes` key removed entirely — `https://mail.google.com` is restricted and cannot be declared in appsscript.json; Google auto-detects scopes from code; SOP-18 note |
| 3.18 | 2026-11-30 | CPREC Nepal | New study resource: **One Liners Note 1** (30-page rapid-revision facts: acids/bases, dosage forms, Nepal health system, drug–ADR pairs, immunization schedule, mixing equipment); 11th PDF in `pdfs/` + registry; SOP-25 table |
| 3.19 | 2026-11-30 | CPREC Nepal | **Admin PDF uploads (SOP-26):** Admin Panel → Study Library Uploads — PDFs (≤10 MB) chunked into 500k-char base64 parts, stored in-sheet (`PdfLibrary` + `PdfChunks`, auto-created), served via authenticated `getPdfLibrary`/`getPdfChunk` into the secure viewer; no public URL, no Drive; SOP-25 repo-workflow note + API table |
| 3.20 | 2026-11-30 | CPREC Nepal | Hotfix: uploaded PDFs "in sheet but not published" — Sheets coerces appended `"TRUE"` text to boolean, so `getPdfLibrary`'s strict string filter skipped every entry; now excludes only explicit FALSE (case-insensitive), writes boolean `true`; simulation updated to mirror Sheets coercion |
| 3.21 | 2026-11-30 | CPREC Nepal | Hotfix: "Failed to execute 'atob'" when opening uploaded PDFs — Sheets parsed base64 chunk cells starting with `+`/`-`/`=` as formulas (`#NAME?`), corrupting the data; chunk cells now stored with a leading `#` (formula-proof, unambiguous on read), legacy rows read raw, client validates base64 with a clear re-upload message; mangled uploads must be re-uploaded |
| 3.22 | 2026-11-30 | CPREC Nepal | `deleteAllUploadedPdfs()` editor-run helper — wipes all PdfLibrary/PdfChunks data rows (headers kept) in one shot for pre-fix cleanup; editor-only, never exposed via the web API; SOP-26 bulk-cleanup note |
| 3.23 | 2026-11-30 | CPREC Nepal | **Built-in study library removed at owner's request:** `pdfs/` (11 PDFs) deleted and `STUDY_RESOURCES` emptied; Study Materials panel shows only admin-uploaded PDFs (SOP-26); quiz banks unaffected (bundled); restore-PR #38 closed unmerged; recoverable from git history |
| 3.24 | 2026-11-30 | CPREC Nepal | Quiz Setup cascade: **Set dropdown disabled until a Faculty is selected**, then lists only sets derived from the loaded bank for that faculty (`updateSetOptions()`); changing faculty resets the Set choice; Reset restores the disabled state; SOP-06 rewritten |
| 3.25 | 2026-11-30 | CPREC Nepal | **Question-count selector** in Quiz Setup (10 / 25 / 50 / All available) — attempts no longer capped at 10; shuffle + slice happen after faculty/set filtering; fewer-than-requested banks serve all available; progress/counter/scoring follow the actual length; SOP-06 step 4 |
| 3.26 | 2026-11-30 | CPREC Nepal | **Session guard (W2):** `isAuthError` + `hardResetSession()` — dead/expired tokens now land on Auth with a "Session expired" toast instead of a silent broken dashboard; profile fallbacks crash-proofed (`(email||'').split('@') || 'User'`); header logout on every step reusing `hardResetSession()`; mid-quiz session death routes to sign-out; `#dash-status` aria-live explains Loading/No-questions states; SOP-12 rewritten. Size: 419,247→422,743 raw, 132,477→157,164 gzip (LZ77 window artifact from the third inlined logo losing cross-blob references — follow-up: dedupe logo data-URIs ≈ −22 KB gzip) |
| 3.27 | 2026-11-30 | CPREC Nepal | **PPTX support:** admins can upload PowerPoint decks (.pptx ≤10 MB) alongside PDFs; same chunked in-sheet storage; kind sniffed from magic bytes (%PDF vs PK) — no schema change; decks render slide-by-slide in the secure viewer via a minimal OOXML engine (JSZip vendored, lazy-loaded local-first + GitHub fallback): positioned text runs, shape fills, embedded pictures; charts/tables degrade to text; ‹›/arrows navigate slides, zoom scales the deck, media URLs revoked on close; legacy binary .ppt unsupported. e2e: real fixture deck (2 slides + media) renders with correct styles, pdf.js untouched for decks, PDF path regression green |
| 3.28 | 2026-11-30 | CPREC Nepal | Deck UX: **one slide visible at a time** (PowerPoint-style turns instead of the continuous PDF-like scroll) + dedicated **‹ Previous / Slide N of M / Next ›** bar under the viewer, bound-disabled at the ends; header ‹ › and keyboard arrows drive the same turns; deck bar hidden for PDFs. e2e extended to 25 checks (single-visible assertion, deck buttons, bound states, PDF regression) |
| 3.29 | 2026-11-30 | CPREC Nepal | **PPTX engine v2 (slide fidelity):** `grpSp` grouped shapes with child coordinate mapping, theme palette resolution (`schemeClr` + lumMod/lumOff/tint/shade + gradFill stop) from theme1.xml, shape outlines (`a:ln`), roundRect geometry, `bodyPr` vertical anchor, `p:style fontRef` + dark-fill contrast heuristic (white titles on colored bars), slide `p:bg`; fixes decks rendering as white boxes with invisible titles. e2e 29 checks |
| 3.30 | 2026-11-27 | CPREC Nepal | **Upload integrity chain ("the uploaded file should be as it is"):** client SHA-256 of the ORIGINAL bytes at upload (webcrypto `sha256Hex`), sent to `uploadPdfFinalize`; publish gate reassembles all parts from the sheet, re-hashes server-side (`Utilities.computeDigest`) and REFUSES to publish on mismatch ("Stored data does not match the original file…") so Sheets-mangled bytes can never reach students; `PdfLibrary` gains an optional col-11 `Hash` (legacy sheets get the header lazily; empty hash = legacy upload, gate skipped both ends); `getPdfLibrary` exposes `hash`; open-time client re-verifies stored bytes against the fingerprint and refuses with "Stored copy does not match the original upload — ask the admin to delete and re-upload this file". Byte-perfect roundtrip proven in simulation; e2e 36 checks (publish-gate rejection, no listing of rejected upload, latent-tamper refusal, legacy-no-hash still publishes). ⚠️ **Deployment now requires pasting BOTH Code.gs and index.html** + New version deploy. Size: 443,336 raw / 162,871 gzip (Δ +1,105 raw / −222 gzip vs 3.29) |
| 3.31 | 2026-11-27 | CPREC Nepal | **Viewer zoom + alignment for web & mobile:** toolbar (pages/zoom) no longer `hidden sm:flex` — visible and wrapping on phones too; pinch-to-zoom (two fingers) added for both PDF canvases and PPTX decks — live CSS scaling during the gesture, one crisp re-render on release (0.5×–3× clamp shared with buttons/Ctrl+wheel/±/0 keys); `#pdf-stage` is now flex with `margin:auto` canvas — content centers on both axes when smaller than the stage and scrolls cleanly from the top-left when larger; PDF zoom re-anchors (content point at viewport center stays centered after re-render); deck zoom fixed — slide boxes narrowed to (100/zoom)% so `zoom` scales content without ever clipping the slide edges; window resize/orientation change re-fits the page (debounced 250 ms). e2e extended to 46 checks (deck width compensation, deck+PDF pinch live & finalize, 300% clamp, fit-width reset, mobile toolbar presence, flex centering, resize re-fit, full v3.27–3.30 regression). Size: 446,920 raw / 163,862 gzip (Δ +3,584 raw / +991 gzip vs 3.30) |
| 3.32 | 2026-11-27 | CPREC Nepal | **Hotfix: viewer pinned top-left instead of centered (user-reported screenshot at 50% zoom).** Root cause: the inlined Tailwind bundle is PRECOMPILED — it contains only classes used at build time, so the new `m-auto` utility (and `sm:px-2`) silently did nothing, and the canvas lost even the old `mx-auto` centering once the stage became flex. Fix: centering now uses an inline `style="margin:auto"` (immune to the CSS bundle) on `#pdf-canvas` and `#pptx-stage`; compat utilities missing since 3.27/3.28 added to the custom style block (`pb-6`, `px-5`, `text-gray-200`); page indicator back to `px-2`. Permanent guard added: e2e now includes a **static CSS-coverage check** — every class in the viewer markup must exist in the inlined stylesheet (jsdom cannot catch this; 48 checks total). Lesson: any new Tailwind utility must be added to the custom style block or used inline. Size: 447,299 raw / 164,059 gzip |
| 3.33 | 2026-11-27 | CPREC Nepal | **Quiz works with owner-formatted MCQ sheets + shows all teaching fields (user request: "quiz section based on the above picture showing all").** `getMCQs` rewritten from positional to HEADER-NAME parsing (`parseMcqSheet_`): tolerates the "MCQs" banner label in col A, `College Name`/`Option A`/`Correct Answer`/`Feedback A..D`/`Explanation` headings in any order, banner rows above the header row, and a blank Option-D header (unnamed col between "Option C" and the answer column); answers accepted as A–D letter, `Option C`/`C)`/`(C)`/`C.` forms, or exact option text — anything else parses to "" and the question is served with NO correct marking (guardrail: never teach a wrong answer). `getFilters`, `addMCQ`, `deleteMCQ` made header-aware too (`mcqCols_`) so the faculty cascade lists real subjects and admin add/delete land under the sheet's own headings. Quiz UI now shows the sheet's **per-option feedback + explanation** instantly after answering, and the results screen gains a **Review answers** section (every question: options tagged ✓ correct / ✗ your answer, all non-empty feedback lines, explanation block; neutral for keyless questions). Sim: 22 checks (owner layout, legacy layout, banner row, answer forms, filters/add/delete mapping); e2e: 68 checks incl. full quiz flow (instant feedback, neutral-key guardrail, review contents, computed-style probe). ⚠️ **Deployment requires pasting BOTH Code.gs and index.html** + New version deploy. Size: 449,939 raw / 164,720 gzip |
| 3.34 | 2026-11-27 | CPREC Nepal | **Platform renamed: Aushadhi License Hub** (hosted at `aushadhi.cprecnepal.org.np`, owner request). User-facing brand strings updated — page `<title>` and header H1 ("Aushadhi License Hub | CPREC Nepal"), secure-viewer footnote ("for personal study on Aushadhi License Hub only"), watermark fallback text, PrintScreen clipboard-clobber text; `doGet` web-app `.setTitle('Aushadhi License Hub — CPREC Nepal')`; transactional emails rebranded (subject "Account Approved – Aushadhi License Hub" / "Your Login Code – Aushadhi License Hub", From name "Aushadhi License Hub — CPREC Nepal"). Org identity unchanged: CPREC Nepal stays in the sidebar tagline, demo data, super-admin emails, `no-reply@mcqs.cprecnepal.org.np` sender, and all repository/API URLs. e2e 68/68 unchanged. ⚠️ Deployment requires pasting BOTH Code.gs and index.html + New version deploy; the aushadhi subdomain itself is DNS/hosting-side (Apps Script serves any embedding URL) |
| 3.35 | 2026-11-27 | CPREC Nepal | **Transactional email redesign — codes & credentials ("enhance the mail body and mail UX for codes").** New shared helpers in Code.gs: `brandMailShell_` (560px card, emerald brand band "Aushadhi License Hub / CPREC NEPAL", footer with `aushadhi.cprecnepal.org.np`; all-inline styles, no external images, no <style>/<script> — survives Gmail/Outlook stripping), `brandCodeBox_` (dashed emerald box, 38px spaced Courier digits — easy to transcribe from phone to laptop), `brandSecurityNote_` (amber "never share" warning). Login-code email: subject now leads with the code (`482913 is your Aushadhi License Hub sign-in code` — visible on the lock screen), recipient's email shown, honest replacement note (requesting a new code replaces the old one — no false expiry claims), "didn't request?" reassurance, and a plain-text fallback body (deliverability/accessibility). Approval email re-skinned with the same shell: credentials block (email + optional temp password in monospace), same code box, security note. Static preview committed at `docs/mail-preview.html`. Sim: 33 checks (22 sheet-parse + 11 mail); e2e 71/71 unchanged. ⚠️ Deployment: paste BOTH Code.gs and index.html (Code.gs changed) + New version deploy |
| 3.36 | 2026-11-27 | CPREC Nepal | **Custom-domain hosting: Cloudflare Worker reverse proxy (fixes failing "Workers Builds: pharmacprec-nepal" CI check).** The repo had no Workers config, so the Cloudflare build failed in 0s; added `wrangler.toml` (name `pharmacprec-nepal`, `worker/worker.js`, workers.dev preview on), `package.json`, and `worker/worker.js` — a reverse proxy to the Apps Script deployment that (1) forwards method/query/body, (2) follows Google's 302 chain server-side so the browser never leaves the custom domain, (3) rewrites `script.google.com`/`script.googleusercontent.com` URLs in HTML to same-origin (the client's `const API` becomes relative → no CORS, zero client changes), (4) strips CSP/X-Frame-Options and stale content-length/encoding; body buffered once so chunked POST uploads survive redirect hops; upstream overridable via `UPSTREAM_URL` secret. App code unchanged (index.html identical). One-time dashboard step remains: Workers & Pages → pharmacprec-nepal → Settings → Domains & Routes → add `aushadhi.cprecnepal.org.np` (auto-creates proxied DNS + cert). Apps Script still the engine — sheets/deployments untouched. CI build now has a deployable project |
| 3.36b | 2026-11-27 | CPREC Nepal | **Mailbox documentation ("need mail" → receive at the new domain):** added `docs/mail-setup.md` — free Cloudflare Email Routing setup for a `support@` inbox forwarding to the owner's Gmail: enable Email Routing (auto MX/SPF), verify the destination address, subdomain-vs-apex decision (Cloudflare routes the zone apex natively; `@aushadhi.cprecnepal.org.np` works only if the dashboard accepts the subdomain — fallback is `support@cprecnepal.org.np`), optional catch-all, send-test procedure, spam/DNS troubleshooting, and the note that outbound mail still uses `no-reply@mcqs.cprecnepal.org.np` (send-as alias is a separate optional step). Dashboard/infra only — no code changes |
| 3.37 | 2026-11-27 | CPREC Nepal | **Support email wired everywhere (owner chose `support-aushadhi@cprecnepal.org.np` — apex zone + hyphenated local part, sidesteps the subdomain-routing limitation):** header brand line now shows the address as a mailto next to the CPREC Nepal tagline; auth card gains a "Need help?" mailto line under Demo Mode; both branded transactional emails (login code + approval) list it in the footer via `brandMailShell_`; SOP footer contact updated; `docs/mail-setup.md` records the chosen address. e2e extended to 72 checks (header + auth mailto presence), mail/sheet sim to 35 |
| 3.38 | 2026-11-27 | CPREC Nepal | **Support mail signature ("create a signature for the support mail"):** (a) `docs/mail-signature.html` — paste-ready, email-safe signature block for the `support-aushadhi@cprecnepal.org.np` mailbox (emerald accent bar, team identity, platform link + support address; light + dark preview; Gmail install steps and the send-as-alias note); (b) app-side sign-off — new `brandSignOff_()` helper appends "Warm regards, The Aushadhi License Hub Team · CPREC Nepal · aushadhi.cprecnepal.org.np" to BOTH automated emails (login code + approval) inside the branded shell. Sim extended to 37 checks (sign-off present on both mails); e2e 72/72 unchanged. ⚠️ Deployment: paste BOTH Code.gs and index.html + New version deploy |
| 3.38b | 2026-11-27 | CPREC Nepal | **Signature hosting question ("can we host html in mail signature?") answered in docs/mail-signature.html:** (a) full hosted-HTML-page signatures are NOT supported by Gmail/Outlook (security — active content stripped; HTML in signatures is inline-only); (b) Variant B added — a branded banner PNG (`assets/mail-signature-banner.png`, 1200×260 emerald gradient, generated with Pillow: platform title, tagline, divider, domain + support address, 23 KB) hosted in-repo and served via GitHub raw — the same vendor-lib hosting pattern; signature block embeds it as a 600×130 `<img>` with text fallback so the signature survives image-blocking; notes cover remote-image consent and the Cloudflare Pages/R2 swap option. Docs-only + asset; no app code changed |
| 3.39 | 2026-11-27 | CPREC Nepal | **Bare domain removed from automated emails (user request: "remove http://aushadhi.cprecnepal.org.np/ from worker"):** mail clients auto-link the plain-text domain in the footer, surfacing an unintended `http://aushadhi.cprecnepal.org.np/` hyperlink; dropped from `brandMailShell_` footer and `brandSignOff_` — footers now read "Aushadhi License Hub — CPREC Nepal / Support: support-aushadhi@… / This is an automated message" and "Warm regards, The Aushadhi License Hub Team / CPREC Nepal"; the support mailto stays (requested feature), plain-text fallbacks were already domain-free, and the Gmail signature (docs/mail-signature.html) deliberately keeps the URL (that is its purpose). Sim 18 checks incl. explicit no-bare-domain assertions on both mails. ⚠️ Deployment: paste Code.gs + New version deploy (index.html unchanged) |
| 3.40 | 2026-11-27 | CPREC Nepal | **Logo-making script for Canva (user request: "give a logo making script for the same to edit in canva"):** added `docs/logo-script.md` — a complete Canva recipe locked to the live brand palette (emerald gradient #065f46→#059669→#10b981, white/slate type, amber excluded); free Canva fonts (Poppins Bold + Inter); three deliverables with exact sizes (512×512 app icon, 1200×260 horizontal lockup matching the mail-banner ratio, 800×800 circular profile); step-by-step element recipes with percent-based layout maps + free-tier gradient workaround; Canva element search terms; two Magic-Media AI prompts (icon-only, text added manually); export table mapping each asset to its install point (`assets/logo-512.png`, same-name banner replacement auto-updates the signature); consistency do's & don'ts. Docs-only; no code or tests touched |
| 3.41 | 2026-11-27 | CPREC Nepal | **Real logo set built for aushadhi.cprecnepal.org.np and wired in (user request: "give for aushadhi.cprecnepal.org.np"):** deterministic Pillow renders — flat white mortar-and-pestle glyph on the brand emerald gradient (`#065f46→#10b981`): `assets/logo-512.png` (app icon, 9.9 KB), `assets/logo-profile-800.png` (800×800 circular-profile source, 14.9 KB), `assets/og-image.png` (1200×630 link preview with full lockup + domain, 27.6 KB), `assets/favicon-64.png` (glyph-only, 593 bytes); first render iteration rejected (pestle read badly, divider clipped the foot) and redone with explicit rotated-capsule math; index.html head modernized — 30,960-char generic base64 favicon replaced by the 792-char branded one, plus apple-touch-icon → raw GitHub logo-512, theme-color #059669, and full OG/Twitter link-preview block (og:image → raw GitHub og-image.png) so WhatsApp/Telegram/Facebook show the branded card. index.html 450,305→421,386 raw (−28.9 KB), 164,889→142,041 gzip (−22.8 KB); budgets pass. Structural checks (favicon <5 KB, og: 8, twitter: 4, scripts node --check OK) — jsdom harnesses not rebuilt for inert head tags. ⚠️ Deployment: paste index.html + New version deploy (Code.gs unchanged) |
| 3.42 | 2026-11-27 | CPREC Nepal | **Official Aushadhi CPREC Nepal logo (`AUSHADHI LOGO.png`) wired across all surfaces (user request: "update logo"):** derived from the 2000×2000 master (`#1558a6` clinical cross + `#079b73` botanical leaf + `AUSHADHI / CPREC Nepal`, paper grain cleaned to pure `#ffffff`): `logo.png` (256×256 full lockup, 3.9 KB), `assets/logo-mark-128.png` (header cross+leaf mark, 974 B), `assets/favicon-64.png` (tab mark, 591 B), `assets/logo-512.png` (app icon, 9.2 KB), `assets/logo-profile-800.png` (circle-safe Gmail/Workspace avatar, 15.5 KB), `assets/og-image.png` (1200×630 link-preview card with full lockup + domain, 21.6 KB), `assets/mail-signature-banner.png` (1200×260 emerald banner updated with left logo badge, 11.8 KB); `index.html` updated in all 3 inline logo slots — `<head>` favicon (788 chars), sticky header 40×40 badge (`bg-white` cross+leaf mark, 1,300 chars, replacing a leftover 30,960-char black-and-gold blob), and login/auth hero card (`w-32 h-32` white card with full lockup, 5,148 chars, replacing the second 30,960-char legacy blob). `index.html` 421,386→365,989 raw (−55.4 KB), 142,041→98,748 gzip (−43.3 KB); jsdom e2e 12/12 + structural & syntax checks pass. ⚠️ Deployment: paste `index.html` + New version deploy (repo-hosted OG/apple-touch/signature-banner PNGs update automatically on merge) |
| 3.43 | 2026-11-27 | CPREC Nepal | **Single support/sender address `support@aushadhi.cprecnepal.org.np` (user: "now using support@aushadhi.cprecnepal.org.np"):** `Code.gs` keeps the owner's sender and adds `SUPPORT_EMAIL_` + `brandMailOpts_(inner)` used by both OTP and approval mails — `from` is set only when the address is a verified Gmail "Send mail as" alias (otherwise omitted so OTP never fails with *Invalid argument: from*), `replyTo` always support; restored v3.37–v3.39 footer (no bare domain, `Support:` mailto with the new address) and v3.38 `brandSignOff_()` that the direct `main` edit had dropped. Replaced retired `support-aushadhi@cprecnepal.org.np` in `index.html` (header + sign-in help), `docs/mail-signature.html`, `docs/mail-preview.html`, `docs/logo-script.md`, `docs/mail-setup.md` (chosen address + sender section rewritten) and redrew the contact line of `assets/mail-signature-banner.png`. ⚠️ Deployment: paste `Code.gs` + `index.html`, New version deploy; re-paste Gmail signature from `docs/mail-signature.html` |
| 3.44 | 2026-11-27 | CPREC Nepal | **Logo hosted on our own domain (user: "can we host this logo also in our domain from github?"):** all brand assets now have URLs on `https://aushadhi.cprecnepal.org.np/…` (list in new `docs/brand-assets.md`). Added `assets/logo-1024.png` (hi-res full lockup, 27 KB) and root `favicon.ico` (16/32/48/64). `worker/worker.js` now serves `/favicon.ico`, `/logo.png`, `/assets/*.(png|ico|jpe?g|webp|svg)` byte-for-byte from GitHub `main` with correct `content-type` + 1 h cache (GET/HEAD only; everything else still proxied to Apps Script); repo `CNAME` + GitHub Pages also publish the same paths. `index.html` `apple-touch-icon` / `og:image` / `twitter:image` and the Gmail signature banner switched from `raw.githubusercontent.com` to the domain. Worker unit test (8 checks, incl. byte-identical PNG and 404 passthrough) passes. ⚠️ Deployment: redeploy Worker (if the domain is attached to it), paste `index.html` + New version deploy, re-paste Gmail signature |
| 3.45 | 2026-11-27 | CPREC Nepal | **SVG Tiny PS logos (user: "SVG Tiny PS file"):** vectorised the master `AUSHADHI LOGO.png` into BIMI-profile SVGs — `assets/logo-mark-bimi.svg` (cross + leaf, 1.4 KB, recommended BIMI logo) and `assets/logo-bimi.svg` (full lockup, 11 KB). `version="1.2" baseProfile="tiny-ps"`, `<title>`, square 512 viewBox, white background, circle-safe, no raster/script/font/external refs; cross as exact rects, leaf/vein/lettering potrace-traced. Both validate against the BIMI Group SVG-PS RelaxNG schema (negative control rejected). Generator `tools/make-bimi-svg.py` (reproducible, byte-identical rerun). Served at `https://aushadhi.cprecnepal.org.np/assets/*.svg` (Worker + Pages). `docs/brand-assets.md` gains SVG rows + BIMI TXT record and DMARC/VMC prerequisites |
| 3.46 | 2026-11-27 | CPREC Nepal | **Default mail signature on automated emails (user: "add the default Mail signature assigned avoiding profile issues"):** `brandSignOff_()` now renders the support mailbox's assigned Gmail signature (Warm Regards, hosted banner `assets/mail-signature-banner.png` 200×43, *Aushadhi License Hub - Support Team*, B.Pharmacy License Exam Preparation · CPREC Nepal, 🌐 site link · ✉ support mailto; red italic Times New Roman, left rule) on OTP + approval mails; plain-text bodies end with `SIG_PLAIN_`. Embedded in `Code.gs` rather than read from Gmail — GmailApp never appends signatures and the Gmail API route would need the Advanced Gmail service + new OAuth scopes/re-consent. Sender display name set to the alias's assigned name `Aushadhi License Hub - Support Team` so automated and manual support mail show the same sender. Node harness: alias/from, name, replyTo, HTML + plain signature, and no-`from` fallback all pass. ⚠️ Deployment: paste `Code.gs`, New version deploy |
| 3.47 | 2026-11-27 | CPREC Nepal | **Pre-launch security & correctness audit (user: "remake from starting checking every line and fix everything"):** `Code.gs` — CRITICAL: `addAdminUser` now requires the super-admin's live token (previously the super-admin email alone created admins → full takeover); `verifyCode` rejects empty secrets and never matches empty stored passwords/codes (""==="" login bypass), OTP codes are one-time (cleared on success), 5 wrong tries → 15-min lock via CacheService and the guessed-at code is burned; `saveScore`/`applyReferral` require a valid session, referrals limited to one per account, case-insensitive codes, empty code rejected; emails trimmed + lower-cased and matched case-insensitively everywhere; formula-injection guard `safe_()` on every user-written cell (registration IP/location/referral, profile, scores, logs, MCQs — also fixes questions starting with - + = being mangled), `txt_()` keeps passwords/phones as text (all-digit passwords now log in, phone leading zeros kept); avatar MIME whitelist + base64 check; `addAdminUser` validates email/role/password (≥6), updates existing rows instead of duplicating and fixes Count/Blocked column order; catch-block no longer depends on `sendJSON`. `index.html` — stored-XSS fixes: `esc()` on every server/sheet value rendered via innerHTML (admin pending list IP/location, user names/roles, history, filters, resources, quiz/review text, toasts), `safeImg()` for avatars, inline onclick args moved to `data-*` attributes; `saveScore` sends the token; password logins / password changes / admin creation go as POST (never in URLs). `worker/worker.js` — POST→302 continues as GET (Apps Script doPost echo). New `tests/` (backend 52 checks on a Sheets/Gmail mock, worker 3, frontend jsdom 15) — all pass. No new OAuth scopes. ⚠️ Deployment: paste `Code.gs` + `index.html`, Deploy → Manage deployments → New version |
| 3.48 | 2026-11-27 | CPREC Nepal | **QA inspection remediation (user: "check and do needful" + QA_Inspection_Report_Aushadhi.pdf, F-01…F-15):** `privacy.html` + `terms.html` published; registration requires acceptance (front end checkbox incl. 18+/guardian + backend `acceptTerms=yes`; consent stamp in `PendingRequests` col G `TermsAccepted`); referral disclosure; no-cookie storage notice. `Code.gs` — admin 2FA: admin password login returns `otpRequired` and emails a 10-min code, code-only login refused for admins with a password (`adminAuthInfo_`; password-less admins keep OTP-only to avoid lockout); Create Admin needs a fresh `sendAdminActionCode` code (cache `aotp_`, single use, 5 tries); sign-in codes expire 10 min (`otpsent_` cache; approval codes 7 days); password policy 8+ letters+digits; `getMCQs` requires a session; new `AuditLog` sheet via `audit_()` (addMCQ/deleteMCQ snapshots, create/update account, approve, block, publish/delete PDF); `APP_VERSION_` in diagnose. `index.html` — CSP/referrer meta + anti-framing (skipped on Google hosts), footer (© year, legal links, changelog, version, `SITE_CONTACT`), support email wraps, quiz "All" capped at `QUIZ_MAX`=100 with unseen-first rotation (`mcq_seen_<email>`), per-page canvas + per-slide watermark (email · date), admin OTP modal step, Create Admin confirmation prompt, prefetch only with stored session. `worker/worker.js` — HSTS, CSP, XFO SAMEORIGIN, nosniff, Referrer/Permissions-Policy, HTTP→HTTPS 301, serves legal pages/CHANGELOG. `CHANGELOG.md`, `docs/qa-remediation-v3.48.md`. Also fixed: the registration referral field (and now the terms block) was hidden in Register mode because the toggle was inverted. Tests: backend 73, worker 7, frontend 31; CSP verified in headless Chromium (no violations; pdf.js, blob worker, JSZip load). **Owner actions:** tick Pages › Enforce HTTPS; set passwords for both super admins; fill `SITE_CONTACT`; legal review of policy text; paste `Code.gs` + `index.html` → New version. |
| 3.49 | 2026-11-27 | CPREC Nepal | **Privacy/security/smoothness (user recommendations list; ask_user: remove public banks + rewrite history):** removed `mcqs.xlsx`/`mcqs-npc.csv`/`mcqs-npc.json` (masters in private Drive, SOP-23/25 updated), `.gitignore`; history purged with git-filter-repo (also old `pdfs/`). `Code.gs` — `tryLock` result checked (`READ_ONLY_TYPES_` allowlist, writes get `{busy:true}`); `purgeOldLogs_` retention (CodeBackups 30 d, DeniedLogins 90 d, UserActivity 180 d, Pending IP/location blanked 90 d; 6 h throttle `purge_ts`); admin TOTP (verify col U `TotpSecret`, `totpSetup`/`totpConfirm`/`totpDisable`, replaces emailed code at password login + Create Admin, replay blocked); self-service `exportMyData`, `removeMyReferral`, `requestAccountDeletion` + `deleteMyAccount` (admins blocked; AuditLog targets pseudonymised to `sha256:`); `getProfile.totpEnabled`. `index.html` — Settings privacy card + authenticator card, quiz autosave/Resume (`mcq_quiz_<email>`, 7 days), offline score queue (`mcq_pending_scores`, flushed on dashboard/`online`), API timeouts, busy spinners, PWA manifest + `sw.js` (network-first, skips query-string/API). `worker/worker.js` — 60 s upstream timeout → 504 JSON, `no-store` on API replies. `privacy.html` v1.1 (retention table, self-service rights, local storage items). Tests: backend 97, worker 10, frontend 42. **Owner actions:** paste `Code.gs` + `index.html` → New version; redeploy Worker; admins enrol authenticator in Settings; ask GitHub Support to purge cached `refs/pull/*`. |
| 3.50 | 2026-11-27 | CPREC Nepal | **Login smoothness (user: "check login page to function smoothly login with code and password"):** `index.html` — fixed inverted `btn-toggle-method` (password group was hidden in password mode → password login impossible); OTP modal gains `otp-hint`, `btn-otp-resend` (60 s countdown; admin resend re-runs the password step), `btn-otp-cancel`, Esc, digits-only `input-otp` (inputmode numeric, autocomplete one-time-code, auto-submit at 6, cleared on wrong code); helpers `openOtpModal`/`closeOtpModal`/`startResendCooldown`/`finishLogin`; Enter submits; `btn-toggle-pw` show/hide; autocomplete hints; email format check; `api()` retries `busy` replies twice (new inner `apiOnce`). `Code.gs` — `sendCode` throttle only while a code is outstanding and returns `cooldown`+`wait` (app opens the dialog); codes accept spaces/dashes; passwords tolerate leading/trailing spaces. Tests: backend 103, worker 10, frontend 42, new `tests/login.e2e.cjs` 32; checked in headless Chromium at 390 px. **Owner action:** paste `Code.gs` + `index.html` → New version. |
| 3.51 | 2026-11-27 | CPREC Nepal | **Hardening (user: "all" remaining recommendations):** `Code.gs` — password hashing `pwHash_`/`pwCheck_`/`isPwHash_` (`h1$200$salt$hex`, HMAC-SHA256; legacy plain text upgraded on sign-in + `migratePasswords_(10)` in the 6 h maintenance run; every write path hashes: updateProfile, approveUser, addAdminUser); central session gate before endpoints (sign-in time col L; users 30 d, admins 24 h → `sessionExpired`, tokens wiped in both sheets; sessions without a sign-in time start the clock); `diagnose`/`setupSheets` full report admin-only; `scanUpload_` at `uploadPdfFinalize` (magic bytes, PDF active-content markers incl. #xx-escaped names, PPTX central-directory names; rejected chunks deleted + `rejectUpload` audit); `getMCQs` prepends `STUDY_SETS_DATA_` from new **`StudySets.gs`**; email shell footer "Support:" line and signature site link removed. `index.html` — STUDY inline block removed (378→225 KB), skeletons (`skelRows`), v3.51. `tools/inline-assets.py` idempotent markers + writes `StudySets.gs`. `privacy.html` v1.2. `docs/email-authentication.md` (DMARC/DKIM options). Tests: backend 134, worker 10, frontend 46, login 32. **Owner actions:** Apps Script → paste `Code.gs` + `index.html`, **add a script file `StudySets` with the contents of `StudySets.gs`** → New version. |
| 3.52 | 2026-11-27 | CPREC Nepal | **Fix "Network Error" at Verify (user report: computer, aushadhi.cprecnepal.org.np, after entering code/password):** the browser blocked the reply to the cross-site POST (code/password) although Apps Script had processed it (code consumed). `Code.gs` — `doGet`/`doPost` → `ridHandle_` caches each reply that has a `rid` (16–40 hex chars; key bound to email) for 300 s; inside `handleRequest`, once the lock is held, a repeated rid returns the cached reply, or waits up to 6 s on `PENDING`; busy replies are never cached. `index.html` — `apiOnce` adds `rid` (`newRid`) to small POSTs; on a POST failure it repeats by GET with the same rid and sets `postBlocked` (sessionStorage `mcq_post_blocked`), so later small requests skip POST; uploads stay POST; offline/unreachable messages. Reproduced in Chromium with web security enabled (the sparticuz package passes `--disable-web-security` by default; tests now filter it out): v3.51 → "Network Error"; v3.52 → signed in. Tests: backend 144, worker 10, frontend 46, login 36. **Owner action:** paste `Code.gs` + `index.html` → New version. **Note:** if a browser blocks POST replies, large uploads (avatar, PDF/PPTX) can't fall back to GET. Upload from the Apps Script /exec page, or route the domain through the Cloudflare Worker (same-origin, so no CORS). |
| 3.53 | 2026-11-27 | CPREC Nepal | **Authenticator QR (user: "make a button to generate a qr code"):** `index.html` — `btn-totp-qr` + `totp-qr-box`/`canvas#totp-qr`; `loadQrLib` (sources `vendor/qrcode.min.js` → raw.githubusercontent fallback, same pattern as pdf.js/JSZip), `drawQr` (auto version, ECC M, 4-module quiet zone, black on white), `hideTotpQr` (clears canvas; called on new setup, hide, and `syncTotpCard`); `state.totpUri` is held only during setup. New `vendor/qrcode.min.js` (qrcode-generator 1.4.4, MIT, minified, unmodified). No backend change (`APP_VERSION_` stays 3.52). Tests: frontend 48, new `tests/qr.test.cjs` (jsQR round-trip). **Owner action:** paste `index.html` into Apps Script → New version (the domain site updates from GitHub automatically). |
| 3.54 | 2026-11-27 | CPREC Nepal | **Live quiz hardening (user: "yes please" to fixing PR #71's issues).** `worker/liveroom.mjs`: state in DO storage (`meta`, `q:NNNN`, `p:<sha256(email)>`), loaded in constructor via `blockConcurrencyWhile`; per-socket identity in attachments; timer = `alarm()`; `accept_` (testable post-upgrade step); first message `auth` → `verifySession_` (Apps Script `getProfile`; host also needs `diagnose` with `sheets`); host never scores; one socket per person (4001); `answer-ack` no longer reveals the answer; personalised `time-up`/`results`; reconnect catch-up (question + result); auto-wipe (results +30 min / empty +10 min / idle 3 h; unauthenticated socket closed after 20 s). `worker/worker.js`: ASSET_PATH + live-quiz.html/js/css, template, quiz-parser.js, xlsx-rows.js, `vendor/*.js`; `LIVE_CSP` for the page; `sw.js` (`SW_CSP`, connect-src 'self') + `manifest.webmanifest` served from repo now that PR #73 routes the domain through the Worker; `sw.js` cache → `alh-v3.54`. New `live-quiz.js`, `live-quiz.css` (Tailwind 3 compiled), `xlsx-rows.js`, `live-quiz-template.xlsx`; `live-quiz.html` rewritten without inline JS/CDNs (`<meta name="live-server">` for GitHub Pages hosting). `privacy.html` v1.3. Tests: live 19, xlsx-rows 6, quiz-parser 19, worker 23. **Owner action (when ready to use the live quiz):** `npx wrangler deploy` (creates the LiveRoom DO), then either route the domain through the Worker or set `live-server` in `live-quiz.html` to the workers.dev address. No Apps Script change. |
| 3.55 | 2026-11-27 | CPREC Nepal | **Live Quiz entry points (user: "I can't see live quiz options").** `index.html`: sidebar `<a id="btn-nav-live">` (all signed-in users) + admin-panel card `btn-admin-live` (`live-quiz.html#host`); hrefs rewritten to `https://aushadhi.cprecnepal.org.np/` when running on a google(usercontent).com host (in `updateUI`, next to `btn-nav-admin`). `APP_VERSION` 3.55. `live-quiz.html`: ← Dashboard link; `live-quiz.js`: non-admin-friendly "not available" message. Domain is on GitHub Pages again (owner re-created `CNAME`, commit 861d551), so the live quiz needs the Worker deployed **and** either `<meta name="live-server">` = workers.dev address or a Cloudflare route `aushadhi.cprecnepal.org.np/live/*` → Worker (DNS proxied). Tests: frontend 49. **Owner action:** none for the links (Pages updates automatically); Apps Script copy: paste `index.html` → New version. |
| 3.56 | 2026-11-27 | CPREC Nepal | **Live quiz wired to the production Worker (user shared the Domains screen).** `live-quiz.html`: `<meta name="live-server" content="https://pharmacprec-nepal.mthapaliya0512.workers.dev">`; meta CSP `connect-src 'self' wss://pharmacprec-nepal.mthapaliya0512.workers.dev` (was `wss:`). `worker/worker.js` `LIVE_CSP` connect-src gets the same host. `APP_VERSION` 3.56. Tests: worker 21 (live-server ↔ CSP sync). Worker verified serving `/live-quiz.html` at the workers.dev address. **If the Worker address ever changes:** update the meta, the meta CSP and `LIVE_CSP` together (the worker test fails otherwise). Keep the workers.dev **Production** toggle ON (Worker → Domains); `workers_dev = true` in `wrangler.toml` re-enables it on every deploy. |
| 3.57 | 2026-11-27 | CPREC Nepal | **Live quiz logo + UI polish (user: "keep logo here too and give a final touch to ui").** `live-quiz.html`: header uses `assets/logo-mark-128.png` (served by Pages and by the Worker's ASSET_PATH; `img-src 'self'` unchanged), card header links to `./`, `.page-bg`/`.card`/`.code-box` styles in the page `<style>` (style-src already allows inline), status dot via `#conn-badge::before` (no JS change), icons as inline SVG, footer with version + Privacy/Terms. `live-quiz.js`: answer-button classes only. `live-quiz.css` rebuilt: `npx tailwindcss@3 -c /dev/null -i <(printf "@tailwind base;@tailwind components;@tailwind utilities;") --content live-quiz.html,live-quiz.js --minify`. `APP_VERSION` 3.57. Checked in Chromium (desktop + 390 px): role, host lobby/room/leaderboard, join, question. No owner action. |
| 3.58 | 2026-11-27 | CPREC Nepal | **Fix: v3.57 live-quiz layout broken in the owner's browser (new HTML + cached old `live-quiz.css`).** Reproduced locally by serving the v3.54 CSS for `/live-quiz.css`. `live-quiz.html`: `?v=3.58` on `live-quiz.css`, `vendor/jszip.min.js`, `xlsx-rows.js`, `quiz-parser.js`, `live-quiz.js` (the SW already skips URLs with a query, so they go straight to the network/HTTP cache under a new key); SVG icons get width/height attributes. `worker/worker.js` `serveAsset_`: upstream URL keeps `url.search` so the Cloudflare edge cache (cacheTtl 3600, keyed by URL) is busted per release. **Release rule:** bump `APP_VERSION` in `index.html` **and** every `?v=` in `live-quiz.html` (worker test enforces it). Tests: worker 23. No owner action. |
| 3.59 | 2026-11-27 | CPREC Nepal | **Premium access codes (offline sales).** `Code.gs`: sheets `AccessCodes` (CodeHash, Hint, Type, Seats, Used, Days, Scope, Label, CreatedBy, CreatedAt, RedeemBy, Status), `Redemptions` (one row per scope; days stack on unexpired access), `PremiumContent` (Type set/material/live, Key `subject \|\| college` / PdfLibrary Id / `live`). Codes `ALH-XXXX-XXXX-XXXX` stored as `sha256("alh-access:"+normalised)`, shown once. Endpoints `redeemAccessCode` (5 fails → 15 min lock), super-admin `generateAccessCodes` / `listAccessCodes` / `revokeAccessCode` / `getPremiumConfig` / `setPremium`. `getProfile` adds `access`, `accessAdmin`, `premium`, `liveLocked`; `getMCQs` returns `locked` sets; `getPdfLibrary` flags `premium`/`locked`; `getPdfChunk` refuses locked material. Admins bypass every gate. `worker/liveroom.mjs`: non-host players with `liveLocked` are refused (4003). `index.html`: Premium access card, 🔒 sets/materials/Live link, Admin → Access codes (create, copy/CSV, list, cancel, premium toggles); a failed profile refresh keeps the known profile. `?v=3.59` on live-quiz assets. Tests: backend 185, frontend 69, live 20, worker 23. |
| 3.60 | 2026-11-27 | CPREC Nepal | **Fix: premium content open on the student side.** `index.html`: the page-load `getMCQs` prefetch is tagged `forEmail` and only used when it matches the account signing in; `hardResetSession` nulls it; `cacheClear` also removes `mcq_cache_mcqs` (old persisted prefetch copy) and `mcq_cache_locked`. Locked sets are removed from server + bundled sources (`dropLocked`, `setKeyOf`); the bundled count fills `count:0` locks; locks are cached for the instant path. Premium content lists bundled sets. Cancel-code asks whether to also remove access. `Code.gs`: `getMCQs` also reports premium keys with no server questions (`count:0`); `getPremiumConfig` keeps them; `revokeAccessCode removeAccess=1` sets matching unexpired Redemptions ExpiresAt to now (returns `ended`, audited). Tests: backend 194, frontend 74. |
| 3.61 | 2026-11-27 | CPREC Nepal | **Access codes discoverability.** `index.html`: sidebar `btn-nav-access` (super admins) → Admin panel, scrolled to `admin-access-wrap`; `admin-access-note` for non-super admins; `btn-access-generate` no longer calls `confirm()`; `access-summary-line` live preview; `access-gen-status` inline result/error (outdated backend → paste Code.gs), result scrolled into view. `Code.gs` version 3.61 (no logic change). Frontend tests 80. |
| 3.62 | 2026-11-27 | CPREC Nepal | **Super admin added: manish.thapaliya@cprecnepal.org.np** (`isSuperAdmin` in `Code.gs`, `SUPER_ADMINS` + the admin-access note in `index.html`). `isAdmin` now also accepts a super-admin email with a valid Verify-sheet session; `verifyCode` returns role `Admin` for super admins. Tests: backend 200, frontend 81. |
| 3.63 | 2026-11-27 | CPREC Nepal | **Roles & blocking.** `Code.gs`: `isAdminRole_` (case/space-insensitive `admin`/`administrator`), `isBlocked_`, `adminRowOn_` (AdminSettings Status Inactive/Disabled/Blocked/Removed/Revoked switches the row off). `isValidUser`/`isAdmin` refuse blocked accounts; the central session gate ends a blocked session (clears token, `sessionExpired` + `blocked`). `toggleBlock` refuses super admins and self. `verifyCode` normalises role. `getProfile` returns `role`; the client follows role changes and shows the block reason (`lastAuthMsg`). Tests: backend 212, frontend 84. |
| 3.73 | 2026-12-05 | CPREC Nepal | **Clean addresses.** `index.html`: `ROUTES` map (step-auth → `/login`, panels → `/dashboard` `/settings` `/history` `/study` `/materials` `/admin`, `/quiz`, `/results`); `showStep`/`showPanel` push or replace the address (sign-in and results replace, menu clicks push); `popstate` reopens the page (quiz via *Resume quiz*, results only if shown, admin only for admins, signed-out → `/login`); `openStartRoute` opens a deep link after sign-in. Only on our domain and when not framed (`ROUTED`), so the Apps Script copy is unchanged. GitHub Pages: route pages `login.html` … `results.html` hand over to `/?route=<name>` (noindex, canonical /); `sw.js` (cache `alh-v3.73`) serves the app directly for those addresses. `assets/clean-url.js` tidies `/live-quiz.html`, `/privacy.html`, `/terms.html`; links, canonical and sitemap use the short form; robots `Disallow: /live-quiz`, `/tiktok-connect`. Worker: `/live-quiz`, `/privacy`, `/terms` and `assets/*.js` from the repo; `STATIC_CSP` allows `script-src 'self'`. Tests: `tests/routes.e2e.cjs` (21), frontend +8, worker +3. |
| 3.74 | 2026-12-06 | CPREC Nepal | **Live Quiz in the dashboard.** `index.html`: `#panel-live` holds an iframe of `/live-quiz?embed=1`, loaded on first open and kept loaded so a room survives menu changes. Its height follows the content via `ResizeObserver`. Route `/live` (`live.html` route page, `sw.js` ROUTE, cache `alh-v3.74`). Opening it is gated by `canOpen`: own domain only, not while `liveLocked`. `btn-nav-live` / `btn-admin-live` point to `/live` and `/live#host`, and the hash is passed to the frame. CSP `frame-src 'self'`. `assets/live-embed.js`: when framed by the same host it adds `html.embed`, which hides the page's logo, Dashboard button and footer, and makes links open with `target=_top`. When opened on its own on the site, it goes to `/live` (`?standalone` keeps the old page; the Worker host is unchanged). `live-quiz.js`: a `hashchange` handler switches to `#host`/`#join` unless a socket is open. Worker `STATIC_CSP` `frame-ancestors 'self'`. Tests: routes +7 (28), frontend Live link check updated. |
| 3.75 | 2026-12-06 | CPREC Nepal | **Admin sub-pages.** `index.html`: each admin block carries `data-sub` (overview / users / questions / library / codes). `adminSub` + `ASUB` titles; `subOf` / `pathOf` map `/admin/<sub>` ↔ panel-admin; `showAdminSub()` switches blocks without reloading admin data when the panel is already open; `paintAdmin()` sends ordinary admins from `codes` to the overview. Sidebar `#admin-sub` is built in JS (the codes item keeps the id `btn-nav-access`), and the Admin button opens the overview. Sidebar items share the `.nav-btn` class (CSS in the custom style block, svg attributes moved to CSS, −2.4 KB). `markNav()` highlights the open page (`.nav-btn.on`; none during a quiz). Route pages `admin/{users,questions,library,codes}.html` + `admin/index.html` (in case the host redirects `/admin` → `/admin/`); `sw.js` ROUTE includes the sub-paths, cache `alh-v3.75`. Long comments shortened (−1.5 KB) to stay under the 290 KB budget. Tests: routes +12 (40). |
| 3.76 | 2026-12-06 | CPREC Nepal | **Export fix.** `exportMyData` threw `RangeError: Invalid time value` (→ "Server error") on any date cell holding text: `new Date("13/12/2026").toISOString()`. New `isoOrText_()` returns ISO for real dates and the cell as written otherwise. Used by the export and by `listAccessCodes` (createdAt / redeemBy). `vr` falls back to `[]`. Client: on a server error the export button saves a partial device copy (profile without secrets + `state.history`, with a note). **Backend change: paste `Code.gs`, then Manage deployments → Edit → New version.** Tests: backend +2 (250), frontend +2 (138). |
| 3.77 | 2026-12-06 | CPREC Nepal | **Live Quiz on more networks.** Diagnosis: from outside (GitHub runner, script + real browser on the main site) the Worker/DO answered `hello` → `auth-failed` normally, and no blocking headers were found; the failing users' networks block `*.workers.dev`. `wrangler.toml` `routes`: `aushadhi.cprecnepal.org.np/live/ws*` (zone `cprecnepal.org.np`) → the Worker, so only the socket path leaves GitHub Pages. `live-quiz.js`: `WS_BASES` = [own domain (on *.cprecnepal.org.np), `meta live-server`]; it falls back to the next address when a socket closes before any message, and keeps the address once a room has answered. The dead-end text is replaced by "Could not connect … (code N) … try mobile data". The admin-only wrangler hint is removed. CSPs (page meta + Worker `LIVE_CSP`) allow `wss://aushadhi.cprecnepal.org.np`. New `tools/live-probe.mjs`, `tools/live-probe-browser.cjs` (also with `BLOCK_WORKERS_DEV=1`) and workflow `live-probe.yml` (manual, plus pushes touching the worker/probe; the result is shown as annotations). Tests: `tests/live-client.e2e.cjs` (9), CI step added. |
| 3.72 | 2026-12-05 | CPREC Nepal | **TikTok daily post.** `tools/tiktok-post.mjs`: ffmpeg turns `today.png` into a 12 s 1080×1920 H.264/AAC video (blurred backdrop, silent track); TikTok Content Posting API, `FILE_UPLOAD` in one chunk; `TIKTOK_MODE` inbox (`/v2/post/publish/inbox/video/init/`, default) or direct (`/v2/post/publish/video/init/` after `creator_info` privacy check, caption ≤ 2,200); polls `status/fetch`; never twice a day (`today.json` `tiktok.publishId`); OAuth refresh with the login stored AES-256-GCM-encrypted (key = SHA-256 of the client secret) as `tiktok-state.enc` on the daily-post release, saved before the upload so a rotated refresh token is never lost; 19-digit post ids kept as text. `tiktok-connect.html` + `assets/tiktok-connect.js` (Login Kit web, state check, code removed from the address bar, no referrer, strict CSP) and workflow `tiktok-connect.yml` (code → login, or check). Daily workflow: TikTok step, *Where to post* choice, `today.mp4` on the release. Admin card: *TikTok video* button. Privacy policy 1.4 §11. Docs: `docs/TIKTOK-AUTOPOST.md`, SOP-27 §19. Tests: `tests/tiktok-post.test.mjs` (11). |
| 3.71 | 2026-12-05 | CPREC Nepal | **Menu on during quizzes.** `#step-quiz` and `#step-results` are moved into `#dashboard-content` at start-up. `showStep` keeps `#step-dashboard` visible with `.quiz-mode`, which hides the panels; on phones `order:2` puts the aside after the quiz. `showPanel` leaves a running quiz (stops the timer and saves progress), and Resume restores it. `btn-start-quiz` asks before replacing a quiz in progress. Tests: frontend 128. |
| 3.70 | 2026-12-05 | CPREC Nepal | **QA report QA-AUDIT-ALH-2026-12 fixes.** `finishQuiz` always shows `step-results` (F-01); `#btn-q-exit` added; demo kept in `sessionStorage` `alh_demo` (F-13); viewport zoom (F-03); `:focus-visible` ring with the global `outline:none` removed (F-04); `.option-card` buttons with `aria-disabled` / `aria-pressed`, sr-only state, `#q-live`, focus kept (F-05); AA palette `--accent #047857`, `--fg-muted #475569` (F-06); toasts max 2, × button, below the header on mobile (F-10); dark palette removed (F-11); 180 px apple-touch-icon (F-14). Cloudflare actions (F-02 Zaraz Pixel, F-07/F-08 headers, F-09 cache purge) in `docs/qa-remediation-v3.70.md`. Tests: frontend 126. |
| 3.69 | 2026-12-04 | CPREC Nepal | **SEO and install polish.** Meta description, canonical and JSON-LD `EducationalOrganization` in `index.html`; description and canonical in `privacy.html` / `terms.html`; `noindex` on `live-quiz.html`. New `robots.txt`, `sitemap.xml` and `404.html` (strict CSP, `email_off`). Manifest gains `assets/icon-192.png`, `assets/icon-maskable-512.png`, `id`, `lang` and `categories`. Avatar `alt`. |
| 3.68 | 2026-12-04 | CPREC Nepal | **Email addresses visible again behind Cloudflare.** `privacy.html`, `terms.html` and `index.html` wrap the body in `<!--email_off-->…<!--/email_off-->`, because Cloudflare Email Obfuscation's decoder is blocked by the page CSP. New CI workflow `tests.yml` (all suites plus an `index.html` inline-assets sync check). |
| 3.67 | 2026-12-04 | CPREC Nepal | **Daily Facebook post — fully automatic + complete SOP; NPC set corrections.** `mcqs-npc-data.js` (re-inlined into `index.html`): the growth-phase question's options are fixed and many spelling and botanical names corrected, with no answer keys changed — mirror these edits in the private master. `actions/upload-artifact@v7`. `publish()` posts once per date (`--force` / *Post again* to repeat) and comments yesterday's answer (`pages_manage_engagement`). `fbCreds` cleans pasted secrets. `pageToken` detects a personal token and uses the Page token from `me/accounts`, with a warning; a repeat run still checks the token. Facebook errors appear as run annotations and `postError`. New `docs/SOP-DAILY-FACEBOOK-POST.md` (full SOP) and `docs/FACEBOOK-AUTOPOST.md` (Annex A). Tests: daily-post 11. |
| 3.66 | 2026-11-27 | CPREC Nepal | **Daily Facebook post.** `tools/daily-post.mjs`: seeded daily rotation of the public NPC set (dated overrides from `social/daily-questions.json`; `--prev today.json` for exact answer reveal), 1080×1350 PNG rendered with puppeteer-core (logo embedded, text escaped, auto-shrink for long questions), caption with yesterday's answer, `postToFacebook` (Graph API v21.0 `/{page}/photos`, multipart). Workflow `daily-facebook-post.yml` (cron 01:15 UTC, manual dispatch with date/post), publishes to release `daily-post`, artifact 30 days, posts when `FB_PAGE_ID`/`FB_PAGE_TOKEN` secrets exist. Admin panel card with preview + download links. Tests: `tests/daily-post.test.mjs` (8), frontend 116. |
| 3.65 | 2026-11-27 | CPREC Nepal | **Many users + student features + stats.** `Code.gs`: Reads in `READ_ONLY_TYPES_` skip the script lock; `lockForWrite_` takes it briefly only for session clean-up. · Per-request memo of the EmailVerifications/AdminSettings reads, dropped on any write. · `mcqBank_` caches the parsed bank in CacheService (chunked, 5 min; key = generation from addMCQ/deleteMCQ + row/col counts). · `getMCQs` returns `ver` and answers `{same:true}` when the client's `ver` matches. · `saveScore` clamps the score/total and recomputes the percentage; total 0 is refused. · New: `getLeaderboard` (7-day points, masked names, hashed ids, cached 5 min), `setLeaderboardPref` (col V) and `getStats` (super admin, cached 5 min, `fresh=1`). `index.html`: Exam mode (`beginQuiz`, `startQuizTimer`, `finishQuiz(auto)`). · My Study panel (bookmarks / mistakes in localStorage per account, progress from history, leaderboard). · Admin Usage & sales card. · `mcqReq` bank versioning; busy retry ×3 with jitter. · `loadHistory` keeps the list on failure; real subject/set in saveScore. |
| 3.64 | 2026-11-27 | CPREC Nepal | **Access codes master switch + super admin protection.** `Code.gs`: `premiumRaw_` (reads the PremiumContent row `codes / enabled`; no row = ON) and `premiumCfg_` (empty config while OFF, so every gate opens). `setPremium kind=codes`; `getPremiumConfig.enabled`; `getProfile.codesEnabled`; `redeemAccessCode` refused while OFF; `forceLogout` refuses super admins; `getUsers` flags `superAdmin`. `index.html`: `codes-switch` card (`renderCodesSwitch`), Premium access card hidden while OFF and for admins/super admins, no Block/Force Logout buttons on super admins or yourself. Tests: backend 227, frontend 93. |

---

*For backend or question-bank issues, contact the CPREC Nepal administrator at **support-aushadhi@cprecnepal.org.np**. For user-facing issues, follow Section 9 (Troubleshooting) first.*
| 3.78 | 2026-12-06 | CPREC Nepal | **Live Quiz UI + private leaderboard + social links.** `worker/liveroom.mjs`: per person `correct`/`wrong`/`missed` (unanswered, counted in `timeUp_`)/`streak`/`lastPoints`, reset in `handleStart_`; socket attachment keeps `admin` (from `getProfile.accessAdmin`, now also used to skip the diagnose call for hosts); `boardFor_(ranked, viewer)` builds `{rank,name,you,score,correct,incorrect}` per viewer (names only for host/admin, own row for a student); `notify_` strips names from participant-joined/left for students; time-up adds `total`, `dist`, `answeredCount`, `players`, `yourPoints`, `yourStreak`, `yourStats`; results add `total`, `yourStats`. `live-quiz.html/js`: progress bar + dots + "Question X of N", SVG timer ring, colour option tiles, keyboard answers, answer spread, points pop + streak, HUD, results ring "X of N correct", podium, table leaderboard (no Player column for students), host live question view, confetti (off with reduced motion). `index.html` footer + JSON-LD `sameAs`: Facebook `share/1ZGyZuxVMQ`, TikTok `@aushadhi_license_hub` (comments shortened to stay under the 290000-char cap); privacy/terms footers. Tests: live.test (privacy, counts, dist, streak), live-client.e2e (21), frontend.e2e (social links). Worker deploys via Workers Builds; no Apps Script change needed. |
| 3.79 | 2026-12-06 | CPREC Nepal | **Scheduled live quizzes + share links + automatic run.** `worker/liveroom.mjs`: `schedule`/`unschedule` messages (`handleSchedule_` validates 30 s–60 days, stores questions, meta `scheduledAt/title/auto/revealMs/listed/code`), `begin_()` shared by Start and the alarm, alarm starts the quiz at `scheduledAt` and advances after `revealMs` (`nextAt`, time-up `nextInMs`), `keepUntil_` + `removeSocket_` never expire a scheduled/self-running room early, `joined.schedule`; index object `__index__` (`indexFetch_` put/remove/list, past entries dropped) kept in sync on schedule/start/cancel/wipe; room code from the socket URL (`accept_(ws, role, code)`). `worker/worker.js`: `GET /live/ws/upcoming` (under the own-domain route), CORS for our origin only; LIVE_CSP + page CSP allow `https://…workers.dev` for the fallback read. `live-quiz.html/js`: Start now / Schedule for later, title, date-time, listed, auto-advance + reveal time, schedule card with countdown, Start now / Cancel / Close, share row (copy, Web Share, WhatsApp, Viber, Facebook, Google Calendar, .ics), student waiting room countdown, Upcoming list (Join/Link/Calendar/Manage), "Next question in N s", `live_hosted` (link-only quizzes per browser), `live_join` share-link hand-off. `index.html`: `?join=` → `localStorage.live_join` + open Live. `assets/live-embed.js` keeps `?join=`. Tests: live.test 25, live-client 42, routes 44, worker (upcoming). No Apps Script change. |
| 3.80 | 2026-12-06 | CPREC Nepal | **Guest join with the share link (full name + email).** `worker/liveroom.mjs`: `meta.allowGuests` (set by host `settings {allowGuests}` or `schedule {allowGuests}`); `handleGuestAuth_` (participant only; name 2–60 with a letter, email format, device `key` 16–64; seat `sha256('guest:'+email)`, stores name/email/`keyHash`; a different key for the same email is refused); account and guest sign-in share `admit_()`; host/admin board and roster rows add `guest`/`email`; host `results` up to 2000 rows. `live-quiz.html/js`: `#guest-view` form, `live_guest` (name/email/key) in localStorage, reload-rejoin as guest, guestsClosed → sign-in, "Allow guests" tick (default on) + room switch, guest badges/emails, **Download results (CSV)** with formula-safe cells. `live.html` + `index.html`: signed-out `?join=` → `/live-quiz?standalone&join=` unless `&signin`. Privacy v1.5, Terms v1.1. Tests: live.test +4 (29), live-client +12 (54), routes +5 (49). |
| 3.81 | 2026-12-06 | CPREC Nepal | **Manage live quizzes from anywhere.** `worker/liveroom.mjs`: index entries carry `state` (scheduled/live/done), `until`, `listed`, `allowGuests`; rooms put on schedule/begin/end/settings and remove on unschedule/wipe; `/index/list?all=1` for admins, public list unchanged; co-host for a second admin (`hostOnline_` = any host socket; `host-left`/`host-back` only on the last/first host). `worker/worker.js`: `POST /live/ws/manage` (Apps Script session, admin only). `live-quiz.js/html`: admins' list (live → upcoming → finished; badges; Manage / Manage (live) / Results), `manageRoom()`, `#btn-host-list`, 30 s refresh, newest-call-wins rendering, fallback to public + `live_hosted`. Confirmed: `/live/ws` forwards the original request (with `?room=`) to the room. Tests: live.test 31, live-client 60, worker +5. |
| 3.82 | 2026-12-06 | CPREC Nepal | **Scheduled and live quizzes shown to everyone.** `worker/liveroom.mjs`: index state `open`; `settings {listed, title}`; `indexSync_()`; public list = listed live/open/upcoming with `state`, ordered live → open → scheduled; `unschedule` unlists; `joined` adds `title` (+`listed` for host). `live-quiz.html/js`: title + list tick for both modes, `#room-listed` switch, Live now / Open badges for students. `assets/live-now.js` + `index.html` (`#live-now` card on the dashboard, `?v=` script tag; menu badge "● LIVE"). `sw.js`: no caching of `/live/ws*`. Tests: live.test 33, live-client 74. |
| 3.83 | 2026-12-06 | CPREC Nepal | **Google sign-in (user: "enable google account login too").** `Code.gs`: `GOOGLE_CLIENT_ID_` + Script Property `GOOGLE_CLIENT_ID` override (`googleClientId_()`); new `type=googleSignIn {credential, register?, acceptTerms?, termsVersion?, referralCode?}`. It verifies the ID token via `UrlFetchApp` → `oauth2.googleapis.com/tokeninfo` and checks `aud` = client ID, `iss` accounts.google.com, `exp`, `email_verified`, and one-time `jti` (cache `gjti_`, 1 h). Outcomes: approved user → `issueSession_` (activity "Login (Google)"; Google name fills a default name); admin → `pw2fa_` set + `sendAdminCode_` / TOTP → `otpRequired`; blocked → refused; pending → `pending`; unknown → `notRegistered`, or with `register=1&acceptTerms=yes` a `PendingRequests` row (Location "Google sign-in (email verified by Google)"). Refactor: `sendAdminCode_` and `issueSession_` are shared with `verifyCode`. `diagnose` reports `googleSignIn`. **New scope `script.external_request` (UrlFetchApp): the owner must authorise it on redeploy.** `assets/google-login.js`: loads GIS (`accounts.google.com/gsi/client`, popup, no auto-select), renders the button under `#btn-auth-action`, posts the credential (`api()` now POSTs `credential`), handles register/Terms, the admin OTP modal (resend hidden), and pending. It runs only on our domain with a client ID. `index.html`: CSP adds `https://accounts.google.com` to script/style/connect/frame-src; loads the script. Privacy v1.6. Tests: backend +24 (274), new `tests/google-login.e2e.cjs` (16, in CI). Setup: `docs/GOOGLE-SIGNIN.md`. |
| 3.84 | 2026-12-06 | CPREC Nepal | **Google sign-in on.** OAuth Web client `941488690765-qdp6f6uf1gc5tbpr15lciao1vgsp6kt2.apps.googleusercontent.com` set in `assets/google-login.js` (`GOOGLE_CLIENT_ID`) and `Code.gs` (`GOOGLE_CLIENT_ID_`). Version bump (asset `?v=3.84`, so cached copies without the ID are not served). Tests: backend reads the ID from Code.gs; google-login +1 (17). **Owner:** redeploy Apps Script and authorise `script.external_request`. |
| 3.86 | 2026-12-11 | CPREC Nepal | **Daily Facebook post — twice a day (#N.1 + #N.2).** `tools/daily-post.mjs`: two slots per day (morning 07:00 NPT, evening 17:00 NPT), each a different question from the shared NPC pool, labelled `#N.1`/`#N.2`; a continuous answer chain where each post comments the *previous* post's answer. The workflow fires on two crons (or a **Slot** input) and passes `--slot`. `today.json` now holds both slots (`1`/`2`), each with its `q`, `fbPostId`, `postedAt`, `answeredPrev` and `postError`; per-slot downloads `today-1.*`/`today-2.*` added (the latest slot still mirrors to `today.png`/`caption.txt`). Dedup is per slot and per date. SOP-27 updated (v1.3); `docs/SOP-DAILY-FACEBOOK-POST.md`, `docs/FACEBOOK-AUTOPOST.md`, `social/README.md` updated. Tests: `tests/daily-post.test.mjs` (13). |
| 3.85 | 2026-12-06 | CPREC Nepal | **Google sign-in → pending (user: "while logging in using google account, it should continue to other flow as pending").** `Code.gs` `googleSignIn`: an unknown email no longer returns `notRegistered`; it files the `PendingRequests` row at once (Location "Google sign-in (email verified by Google)", TermsAccepted `Yes · v… · ISO · continued with Google|ticked box`, referral kept) and returns `requested`. A UrlFetch failure returns `detail`, and a missing permission says the owner must run `authorizeGoogleSignIn`. Also adds the `authorizeGoogleSignIn()` editor helper. `assets/google-login.js`: always sends `register=1` + `termsVersion` (+ `acceptTerms` when ticked on the Register form, + referral), no Terms-box gate, hint under the button, pending shown as info and back to the sign-in form; `notRegistered` is still handled for older backends. Tests: backend 276, google-login 20. |
| 3.87 | 2026-12-13 | CPREC Nepal | **Live Class — the CPREC Nepal classroom embedded on `/class`; signed-in students auto-join.** `worker/worker.js`: `GET /class/config` (public settings), `GET /class/classes` (server-side read of the classroom's `/api/classes/upcoming`, 30 s edge cache), `POST /class/ticket` (Apps Script session → HMAC-SHA256 ticket: display name + pseudonym `pidOf_`, one room, 2 min, single use; `CLASS_ACCESS` everyone/signedin/premium; 503 until `LIVESTREAM_TICKET_SECRET` is set); the `/class` page gets its own CSP (`frame-src` = classroom) and delegates camera/microphone to that frame only — the app shell keeps them off. New `class.html` + `assets/live-class.js?v=3.87` (class list, room code, iframe, `postMessage` handshake `aushadhi-live`: ready → ticket / guest / ticket-error; status joined / waiting / error / left / ended). `index.html`: menu item **Live Class**; APP_VERSION 3.87 (`?v=` on every asset). Classroom side (`cprec-nepal/livestream` v1.8): `AUSHADHI_ORIGINS` frame-ancestors, `POST /api/token/aushadhi`, `GET /api/classes/upcoming`, embed handshake, same-name students get " (2)". Tests: worker +21, new `tests/live-class.e2e.cjs` (27). **Owner:** set the shared secret on both sides (SOP-28). No Apps Script change. |
| 3.88 | 2026-12-13 | CPREC Nepal | **On-demand Facebook posts and alarms.** Admin card can post a fresh question now, schedule one-time/daily/weekly in Kathmandu time, and cancel pending alarms. `worker/facebook-scheduler.mjs`: persistent Durable Object alarm queue, GitHub Actions dispatch only when due, checks active runs to serialize, retries failures. `/admin/facebook-posts`: admin-session gate. `tools/daily-post.mjs`: deterministic fresh question per occurrence, excludes today's regular slots and previous on-demand questions, idempotent retry ledger in `today.json`. Workflow receives `schedule_id`, runs Facebook-only, leaves scheduled TikTok behavior unchanged. Requires Cloudflare Worker secret `GITHUB_WORKFLOW_TOKEN` with repo Actions read/write; existing FB Page credentials stay in GitHub Actions secrets. Tests: scheduler alarm/time/dispatch/cancel/retry + fresh question selection. |
| 3.89 | 2026-12-13 | CPREC Nepal | **Notifications and Live Class UI update.** Admin composer supports one-time notifications to everyone, one account, or up to 100 selected accounts; selected recipients are normalized, deduplicated, validated as existing accounts, and written in a single locked batch. Live Class entry removed from main navigation, while direct page/backend remain. Notification body URLs use safe HTTP(S) links. APP_VERSION/diagnose: 3.89. |
| 3.90 | 2026-12-13 | CPREC Nepal | **Diploma/Bachelor program accounts.** Auth form selects Diploma or Bachelor for email, password, OTP, and Google sign-in. New registrations store the selected program in PendingRequests column H and, on approval, EmailVerifications column W; legacy accounts are assigned on first successful login and future sign-ins must choose the saved program. getProfile reports studyLevel. MCQ sheet `ProgramLevel` column (optional; blanks are shared) and Admin question form support Shared/Diploma/Bachelor tags; getMCQs filters tagged questions to the student's account while Shared/untagged questions stay common. Admins see all. Existing question bank is not auto-classified. APP_VERSION/diagnose: 3.90. |
| 3.91 | 2026-12-26 | CPREC Nepal | **Flyer editor + Canva hand-off.** New admin sub-page `/admin/flyer` (`index.html` ASUB/nav + `data-sub="flyer"` section + overview card, `admin/flyer.html` route page, Worker `appPath`, `sw.js` ROUTE, cache `alh-shell-only-v2`). `assets/flyer-editor.js` renders the poster on a <canvas> in four formats (1080x1350, 1080x1920, 1080x1080, 2480x3508) with editable copy, five accent colours, logo chip, LIVE badge, room-code card and a QR drawn locally from `vendor/qrcode.min.js`; **From live rooms** prefills the code from `/live/ws/upcoming`; exports PNG, layered SVG, JSON spec and the join link; drafts saved in localStorage. Canva: SVG upload needs no setup; `worker/canva.mjs` adds `/canva/status|auth|callback|design|logout` (OAuth authorization code + PKCE S256, state check, httpOnly SameSite=Lax cookies on Path=/canva, Secure except on the loopback dev origin, single-use refresh rotation, asset upload -> custom design -> `edit_url`, admin session re-verified server-side, 40-8000 px sides and 25,000,000 px^2 area enforced before any call, PNG/JPEG only, <=4.5 MB) and every route answers 501 {enabled:false} until `wrangler secret put CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET`. Tests: new `tests/flyer.test.cjs` (77: wiring + ?v=/APP_VERSION release rule + route regexes + editor under a DOM/canvas shim + **the tab mounted for real in jsdom against index.html** + jsQR decode of the drawn QR + mocked Canva chain + secret-leakage guards), added to CI. Pre-release browser fix: `#admin-flyer-wrap` shipped with `class="hidden"`, which `.hidden { display:none !important }` kept winning over `paintAdmin()`'s inline display, so the mounted editor was invisible — the class is gone (`showPanel('panel-admin')` always calls `paintAdmin()`), `mount()` clears its loading placeholder, each QR script attempt now has a 4 s deadline so a stalled load cannot block the first paint, and `layout()` only emits the QR layer when `window.qrcode` exists. APP_VERSION/diagnose: 3.91. Owner action: optionally create the Canva integration (scopes `asset:write`, `design:content:write`; redirect `https://aushadhi.cprecnepal.org.np/canva/callback`), set the two secrets, `wrangler deploy`; paste `index.html` into Apps Script as a new version. |
| 3.92 | 2026-12-26 | CPREC Nepal | **Flyer editor loads on `/admin/flyer`.** Shell asset references were relative (`assets/flyer-editor.js`), so on a two-segment route the browser requested `/admin/assets/flyer-editor.js`; that matched neither `appPath` nor an asset, fell through to the Apps Script proxy and came back **200 as HTML**, so `window.FlyerEditor` never existed and only the loading placeholder rendered. All same-origin references in `index.html` are now root-absolute — three deferred scripts, `['/vendor/pdf.min.js|qrcode.min.js|jszip.min.js']` lazy loaders, `/manifest.webmanifest`, `navigator.serviceWorker.register('/sw.js')` — and `assets/flyer-editor.js` requests `/assets/logo-1024.png` + `/vendor/qrcode.min.js` the same way. Also fixes Google sign-in and the live-now badge on every `/admin/...` sub-page and SW registration on deep-route first visits. `worker/worker.js` now returns **404 text/plain** for missing static-file extensions (incl. `.gs`, which is no longer proxied) instead of masking them as Apps Script HTML; `/CHANGELOG.md` added to the asset bundle via a `.assetsignore` exception (the footer has linked it since v3.48). APP_VERSION/diagnose: 3.92, SW cache `alh-shell-only-v3`. Tests: `tests/flyer.test.cjs` 82 (no relative `<script>`/`<link>` in the shell, flyer editor fetched from the root), `tests/worker.test.mjs` 68 (asset served, shell at /admin/flyer, CHANGELOG served, `/admin/assets/live-now.js` 404, `.gs` 404 not proxied); `google-login`/`live-client`/`frontend.e2e` assertions updated. Owner action: `wrangler deploy` and paste `index.html` + `APP_VERSION_` into Apps Script as a new version. |
