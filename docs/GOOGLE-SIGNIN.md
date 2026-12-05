# Google sign-in — setup (v3.83)

The **"Continue with Google"** button is built in, but it stays hidden until a Google **OAuth Client ID** is added. That takes about 10 minutes, and it is free.

> **Status (v3.84):** the Client ID `941488690765-qdp6f6uf1gc5tbpr15lciao1vgsp6kt2.apps.googleusercontent.com` is set in both files. Remaining step: **Step 3** (redeploy Apps Script).

## What it does

| Who | What happens after "Continue with Google" |
|---|---|
| Approved student | Signed in straight away (30-day session, same as an email code) |
| Admin / super admin | Google replaces the **password** only; the emailed (or authenticator) 6-digit code is still asked for |
| New email | Goes straight on to a normal **access request**, which shows as **pending** (yellow banner) until an admin approves it. It is marked "Google sign-in (email verified by Google)" in Admin → Pending requests. After approval, the student signs in with the same Google button. |
| Request still pending | "Waiting for admin approval" |
| Blocked account | Refused |

Email codes and passwords keep working exactly as before.

## Step 1 — Create the Client ID (Google Cloud Console)

1. Open **https://console.cloud.google.com/** and sign in with the CPREC Google account that owns the Apps Script project.
2. Choose a project at the top. You can use the Apps Script project's own Cloud project, or click **New project** and name it `Aushadhi License Hub`.
3. In the left menu, open **APIs & Services → OAuth consent screen**. In the new console this is **Google Auth Platform → Branding**.
   - **App name:** `Aushadhi License Hub`
   - **User support email:** `support@aushadhi.cprecnepal.org.np` (or your own email)
   - **Audience / User type:** **External**
   - **App logo:** optional (`assets/logo-512.png`)
   - **App domain → Application home page:** `https://aushadhi.cprecnepal.org.np/`
   - **Privacy policy:** `https://aushadhi.cprecnepal.org.np/privacy`
   - **Terms of service:** `https://aushadhi.cprecnepal.org.np/terms`
   - **Authorised domains:** `cprecnepal.org.np`
   - **Developer contact email:** your email → **Save**.
4. **Data access / Scopes:** add nothing. The button only uses `openid`, `email` and `profile`. These scopes are basic and need **no Google review**.
5. **Audience → Publishing status:** click **Publish app** (set it to **In production**). In "Testing" mode, only the listed test users can sign in.
6. Open **Clients** (or **APIs & Services → Credentials**), then click **+ Create client** (**Create credentials → OAuth client ID**).
   - **Application type:** **Web application**
   - **Name:** `Aushadhi website`
   - **Authorised JavaScript origins:** click **+ Add URI** and add `https://aushadhi.cprecnepal.org.np`. Do not add a trailing slash or a path.
   - **Authorised redirect URIs:** leave empty.
   - Click **Create**.
7. Copy the **Client ID**. It looks like `123456789012-abc123def456.apps.googleusercontent.com`.
   - The Client ID is **public**, so it is fine to send it in chat.
   - The **Client secret** is not needed. Do not share it.

## Step 2 — Put the Client ID into the app

**Easiest: send the Client ID to the developer or the AI agent.** They will set it in both places and release it.

To do it yourself, use the same value in both files:

- `assets/google-login.js` → `var GOOGLE_CLIENT_ID = '…';`
- `Code.gs` → `const GOOGLE_CLIENT_ID_ = "…";`
  - Alternatively, leave `Code.gs` alone and add a Script Property instead: Apps Script → ⚙ **Project Settings** → **Script properties** → **Add** → `GOOGLE_CLIENT_ID` = the Client ID.

The test `tests/google-login.e2e.cjs` fails if the two files hold different IDs.

## Step 3 — Redeploy Apps Script (needs one new permission)

The backend now asks Google whether each sign-in token is genuine. This uses `UrlFetchApp`, so Apps Script asks for one new permission: **"Connect to an external service"**.

1. Open the Apps Script editor, select all of **Code.gs**, and paste the new `Code.gs`.
2. In the toolbar function list, choose **`authorizeGoogleSignIn`** and click **Run ▶**. The log should say "OK — Google can be reached".
3. When asked, choose **Review permissions** → your account → **Advanced** → **Go to … (unsafe)** → **Allow**.
4. Click **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**.
5. Check it: open `…/exec?type=diagnose`. It should show `"version":"3.83"` and `"googleSignIn":true`.

## Step 4 — Try it

1. Open **https://aushadhi.cprecnepal.org.np/login** in a private window. The **Continue with Google** button sits under "Continue with Email".
2. Sign in with an approved student Google account. You should land on the dashboard.
3. Try a Google account with no access. You should be asked to tick the Terms box, and the request should appear in **Admin → Pending requests**.

## Troubleshooting

| Problem | Fix |
|---|---|
| Button does not show | The Client ID is not set in `assets/google-login.js`, or the page is the old cached one. Reload with Ctrl+F5. |
| Google popup says **"Error 400: origin_mismatch"** / "not a valid origin" | Add `https://aushadhi.cprecnepal.org.np` exactly under **Authorised JavaScript origins**, then wait 5 minutes. |
| "Access blocked: app has not completed verification" / only some people can sign in | Click **Publish app** on the consent screen (Step 1.5). |
| "Google sign-in is not set up yet" | The backend has no Client ID. Set `GOOGLE_CLIENT_ID_` in `Code.gs` or the Script Property, then redeploy (Step 3). |
| "Google sign-in failed" for everyone | The Client IDs in the two files are different, or the backend was not redeployed. |
| Clicks do nothing at first on the sign-in page | Turn **off** Cloudflare Rocket Loader (QA Q-03). |
