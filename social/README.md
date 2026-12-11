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
