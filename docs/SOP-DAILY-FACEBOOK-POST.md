# SOP — Daily Facebook "Question of the Day" (automatic posting, twice a day)

| | |
|---|---|
| **SOP no.** | SOP-27 (full version; the summary is in `SOP.md`) |
| **System** | Aushadhi License Hub — CPREC Nepal |
| **Facebook Page** | Aushadhi License Hub (Page id `1452178794652745`) |
| **Owner** | CPREC Nepal — Super Admin |
| **Effective** | 4 December 2026 |
| **Applies to** | Code v3.86+ (`tools/daily-post.mjs`, `.github/workflows/daily-facebook-post.yml`) |
| **Click-by-click Facebook setup** | Annex A → [`docs/FACEBOOK-AUTOPOST.md`](FACEBOOK-AUTOPOST.md) |
| **TikTok (v3.72)** | Section 19 · click-by-click: Annex B → [`docs/TIKTOK-AUTOPOST.md`](TIKTOK-AUTOPOST.md) |

---

## 1. Purpose

Publish **two** pharmacy licence-exam MCQs ("Question of the Day") on the Facebook Page **every day, automatically** — one in the **morning (07:00 NPT)** and one in the **evening (17:00 NPT)** — to:
- keep students practising daily, twice a day;
- bring visitors to https://aushadhi.cprecnepal.org.np;
- answer the **previous** post's question in public, with an explanation.

Each day's two posts are labelled **#N.1** (morning) and **#N.2** (evening), where N is the day number. The morning post reveals the previous evening's answer; the evening post reveals that same morning's answer — a continuous chain, so every question is answered under the post right before it.

No one has to post by hand. People only do the one-time setup, the short checks in section 7, and act when an alert comes.

## 2. Scope

**Included:**
- Making the two daily images and captions.
- Posting them to the Facebook Page.
- Commenting the **previous post's** answer under that previous post.
- The download links.
- Special-day questions.
- Token care, monitoring, troubleshooting, and pausing or stopping.

**Not included:**
- Paid boosting and ads.
- Replying to student comments. That is done by the Page moderators.
- Instagram.
- The website's own quizzes (SOP-24).

## 3. Roles and responsibilities

| Role | Who | Responsibilities |
|---|---|---|
| **Super Admin / SOP owner** | CPREC Nepal super admin | Owns this SOP. Holds admin rights on the GitHub repo. Stores and renews the Facebook secrets. Pauses or stops the posts. |
| **Facebook Page admin** | A person with *full control* of the Page | Creates the Meta app and the Page token (Annex A). Makes a new token when Facebook cancels the old one. |
| **Content editor** | Faculty or academic team | Plans special-day questions (section 8). Reports wrong questions or answers. |
| **Page moderator** | Social media team | Checks both posts each day (section 7.1). Replies to comments. Hides spam. |
| **Developer** (optional) | Maintainer of the repo | Changes the design, code or schedule. Keeps the tests passing. |

One person can hold several roles.

## 4. How the system works

### 4.1 Components

