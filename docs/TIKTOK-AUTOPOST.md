# Connect TikTok for the daily "Question of the Day" — step by step

> Companion to [`docs/FACEBOOK-AUTOPOST.md`](FACEBOOK-AUTOPOST.md). Both platforms run from the same workflow and post the same question.
> Full SOP (roles, checks, pause/stop): [`docs/SOP-DAILY-FACEBOOK-POST.md`](SOP-DAILY-FACEBOOK-POST.md), section 19.

**Who:** a person who can log in to the **CPREC Nepal TikTok account** **and** is an admin of the GitHub repository.
**Time:** about 30 minutes once, plus waiting for TikTok's review (Part 7).
**Result:** at 07:00 Nepal time every morning, today's question goes to TikTok as a **12-second vertical video** (1080×1920) together with the same caption as Facebook.

> Never send the Client secret or a code in chat, email or WhatsApp. Paste them **only** into GitHub. Tokens are never shown in the run logs.

---

## How it works, and TikTok's rules

TikTok gives two ways to post through its API:

| | **Inbox mode** (default) | **Direct mode** |
|---|---|---|
| What happens at 07:00 | The video arrives in the TikTok app as a **draft**, with a notification | The video is **posted** to the profile with the caption |
| What you do | Open the notification → add a sound → paste the caption → **Post** (about 30 seconds) | Nothing |
| Before TikTok's app review | Works (sandbox) | Only **private** posts ("Only me"), and the account itself must be private |
| After TikTok's app review | Works | Public posts |
| Setting | nothing to set | GitHub variable `TIKTOK_MODE` = `direct` (Part 8) |

Other facts:

- TikTok has **no API for comments**, so yesterday's answer goes in the caption (it already does), not as a comment.
- The video, the caption and the image are always on the download links. If TikTok is down, post by hand: Admin panel → **Daily Facebook + TikTok post** → **TikTok video** + **Caption text**.
  - Video: https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/today.mp4
  - Caption: https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/caption.txt
- TikTok's limits: at most 5 drafts waiting in the inbox, and about 15 posts a day per account. One post a day is far below both.

---

## Part 1 — Get the TikTok account ready (one time)

