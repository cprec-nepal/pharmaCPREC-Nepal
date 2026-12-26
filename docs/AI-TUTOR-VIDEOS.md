# AI Tutor videos for TikTok & Facebook — free, automatic

> Companion to [`docs/TIKTOK-AUTOPOST.md`](TIKTOK-AUTOPOST.md) and
> [`docs/FACEBOOK-AUTOPOST.md`](FACEBOOK-AUTOPOST.md). Those two already post the
> daily Question of the Day (a silent 12-second image video). This one adds a
> **narrated AI-tutor lesson**: a 30–70 second vertical video where the tutor
> asks a question, explains it, reveals the answer, gives an exam tip, and
> sends students to free practice.

**Who:** anyone who can run a GitHub Actions workflow (or the commands below).
**Cost: $0.** No paid video, voice or avatar service is used anywhere.
**Time:** ~2 minutes to preview one; posting uses the secrets you already have.

---

## What you get

| File | For |
|---|---|
| `ai-tutor.mp4` (1080×1920, 9:16) | **TikTok**, Facebook Reels/Stories |
| `ai-tutor-square.mp4` (1080×1080) | Facebook feed (optional `--square`) |
| `ai-tutor-poster.png` | Cover image / thumbnail |
| `ai-tutor-caption.txt` | Caption to paste (Facebook or TikTok) |
| `ai-tutor-tiktok-caption.txt` | Same, trimmed to TikTok's 2,200-character title limit |
| `ai-tutor-script.txt` | The exact words spoken, scene by scene (review before posting) |
| `ai-tutor-lesson.json` | Lesson definition + source for reproducibility |

Download links (after the first successful run, replaced daily):

- https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/ai-tutor.mp4
- https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/ai-tutor-square.mp4
- https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/ai-tutor-caption.txt

## The free stack (why it costs nothing)

| Job | Tool | Cost |
|---|---|---|
| Lesson content | Public NPC MCQs (`mcqs-npc-data.js`), `social/study-notes.json`, `social/ai-tutor-lessons.json` | already in repo |
| Scene pictures | HTML → PNG with headless Chrome (`puppeteer-core`), same renderer as the daily post | free |
| Voice-over | Microsoft **Edge neural TTS** (`pip install edge-tts`) — no API key | free |
| Video assembly | **ffmpeg** (fades, loudness-normalised voice) | free |
| Scheduling/posting | **GitHub Actions** (public repo) + your existing Facebook/TikTok secrets | free |

> Honest limit: free tools cannot do a realistic lip-sync "talking human"
> avatar (those services are paid). The AI tutor here is a branded robot-tutor
> mascot with animated scene cards and a natural neural voice — the format
> that actually works on TikTok/Reels and costs nothing to run forever.
> If a scene's voice engine is unavailable, the video is still made silently
> with all words on screen; add a sound in the TikTok app when posting.

## Make one now (no posting — preview only)

GitHub (easiest): **Actions → "AI tutor video (TikTok + Facebook)" → Run
workflow**. Leave **Also post** unticked. Pick the source:

