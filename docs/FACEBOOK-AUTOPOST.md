# Connect the Facebook Page for automatic daily posts — step by step

> Annex A of the full SOP: [`docs/SOP-DAILY-FACEBOOK-POST.md`](SOP-DAILY-FACEBOOK-POST.md) (daily checks, token renewal, troubleshooting, pause/stop).

**Who:** a person who is an **admin of the CPREC Nepal / Aushadhi Facebook Page** (full control) **and** an admin of the GitHub repository.
**Time:** about 15–20 minutes, once.
**Result:** twice a day — at 07:00 NPT (post #N.1) and 17:00 NPT (post #N.2) — the "Question of the Day" is posted to the Page automatically, and the previous post's answer is commented under that previous post.

> Never send the token in chat, email or WhatsApp. Paste it **only** into GitHub (Part 6). Anyone holding it can post on your Page.

---

## Part 1 — Become a Meta developer (one time)

1. On a computer, open **https://developers.facebook.com** and log in with the Facebook account that is admin of the Page.
2. Click **Get Started** (top right). If you see **My Apps** instead, you are already registered — go to Part 2.
3. Accept the terms, then confirm your phone number or email with the code Facebook sends.
4. For "Which of the following best describes you?" choose **Developer** (or anything) → **Complete registration**.

## Part 2 — Create the app

1. Go to **https://developers.facebook.com/apps** → **Create app**.
2. **App details:** App name `Aushadhi Daily Post`, App contact email `support@aushadhi.cprecnepal.org.np` → **Next**.
3. **Use cases:** choose **Manage everything on your Page** → **Next**.
   *(If your screen instead asks for an app type, choose **Other** → **Business**.)*
4. **Business:** pick your business portfolio if you have one, otherwise **I don't want to connect a business portfolio yet** → **Next**.
5. Check the summary → **Go to dashboard** / **Create app**. Re-enter your Facebook password if asked.

## Part 3 — Make the app "Live" (so everyone can see the posts)

Posts from an app in *Development* mode can be visible only to the app's own admins, so switch it to Live:

1. In the app dashboard, open **App settings → Basic** (left menu).
2. Fill in:
   - **Privacy Policy URL:** `https://aushadhi.cprecnepal.org.np/privacy.html`
   - **Terms of Service URL:** `https://aushadhi.cprecnepal.org.np/terms.html`
   - **App icon:** upload `assets/logo-1024.png` from this repo (or any square logo).
   - **Category:** *Education*.
3. Click **Save changes**.
4. At the top of the page, switch **App Mode** from **Development** to **Live** (in newer dashboards: left menu **Publish** → **Publish**).
   *No App Review is needed — the app only posts to Pages you manage yourself.*

## Part 4 — Get a token with the right permissions

1. Open **https://developers.facebook.com/tools/explorer** (Graph API Explorer).
2. Right side, **Meta App:** choose **Aushadhi Daily Post**.
3. **User or Page:** choose **Get User Access Token**.
4. Under **Permissions**, use **Add a permission** to add all four:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_posts`
   - `pages_manage_engagement` (lets it comment the answer)
5. Click **Generate Access Token**. A Facebook window opens:
   - **Continue as …**
   - Choose **Opt in to current Pages only** (or *all Pages*), tick the **CPREC Nepal / Aushadhi** Page → **Continue**.
   - Leave every permission switched on → **Save** → **Got it**.
6. The long text in the **Access Token** box is your *short-lived user token* (valid about 1 hour). Click the copy icon.

## Part 5 — Turn it into a Page token that does not expire

1. Open **https://developers.facebook.com/tools/debug/accesstoken** (Access Token Debugger).
2. Paste the token → **Debug**.
3. At the bottom click **Extend Access Token** (enter your password if asked). A new token appears under the button — **copy it**. This is the *long-lived user token* (60 days).
4. Go back to **Graph API Explorer** (Part 4, step 1). Paste the long-lived token into the **Access Token** box (replace what is there).
5. In the query box (next to **GET**) type exactly:
   ```
   me/accounts?fields=id,name,access_token
   ```
   and click **Submit**.
6. The result lists your Pages. Find the CPREC / Aushadhi Page and copy two values into a private note:
   - `"id"` — the numbers, e.g. `123456789012345` → this is **FB_PAGE_ID**
   - `"access_token"` — the long text → this is **FB_PAGE_TOKEN**
7. Check it: paste the **access_token** into the Access Token Debugger → **Debug**. It should say **Type: Page** and **Expires: Never**.
   *(If it shows an expiry date, you used the short token — repeat steps 1–6.)*

## Part 6 — Save the two values in GitHub

1. Open **https://github.com/cprec-nepal/pharmaCPREC-Nepal** and sign in (you need admin rights on the repo).
2. Click **Settings** (top tab) → left menu **Secrets and variables** → **Actions**.
3. Click **New repository secret**:
   - **Name:** `FB_PAGE_ID`
   - **Secret:** the Page id from Part 5
   - **Add secret**
4. Click **New repository secret** again:
   - **Name:** `FB_PAGE_TOKEN`
   - **Secret:** the Page access token from Part 5
   - **Add secret**
5. Delete the private note with the token.

## Part 7 — Test it now

1. In the repo, click the **Actions** tab.
   *(If Actions asks to be enabled, click **I understand my workflows, go ahead and enable them**.)*
2. In the left list click **Daily Facebook post**.
3. On the right click **Run workflow**:
   - **Branch:** `main`
   - **Date:** leave empty
   - Tick **Also post to Facebook**
   - Click the green **Run workflow** button
4. Wait about 1 minute and refresh. A **green tick** means it worked. Open your Facebook Page — today's Question of the Day is there.
5. To see details, click the run → **post** → the step *Make today's image and caption, post to Facebook*. It shows `Posted to Facebook: 1234…_5678…`.

**From tomorrow it runs by itself at 07:00 and 17:00 Nepal time (two posts a day, #N.1 and #N.2)**: it posts each question and comments the answer under the previous post. Nothing else to do.

---

## If something goes wrong

| What you see in the run log | What to do |
|---|---|
| `Facebook not connected (FB_PAGE_ID / FB_PAGE_TOKEN)` | The secrets are missing or misspelt — Part 6 (names must be exactly `FB_PAGE_ID` and `FB_PAGE_TOKEN`). |
| `Invalid OAuth access token` / `Error validating access token` | Wrong or expired token (password changed, admin removed). Redo Parts 4–6. |
| `(#200) … pages_manage_posts` or `permission` | A permission was not ticked in Part 4 step 4–5. Redo Parts 4–6. |
| `Could not comment the answer …` (yellow warning) | Posting works; add `pages_manage_engagement` and redo Parts 4–6 to get answer comments. |
| `Already posted today — not posting twice` | Normal. To post again anyway, run it with **Post again** ticked. |
| Post appears on the Page but friends can't see it | The app is still in Development mode — Part 3 step 4. |
| A red cross, and GitHub emails "Run failed" | Open the run, read the last lines, use this table. That day's image and caption are still at the download links (Admin panel → Daily Facebook post), so post by hand. |

## Stop or pause it

- **Pause posting but keep the daily image:** delete the `FB_PAGE_TOKEN` secret (Settings → Secrets and variables → Actions).
- **Stop everything:** Actions → **Daily Facebook post** → **⋯** (top right) → **Disable workflow**. Enable it again the same way.
- GitHub pauses scheduled jobs after 60 days without commits to the repo; re-enable as above if that happens.
