# Aushadhi Live Quiz — Build Spec & Deploy Guide (v3.54)

Real-time multiplayer quiz for the Aushadhi License Hub, built on a Cloudflare
Durable Object (`LiveRoom`) with hibernatable WebSockets. One `LiveRoom`
instance per quiz session; the room code is the Durable Object name, so every
client that knows the code routes to the same instance.

## v3.54 changes (read this first)

The v3.50 prototype (PR #71) was hardened before first deploy:

1. **Room state survives hibernation.** Cloudflare evicts an idle Durable
   Object from memory after ~10 s without events *even while its WebSockets
   stay open*, then re-runs the constructor on the next message. The prototype
   kept everything in memory, so a quiet lobby or a pause between questions
   wiped the roster, questions and scores. Now:
   - `meta`, `q:0000…` (questions) and `p:<id>` (one key per player) live in
     DO storage, loaded in the constructor via `blockConcurrencyWhile`;
   - who-is-who on each socket is in the socket attachment;
   - the question timer is a DO **alarm** (`alarm()`), not `setTimeout`.
2. **Sign-in required.** The first socket message is
   `{type:'auth', email, token}` (the session the main app keeps in
   localStorage). The room checks it with Apps Script `getProfile` (which also
   enforces the 30-day / 24-hour session expiry). **Only admins can host** —
   checked with the admin-only `diagnose` report. Display names come from the
   profile; there is no name box. No `Code.gs` change is needed.
3. **Nothing from third-party CDNs.** SheetJS was replaced by `xlsx-rows.js`
   (reads .xlsx with the JSZip copy already in `/vendor`, and CSV); Tailwind's
   CDN script by a compiled `live-quiz.css`; the template is a static file;
   the page script is `live-quiz.js`, so the page runs under a strict CSP
   (`script-src 'self'`, no inline handlers).
4. **Fairer play.** The answer receipt no longer reveals the correct option
   (it is revealed to everyone at time-up, with each player's own result and
   rank); the countdown uses the server's "time left" rather than comparing
   clocks; the host never scores in their own room; one connection per person
   (a new tab replaces the old one); reconnect and page reload rejoin with the
   score kept.
5. **Automatic clean-up.** Storage is deleted 30 min after the results,
   10 min after the last person leaves, or 3 h after the last activity.
   Emails are stored only as a SHA-256 id. (Privacy Policy v1.3, section 4/7.)

### Where the page runs

The live quiz needs the Worker. Two ways:

- **Domain routed through the Worker** (recommended — see SOP v3.36): open
  `https://aushadhi.cprecnepal.org.np/live-quiz.html`. The Worker serves the
  page, its scripts and `/live/ws` from the same address. Nothing to configure.
- **Domain stays on GitHub Pages**: deploy the Worker (`npx wrangler deploy`),
  then put its address in `live-quiz.html`:
  `<meta name="live-server" content="https://pharmacprec-nepal.<account>.workers.dev">`.
  Players open the page on the domain (where they are signed in) and it talks
  to the Worker for the live part.

## What's in this package

```
live-quiz/
├── worker/
│   ├── liveroom.mjs     LiveRoom Durable Object (storage-backed, sign-in, alarms)
│   └── worker.js        your existing proxy + /live/create + /live/ws + live-quiz assets
├── wrangler.toml        LIVE_ROOM binding + migration
├── live-quiz.html       client page (host + participant) — markup only, strict CSP;
│                        v3.77: connects to wss://aushadhi.cprecnepal.org.np/live/ws (Worker
│                        route) first, then the workers.dev address in <meta name="live-server">;
│                        since v3.74 shown inside the dashboard at /live (embed mode,
│                        assets/live-embed.js); /live-quiz?standalone = full page
├── live-quiz.js         client logic (sign-in, reconnect, countdown, Excel upload)
├── live-quiz.css        compiled Tailwind (only the classes the page uses)
├── xlsx-rows.js         .xlsx / .csv → rows (uses vendor/jszip.min.js; replaces SheetJS)
├── quiz-parser.js       pure rows→questions parser (single source of truth; browser + Node)
├── live-quiz-template.xlsx  ready-to-use Excel template (headers + example rows)
├── tools/
│   └── make_template.py regenerates the template .xlsx + the parser test fixture
├── tests/
│   ├── live.test.mjs         19 LiveRoom tests incl. hibernation (fresh object on the same storage)
│   ├── xlsx-rows.test.mjs    6 reader tests (template, Excel-style shared strings, openpyxl, CSV)
│   ├── quiz-parser.test.mjs  19 parser tests incl. end-to-end from .xlsx fixture
│   └── fixtures/             template-rows.json, excel-style.xlsx, tricky.xlsx
└── LIVE-QUIZ-BUILD.md   this file
```

## Host question input — Excel upload

The host loads questions by uploading an `.xlsx` / `.csv` file (drag &
drop or click; old binary `.xls` must be saved as `.xlsx`). Parsing happens
entirely in the browser with `xlsx-rows.js` + `quiz-parser.js` — **no
file leaves the host's device** — and the resulting question array is sent
over the WebSocket in the `start` message. A JSON-paste fallback is kept under
"Advanced" for power users.

### Excel schema

Row 1 is the header row. Required columns (case-insensitive, spaces ignored):

| Field | Accepted header names | Required | Contents |
|---|---|---|---|
| Question | `question`, `q`, `prompt`, `stem`, `questiontext` | yes | the question text |
| Option A | `a`, `optiona`, `opt_a`, `choicea`, `choice1`, `option1`, `1` | yes | first option |
| Option B | `b`, `optionb`, `opt_b`, `choiceb`, `choice2`, `option2`, `2` | yes | second option |
| Option C | `c`, `optionc`, `opt_c`, `choicec`, `choice3`, `option3`, `3` | yes | third option |
| Option D | `d`, `optiond`, `opt_d`, `choiced`, `choice4`, `option4`, `4` | yes | fourth option |
| Answer | `answer`, `correct`, `correctanswer`, `key`, `ans`, `right` | yes | the correct option (see below) |
| Explanation | `explanation`, `reason`, `rationale`, `exp`, `why` | no | shown after each question's time-up |

### Answer cell formats (all accepted)

- **Letter** `A` / `a` / `B` / `b` / `C` / `c` / `D` / `d` → option 0/1/2/3
- **One-based number** `1` / `2` / `3` / `4` → option 0/1/2/3 (the Excel convention)
- **Zero-based number** `0` → option 0 (bare 1/2/3 are read as one-based; only `0` is unambiguous zero-based)
- **Option text** — the exact text of the correct option, matched case-insensitively

The template ships with answers in `A` / `B` / `2` (one-based) to demonstrate
the accepted formats.

### Template

`live-quiz-template.xlsx` is included; **"Download template"** in the page
downloads that file. To regenerate from source:

```bash
python3 tools/make_template.py      # writes live-quiz-template.xlsx + tests/fixtures/template-rows.json
```

### Validation

Each row is validated independently; bad rows are skipped with a row-numbered
error shown in the parse-result panel, good rows still load. A quiz won't
start unless at least one valid question was parsed. The 19 parser tests in
`tests/quiz-parser.test.mjs` cover: the end-to-end `.xlsx` fixture, every
answer format, header aliases, case/spacing tolerance, blank-row skipping,
missing-column detection, and row-level errors.

## Architecture

```
Browser (index.html / live-quiz.html)
   │  WebSocket  wss://aushadhi.cprecnepal.org.np/live/ws?room=XXXXXX&role=host|participant  (then {type:'auth', email, token})
   ▼
Cloudflare Worker (worker.js)
   ├── /live/create  (POST)  → mint a 6-char room code
   ├── /live/ws      (WS)    → env.LIVE_ROOM.idFromName(roomCode) → stub.fetch(req)
   ├── /assets/*, /privacy.html, /terms.html  → unchanged (repo assets)
   └── everything else → Apps Script upstream (unchanged)
   ▼
LiveRoom Durable Object (liveroom.mjs)   — one instance per room code
   • in-memory room state (roster, questions, scores, phase)
   • hibernatable WebSockets (state.acceptWebSocket + webSocketMessage/Close/Error)
   • phase machine: lobby → playing → results
   • scoring: 200 base + up to 800 speed bonus per correct answer
   • reconnect-by-name: a dropped participant rejoins and keeps their score
```

Room state is kept in the Durable Object's own storage (so it survives
hibernation) and deleted automatically when the room ends — see "v3.54 changes".