- `mcq` — today's rotating NPC question, explained (default)
- `note` — a study note (`index` chooses which; empty = today's rotation)
- `custom` — a lesson from `social/ai-tutor-lessons.json` (`lesson_id` chooses)

When the run is green, open **Releases → daily-post** and download
`ai-tutor.mp4` + `ai-tutor-caption.txt`, or open the run's `ai-tutor-video`
artifact. Watch it, read `ai-tutor-script.txt`, then post it by hand — or run
the workflow again with **Also post** ticked.

Locally (needs Node 22, Chrome, ffmpeg, and `pip install edge-tts`):

```bash
node tools/ai-tutor-video.mjs --plan-only                 # script + captions only, nothing rendered
node tools/ai-tutor-video.mjs                             # today's MCQ lesson → ai-tutor-post/
node tools/ai-tutor-video.mjs --source note --index 1 --square
node tools/ai-tutor-video.mjs --source custom --lesson-id adrenaline-anaphylaxis
node tools/ai-tutor-video.mjs --no-voice                  # silent, words on screen
```

## Post automatically (uses your existing secrets — nothing new)

The workflow is scheduled **daily at 19:00 Nepal time** (13:15 UTC). On that
schedule it posts by itself **if** the secrets are already set:

- **Facebook:** `FB_PAGE_ID` + `FB_PAGE_TOKEN` with `pages_manage_posts`
  (the same Page token as the photo posts). The square video is posted to the
  Page, falling back to the vertical one.
- **TikTok:** `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` and the connected
  account from [`docs/TIKTOK-AUTOPOST.md`](TIKTOK-AUTOPOST.md). Default
  `TIKTOK_MODE=inbox`: the lesson lands in the TikTok app as a draft —
  open the notification, add a trending sound, paste the caption, **Post**
  (~30 seconds). After TikTok's app audit, set the repo variable
  `TIKTOK_MODE=direct` to post straight to the profile.

A ledger (`ai-tutor-state.json` on the daily-post release) remembers what was
posted, so a lesson is **never posted twice for the same date**. Re-running
with **Force** reposts deliberately. Manual preview runs don't post anything;
identically, if a secret is missing the run still makes the video and tells
you to post it by hand.

## Change the voice (free Edge voices)

Default: `en-IN-NeerjaNeural` (clear Indian English). Change it in the
workflow's **voice** input, the repo variable `AI_TUTOR_VOICE`, or `--voice`:

| Voice | Sounds like |
|---|---|
| `en-IN-NeerjaNeural` | Indian English, female (default) |
| `en-IN-PrabhatNeural` | Indian English, male |
| `ne-NP-HemkalaNeural` | Nepali, female |
| `ne-NP-SagarNeural` | Nepali, male |
| `en-GB-SoniaNeural` | British English, female |
| `en-US-AvaNeural` | American English, female |

Nepali voices read English pharmacy terms with a Nepali accent — good for
pure-Nepali lessons; most tutors prefer an English voice for exam terms.
Find more at https://learn.microsoft.com/azure/ai-services/speech-service/language-support
(voices marked "neural"; the `pip install edge-tts` package needs no key).

## Write your own lesson (custom)

Add an entry to `social/ai-tutor-lessons.json` (public file — the lesson is
published, just like the posts):

```json
{
  "id": "my-lesson-id",
  "title": "Short title shown in the caption",
  "subject": "Pharmacology",
  "scenes": [
    { "type": "hook", "heading": "Question shown on screen?",
      "options": ["A", "B", "C", "D"],
      "body": "Pause, think, and comment A, B, C or D!",
      "say": "Words the tutor speaks for this scene." },
    { "type": "concept", "kicker": "WHY", "heading": "One idea",
      "body": "On-screen text.", "say": "Spoken text (defaults to heading + body)." },
    { "type": "answer", "heading": "B) The correct option", "body": "One-line reminder." }
  ]
}
```

Rules: scene types are `hook | concept | answer | tip | recap | cta`
(a CTA is added automatically). Keep each spoken line under ~90 words;
a whole lesson is happiest at ~120–190 spoken words (≈45–70 seconds).
MCQ lessons are built the same way automatically from the question's
explanation, so custom lessons are for topics the pool doesn't cover.

## Change the time / turn it off

Edit the cron in `.github/workflows/ai-tutor-video.yml`
(`15 13 * * *` = 19:00 NPT). GitHub may delay scheduled runs a little —
it is not exact-time delivery. To stop automatic posting without stopping
previews, run manually with **Also post** unticked, or remove the schedule.
The Question-of-the-Day and study-note posts are unaffected.

## Troubleshooting

- **"No free TTS engine worked"** — install the voice: `pip install edge-tts`
  (the workflow does this). The video is still made silently.
- **Facebook refuses the video** — the Page token needs
  `pages_manage_posts`; re-issue it per
  [`docs/FACEBOOK-AUTOPOST.md`](FACEBOOK-AUTOPOST.md) Part 5. Photos use the
  same token, so if photos post but videos don't, it's this permission.
- **TikTok draft limit** — inbox mode allows 5 waiting drafts; post or delete
  them in the TikTok app.
- **Lesson too long** — the run warns over 90 seconds; shorten the scene
  texts (see the word limits above).
- **Wrong lesson for the date** — use `--source/--index/--lesson-id`
  (or the workflow inputs) to pick explicitly.

## Safety notes

Lessons come only from the public pool and the public files in `social/`.
Private lecture PDFs and the premium question bank are never named, linked
or used (same rule as the study-note post). Review `ai-tutor-script.txt`
before enabling automatic posting for a new custom lesson.
