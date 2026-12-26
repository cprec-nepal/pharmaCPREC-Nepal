# Daily Facebook post — your own questions (optional)

`tools/daily-post.mjs` (run twice a day by `.github/workflows/daily-facebook-post.yml` — 07:00 and 17:00 Nepal time, slots 1 and 2)
posts one question a day from the public NPC model set that is already in the website.
That pool has 74 questions with explanations, so the cycle repeats after 74 days.

To post your own question on a particular day (exam day, festival, a hot topic), create `social/daily-questions.json`:

```json
[
  {
    "q": "Drug of choice for anaphylactic shock is",
    "options": ["Adrenaline", "Atropine", "Hydrocortisone", "Diphenhydramine"],
    "answer": "A",
    "explanation": "Adrenaline 0.5 mg IM (1:1000) is first line; antihistamines and steroids are add-ons.",
    "subject": "Pharmacology",
    "date": "2026-12-15"
  }
]
```

Rules:
- `date` is required (YYYY-MM-DD, Nepal date). The question replaces the usual one on that day's slot only; the daily rotation does not shift.
- `slot` is optional: `"1"` replaces only the morning post (07:00 NPT), `"2"` only the evening post (17:00 NPT). **Omit it to replace the morning post.** With two posts per day the morning and evening are different questions.
- Exactly 4 options.
- `answer` is A, B, C or D.
- Question up to 260 characters, each option up to 110 characters.
- The explanation is shown in the next post's caption (the post right after this one).

**This file is public**, like the posts themselves, so only put questions here that you are happy to publish (never the premium bank).

## Separate study-note posts

`.github/workflows/study-note-post.yml` schedules a separate Facebook study-note
post at 12:00 Kathmandu time (06:15 UTC), in addition to the two question posts.
GitHub Actions schedules may be delayed or missed; they are not exact-time delivery.
The seven short notes in `social/study-notes.json` rotate daily and repeat weekly.
They are adapted from the private lecture PDFs, which are **never published**:
no source file name, page number or link appears in the Facebook caption, the
image, or this public file (the sources stay in the private master — see
`.gitignore`). Review the notes before enabling publishing or changing
educational content. The notes do not reveal the previous MCQ answer;
that remains in the next question post. The note ledger is separate from the MCQ
ledger, so a note does not replace a question. A manual workflow run defaults to a
preview; select **Publish to Facebook** to post. The `daily-post` release must
already exist, and Facebook credentials must be configured. If the Facebook upload
succeeds but saving the release ledger fails, check the Page before rerunning to
avoid a duplicate.

For scheduled question runs, the release ledger determines the next slot: `.1`
first, then `.2`, even if GitHub starts the cron jobs out of order. Scheduled
runs stop if the ledger cannot be loaded. If `.2` was already published without
`.1` on the same date, the workflow skips rather than publishing `.1` after it;
check the Facebook Page and the ledger before any manual correction. Manual
workflow dispatches still use the selected slot and can bypass this ordering.

## AI tutor videos (TikTok + Facebook) — free

`.github/workflows/ai-tutor-video.yml` + `tools/ai-tutor-video.mjs` make a
narrated AI-tutor lesson video every day at 19:00 Nepal time: a question hook,
the explanation, the answer reveal, an exam tip and a practice CTA — as a
vertical video for TikTok/Facebook Reels (plus a square copy for the Facebook
feed), with a free neural voice-over (Microsoft Edge TTS, no key, no cost).
See [`docs/AI-TUTOR-VIDEOS.md`](../docs/AI-TUTOR-VIDEOS.md) for how to preview,
post, change the voice (English or Nepali), and the schedule.

To teach a topic of your own, add a lesson to `social/ai-tutor-lessons.json`
(same format as the examples there). This file is public, like the videos
themselves — never put premium-bank questions or private material in it.
A manual workflow run defaults to a preview (nothing is posted); posting
reuses the existing Facebook/TikTok secrets and never posts the same lesson
twice for a date (ledger: `ai-tutor-state.json` on the daily-post release).