## Message protocol (JSON over WebSocket)

**Client → Server**

| type | fields | who | purpose |
|---|---|---|---|
| `auth` | `email`, `token` | any | **first message** — sign in with the Aushadhi session |
| `auth` (guest) | `guest: true`, `name`, `email`, `key` | participant | v3.80: join without an account (only if the room allows guests) |
| `settings` | `allowGuests` | host | v3.80: turn guest join on/off (also `schedule {allowGuests}`) |
| `start` | `questions[]`, `durationMs` | host | begin the quiz (lobby → playing) |
| `answer` | `index`, `option` | participant | submit an answer for the current question |
| `next` | — | host | advance to the next question |
| `end` | — | host | end the quiz immediately (→ results) |
| `leave` | — | any | graceful disconnect |
| `ping` | — | any | keepalive (server replies `pong`) |

**Server → Client**

| type | fields | who receives | purpose |
|---|---|---|---|
| `hello` | `needAuth` | the joiner | socket open — send `auth` |
| `auth-failed` | `message`, `sessionExpired`, `guestsClosed?`, `guestInput?` | the joiner | sign-in refused (socket closed, code 4003); v3.80 flags: room is members-only / fix the name or email |
| `joined` | `role`, `name`, `admin`, `phase`, `currentIndex`, `total`, `participantCount`, `yourScore`, `yourStats`, `yourStreak`, `notice` | the joiner | signed in; name from the profile |
| `roster` | `participants[]` | host | current participant list |
| `participant-joined` / `participant-left` | `name` (hosts/admins only), `count` | everyone else | roster change |
| `host-left` / `host-back` | — | participants | host disconnected / returned |
| `question` | `index`, `total`, `question`, `options`, `durationMs`, `startTime`, `remainingMs`, `answered`, `players`, `yourScore`, `yourStreak` | everyone | new question pushed (also on reconnect) |
| `answer-ack` | `index`, `locked` | the answerer | answer received — correctness is **not** revealed yet |
| `answered` | `count`, `of` | host | answer progress |
| `time-up` | `index`, `total`, `answer`, `explanation`, `leaderboard`, `dist[]`, `answeredCount`, `players`, `yourAnswer`, `yourCorrect`, `yourScore`, `yourRank`, `yourPoints`, `yourStreak`, `yourStats` | everyone (personalised) | question closed |
| `results` | `podium[]`, `leaderboard[]`, `players`, `total`, `yourScore`, `yourRank`, `yourStats` | everyone (personalised) | final podium |

