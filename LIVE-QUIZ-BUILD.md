# Aushadhi Live Quiz — Build Spec & Deploy Guide (v3.50)

Real-time multiplayer quiz for the Aushadhi License Hub, built on a Cloudflare
Durable Object (`LiveRoom`) with hibernatable WebSockets. One `LiveRoom`
instance per quiz session; the room code is the Durable Object name, so every
client that knows the code routes to the same instance.

## What's in this package

```
live-quiz/
├── worker/
│   ├── liveroom.mjs     NEW  — LiveRoom Durable Object class
│   └── worker.js        PATCHED — your existing proxy + /live/create + /live/ws routes
├── wrangler.toml        PATCHED — LIVE_ROOM binding + migration
├── live-quiz.html       NEW  — standalone demo client (host + participant, Excel upload)
├── quiz-parser.js       NEW  — pure Excel→questions parser (single source of truth; browser + Node)
├── live-quiz-template.xlsx  NEW  — ready-to-use Excel template (headers + example rows)
├── tools/
│   └── make_template.py NEW  — regenerates the template .xlsx + the parser test fixture
├── tests/
│   ├── live.test.mjs         NEW  — 10 LiveRoom unit tests (all passing)
│   ├── quiz-parser.test.mjs  NEW  — 19 parser tests incl. end-to-end from .xlsx fixture
│   └── fixtures/template-rows.json  — real rows read back from the template .xlsx
└── LIVE-QUIZ-BUILD.md   this file
```

## Host question input — Excel upload

The host loads questions by uploading an `.xlsx` / `.xls` / `.csv` file (drag &
drop or click). Parsing happens entirely in the browser with SheetJS — **no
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

`live-quiz-template.xlsx` is included. The host can also click **"Download
template"** in the demo UI to generate it on the fly from the browser. To
regenerate from source:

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
   │  WebSocket  wss://aushadhi.cprecnepal.org.np/live/ws?room=XXXXXX&role=…&name=…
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

No PII is persisted to durable storage — room state lives only in memory for
the life of the active session and is discarded when the room empties, which is
the desired behaviour for a live quiz.

## Message protocol (JSON over WebSocket)

**Client → Server**

| type | fields | who | purpose |
|---|---|---|---|
| `start` | `questions[]`, `durationMs` | host | begin the quiz (lobby → playing) |
| `answer` | `index`, `option` | participant | submit an answer for the current question |
| `next` | — | host | advance to the next question |
| `end` | — | host | end the quiz immediately (→ results) |
| `leave` | — | any | graceful disconnect |
| `ping` | — | any | keepalive (server replies `pong`) |

**Server → Client**

| type | fields | who receives | purpose |
|---|---|---|---|
| `joined` | `sessionId`, `role`, `phase`, `currentIndex`, `total`, `participantCount`, (`yourScore`) | the joiner | connection acknowledged |
| `roster` | `participants[]` | host | current participant list |
| `participant-joined` / `participant-left` | `name`, `count` | everyone else | roster change |
| `host-left` | — | participants | host disconnected |
| `question` | `index`, `total`, `question`, `options`, `durationMs`, `startTime` | everyone | new question pushed |
| `answer-ack` | `index`, `correct`, `answer`, `yourScore` | the answerer | per-answer feedback |
| `time-up` | `index`, `answer`, `explanation`, `leaderboard` | everyone | question closed + scores so far |
| `results` | `podium[]`, `leaderboard[]` | everyone | final podium |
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
  from the existing MCQ bank (`mcqs-npc.json` / the `MCQs` sheet) instead of
  the demo textarea, then calls `POST /live/create` and connects as host.
- **Participant screen**: reached from the dashboard ("Join a live quiz").
  Reuses the candidate's logged-in name (no manual name entry) and connects
  with the room code they enter.

The WebSocket plumbing (`connect`, `handleMessage`, `send`, the countdown) in
`live-quiz.html` is framework-free and copies straight into the SPA — wrap it
in your existing Tailwind component structure.

### Feeding the MCQ bank to the host

The host `start` message takes a `questions[]` array. To pull from your
existing NPC bank, fetch `mcqs-npc.json` (already in the repo) and map each
entry to `{ question, options, answer, explanation }` — the schema already
matches (`subject`/`college`/`qnumber` are metadata you can drop for the live
session, or use to filter by faculty first).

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
- **In-memory state**: if the DO is evicted while idle (all sockets closed),
  the room is gone. This is intentional — there is nothing to recover.
  Active sessions with live sockets are not evicted.
- **Reconnect-by-name**: a participant who drops and rejoins with the same
  name + room code keeps their score and is pushed the current question. If
  someone is already connected with that name, the rejoiner gets a fresh
  session instead of hijacking the active one.
- **Question timer**: uses `setTimeout` inside the DO. It is reliable while
  the DO is active (which it is during play). If you later want timer
  survival across DO hibernation, move the deadline into
  `state.storage` and re-arm on wake — not needed for the MVP.
- **No auth on /live/ws**: the MVP does not require an Aushadhi session to
  join a live quiz (anyone with the room code can join). For production,
  validate the candidate's session token in `handleLive_` before forwarding
  to the DO — add a `token` query param and check it against the Apps Script
  session, the same way `saveScore` does after v3.47.

## Security notes (carry-forward from the QA report)

- The `/live/create` and `/live/ws` responses already inherit the Worker's
  security headers (HSTS, CSP, nosniff, etc.) for non-WebSocket replies.
  WebSocket 101 responses intentionally bypass those (the upgrade handshake
  doesn't use them).
- `name` and all question text are length-capped and sanitized in the DO
  (`sanitizeName_`, `normalizeQuestion_`) before being broadcast, so a
  participant cannot inject markup into another participant's screen via the
  roster or leaderboard. The demo HTML also escapes all rendered text.
- No PII is written to durable storage — room state is memory-only — so the
  live quiz adds no new data-retention surface to the Privacy Policy.

## Effort to production

- **This package**: the DO + Worker routing + demo client + tests — done.
- **Port to `index.html`**: ~1 day (copy the two views, wire to the MCQ bank,
  reuse the logged-in candidate name).
- **Auth gate on `/live/ws`**: ~half day (validate session token in
  `handleLive_`).
- **Score persistence to Sheets**: ~half day (add `mode: 'live'` to
  `saveScore` in `Code.gs`).
- **Testing in staging**: ~1 day (load test with 50 concurrent participants).

Total to production-ready: roughly 3 focused days on top of this package.

## Versioning note

This is **v3.50** in your version cadence. When you merge it, follow your
existing pattern: open a PR titled "Live quiz — Cloudflare Durable Object
(v3.50)", describe the new routes + DO + migration, and run
`node --test tests/live.test.mjs` as the verification step (mirrors your
existing `tests/` harness pattern from v3.47).
