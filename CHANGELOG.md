# Changelog — Aushadhi License Hub (CPREC Nepal)

The running build number appears in the site footer (`vX.YY`), in `APP_VERSION`
(`index.html`) and `APP_VERSION_` (`Code.gs`, reported by `?type=diagnose`).
Full engineering detail for every release lives in the change log table at the
end of [`SOP.md`](SOP.md).

## Unreleased — AI tutor videos for TikTok + Facebook

- **AI Pharmacy Tutor lesson videos (free):** `tools/ai-tutor-video.mjs` turns one lesson into a narrated vertical video (1080×1920 for TikTok/Reels, optional 1080×1080 square for the Facebook feed) — question hook, explanation, answer reveal, exam tip, practice CTA. Lessons rotate from the public NPC pool (skipping that day's two Questions of the Day), the study notes, or custom lessons in `social/ai-tutor-lessons.json`.
- **Free voice, no paid service:** Microsoft Edge neural TTS via `edge-tts` (no API key; English and Nepali voices), with offline/silent fallbacks. Scene cards render with headless Chrome and stitch with ffmpeg, like the existing daily-post tooling.
- **Daily 19:00 NPT workflow** (`.github/workflows/ai-tutor-video.yml`) writes `ai-tutor.mp4`, poster, captions and script to the daily-post release and auto-posts with the existing Facebook/TikTok secrets (ledger prevents duplicates). Manual runs default to preview. Docs: `docs/AI-TUTOR-VIDEOS.md`.

## v3.92 — 2026-12-26 · the flyer editor now actually loads (and the shell stops hiding 404s)

- **Root cause of the blank `/admin/flyer`:** the shell requested its scripts with **relative** URLs (`<script src="assets/flyer-editor.js">`). On a two-segment route the browser resolves that against the current path and asks for `/admin/assets/flyer-editor.js`, which is not an app path or an asset — so the Worker fell through to the Apps Script proxy and answered **200 with an HTML error page**. The tag failed on MIME type, `window.FlyerEditor` stayed undefined, and only the "Loading…" placeholder remained. Every same-origin reference in `index.html` is now root-absolute: the three deferred scripts, `/vendor/pdf|qrcode|jszip` lazy loaders, `/manifest.webmanifest` and `navigator.serviceWorker.register('/sw.js')`.
- Same fix for the editor module: its logo (`/assets/logo-1024.png`) and QR library (`/vendor/qrcode.min.js`) are requested from the site root, so the brand plate and QR appear on `/admin/*` too.
- **Side effects cured:** Google sign-in and the "live now" badge never loaded on any `/admin/...` sub-page either, and the service worker was never registered when a visit started on a deep route (offline shell silently absent).
- **`worker/worker.js`:** a path with a static-file extension (`.js .mjs .cjs .gs .css .map .png .jpe?g .webp .avif .svg .gif .ico .woff2? .ttf .otf .mp4 .webm .m4a .mp3 .wav .ogg .txt .xml .json .webmanifest .xlsx .csv .zip .pdf .wasm`) that the asset bundle does not have is now a clean **404 `text/plain`** instead of a proxied Apps Script page — that masking is what made this hard to see. (`*.gs` paths are no longer proxied at all.)
- **`/CHANGELOG.md` ships as an asset** (`.assetsignore` exception): the footer has linked to it since v3.48 but `*.md` kept it out of the bundle, so that link returned an error page.
- Release markers bumped so the fixed build is distinguishable from the two 3.91 deploys already out there: `APP_VERSION`/`APP_VERSION_` → **3.92**, all `?v=` tags, service worker cache → `alh-shell-only-v3`.
- Tests: `tests/flyer.test.cjs` (82) now forbids relative `<script>`/`<link>` URLs in the shell and asserts the flyer editor is fetched from the root; `tests/worker.test.mjs` (68) covers `/assets/flyer-editor.js`, `/admin/flyer` shell, `/CHANGELOG.md`, the mistargeted `/admin/assets/live-now.js` 404 and the source-file 404. `google-login`/`live-client`/`frontend.e2e` assertions updated for the absolute paths.
- Verified against a real `wrangler dev` bundle: `/admin/flyer` asks for `/assets/flyer-editor.js?v=3.92` → 200 `text/javascript`; `/assets/*`, `/vendor/qrcode.min.js`, `/manifest.webmanifest`, `/sw.js`, `/CHANGELOG.md` all 200; `/admin/assets/…`, `/admin/vendor/…`, `/admin/sw.js` all 404.

## v3.91 — 2026-12-26 · Live Quiz flyer editor + Canva hand-off

- **Admin Panel › Flyer editor** (`/admin/flyer`): composes a promo poster for a live room entirely in the browser — brand lock-up, LIVE badge, two headline lines, two support lines, feature chips, room code, join URL, how-to strip; feed 4:5, story 9:16, square 1:1 and A4 300 dpi formats; five accent colours; copy is fitted to the canvas at draw time and drafts persist in localStorage. A **From live rooms** button reads `/live/ws/upcoming` and fills the code of a listed room.
- **QR is generated locally** with the already-vendored `vendor/qrcode.min.js` (same rule as the authenticator QR in v3.53): the room code never goes to a QR web service. `tests/flyer.test.cjs` decodes the drawn QR with an independent reader (jsQR) and asserts the exact `https://aushadhi.cprecnepal.org.np/live?join=CODE` link comes back.
- **Canva, two paths**: layered **SVG export** works with no setup (Canva keeps the text editable); optional **Send to Canva** runs through the new `worker/canva.mjs` — OAuth 2.0 authorization-code + PKCE (S256), state check, tokens in httpOnly Secure SameSite=Lax cookies scoped to `/canva`, then asset upload → create custom design → `edit_url`. Every `/canva/*` route answers `501 {enabled:false}` until the owner sets `CANVA_CLIENT_ID` / `CANVA_CLIENT_SECRET`, and `/canva/status` tells the UI which mode it is in. Docs: `docs/CANVA-FLYER.md`.
- Fixed before release, from a browser check of `/admin/flyer`: the section wrapper kept its `hidden` class, and because the shell CSS declares `.hidden { display:none !important }` it overrode the inline `display` that `paintAdmin()` sets — the editor mounted but stayed invisible. The wrapper no longer ships with `hidden` (`paintAdmin()` runs on every entry to `panel-admin`, so the tab still hides it elsewhere). `mount()` also clears its own "loading…" placeholder now, a stalled QR script can no longer block the first paint (each load attempt gets a 4 s deadline), and a missing generator simply omits the QR layer instead of throwing.
- Regression coverage added for exactly that: `tests/flyer.test.cjs` now mounts the editor in **jsdom against the real `index.html`** (77 assertions) and fails if the tab is not visibly rendered, if the placeholder survives, or if the scene loses its QR.
- Release housekeeping: `APP_VERSION`/`APP_VERSION_` 3.90 → 3.91, all `?v=` tags bumped, `sw.js` cache → `alh-shell-only-v2`, `/admin/flyer` added to the Worker shell path and the service-worker route regex, `admin/flyer.html` route page, and a CI step for the new suite.

## v3.90 — 2026-12-13 · Diploma/Bachelor program accounts

- Added two clearly labeled sign-in/program entry choices: Diploma in Pharmacy and Bachelor of Pharmacy (B.Pharm).
- Registration stores the selected program on the pending request and the approved account. Legacy accounts acquire a program at their next successful sign-in; subsequent sign-ins must choose the account's saved program.
- Added an optional `ProgramLevel` tag to the question bank and Admin MCQ form. Tagged Diploma/Bachelor questions are filtered to the matching account; untagged and Shared questions remain available to both programs. Existing question content is not automatically classified.
- Account profile shows the saved program; Google and email/password/OTP sign-in use the selected section.

## v3.89 — 2026-12-13 · Selected-account notifications and Live Class navigation

- **Admin notifications:** a refreshed one-time in-app composer supports all users, one account, or up to 100 selected registered accounts. Multiple addresses are normalized and deduplicated; the server validates every recipient before writing the batch, so a bad address cannot cause partial delivery. Updates retain expiry controls; inbox messages remain available until read. No email or push is sent.
- **Live Class:** removed its entry from Aushadhi navigation as requested. The direct `/class` page and Worker endpoints remain available.
- **Safety and coverage:** HTTP(S)/`www.` message URLs remain safe clickable links; notification UI/backend tests cover broadcast, single and bulk delivery, deduplication, and invalid recipients.

## v3.88 — 2026-12-13 · Facebook post alarms

- **Publish a fresh Question of the Day now or schedule it from Admin.** One-time, daily, or weekly schedules use Kathmandu time; pending alarms can be canceled. Each on-demand post picks a new question, is Facebook-only, and publishes through the existing GitHub Actions workflow/Page credentials.
- **Secure scheduling:** the Worker verifies an admin session; a Durable Object stores alarms and dispatches the workflow only when it is due. It serializes against active workflow runs. No Facebook or GitHub token is exposed to the browser.
- **Setup required:** configure a fine-grained GitHub token with Actions read/write as Cloudflare Worker secret `GITHUB_WORKFLOW_TOKEN`. Existing `FB_PAGE_ID` and `FB_PAGE_TOKEN` remain GitHub Actions secrets.
- Test coverage: fresh question rotation/idempotency, Kathmandu time, Durable Object dispatch/retry/cancel, and admin-only API.

## v3.87 — 2026-12-13 · Live Class

- **New page: Live Class (`/class`, menu → Live Class).** The CPREC Nepal classroom at `livestream.cprecnepal.org.np` now opens inside Aushadhi. Students see the scheduled classes, press **Join now**, and are in — signed-in students join with their own Aushadhi name and nothing to type.
- **Room codes.** A student can also type the room code an instructor gave them, and `/class?room=<code>` opens a room directly.
- **Waiting for the instructor.** If the class has not started, the page says so and keeps trying every 30 seconds.
- **Who may join** is one setting (`CLASS_ACCESS` in `wrangler.toml`): `everyone` (default — visitors can join by typing a name), `signedin`, or `premium` (the same access code as Live Quiz).
- **Private by design.** Only the display name and a pseudonym (a hash of the email) are sent to the classroom — never the email, phone number or college. The join ticket lasts 2 minutes, works for one room, and can be used once.
- **Not set up yet?** Until the shared secret is set on both sides, `/class` still works: students type their name in the classroom as before. Setup steps are in SOP-28 and `CLOUDFLARE-DEPLOY.md`.
- Instructors host from the classroom site as before.

## v3.86 — 2026-12-11 · Two Facebook posts a day (#N.1 and #N.2)

- **The "Question of the Day" now posts twice a day** — morning **07:00 NPT** (`#N.1`) and evening **17:00 NPT** (`#N.2`) — instead of once. Both are run by the same *Daily Facebook post* workflow (two crons; the slot is chosen from the cron, or set with the **Slot** input on a manual run).
- **Two different questions each day.** The pool is shared across both slots, so the morning and evening posts are never the same question.
- **Continuous answer chain.** Each post comments the answer under the *previous* post: the morning post answers the previous evening's question, and the evening post answers that same morning's question. Every question is answered under the post right before it.
- **`today.json` now holds both slots** (`1` and `2`), each with its own `q`, `fbPostId`, `postedAt`, `answeredPrev` and `postError`. Per-slot download files were added: `today-1.png`/`caption-1.txt` and `today-2.png`/`caption-2.txt` (the single `today.png`/`caption.txt` still hold the latest slot for the admin card). The answer comment targets the previous post's `fbPostId`.
- Dedup is per slot and per date, so a re-run of a slot never posts twice, and a new day's slot 1 is not mistaken for a previous day's slot 1.
- SOP updated (`docs/SOP-DAILY-FACEBOOK-POST.md` v1.3) and Facebook setup (`docs/FACEBOOK-AUTOPOST.md`). Tests extended to the two-slot model (`tests/daily-post.test.mjs`, 13 tests). Frontend tests: 116.

## v3.85 — 2026-12-06 · Google sign-in goes straight to "pending"

- **New students: one press.** If someone taps **Continue with Google** with an email that has no account yet, the access request is now filed straight away and marked **pending**, just like the email Register flow. There is no extra step with the Terms box. The sign-in card shows the yellow "Registration pending approval" banner. Once an admin approves the request, the student signs in with the same Google button.
- Consent comes from the "By continuing you agree to our Terms of Service and Privacy Policy" line on the sign-in card. It is recorded with the request as "continued with Google", or "ticked box" when the student was on the Register form. A referral code typed on the Register form is kept.
- A short hint under the button explains this to new users. Someone whose request is already pending sees a friendly notice instead of an error.
- If Apps Script has not yet been allowed to contact Google, the message now says so ("waiting for the site owner…") instead of "Could not reach Google".

## v3.84 — 2026-12-06 · Google sign-in switched on

- The **Continue with Google** button is now on the sign-in page. The Google Client ID has been added to the website and the backend.
- **Owner:** redeploy Apps Script (paste `Code.gs`, Run once and **Allow** "Connect to an external service", then Deploy a new version). Until then, Google sign-ins answer "Google sign-in is not set up yet".

## v3.83 — 2026-12-06 · Continue with Google

- **"Continue with Google" on the sign-in card**, under "Continue with Email". Students with an approved account tap it, pick their Google account and are in. No code or password needed. Their session lasts the same 30 days as a code sign-in.
- **New students:** if the Google email has no account yet, the card switches to **Register**. The student ticks the Terms box and taps the Google button again. This files the usual **access request**, and an admin still approves it. The request is marked "Google sign-in (email verified by Google)" in the admin list. Referral codes still work.
- **Admins stay protected:** for an admin account, Google only replaces the password step. The emailed (or authenticator) 6-digit code is still required.
- **Safe by design:** the website never sees a Google password. The backend checks every Google token with Google: it must be made for our app, by Google, for a verified email, still valid, and used only once.
- **Off until set up:** the button appears only after the Google Client ID is added (see `docs/GOOGLE-SIGNIN.md`). Email codes and passwords work as before.
- Privacy Policy v1.6 explains what Google shares (email and name only) and that the button is loaded from Google.

## v3.82 — 2026-12-06 · Everyone sees scheduled and live quizzes

- **Dashboard card "📡 Live & upcoming quizzes".** Every signed-in student sees what is on: **● Live now** quizzes (**Join now**), rooms that are **open and starting soon** (**Join**), and **scheduled** ones with date, time and "in 3 h" (**Open** for the waiting room). It refreshes every 30 seconds, shows up to 4, and has a **See all →** link to the Live page.
- **Menu badge.** While a quiz is running, the **Live Quiz** item in the menu shows a red **● LIVE** instead of "NEW", so phone users see it straight away.
- **Live page list for students** now shows live and open quizzes too, not only upcoming ones: live first, then open, then scheduled.
- **"Start now" quizzes can be listed too.** Title and **Show on the "Live & upcoming quizzes" list** now apply to both Start now and Schedule (ticked by default). Inside the room there is a switch to hide or show it at any time. Untick it for a class-only quiz shared by code or link.
- A listed quiz stays on the list while it runs and leaves it when it ends. Cancelling a schedule takes it off the list.

## v3.81 — 2026-12-06 · Manage live quizzes from anywhere

- **The Manage button stays.** Admins now see every live quiz on the Live page — **● Live now**, upcoming and **✓ Finished** — not just the ones that have not started yet. Running quizzes have **Manage (live)** (watch, next question, end early, guests on/off). Finished ones have **📊 Results** (leaderboard and the CSV download) until the room is deleted, 30 minutes after the results.
- **Any admin, any device.** The list comes from the live server, so quizzes are there on every phone and computer and for every admin, including **link-only** quizzes and quizzes started with "Start now". Students still see only the public upcoming list.
- **Co-hosts.** If another admin is already running the room, pressing Manage makes you a **co-host** with the same controls, instead of putting you in as a player. Players are told "the host left" only when no host is left.
- **← All live quizzes** in every room takes you back to the list. The room keeps going, and you can press Manage to come back. The list refreshes itself every 30 seconds.

## v3.80 — 2026-12-06 · Join a live quiz with just your name and email

- **No account needed to play.** Anyone who opens a live-quiz link (`aushadhi.cprecnepal.org.np/live?join=ABC234`) without being signed in now sees a short form — **full name and email** — and joins the quiz straight away. Students with an account can still tap **Sign in instead**.
- **The host decides.** "Allow guests with the link" is ticked by default when you host or schedule a quiz, and there is a switch in the room ("Guests with the link can join") to turn it off or on at any time. If guests are off, the link asks people to sign in. Guests skip the premium Live lock, because the host chose to let them in.
- **Private, as before.** Other players never see a guest's name or email — only points. The host (and admins) see the name with a **guest** badge and the email in the room list and the final leaderboard.
- **Download results.** After the quiz the host gets **Download results (CSV, opens in Excel)** with rank, name, guest/account, guest email, correct, incorrect and points — for every player, not only the top 100.
- **Safe seats.** A guest's device keeps a random key, so if their page reloads they come back with the same score, and nobody else can take over their place by typing the same email. Guests can never host.
- Privacy Policy (v1.5) and Terms (v1.1) now explain guest details: kept only in the quiz room and deleted with it.

## v3.79 — 2026-12-06 · Scheduled live quizzes, share links, automatic run

- **Schedule a live quiz.** Host a quiz → load questions → choose **Schedule for later** → give it a title and a date & time (up to 60 days ahead). At that time the quiz **starts by itself, shows each answer for a few seconds, moves to the next question and ends with the results** — nobody has to keep a browser open. The host can still press **Start quiz now**, change it, or **Cancel schedule**.
- **Share links.** Every room has a link like `aushadhi.cprecnepal.org.np/live?join=ABC234`, with buttons for Copy, Share (phones), WhatsApp, Viber and Facebook. Opening the link joins the room directly; if the student is signed out, the link is remembered through sign-in.
- **Waiting room with a countdown.** Students who open the link early see the title, time and a live "Starts in 01:23:44" countdown, and can add the quiz to Google Calendar or download an .ics reminder (10 minutes before).
- **Upcoming live quizzes** on the Live page lists scheduled quizzes with Join, Link and Calendar buttons (admins also get Manage). Untick "Show on the list" for a link-only quiz; it is still listed for the admin who scheduled it, on that browser.
- **Automatic next question** is also available for quizzes started now ("Go to the next question automatically"). Players see "Next question in 5 s".

## v3.78 — 2026-12-06 · Livelier Live Quiz, private leaderboard, social links

- **Live Quiz looks and feels better.** Every question shows **"Question X of N"**, how many are left, a progress bar and a dot per question (green = right, red = wrong, amber = missed). A countdown ring turns amber, then red in the last seconds. Answers have coloured A–D tiles and can also be picked with the keyboard (A–D or 1–4).
- **After each question:** the right answer is ticked, a wrong pick shakes, and every option shows how many players chose it. You see the points you earned (e.g. +867), your answer streak, your rank and the explanation. Your score, correct answers and streak stay at the top.
- **Final results show how many you got right** ("8 of 10 correct", with a ring), plus points, rank, correct and incorrect counts and a top-3 podium.
- **The leaderboard is private.** Students see only rank, correct, incorrect and points for other players; their own row is marked **You**. Admins and super admins (hosting or playing) also see names. Students are no longer told who joined or left.
- The host now sees the question, the options, the timer and a live "answered" bar, and the answer spread after each question.
- **Social links:** Facebook and TikTok links in the site footer (and on the Privacy and Terms pages).

## v3.77 — 2026-12-06 · Live Quiz connects on more networks

- **Fixed: "Live quiz is not available right now".** The live server worked, but the live connection used a `*.workers.dev` address, which many college/office networks, ISPs and web filters block. The connection now goes through our own domain (`aushadhi.cprecnepal.org.np/live/ws`) first and falls back to the old address only if needed.
- If nothing can connect, the message now says what to try (check the internet; on college or office Wi-Fi try mobile data) and shows an error code for support.
- New **Live quiz check** (GitHub → Actions → "Live quiz check" → Run workflow) tests the live server from outside, both from a script and from a real browser.

## v3.76 — 2026-12-06 · "Export my data" fixed

- **Fixed: "Export my data" showed "Server error".** A date cell that holds text, such as a date typed by hand ("13/12/2026") or "--", crashed the whole export. Such cells are now exported as written. The same fix protects the admin access-codes list. *Needs the Apps Script redeploy (new `Code.gs`).*
- Until the backend is redeployed, a failed export still downloads a partial copy from this device (profile and quiz history), with a note about how to get the full copy.

## v3.75 — 2026-12-06 · Admin sub-pages

- **Admin is split into pages, each with its own address.** In the side menu, Admin now has sub-items:
  - **Admin** (`/admin`): overview with usage & sales, Live Quiz and the daily post.
  - **Users** (`/admin/users`): pending approvals, all users and Create Admin.
  - **Questions** (`/admin/questions`): add and delete MCQs.
  - **Study library** (`/admin/library`): PDF / PPTX uploads.
  - **Access codes** (`/admin/codes`, super admins only): codes, codes created and premium content.
- **The menu now highlights the page you are on.**
- Reload, bookmarks and the browser's Back / Forward buttons work for every admin page.

## v3.74 — 2026-12-06 · Live Quiz inside the dashboard

- **Live Quiz now looks like every other page.** It opens at `/live` inside the dashboard, with the same header, side menu and cards. Before, it was a separate page with its own header and a "← Dashboard" button.
- You can switch to another menu page and come back without leaving a running room. The room stays connected in the background.
- **Host a live quiz** (Admin) opens the host screen directly.
- Old `/live-quiz` links open the new page. The stand-alone page is still available at `/live-quiz?standalone` and on the Worker address.

## v3.73 — 2026-12-05 · Clean addresses (no ".html")

- **Every screen has a short address:** `/login`, `/dashboard`, `/settings`, `/history`, `/study`, `/materials`, `/admin`, `/quiz`, `/results`, plus `/live-quiz`, `/privacy` and `/terms`.
- The address bar follows you as you move around. The browser's **Back** and **Forward** buttons move between pages, and a reload or a bookmark opens the same page again (after sign-in if needed).
- Old links with `.html` still work and are tidied to the short form.
- Back from the results screen goes to the page before the quiz, not the finished quiz.

## v3.72 — 2026-12-05 · Daily Question of the Day on TikTok

- **The daily question now goes to TikTok too.** Every morning at 07:00 the same question becomes a 12-second vertical video (1080×1920), sent to the CPREC TikTok account with the same caption.
  - **Inbox mode (default):** the video arrives in the TikTok app as a draft — add a sound, paste the caption, Post (about 30 seconds).
  - **Direct mode:** posted automatically, once TikTok has reviewed the app (`TIKTOK_MODE=direct`).
- One-time connection: `tiktok-connect.html` + the GitHub workflow **Connect TikTok**. The login is stored encrypted and renewed every day.
- Manual runs can post to *Facebook*, *TikTok* or both. The video is also downloadable (Admin panel → **TikTok video**).
- Privacy Policy 1.4: new section about the Facebook and TikTok posting tool.
- Step-by-step setup: `docs/TIKTOK-AUTOPOST.md`.

## v3.71 — 2026-12-05 · Menu stays on during quizzes

- **The side menu stays visible while you take a quiz and on the results screen.** Dashboard, Settings, History, My Study, Study Materials, Live Quiz, Admin and Quiz Setup are always one click away.
- Clicking a menu item during a quiz saves your progress and opens that page; *Resume quiz* brings the quiz back. In a timed exam, the clock keeps running.
- Pressing *Start Quiz* during a quiz asks before replacing the quiz in progress.
- On phones, the quiz is shown first and the menu below it.

## v3.70 — 2026-12-05 · QA report fixes (QA-AUDIT-ALH-2026-12)

- **Demo Mode fixed:** pressing Finish now shows the score and answer review. Before, the screen stayed on the last question. A new **✕ Exit** button on every quiz returns to the dashboard and keeps your progress for *Resume quiz*. A reload keeps the demo going in that tab.
- **Keyboard and screen-reader friendly quiz:**
  - Answer options are real buttons, so Tab plus Enter/Space work.
  - Results are read aloud: "Correct!" or "Wrong. The correct answer is B."
  - Keyboard focus is clearly visible everywhere.
  - Pinch-zoom works on phones.
- **Easier to read:** darker green for buttons and links, and darker grey for helper text. Both meet the WCAG AA contrast level.
- **Notifications:** at most two at a time, each with a × to close. On phones they appear below the header.
- 180 px iPhone home-screen icon. The unused dark-theme styles were removed.
- Cloudflare settings for the owner (Facebook Pixel via Zaraz, security headers, favicon cache) and the status of every finding: `docs/qa-remediation-v3.70.md`.

## v3.69 — 2026-12-04

- **Easier to find on Google and better when shared:**
  - Page descriptions and canonical links on the home, Privacy and Terms pages.
  - Organisation details (logo, email, website) for Google.
  - `robots.txt` and `sitemap.xml`; live quiz rooms are kept out of search.
- **Branded "Page not found" page** (`404.html`) with a button back to the app, instead of GitHub's default page.
- **Installs properly as an app on Android:** 192 px and "maskable" icons were added to the manifest (Chrome needs both), plus `id`, `lang` and categories.
- **Accessibility:** profile pictures now have alt text.

## v3.68 — 2026-12-04

- **Fix: the support email showed as "[email protected]"** on the Privacy and Terms pages. Cloudflare's *Email Address Obfuscation* rewrites addresses and adds a decoder script, but those pages' security policy blocks that script. The pages now mark their content with `<!--email_off-->` (the main app too), so the real address is shown.

## v3.67 — 2026-12-04

- **Daily Facebook post is fully automatic.**
  - Posts every day at 07:00 Nepal time, never twice on the same date.
  - Comments yesterday's answer under yesterday's post.
  - Cleans up pasted secrets and detects a personal token, switching to the Page token with a warning.
  - Shows Facebook's exact error on the run page.
  - A repeat run checks the token without posting.
- **Docs:** complete SOP in `docs/SOP-DAILY-FACEBOOK-POST.md`; Facebook setup click by click in `docs/FACEBOOK-AUTOPOST.md`.
- **NPC question set corrected** (website quiz and daily posts):
  - Bacterial growth question: three options were antibiotic names; they are now Lag, Stationary and Death phase.
  - Spelling and botanical-name fixes: Cell wall, renin, insulin aspart, formulary, Category C, Tinnitus, Vinca rosea, Berberis aristata, Auranofin, Valeriana jatamansi, Mahonia, Fanconi, Krebs, officinalis, Asparagus racemosus, ±5%, and others.
  - No answer keys were changed. Apply the same edits to the private NPC master before regenerating `mcqs-npc-data.js`.
- The workflow uses `actions/upload-artifact@v7` (Node 24).
- **Automatic tests on GitHub** (`.github/workflows/tests.yml`): every pull request and every push to main runs all tests, and checks that `index.html` was rebuilt after editing the bundled data.
- More NPC spelling fixes: Liliaceae, thermolabile, complexation, Michaelis-Menten, Co-trimoxazole, and the riboflavin question wording.

## v3.66 — 2026-11-27 · Daily Facebook "Question of the Day"
- **A Facebook post is made automatically every morning at 07:00 Nepal time** (GitHub Actions → *Daily Facebook post*):
  - **The image** (1080×1350, Facebook portrait) has the Aushadhi / CPREC Nepal logo, "Question of the Day #N", the question with options A–D, **"Comment the correct answer A, B, C or D below!"**, the website and support@aushadhi.cprecnepal.org.np.
  - **The caption** is ready to paste: the question and options, the comment request, **yesterday's answer with its explanation**, the website, the email and hashtags.
- **Download:** Admin panel → *Daily Facebook post* (preview, **Download image**, **Caption text**). The permanent links always show today's post: `…/releases/download/daily-post/today.png` and `caption.txt`.
- **Automatic posting to the Facebook Page:** add the repository secrets `FB_PAGE_ID` and `FB_PAGE_TOKEN` (SOP-27). Without them nothing is posted, and you download and post by hand.
- **Questions:** the public NPC model set (74 questions with explanations) in a fixed order, with no repeats within a cycle. Add special-day questions in `social/daily-questions.json` (see `social/README.md`). The premium bank is never used.
- **Fully automatic once Facebook is connected (update):**
  - Each morning it posts today's question, then comments the answer under yesterday's post. That comment needs the `pages_manage_engagement` permission.
  - It never posts twice on the same day, even when a run is repeated. Tick *Post again* to force a second post.
  - If Facebook refuses, the run fails with Facebook's reason, and the image and caption still go to the download links.
- **Make one now:** Actions → *Daily Facebook post* → Run workflow. You can pick a date, and tick "post" to also publish it.
- New: `tools/daily-post.mjs`, `.github/workflows/daily-facebook-post.yml`, `tests/daily-post.test.mjs` (8 tests). Frontend tests: 116.

## v3.65 — 2026-11-27 · Faster with many users, My Study, timed exams, stats dashboard
- **Handles many students at once:**
  - Read requests (questions, profile, history, materials, admin lists) no longer wait in the one-at-a-time write queue.
  - The question bank is read once and kept for 5 minutes. Adding or deleting an MCQ, or adding rows in the sheet, shows up straight away; edits to existing cells show within 5 minutes.
  - The users sheet is read once per request instead of 3–6 times.
  - If the bank hasn't changed, the app gets a tiny "same" reply instead of downloading every question again.
  - "Server busy" is retried 3 times at random intervals, so phones don't all retry at the same moment.
- **Timed exam mode** (Quiz Setup → Mode):
  - 1 minute per question with a countdown that turns red in the last minute.
  - Answers are hidden until the end, and you can change answers and skip questions.
  - The exam submits automatically when time runs out, and resuming keeps the same deadline.
- **My Study** (new menu item):
  - Progress for each subject (average, best, last scores, questions seen), with the weakest subject marked "focus here".
  - **Practice my mistakes:** wrong answers are saved and leave the list once you answer them right.
  - **Bookmarks:** tap ☆ on any question, then practise or remove bookmarks later.
  - Mistakes and bookmarks are kept on each device.
- **Weekly leaderboard:**
  - Points are correct answers in the last 7 days.
  - Names show only as first name + initial (e.g. "Ram T."), and no emails are sent.
  - Admins aren't ranked, and students can tick **Hide me from the leaderboard** (stored in EmailVerifications column V `LeaderboardHidden`).
- **Usage & sales dashboard** (Admin, super admins only):
  - **Students:** accounts, active today / 7 days, sign-up requests, waiting approval, blocked.
  - **Quizzes:** today / 7 / 30 days / all time, the average score, and a 14-day chart.
  - **Access codes:** created, seats sold and redeemed, redemptions for 7 and 30 days, and students with premium now.
  - Top sets and the most active students.
  - The numbers are cached for 5 minutes; **Refresh** recounts them.
- **Fixes:**
  - Scores are saved with the real subject and set instead of "General / Web". Exam attempts are tagged "(exam)".
  - The server now checks scores: a score can't exceed the total, and the percentage is recalculated on the server.
  - Finishing with no answers no longer saves a 0% attempt.
  - A busy or offline History refresh no longer empties the list to "No history found".
- The page size budget is now 290 KB (about 60 KB gzipped).
- Tests: backend 248, frontend 114.

## v3.64 — 2026-11-27 · Master switch for access codes; super admins protected
- **Access codes ON/OFF switch** (Admin → Access codes, super admins only):
  - **OFF:** everything is free, the Premium access card is hidden, and redeeming is politely refused ("keep your code"). Your premium ticks and codes are kept.
  - **ON:** premium items need a code again.
  - Default is ON (no change for existing sites). Every switch is recorded in the AuditLog.
- **Super admin accounts show no action buttons** in Admin → Users. Instead they get a "Super admin — protected" badge, and your own row says "You". The server also refuses Block and Force logout against super admins.
- **No Premium access card for super admins or admins** — they already have full access.
- Page size budget in the frontend test raised from 260 to 275 KB (the paid-access UI); study sets are still checked to stay out of the page.
- Tests: backend 227, frontend 93.

## v3.63 — 2026-11-27 · Roles and blocking made reliable
- **Blocking now takes effect immediately (security fix):** before, "Blocked" was only checked at sign-in, so a blocked student kept using the app with their existing session for up to 30 days. Now the next request ends the session, clears it, and shows "This account has been blocked…". This applies to the **Block** button and to typing `Blocked` in EmailVerifications column G. The live quiz refuses them too.
- **Lock-out guard:** super-admin accounts can't be blocked, and admins can't block themselves.
- **Hand-typed sheet values are forgiving:** Role `Admin`, `admin`, ` ADMIN `, `Administrator` all count as Admin; `Blocked`/`blocked` both block.
- **Switch off an admin without deleting the row:** set AdminSettings **Status** to `Inactive` (or `Disabled`, `Blocked`, `Removed`). That row then no longer grants admin.
- **Role changes reach the app without a new sign-in:** promoting or demoting someone in the sheet updates their menu the next time the dashboard loads ("You now have admin access" / "Your admin access was removed"). A newly promoted admin whose sign-in is older than 24 hours must sign in again with admin security.
- Tests: backend 212, frontend 84.

## v3.62 — 2026-11-27 · New super admin: manish.thapaliya@cprecnepal.org.np
- **Added `manish.thapaliya@cprecnepal.org.np` as a super admin**, alongside admin@cprecnepal.org.np and manish.pharma0512@gmail.com. Super admins can create access codes, choose premium content and create admins (`isSuperAdmin` in `Code.gs` enforces it; `SUPER_ADMINS` in `index.html` shows the sections).
- **Super admins are always Admin:** a super-admin email with a valid sign-in now counts as Admin even if its sheet row still says "User", and it signs in with the Admin role. Admin sign-in security (password + emailed code / authenticator) applies.
- Tests: backend 200, frontend 81.

## v3.61 — 2026-11-27 · Access codes easier to find and always responsive
- **Sidebar shortcut:** super admins get an **Access codes** item in the left menu that jumps straight to the code generator.
- **Other admins** now see a note explaining that only super admins (admin@cprecnepal.org.np, manish.pharma0512@gmail.com) can create codes, instead of the section silently missing.
- **Create codes** no longer depends on a browser confirm pop-up (some browsers and in-app browsers block it silently, so nothing happened). A live line above the button says exactly what will be created, e.g. "Will create 10 single codes · All premium · 90 days after redeeming".
- The result (or a clear error) shows right under the button and scrolls into view. If the backend is outdated, the message asks for a Code.gs paste.
- Tests: frontend 80.

## v3.60 — 2026-11-27 · Fix: premium content was still open on the student side
- **Same-tab account switch leak (main cause):** on page load the app pre-fetches the question bank for whoever was last signed in. After signing out with the header icon (no reload) and signing in as a student, that pre-fetched copy (e.g. the admin's full, unlocked bank) was handed to the student. The pre-fetch is now tied to its account and discarded on sign-out, and its leftover browser copy (`mcq_cache_mcqs`) is deleted.
- **Built-in NPC set:** the 100-question "Pharmacy — NPC" set is also built into the page, so marking it premium on the server left the page's own copy open. When a set is premium the app now removes it from every source. The built-in set also appears under Premium content (showing "100 built into the page"), so it can be ticked even if it isn't in the question sheet. The last known locks are remembered, so they apply from the very first second after sign-in.
- **Cancel code + remove access:** after confirming a cancel, a second question offers to also end the access students already got from that code (refunds, shared codes). It's recorded in the AuditLog.
- **Deploy:** paste `Code.gs` + `index.html` into Apps Script and deploy a new version. The Live Quiz lock still needs the Worker redeploy (`npx wrangler deploy`) from v3.59.
- Tests: backend 194, frontend 74.

## v3.59 — 2026-11-27 · Premium access codes (sell access offline)
- **What it does:** a super admin marks quiz sets, study materials and/or Live Quiz as **Premium**. Students then need an access code to use them; everything not marked stays free, and nothing is premium until a super admin ticks it.
- **Students:** the dashboard has a **Premium access** card. They type the code (`ALH-XXXX-XXXX-XXXX`), press **Redeem code**, and see what is unlocked and until when.
  - Premium sets appear in the Set list with a 🔒; choosing one opens the redeem box.
  - Premium materials show **🔒 Unlock with an access code** instead of **Open**.
  - The Live Quiz link asks for a code, and the live server refuses locked players (admins/hosts are never blocked).
- **Super admins (Admin → Access codes):**
  - Create **single** codes (one student each, up to 200 at a time) or **batch** codes (one code shared by a class/college, 2–2000 seats, up to 20 at a time).
  - Choose how many days the access lasts after redeeming (30/90/180/365 or any 1–1095), what it unlocks (all, quiz sets, materials, Live Quiz), a label (buyer or payment ref) and an optional last redeem date.
  - New codes are shown **once** — copy them or download the CSV. Only a scrambled hash is stored.
  - See every code (seats used, who redeemed it) and **Cancel** codes. Cancelling stops new redemptions; students who already redeemed keep their access.
  - Tick/untick what is premium under **Premium content**.
- **Rules:** redeeming again adds days on top of current access; 5 wrong codes lock redeeming for 15 minutes; every action goes to the AuditLog (never the code itself).
- **New sheets (created automatically):** `AccessCodes`, `Redemptions`, `PremiumContent`.
- **Deploy:** paste the new `Code.gs` + `index.html` into Apps Script and deploy a new version, and redeploy the Worker (`npx wrangler deploy`) for the Live Quiz check.
- Tests: backend 185, frontend 69, live 20.

## v3.58 — 2026-11-27 · Fix: live quiz layout broken by a cached stylesheet
- **Symptom (owner screenshot):** after v3.57, the live quiz header was squeezed into a tall left column beside the role card, the icons were huge and the footer floated at the top right.
- **Cause:** the browser had the new page but its 10-minute-cached copy of the old `live-quiz.css`, which lacked the new layout classes. The live site was serving the correct file.
- **Fix:**
  - Every stylesheet/script on the live quiz page now loads with the release tag (`live-quiz.css?v=3.58`, etc.), so a new release always fetches fresh files.
  - The Worker passes the tag through to its edge cache.
  - The icons have fixed sizes, so they stay small even without CSS.
- **Guard:** a worker test checks that every tag matches `APP_VERSION`, so a release can't forget to bump them (worker tests: 23).

## v3.57 — 2026-11-27 · Live quiz: logo and UI polish
- **Header:** the Aushadhi logo (`assets/logo-mark-128.png`, same mark as the main app) in a white card header that links back to the app. Phones see a shorter "Live Quiz" title; computers also get a **← Dashboard** button.
- **Connection badge:** shows a coloured status dot (grey disconnected, amber connecting, green connected).
- **Look:**
  - The soft emerald/blue background from the main app, and rounded cards with light borders.
  - Icons on the Host/Join choices and on the file drop area.
  - Bigger primary buttons, and emerald focus rings on inputs.
- **Host:** the room code sits in a highlighted box next to **Start quiz**. Roster and leaderboard rows alternate colours, with the leader highlighted.
- **Players:** a large centred room-code input, a timer pill, and rounded answer buttons.
- **Footer:** © CPREC Nepal · Aushadhi License Hub · version · Privacy · Terms.
- `live-quiz.css` rebuilt (Tailwind 3). The page still loads only its own files, and the security policy is unchanged.

## v3.56 — 2026-11-27 · Live quiz connected to the Cloudflare Worker
- `live-quiz.html` now points at the production Worker: `<meta name="live-server" content="https://pharmacprec-nepal.mthapaliya0512.workers.dev">`. Students and admins on aushadhi.cprecnepal.org.np (GitHub Pages) connect to the live server there, using the same sign-in as the main app.
- Security policy narrowed: the page may open a socket to that one Worker only (`connect-src 'self' wss://pharmacprec-nepal.mthapaliya0512.workers.dev`), instead of any `wss:` address. The Worker's own page policy (`LIVE_CSP`) allows the same, so it keeps working if the domain is later routed through the Worker.
- New worker test checks that the address and both policies stay in sync (worker tests: 21).

## v3.55 — 2026-11-27 · Live Quiz in the app
- **Sidebar:** new **Live Quiz** item (marked NEW) for every signed-in user. It opens `live-quiz.html`, which uses the same sign-in.
- **Admin panel:** a **Live Quiz** card at the top with a **Host a live quiz** button (`live-quiz.html#host`).
- On the Apps Script `/exec` copy, both links point to the website, since relative links there would lead to Google.
- **Live quiz page:**
  - New "← Dashboard" link.
  - If the live server can't be reached, students see "Live quiz is not available right now". Admins see the setup steps.
- The live quiz still needs the Cloudflare Worker deployed. The domain is back on GitHub Pages (`CNAME` restored), so set `<meta name="live-server">` to the Worker's workers.dev address, or route `/live/*` through the Worker.

## v3.54 — 2026-11-27 · Live quiz hardening (PR #71 follow-up)
The live quiz from PR #71 (Cloudflare Durable Object, not yet deployed) was fixed before first use. The main app (`index.html`, `Code.gs`) is unchanged.
- **Rooms no longer lose their state.** Cloudflare clears an idle Durable Object from memory after about 10 seconds, even while players stay connected. The prototype kept everything in memory, so a quiet lobby or a pause between questions wiped the players, questions and scores.
  - Room state is now saved in Durable Object storage and reloaded automatically.
  - The question timer is a Durable Object alarm instead of `setTimeout`.
- **Sign-in required.** Players sign in with their existing Aushadhi session, which is checked with Apps Script `getProfile`, including session expiry.
  - Only admins can host, checked with the admin-only `diagnose`.
  - Names on the leaderboard come from the profile.
  - No `Code.gs` change is needed.
- **No third-party scripts.**
  - SheetJS is replaced by `xlsx-rows.js`, which reads .xlsx files with the vendored JSZip.
  - The Tailwind CDN script is replaced by the compiled `live-quiz.css`.
  - The template is now a static file.
  - The page script is moved to `live-quiz.js` and runs under a strict CSP.
  - The Worker serves these files and `/vendor/*.js` from the repo.
- **Fairer play.**
  - The correct option is revealed at time-up, not in the answer receipt.
  - Each player sees their own result and rank.
  - The countdown uses the server's time left.
  - The host can't score in their own room.
  - Each person has one connection; a new tab replaces the old one.
  - Reconnecting or reloading the page rejoins with the score kept.
- **Domain now served by the Worker (PR #73 removed `CNAME`).**
  - The Worker now also serves `sw.js` and `manifest.webmanifest` from the repo. Before this, they were answered with the app page, which broke the installable app and offline mode.
  - The offline cache is renamed `alh-v3.54`, so old copies cached under GitHub Pages are dropped.
- **Clean-up and privacy.**
  - Room data is deleted automatically: 30 minutes after the results, 10 minutes after everyone leaves, or 3 hours after the last activity.
  - Emails are stored only as a SHA-256 id.
  - Privacy Policy updated to v1.3.
- **Tests:**
  - `tests/live.test.mjs` has 19 tests, including hibernation: a fresh object is rebuilt on the same storage mid-game.
  - New `tests/xlsx-rows.test.mjs` (6 tests).
  - `tests/worker.test.mjs` has 20 tests (+10).
  - A real-browser game with three players passed on a local server that rebuilt the room object for every event.

## v3.53 — 2026-11-27 · QR code for authenticator setup
- **Settings › Authenticator app:** new **Show QR code** button. Scan it with Google/Microsoft Authenticator instead of typing the setup key.
- The QR is drawn **in the browser** from the setup link using the vendored `vendor/qrcode.min.js` (qrcode-generator 1.4.4, MIT). The secret is never sent to an online QR service.
- **Hide QR code** clears the image. It is also cleared after the authenticator is confirmed or removed.
- Test `tests/qr.test.cjs` decodes the generated QR with an independent reader (jsQR) and checks it matches the exact link. Also checked in Chromium by decoding the page's own canvas.

## v3.52 — 2026-11-27 · Fix "Network Error" at Verify
- **Cause:** sign-in codes and passwords are sent to Google by POST (so they never appear in a web address). Some browsers block the page from reading the reply to that cross-site POST, even though Google has already processed it. The app showed "Network Error", and because the one-time code was already used, retrying failed too.
- **Fix:**
  - Small requests now carry a random request id. If the POST reply is blocked, the app repeats the same request once by GET with the same id. The backend (`ridHandle_`) returns the first answer stored under that id for 5 minutes, so the person is signed in.
  - Codes stay one-time: a different id, or no id, is still refused.
  - After one blocked POST, the rest of that visit goes straight to GET.
- Clearer messages: "You're offline…" and "Couldn't reach the server…" replace "Network Error".
- Tests: backend +11, login +4. The browser check now runs with web security ON. The headless-Chromium package disables CORS by default, which is why earlier browser checks could not catch this.

## v3.51 — 2026-11-27 · Hardening + lighter page
- **Passwords hashed:** salted, iterated HMAC-SHA256 (`h1$…`); existing plain-text passwords keep working and are converted at next sign-in (plus 10 per maintenance run).
- **Sessions expire:** 30 days for students, 24 hours for admins (from sign-in); the app returns to the sign-in screen.
- **`?type=diagnose`** shows only the version to anonymous callers; the sheet report needs an admin session.
- **Upload safety scan:** only real PDF/PPTX accepted; PDFs with JavaScript, launch actions, embedded files, rich media or form submission and PPTX with macros, ActiveX, OLE objects or executables are refused (chunks deleted, refusal audited).
- **Study sets moved server-side** (`StudySets.gs`, served by `getMCQs` to signed-in users): page 378 KB → 225 KB, and anonymous visitors no longer receive those 605 questions. The NPC set stays bundled (owner decision).
- **Loading skeletons** for history, admin lists and study materials.
- **Emails:** removed the duplicate "Support:" footer line and the site link in the signature (support address kept once).
- `tools/inline-assets.py` no longer piles up duplicate closing markers; it now also regenerates `StudySets.gs`.

## v3.50 — 2026-11-27 · Login fixes (code + password)
- **Fixed: "Login with Password" hid the password box** (toggle was inverted), so password sign-in was impossible from the login page; clicking twice showed the box but switched back to code mode.
- **Code dialog:** says which address the code went to, **Resend** with a 60 s countdown, **Change email** / Esc to back out, digits-only box that submits itself at 6 digits (works with phone "paste code" / autofill), wrong code clears the box.
- **Asking for a code again within 60 s** now opens the dialog (the first code is still valid) instead of a dead-end "Please wait 60 seconds"; a recent sign-in no longer blocks requesting a code.
- **Enter key** submits from the email, password and code boxes; password **Show/Hide**; browser/password-manager autofill hints; invalid emails caught before contacting the server; wrong password suggests "Login with OTP".
- **Tolerant input:** codes pasted as "123 456" and passwords with stray spaces (copied from the approval email) are accepted.
- **Busy server:** requests refused because the server was busy are retried automatically (twice) before an error is shown.
- Admin password + emailed code: Resend re-sends the admin code; authenticator-app admins see an app-code prompt without Resend.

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