**v3.78 — leaderboard privacy.** Board rows are `{rank, name, you, score, correct, incorrect}`, built per viewer: hosts and admins (the `accessAdmin` flag from `getProfile`) get every name; a student gets `name` only on their own row (`you: true`) and `null` for everybody else. `incorrect` = wrong answers + unanswered questions. `yourStats` = `{correct, incorrect, wrong, unanswered}`. `dist[]` = how many players picked each option (no names).
| `room-closed` | `message` | everyone | room expired and was deleted |
| `scheduled` / `unscheduled` | `schedule` {code, title, startAt, startsInMs, total, durationMs, revealMs, listed, allowGuests} | everyone | v3.79: schedule set / changed / cancelled |
| `settings` | `allowGuests` | host | v3.80: room setting changed |

**v3.81 — manage from anywhere.** The `__index__` object now keeps every room from `schedule` (or `start`) until the room is wiped: entries `{code, title, startAt, total, durationMs, listed, state: scheduled|live|done, until, allowGuests}`, put by the room on schedule / begin / end / settings, removed on unschedule and wipe, and dropped by the index once `until` passes (v3.79 entries: `until = startAt + 60 s`). `GET /live/ws/upcoming` (`/index/list`) is unchanged: listed, not-yet-started, without the new fields. `POST /live/ws/manage` (body `{email, token}` as text/plain, so no preflight; CORS for our site) checks the session with Apps Script (`verifySession_`, admin required → 401/403) and returns `/index/list?all=1`: live first, then upcoming, then finished, max 100. An admin who connects with `role=host` while another host is online becomes a **co-host** (role `host`, same controls; `hostPid` unchanged); `host-left` is sent only when no host socket remains and `host-back` only when the first host returns. Client: admins' list with Live now / Finished / link-only / guests badges, Manage · Manage (live) · Results, `← All live quizzes` in the room, refresh every 30 s; falls back to the public list + `live_hosted` if `/manage` is unavailable.

**v3.82 — everyone sees what is on.** New index state `open` (a "Start now" room in the lobby that the host listed). `settings` accepts `listed` (any phase) and `title` (lobby only, 80 chars); the room re-syncs its index entry (`indexSync_`: playing → live, results → done, scheduled → scheduled, listed lobby → open, otherwise removed), and refreshes an open entry whenever someone joins. `unschedule` sets `listed = false` (cancelled quizzes are not shown as open). The public `/index/list` now returns listed rooms that are **live**, **open** or **scheduled and not started**, ordered live → open → scheduled, each with `state` (still no `until`/`allowGuests`/`listed`). `joined` carries `title`, plus `listed` for the host. Client: title and "show on the list" apply to both modes (sent in `settings`), `#room-listed` switch in the room, students' list shows Live now / Open badges. Dashboard: `assets/live-now.js` (loaded by index.html, not inlined; own domain only) shows the card `#live-now` in `#panel-overview` and turns the menu's Live Quiz badge into "● LIVE"; Join stores `live_join`, clears the frame's `src` and opens the Live panel. `sw.js` never caches `/live/ws*`.