1. On your phone, log in to the **CPREC Nepal** TikTok account.
2. **Profile → ☰ → Settings and privacy → Security → 2-step verification**: turn it on.
3. Leave the account **public**. *(Inbox mode works with a public account. Only Direct mode before the review needs a private account, and we don't use that.)*

## Part 2 — Become a TikTok developer (one time)

1. On a computer, open **https://developers.tiktok.com** → **Log in** (top right).
2. Log in with the CPREC Nepal TikTok account (or the email you want to manage the app with).
3. Accept the developer terms. If asked, choose to create an **organization** and name it `CPREC Nepal`.

## Part 3 — Create the app

1. Top right → your name → **Manage apps** → **Connect an app** (or **Create app**).
2. Choose the owner: **CPREC Nepal** (the organization) → **Confirm**.
3. On the app page, fill in **Basic information**:
   - **App icon:** upload `assets/logo-1024.png` from this repo.
   - **App name:** `Aushadhi Daily Post`
   - **Category:** *Education*
   - **Description:** `Posts CPREC Nepal's daily pharmacy licence-exam "Question of the Day" video to CPREC Nepal's own TikTok account.`
   - **Terms of Service URL:** `https://aushadhi.cprecnepal.org.np/terms.html`
   - **Privacy Policy URL:** `https://aushadhi.cprecnepal.org.np/privacy.html`
   - **Platforms:** tick **Web** → **Website URL:** `https://aushadhi.cprecnepal.org.np/`
     - If TikTok asks you to **verify** the website, choose **Domain**, copy the `tiktok-developers-site-verification=…` text and add it in **Cloudflare → cprecnepal.org.np → DNS → Add record → Type TXT, Name `aushadhi`, Content = the text** → Save. Then click **Verify** in TikTok (it can take a few minutes).
4. Scroll to **Products** → **Add products**:
   - **Login Kit** → Add. In its settings, under **Web → Redirect URI**, enter exactly:
     `https://aushadhi.cprecnepal.org.np/tiktok-connect.html`
   - **Content Posting API** → Add. Switch **Direct Post** on as well (we start with inbox mode, but this lets you switch later without asking again).
5. **Scopes** (it lists them after adding the products): make sure these three are there — `user.info.basic`, `video.upload`, `video.publish`.
6. Click **Save** (top right). Do **not** submit for review yet.

## Part 4 — Sandbox and the two GitHub secrets

TikTok lets you use a new app in a **Sandbox** before the review. A sandbox has its **own** Client key and secret.

1. On the app page, switch the toggle at the top from **Production** to **Sandbox** → **Create Sandbox** → name it `test`.
2. In the sandbox, copy the same settings if they are not there yet (Login Kit redirect URI, Content Posting API, the three scopes) → **Save**.
3. Sandbox → **Target users** → **Add account** → log in with the **CPREC Nepal TikTok account** and allow it. *(Only these accounts can be connected while in sandbox.)*
4. Sandbox → **Credentials**: you see **Client key** and **Client secret** (click the eye icon to show it).
5. On GitHub, open the repository → **Settings → Secrets and variables → Actions → New repository secret**, and add two secrets:
   - Name `TIKTOK_CLIENT_KEY`, value = the Client key
   - Name `TIKTOK_CLIENT_SECRET`, value = the Client secret

## Part 5 — Connect the account (about 3 minutes)

Do steps 3–7 straight after each other: TikTok's code works **once** and only for a few minutes.

1. On a computer, log in to **tiktok.com** with the CPREC Nepal account (it makes the next step faster).
2. Open **https://aushadhi.cprecnepal.org.np/tiktok-connect.html**
3. Paste the **Client key** (the same one as in `TIKTOK_CLIENT_KEY`). Leave **Also ask for Direct Post** ticked → **Continue to TikTok**.
4. TikTok shows "Aushadhi Daily Post would like to…". Check that it shows the CPREC Nepal account → **Authorize** / **Continue**.
5. You come back to the page: **✓ TikTok allowed access** → **Copy code**.
6. Open **GitHub → Actions → Connect TikTok** (left list) → **Run workflow** → paste the code into **code** → green **Run workflow**.
7. After about 30 seconds the run has a green ✓. Open it: it says
   `Connected TikTok account: CPREC Nepal (@…)` and the permissions.

The login is saved, encrypted, as `tiktok-state.enc` on the daily-post release, and renewed every morning. A login lasts 365 days. The run warns 30 days before it ends; then repeat Part 5.

**Check the login any time:** Actions → Connect TikTok → Run workflow with **code** empty.

## Part 6 — Test it now

1. **GitHub → Actions → Daily Facebook post (+ TikTok)** → **Run workflow**.
2. Tick **Also post**. Under **Where to post**, choose **tiktok** (so Facebook is not posted twice) → **Run workflow**.
3. After 2–3 minutes the run has a green ✓, and the log says `Sent to the TikTok inbox (…, SEND_TO_USER_INBOX)`.
4. On your phone: TikTok → **Inbox** (or the notification "Your video is ready to post / edit") → open it.
5. Tap **Sounds** and add music (a soft, popular instrumental works well) → **Next**.
6. Paste the caption: open https://github.com/cprec-nepal/pharmaCPREC-Nepal/releases/download/daily-post/caption.txt on the phone, copy all, paste into the description.
7. **Who can watch:** Everyone → **Post**.

From now on this happens every morning at 07:00 by itself. Only steps 4–7 are yours (about 30 seconds a day).

## Part 7 — TikTok's app review (to leave the sandbox)

The sandbox is for testing. To use the app for real, submit it for review once.

**Before you submit — request only what the demo shows.** TikTok rejects scopes that the demo video does not show working. Direct Post (`video.publish`) also needs an in-app screen where a person picks privacy and interaction settings, which our morning job does not have. So for the first review:

1. On the app page, switch to **Production**. Under **Content Posting API**, switch **Direct Post** off, and remove the `video.publish` scope. Keep `user.info.basic` and `video.upload`.
2. Check that Basic information and the Login Kit redirect URI are filled in, as in Part 3.

**Field 1: "Explain how each product and scope works…"** (918 of 1,000 characters; paste as it is):

```
Aushadhi License Hub (by CPREC Nepal) is a pharmacy licence-exam preparation website in Nepal: https://aushadhi.cprecnepal.org.np. Only our own administrator uses this app, to share our daily "Question of the Day" on CPREC Nepal's own TikTok account.

Login Kit + user.info.basic: on https://aushadhi.cprecnepal.org.np/tiktok-connect.html our admin clicks "Continue to TikTok", logs in and authorizes. We then show the connected account's display name to confirm it is the right account.

video.upload: every morning our server turns that day's question image into a 12-second vertical video and uploads it (FILE_UPLOAD) to our account's TikTok inbox. Our admin opens the notification, edits the draft in TikTok, adds a sound and caption, chooses who can watch, and posts it.

No other users connect, and we collect no data about viewers. Tokens are stored encrypted and can be revoked at any time in TikTok settings.
```

**Field 2: demo video.** Record in the **sandbox**, as two clips (TikTok accepts up to 5 files, each up to 50 MB, mp4 or mov). Before you record, check that Part 4 is complete: sandbox Client key and secret in GitHub, and the CPREC account added as a target user.

*Clip 1, computer screen (about 2–3 minutes).* Windows: **Win + Alt + R** (Xbox Game Bar), or the Snipping Tool's **Record**. Mac: **Cmd + Shift + 5**.

1. Show the home page `https://aushadhi.cprecnepal.org.np` for a few seconds (what the app belongs to).
2. Open `https://aushadhi.cprecnepal.org.np/tiktok-connect.html`, paste the Client key, **untick "Also ask for Direct Post"** → **Continue to TikTok**.
3. TikTok's consent screen: let the app name and permissions be visible → **Authorize**.
4. Back on the page: **Copy code**.
5. GitHub → **Actions → Connect TikTok → Run workflow** → paste the code → Run. Open the run and show the line `Connected TikTok account: …`.
6. **Actions → Daily Facebook post (+ TikTok) → Run workflow** → tick **Also post** → **Where to post: tiktok** → Run. Open the run and show `Sent to the TikTok inbox (…, SEND_TO_USER_INBOX)`.

*Clip 2, phone screen (about 1 minute).* Android: Quick settings → **Screen recorder**. iPhone: Control Centre → **Screen Recording**.

7. TikTok → the notification / **Inbox** → open the draft → add a sound → paste the caption → **Who can watch** → **Post** → show the video on the profile.

Do not show the GitHub secrets page or the Client secret. The code may show on screen: it is single-use and already spent.

**Submit for review.** TikTok answers by email, usually within a few days to two weeks. If it is rejected, send the developer the reason.

**When approved:** **Production → Credentials** → replace the two GitHub secrets with the **production** Client key and secret, then repeat **Part 5**, unticking Direct Post (a sandbox login does not work for production).

## Part 8 — Fully automatic (optional, after the review)

> TikTok's guidelines prefer that a person chooses the privacy and interaction settings for each post. If the review approves only `video.upload`, stay with inbox mode: it is one tap a day.

Direct Post needs a second review that adds `video.publish` (the first one, in Part 7, asks only for `video.upload`). When TikTok has approved **Direct Post**:

1. GitHub → **Settings → Secrets and variables → Actions → Variables** tab → **New repository variable**:
   - Name `TIKTOK_MODE`, value `direct`
2. Optional: `TIKTOK_PRIVACY` = `PUBLIC_TO_EVERYONE` (the default), `FOLLOWER_OF_CREATOR`, `MUTUAL_FOLLOW_FRIENDS` or `SELF_ONLY`.
3. Test with Part 6 (choose **tiktok**). The log should say `Posted to TikTok (…, PUBLISH_COMPLETE …)` and the video is on the profile with the caption.
4. TikTok does not add music to API videos; the video has a silent sound track. Add a sound later in the TikTok app if you want.

To go back to drafts, delete the `TIKTOK_MODE` variable (or set it to `inbox`).

---

## If something goes wrong

The run's red or yellow notes say what TikTok answered and what to do.

| Message | Meaning | Fix |
|---|---|---|
| `TikTok not connected (TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET)` | Secrets missing — not an error, the video is still on the download link | Part 4 |
| `TikTok account not connected yet` | Secrets exist, but Part 5 was never done | Part 5 |
| `invalid_client` | Wrong Client key or secret (or sandbox key with a production login) | Copy both again (Part 4 or Part 7 step 4) |
| `TikTok refused the code … work once` | The code was used already or was too old | Part 5 again, faster |
| `invalid_grant` / `access_token_invalid` | The login was withdrawn (password change, app removed in TikTok settings, 365 days passed) | Part 5 |
| `scope_not_authorized` | Permission not allowed at connect time | Part 5 again, allow everything |
| `unaudited_client_can_only_post_to_private_accounts` or `… not audited yet` | Direct mode before the review | Delete `TIKTOK_MODE` (inbox mode) — Part 8 |
| `spam_risk_too_many_pending_share` | 5 drafts are waiting in the TikTok inbox | Post or delete old drafts in the app |
| `TikTok could not process the video` | TikTok rejected the file | Run again with **Post again** ticked; if it repeats, post today.mp4 by hand and tell the developer |
| Redirect error on TikTok's page | Redirect URI not exactly `https://aushadhi.cprecnepal.org.np/tiktok-connect.html` | Fix it in Login Kit (Part 3 step 4) |
| No draft in the app although the run is green | Notification turned off | TikTok → Profile → ☰ → Settings → Notifications; drafts also appear under Inbox → System notifications |

## Stop, pause or disconnect

- **TikTok only:** delete the secret `TIKTOK_CLIENT_KEY` (Facebook keeps working; the video is still made for the download link).
- **Disconnect the account:** TikTok app → Profile → ☰ → **Settings and privacy → Security → Apps and services permissions** → **Aushadhi Daily Post → Remove access**. Then also delete the two secrets.
- **Everything (Facebook too):** Actions → **Daily Facebook post (+ TikTok)** → **⋯** → **Disable workflow**.

## Security notes

- The Client secret lives only in GitHub secrets. The account's login (refresh token) is stored **encrypted** (AES-256-GCM, key derived from the Client secret) in `tiktok-state.enc`. That file is public on the release, but useless without the secret. It is left out of the run artifacts.
- If the Client secret leaks: TikTok developer portal → app → **Credentials → Reset** → update `TIKTOK_CLIENT_SECRET` → repeat Part 5.