| Part | Where | What it does |
|---|---|---|
| Question pool | `mcqs-npc-data.js` (public NPC model set, 74 questions with explanations) | Questions for normal days. A fixed seeded order, so the same (date, slot) always gives the same question and nothing repeats until the whole set has been used twice. Day #1 = 27 Nov 2026. With two posts per day the pool spans 37 days per slot. |
| Special-day questions | `social/daily-questions.json` (optional, **public**) | A question tied to a date (and optionally a `slot`). It replaces that day's slot only. |
| Generator | `tools/daily-post.mjs` | For a given slot draws the 1080×1350 image (labelled #N.1 / #N.2) and writes the caption, posts it to Facebook and comments the previous post's answer. |
| Scheduler | GitHub Actions workflow **Daily Facebook post** | Runs at **07:00 NPT (slot 1)** and **17:00 NPT (slot 2)** every day (01:15 and 11:15 UTC), or when run by hand. |
| Secrets | GitHub → Settings → Secrets → Actions: `FB_PAGE_ID`, `FB_PAGE_TOKEN` | The Page id and the Page token. Never stored in the code. |
| Download links | GitHub release **daily-post** | `today.png`, `caption.txt` and `today.json` (latest slot) plus `today-1.png`/`caption-1.txt` and `today-2.png`/`caption-2.txt` (each post of the day), replaced every run. |
| Backup copy | Actions run → artifact **daily-post** | Kept for 30 days for each run. |
| Admin preview | Website → Admin panel → **Daily Facebook post** card | Shows the latest slot's image, with *Download image*, *Caption text* and a link to the workflow. |

### 4.2 What the post contains

**Image:**
- the question;
- options A–D;
- "Comment the correct answer";
- the logo;
- `aushadhi.cprecnepal.org.np`;
- `support@aushadhi.cprecnepal.org.np`.

**Caption, for example (morning, slot 1):**
```text
🧠 Question of the Day #9.1 · Saturday, 5 December 2026
<question>
A) …  B) …  C) …  D) …
👇 Comment the correct answer (A, B, C or D)! The answer comes with the next post.
✅ Previous answer #8.2: A) …      ← the previous evening's answer
💡 <explanation>
📚 Practise more B.Pharm / NPC license exam MCQs, mock tests and notes: https://aushadhi.cprecnepal.org.np
📧 support@aushadhi.cprecnepal.org.np
#AushadhiLicenseHub #CPRECNepal #NPC #PharmacyLicenseExam …
```

**Answer comment**, posted under the previous post (e.g. the morning post comments under the previous evening's post):
```text
✅ Correct answer: B) …
💡 <explanation>
🧠 The next Question of the Day is up on our page — try it!
📚 https://aushadhi.cprecnepal.org.np
```

## 5. Daily sequence (automatic)

| Time (NPT) | Step | Result |
|---|---|---|
| 07:00 | GitHub starts the **slot 1** workflow. It can start 5–30 minutes late when GitHub is busy. | — |
| +10 s | It reads the latest `today.json` from the release to find the previous evening's post. | It knows the previous post's question and Facebook post id. |
| +20 s | It picks today's slot-1 question (next in the rotation, or a special-day question), draws the image and writes the caption. | `today-1.png`, `caption-1.txt` |
| +30 s | It posts the photo and caption to the Page (unless slot 1 was already posted today), then comments the answer under the previous evening's post. | Post is live. `fbPostId` is saved in `today.json['1']`. |
| 17:00 | GitHub starts the **slot 2** workflow. | — |
| +10 s | It reads `today.json` (now holding this morning's slot-1 record). | It knows this morning's question and post id. |
| +20 s | It picks today's slot-2 question (a different question), draws the image, writes the caption. | `today-2.png`, `caption-2.txt` |
| +30 s | It posts the photo and caption to the Page (unless slot 2 was already posted today), then comments the answer under this morning's post. | Post is live. `fbPostId` saved in `today.json['2']`. |
| +40 s | It updates the release links and saves the 30-day backup. | Download links show the latest slot; both slots are in `today.json`. |

**Safety rules built in:**
- It never posts the same slot twice on the same date. Repeated runs skip, unless *Post again* is ticked.
- If posting fails, the image and caption are still published to the download links. The run then shows a red ✗ with Facebook's reason.
- If only the answer comment fails, the post still counts as done. The run shows a yellow ⚠.

## 6. One-time setup

Do this once. Repeat it only when the token is cancelled (section 10).

| # | Step | Who | Details |
|---|---|---|---|
| 6.1 | Create a Meta developer account and the app **Aushadhi Daily Post**, then switch it to **Live** | Page admin | Annex A, Parts 1–3 |
| 6.2 | Get a token with **pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_engagement** | Page admin | Annex A, Part 4 |
| 6.3 | Extend the token, run `me/accounts?fields=id,name,access_token`, and copy the **Page** `id` and `access_token` | Page admin | Annex A, Part 5 |
| 6.4 | Check it in the Access Token Debugger: it must say **Type: Page** and **Expires: Never** | Page admin | If it says *User* or shows an expiry date, repeat 6.3 |
| 6.5 | Add the GitHub secrets `FB_PAGE_ID` = `1452178794652745` and `FB_PAGE_TOKEN` = the Page access_token | Super admin | https://github.com/cprec-nepal/pharmaCPREC-Nepal/settings/secrets/actions |
| 6.6 | Turn on failure emails | Super admin | GitHub → your avatar → **Settings → Notifications → Actions** → tick **Email** and **Only notify for failed workflows** |
| 6.7 | Test it: **Actions → Daily Facebook post → Run workflow**, branch `main`, **Slot** = 1, tick **Also post to Facebook** | Super admin | Green ✓ and the post appears on the Page |
| 6.8 | Enable Admin-panel post alarms | Repo owner | Create a fine-grained GitHub PAT scoped to this repo with **Actions: Read and write**; run `wrangler secret put GITHUB_WORKFLOW_TOKEN` and paste the PAT; deploy the Worker. Never put this value in Git or the browser. |

**Status on 4 Dec 2026:**
- Steps 6.1–6.5 and 6.7 are done, and the first automatic post went live.
- 6.4 still needs fixing: the secret holds a *personal* token. Replace it with the Page token (section 10.2) before it expires.

## 7. Routine checks

### 7.1 Daily, 2 minutes, by the Page moderator, after 07:30 and 17:30 NPT
1. Open the Facebook Page. The latest Question of the Day (#N.1 by ~07:30, #N.2 by ~17:30) should be at the top.
2. Under the **previous** post there should be the **✅ Correct answer** comment (morning run comments under the previous evening's post; evening run comments under that morning's post).
3. Read the question once. If the question or answer is wrong, delete the post and report it to the content editor (section 9.6).
4. If there is no post by **08:30 (slot 1)** or **18:30 (slot 2)**, go to section 11.

### 7.2 Weekly, 5 minutes, by the super admin
1. **GitHub → Actions → Daily Facebook post.** The last 14 runs (7 days × 2) should all show a green ✓.
2. Open the latest run. If there is a yellow ⚠ *personal token* warning, do section 10.2.
3. Check that the Admin panel card shows the latest image.

### 7.3 Monthly, by the content editor
- Plan next month's special-day questions (section 8): exam dates, results day, Dashain/Tihar wishes with a question, World Pharmacists Day (25 September), and so on.

### 7.4 Every 60 days, by the super admin
- GitHub turns off scheduled workflows in a repository with **no commits for 60 days**, and emails a warning first.
- If you get that warning, or the Actions page says the workflow is disabled, click **Enable workflow** (section 13).

## 8. Planning special-day questions (content editor)

1. Write the question with exactly 4 options and one correct answer (A–D). Add a short explanation, which appears in the next post's caption and answer comment.
   - Limits: question up to 260 characters, each option up to 110 characters.
2. Add it to `social/daily-questions.json`. On GitHub: open the file → ✏️ Edit, or *Add file → Create new file* the first time.
   ```json
   [
     {
       "q": "Drug of choice for anaphylactic shock is",
       "options": ["Adrenaline", "Atropine", "Hydrocortisone", "Diphenhydramine"],
       "answer": "A",
       "explanation": "Adrenaline 0.5 mg IM (1:1000) is first line.",
       "subject": "Pharmacology",
       "date": "2026-12-15",
       "slot": "1"
     }
   ]
   ```
   - `date` is the Nepal date as YYYY-MM-DD and is required.
   - `slot` is optional: `"1"` replaces only the morning post, `"2"` only the evening post. **Omit it to replace the morning post (slot 1)** — the evening post stays on the rotation.
   - It replaces only that day's slot. The rotation is not shifted.
3. **Commit** to `main` before 07:00 on that date.
4. Optionally preview it: **Run workflow** with **Date** = that day, **Slot** = that slot, and *Also post to Facebook* **unticked**. Then look at the Admin card or the release `today-1.png` / `today-2.png`.
   - The release now shows the preview. The next scheduled run puts back the real day's image.
5. ⚠ **This file is public.** Never copy premium or paid question-bank items into it.

## 9. Manual operations

| # | Task | How |
|---|---|---|
| 9.1 | **Post now** (for example, after setup or after a failed morning/evening) | Actions → Daily Facebook post → **Run workflow** → choose **Slot** → tick **Also post to Facebook** → Run. If that slot is already posted, it skips (✓ "Already posted today"). |
| 9.2 | **Post again on the same slot** (for example, after deleting a wrong post) | Same as 9.1, and also tick **Post again even if this slot was already posted**. Fix the question in the source first (9.6). |
| 9.3 | **Make an image without posting** (preview or design check) | Run workflow with *Also post* unticked, and optionally a **Date** and **Slot**. |
| 9.4 | **Post by hand** (Facebook not connected, or an outage) | Admin panel → Daily Facebook post → **Download image** + **Caption text**. Then Facebook Page → Create post → add the photo → paste the caption → Post. The links are https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/today-1.png (or today-2.png) and …/caption-1.txt (or caption-2.txt). A hand post is not recorded, so the next post's answer comment is skipped. The caption still shows the answer. |
| 9.5 | **Schedule a week ahead without automation** | Run 9.3 for each (date, slot) and download each image from the run's artifact. Schedule them in Meta Business Suite → Planner. |
| 9.6 | **Correct a wrong question or answer** | 1) Delete the Facebook post. 2) Correct the question in the source: `mcqs-npc-data.js` for the rotation, or `social/daily-questions.json` for special days. The developer commits it. 3) Run 9.2 for that slot. |
| 9.7 | **Skip a day** | Disable the workflow for that day (section 13) and enable it again afterwards. The rotation is based on the date, so nothing shifts. |
| 9.8 | **Publish a fresh question now** | Aushadhi Admin → Daily Facebook post → **Post a new question now**. This is Facebook-only and selects a question different from today's two automatic questions. Requires setup 6.8. |
| 9.9 | **Set/cancel an alarm** | Admin → Daily Facebook post → choose **One-time**, **Every day**, or **Every week**, set the time in Kathmandu, then **Save schedule**. Pending alarms appear below and can be canceled. Requires setup 6.8. |

## 10. Token management

### 10.1 When Facebook cancels the token
A Page token made from an extended token does not expire with time. Facebook cancels it when:
- the Page admin who made it changes their **Facebook password** or logs out of all sessions after a security alert;
- that person stops being a Page admin, or loses *full control*;
- the app **Aushadhi Daily Post** is deleted or its permissions are removed (Facebook → Settings → *Business integrations*);
- Meta asks the app for a security or data-use check-up and it is not completed.

You will notice a red ✗ run with a message such as **"Facebook rejected FB_PAGE_TOKEN: … (code 190)"**, and no post on the Page. Do 10.2.

### 10.2 Renewing or replacing the token (10 minutes)
1. Page admin: do Annex A, **Parts 4–5** (new token → extend → `me/accounts` → copy the Aushadhi License Hub `access_token`).
2. Check in the Access Token Debugger that it says **Type: Page** and **Expires: Never**.
3. Super admin: GitHub → Settings → Secrets and variables → Actions → **FB_PAGE_TOKEN → Update** → paste → Save.
4. Run workflow → *Also post to Facebook* ticked. If today is already posted it shows ✓ "Already posted today … Facebook token OK", which confirms the new token works without posting twice. If today was missed, it posts now.

### 10.3 If the token leaks (shared in chat, email or a file)
1. Within 24 hours: Facebook → Settings & privacy → Settings → **Business integrations** → remove **Aushadhi Daily Post**. This cancels every token from it.
   - Or change the Page admin's Facebook password.
2. Add the app back by doing Annex A, Parts 4–5, then do 10.2.
3. Note the date in the record log (section 15).

**Rules:**
- The token is only ever pasted into GitHub secrets.
- Never put it in the repository, chat, email, WhatsApp, the website or screenshots. The repository is **public**.

## 11. Troubleshooting

Find the run: **GitHub → Actions → Daily Facebook post → the newest run**. The red or yellow notes at the bottom of the summary page state the reason.

| Symptom or message | Cause | Fix |
|---|---|---|
| No run at 07:00 / 17:00 at all | GitHub delay (wait 30 min), or the workflow is disabled (60-day rule) | Wait, then Actions → Daily Facebook post → **Enable workflow** / **Run workflow** (9.1) |
| ✓ green, but "Facebook not connected (FB_PAGE_ID / FB_PAGE_TOKEN)" | The secrets are missing or misspelt | Section 6.5. Names must be exactly `FB_PAGE_ID` and `FB_PAGE_TOKEN`. |
| ⚠ "FB_PAGE_TOKEN is your personal token, not the Page token" | A personal token was saved. It works until it expires (1 hour to 60 days). | Section 10.2 |
| ✗ "Facebook rejected FB_PAGE_TOKEN: … (code 190)" | The token is cancelled or expired | Section 10.2 |
| ✗ "… cannot manage Page … Pages it can manage: X = 123…" | Wrong `FB_PAGE_ID`, or the person is not a Page admin | Put the listed id in `FB_PAGE_ID`, or make a token as a Page admin |
| ✗ "(#200) … pages_manage_posts" / "permission" | A permission was not given | Annex A, Part 4 with all 4 permissions, then 10.2 |
| ✗ "publish_actions … deprecated" | A personal token was used together with a wrong id | Check `FB_PAGE_ID` = `1452178794652745`, then do 10.2 |
| ⚠ "Could not comment the answer on the previous post" | `pages_manage_engagement` missing, or the previous post was deleted | Posting still works. Add the permission (10.2). For a deleted post, nothing is needed. |
| No answer comment and no warning | The previous post was posted by hand or was missed, so there is no post to comment on | Nothing to do. This post's caption still shows the previous answer. |
| ✓ "Already posted today — not posting twice. Facebook token OK." | Normal on a second run of the same slot | To post again, use 9.2 |
| Post shows on the Page but students can't see it | App still in Development mode | Annex A, Part 3: switch to **Live** |
| Image or caption is wrong (typo, wrong answer) | Error in the source question | Section 9.6 |
| ✗ in "Install renderer" or "Make today's image" with no Facebook message | GitHub or npm outage, or a code problem | Re-run the job (run page → **Re-run jobs**). If it fails again, post by hand (9.4) and tell the developer. |
| Admin card shows no image | The release is not created yet, or the browser cached an old copy | Run 9.3 once, then reload with Ctrl+F5 |

**Escalation:** if a post is missing by 08:30 (slot 1) or 18:30 (slot 2) NPT and you can't fix it within 30 minutes, **post by hand (9.4)**, then fix the cause.

## 12. Changing the design, time or content (developer)

- **Post times:** change the two `cron:` lines in the workflow. The value is UTC: NPT = UTC + 5:45, so 07:00 NPT = 01:15 UTC and 17:00 NPT = 11:15 UTC. The slot for each cron is set in the run step (`15 11 * * *` → slot 2).
- **Image or caption:** edit `html()` / `caption()` in `tools/daily-post.mjs`.
- **Two different questions:** selection is in `postIndex()` / `questionAt()` / `pickSlot()` in `tools/daily-post.mjs`.
- **Preview locally:** `npm i --no-save puppeteer-core && node tools/daily-post.mjs --slot 1` (and `--slot 2`). This needs Chrome; the output goes to `daily-post/`.
- **Test before merging:** `node --test tests/daily-post.test.mjs`. All tests must pass. Changes go through a pull request to `main`.
- **Do not change** `START` (2026-11-27) or `SEED`. Changing either renumbers and reshuffles the whole rotation.

## 13. Pause, stop and resume

| Need | Action | Effect |
|---|---|---|
| Pause Facebook posting but keep making the image | Delete the `FB_PAGE_TOKEN` secret | The image and links still update. Nothing is posted. |
| Stop everything | Actions → Daily Facebook post → **⋯** → **Disable workflow** | No runs at all |
| Resume | **⋯** → **Enable workflow**. Add the secret back if it was deleted. | Next run at 07:00 (slot 1) or 17:00 (slot 2). Run 9.1 to post now. |
| Retire permanently | Disable the workflow. Remove the app in Facebook → Business integrations. Delete both secrets. | — |

## 14. Security and content rules

1. Only **public** questions are posted: the NPC model set and `social/daily-questions.json`. **Never post premium or paid content.**
2. Facebook credentials live only in GitHub secrets (section 10.3 rules).
3. Only repo admins can change the secrets or the workflow. Keep the list of repo admins short.
4. Page moderators hide or delete abusive comments. Never post students' personal data.
5. Every change to code, questions or the schedule goes through Git, which keeps a full history of who changed what.

## 15. Records

| Record | Where | Kept for |
|---|---|---|
| Every run (time, result, warnings) | GitHub → Actions → Daily Facebook post | 90 days (GitHub default) |
| Image, caption and record for each slot | The run's **daily-post** artifact | 30 days |
| Today's images, captions and record (`today.json`: date, day #, and per-slot `1`/`2` with `q`, `fbPostId`, `postedAt`, `answeredPrev`, `postError`) | Release **daily-post** | Replaced every run |
| Published posts and answer comments | The Facebook Page | Permanent |
| Changes to questions, code and schedule | Git history / pull requests | Permanent |
| Token renewals and leaks | Super admin's log: date, who, reason | Permanent |

## 16. Quality checklist

| Check | Expected result |
|---|---|
| Both posts live by 07:30 and 17:30 NPT | ✅ every day |
| Answer comment under the previous post | ✅ every post (except after a hand post or a deleted post) |
| Actions runs in the last 7 days | 14 × green ✓ |
| No ⚠ *personal token* warning | ✅ |
| Token type in the Access Token Debugger | Page · Expires: Never |
| Images show the logo, website and email, and the text is readable on a phone | ✅ |
| Mornings and evenings are different questions (labelled #N.1 / #N.2) | ✅ |
| Special days for next month planned | ✅ by the 25th of each month |

## 17. References

- **Annex A**, connecting the Facebook Page click by click: [`docs/FACEBOOK-AUTOPOST.md`](FACEBOOK-AUTOPOST.md)
- **Annex B**, connecting TikTok click by click: [`docs/TIKTOK-AUTOPOST.md`](TIKTOK-AUTOPOST.md)
- Special-day question format: [`social/README.md`](../social/README.md)
- Workflow: [`.github/workflows/daily-facebook-post.yml`](../.github/workflows/daily-facebook-post.yml)
- Generator: [`tools/daily-post.mjs`](../tools/daily-post.mjs). Tests: [`tests/daily-post.test.mjs`](../tests/daily-post.test.mjs). TikTok: [`tools/tiktok-post.mjs`](../tools/tiktok-post.mjs), [`tests/tiktok-post.test.mjs`](../tests/tiktok-post.test.mjs), [`.github/workflows/tiktok-connect.yml`](../.github/workflows/tiktok-connect.yml).
- Main SOP: [`SOP.md`](../SOP.md), SOP-27

## 18. Revision history

| Rev | Date | Change |
|---|---|---|
| 1.0 | 2026-11-27 | Daily image, caption and download links. Optional auto-post (v3.66). |
| 1.1 | 2026-12-04 | Fully automatic: never posts twice a day, answer comment under yesterday's post, readable Facebook errors, cleanup of pasted secrets, personal-token detection. Complete SOP written. |
| 1.2 | 2026-12-05 | TikTok added (v3.72): the same question as a 12-second 1080×1920 video, sent to the TikTok inbox as a draft (or posted directly after TikTok's review). |
| 1.3 | 2026-12-11 | **Two posts per day (v3.86):** morning 07:00 NPT (#N.1) and evening 17:00 NPT (#N.2), two different questions, continuous answer chain (each post comments the previous post's answer), `today.json` now holds both slots, per-slot download files `today-1.*` / `today-2.*`. |

## 19. TikTok (v3.72)

| Item | Detail |
|---|---|
| What | The latest slot's question, as a **12-second vertical video** (`today.mp4`, 1080×1920, made from `today.png` with ffmpeg) plus the same caption |
| When | Same run, right after Facebook (07:00 and 17:00 NPT). A Facebook failure does not stop TikTok, and the other way round |
| Where it goes | **Inbox mode** (default): a draft in the TikTok app — the Page moderator adds a sound, pastes `caption.txt` and posts (≈30 s). **Direct mode** (`TIKTOK_MODE=direct`, only after TikTok's app review): posted automatically with the caption |
| Never twice | `today.json` keeps `tiktok.publishId`; a re-run on the same day skips TikTok unless **Post again** is ticked |
| Secrets | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` (optional `TIKTOK_REFRESH_TOKEN`). Variables: `TIKTOK_MODE`, `TIKTOK_PRIVACY` |
| Login | Connected once with `tiktok-connect.html` + workflow **Connect TikTok**; stored encrypted as `tiktok-state.enc` on the daily-post release and renewed every run; valid 365 days (warning 30 days before) |
| Answer | TikTok has no comment API — the previous answer is in the caption |
| Manual run | Actions → Daily Facebook post (+ TikTok) → Run workflow → tick **Also post** → **Where to post** = *tiktok*, *facebook* or both |

**Daily check (Page moderator, after 07:30 and 17:30 NPT):** open the TikTok draft and post it (inbox mode), or check the video is on the profile (direct mode).
**Monthly (super admin):** Actions → Connect TikTok → Run workflow with *code* empty → green ✓ means the login is fine.
**Troubleshooting:** the table at the end of [`docs/TIKTOK-AUTOPOST.md`](TIKTOK-AUTOPOST.md).