**v3.80 — guests with the link.** When `meta.allowGuests` is on (host's `settings`/`schedule`; the client ticks it by default), a participant socket may send `{type:'auth', guest:true, name, email, key}` instead of a token. The server checks the name (2–60 chars, must contain a letter), the email format and `key` (16–64 chars of `[A-Za-z0-9_-]`, random, kept in the guest's `localStorage.live_guest`). The seat id is `sha256('guest:'+email)` (never equal to an account seat) and the seat stores `sha256('guest-key:'+key)`, so another device with the same email is refused ("already playing") while the same device can rejoin after a reload. Guests never host, never hit Apps Script and bypass the premium Live gate. Guest name and email are stored on the seat (deleted with the room). `joined` carries `guest`; hosts/admins also get `allowGuests`. Board and roster rows for hosts/admins add `guest` and `email` (guests only; accounts stay `null`); students' rows are unchanged. The host's `results` board holds up to 2000 rows (players still get 100) for the CSV download. Links: `live.html` sends a signed-out `?join=` visitor to `/live-quiz?standalone&join=CODE`, and so does `index.html` (service-worker path) unless `&signin` is present ("Sign in instead").

**v3.79 — scheduled, self-running rooms.** Host messages: `schedule {questions, startAt, title, durationMs, revealMs, listed}` (lobby only; 30 s – 60 days ahead; resend without questions to move the time/title), `unschedule`, and `start {auto, revealMs}` (questions may be omitted once scheduled). The room keeps the questions in storage, is not cleaned up before `startAt + 3 h`, starts on its alarm, and in auto mode schedules `nextAt = time-up + revealMs` (time-up carries `nextInMs`). Listed rooms are written to an index (a LiveRoom named `__index__`, reachable only from inside the Worker); `GET /live/ws/upcoming` returns `{quizzes:[{code,title,startAt,startsInMs,total,durationMs}]}` (no-store; CORS only for our site). Share link: `/live?join=CODE` → `live.html` → `/?route=live&join=CODE` → the app stores `live_join` and opens Live → the quiz page joins.
| `error` | `message` | the sender | protocol/guard error |
| `pong` | — | the pinger | keepalive reply |

### Question shape

```json
{
  "question": "Which drug class is first-line for essential hypertension?",
  "options": ["Thiazide diuretics", "Nitrates", "Statins", "SSRIs"],
  "answer": 0,
  "explanation": "Thiazide diuretics are recommended as initial therapy…"
}
```

`answer` is the zero-based index into `options`. `explanation` is optional and
shown after each question's time-up.

## How to integrate into the existing repo

1. **Copy the two worker files** into your repo:
   - `worker/liveroom.mjs` (new file)
   - `worker/worker.js` (replaces your current `worker/worker.js` — your
     existing proxy logic is preserved verbatim; the only additions are the
     `import { LiveRoom }`, `export { LiveRoom }`, and the `handleLive_`
     route block inserted before the Apps Script fallthrough)

2. **Replace `wrangler.toml`** with the patched version (adds the
   `LIVE_ROOM` binding and the `v1-live-quiz` migration).

3. **Deploy:**
   ```bash
   npx wrangler deploy
   ```
   The first deploy with the new DO class applies the migration automatically.
   If your account rejects `new_sqlite_classes`, change the migration line in
   `wrangler.toml` to `new_classes = ["LiveRoom"]` and redeploy.

4. **Test locally** with `wrangler dev` (Miniflare/workerd):
   ```bash
   npx wrangler dev
   ```
   Then open `live-quiz.html` from this package — it auto-detects
   `127.0.0.1:8787` and connects to the local dev server. Open the page in
   two browser windows: one as Host (click "Host a quiz" → "Load pharmacy
   sample" → "Create room"), one as Participant (enter the room code).

5. **Run the unit tests** (no Cloudflare account needed):
   ```bash
   node --test tests/live.test.mjs tests/quiz-parser.test.mjs   # 29 checks total
   ```
   - `live.test.mjs` (10): start + question broadcast, correct/wrong scoring,
     leaderboard sorting, host next/end, non-host guard, double-answer guard,
     wrong-index guard, empty-questions guard, disconnect + count.
   - `quiz-parser.test.mjs` (19): end-to-end parse of the real `.xlsx` fixture,
     every answer format (A-D, 1-4, 0, option text), header aliases,
     case/spacing tolerance, blank-row skipping, missing-column detection,
     row-level validation errors.

## Wiring it into the real Aushadhi UI (`index.html`)

`live-quiz.html` is a standalone demo so you can validate end-to-end without
touching the production SPA. To ship it to candidates, port the two views into
`index.html` as new routes/screens:

- **Host screen**: reached from the admin panel (admin-only). Loads questions
  from the server-side question sets (`getMCQs`, signed-in) instead of the
  file upload, then connects as host.
- **Participant screen**: reached from the dashboard ("Join a live quiz").
  Already uses the signed-in profile name (v3.54).

The WebSocket plumbing (`connect`, `handleMessage`, `send`, the countdown) in
`live-quiz.html` is framework-free and copies straight into the SPA — wrap it
in your existing Tailwind component structure.

### Feeding the MCQ bank to the host

The host `start` message takes a `questions[]` array. To pull from the
question bank, call the existing signed-in `getMCQs` endpoint (the public
`mcqs-npc.json` / `mcqs.xlsx` files were removed in v3.49) and map each entry
to `{ question, options, answer, explanation }`.

### Persisting final scores to Sheets (optional, recommended)

After the `results` message, the host (or each participant) can POST the final
score to the existing Apps Script `saveScore` endpoint with a `mode: 'live'`
flag, so live quiz attempts appear in the candidate's History alongside
self-paced quizzes. This requires a small addition to `Code.gs` to accept the
new mode — out of scope for this package, but a clean follow-up PR.

## Scaling, limits, and known constraints

- **Durable Object concurrent connections**: a single `LiveRoom` comfortably
  holds a few hundred concurrent WebSocket connections. For typical
  Friday-night revision sessions (20–100 candidates) this is plenty.
- **Storage-backed state (v3.54)**: survives hibernation; deleted
  automatically (30 min after results / 10 min after everyone leaves / 3 h idle).
- **Reconnect by account**: a participant who drops and rejoins keeps their
  score and is shown the current question (or its result). A second tab or
  device for the same account replaces the first connection.
- **Question timer**: a Durable Object alarm, so it fires even if the object
  was evicted.
- **Sign-in**: one Apps Script `getProfile` call per connection (read-only, so
  it is answered even when the script is busy writing); hosts add one
  `diagnose` call. 100 players joining at once means ~100 quick reads.
- **Limits**: up to 200 questions per room; leaderboards sent to clients are
  capped at 100 rows.

## Security notes (carry-forward from the QA report)

- The `/live/create` and `/live/ws` responses already inherit the Worker's
  security headers (HSTS, CSP, nosniff, etc.) for non-WebSocket replies.
  WebSocket 101 responses intentionally bypass those (the upgrade handshake
  doesn't use them).
- Names and all question text are length-capped and sanitized in the DO
  (`sanitizeName_`, `normalizeQuestion_`), and the page renders every
  server-supplied string with `textContent` (never `innerHTML`).
- Tokens are sent in the first WebSocket message, not in the URL, and are
  never stored. Storage holds display names and scores keyed by a SHA-256 id
  of the email — see Privacy Policy v1.3 (sections 4 and 7).
- The live-quiz page loads only same-origin files under a strict CSP.

## Effort to production

- **Done (v3.54)**: DO + Worker routing + client + sign-in + persistence + tests.
- **Port to `index.html`**: ~1 day (links from the admin panel / dashboard,
  host questions from the question bank).
- **Score persistence to Sheets**: ~half day (add `mode: 'live'` to
  `saveScore` in `Code.gs`).
- **Testing in staging**: ~1 day (`wrangler dev` + a 50-player load test).

## Versioning note

Written as v3.50 (PR #71, merged alongside v3.53's QR change); hardened and
re-versioned as **v3.54**. Verify with
`node --test tests/live.test.mjs tests/xlsx-rows.test.mjs tests/quiz-parser.test.mjs`
and `node tests/worker.test.mjs`.

---

## Promoting a room: the admin flyer editor (v3.91)

Once a room exists, **Admin Panel → Flyer editor** (`/admin/flyer`) turns its 6-letter code into
a shareable poster: canvas-rendered in four formats, with the QR drawn in the browser from the
vendored generator (the code never goes to a QR web service) and a **From live rooms** button that
prefills the code of a listed room straight from `/live/ws/upcoming`. Export PNG for social, or a
layered SVG that Canva imports with the copy still editable; an optional **Send to Canva** button
(Worker secrets required) uploads the PNG to the admin's Canva library and opens the design.
Setup, limits and the exact API chain: [`docs/CANVA-FLYER.md`](docs/CANVA-FLYER.md).

