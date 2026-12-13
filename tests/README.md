# Tests

Run from the repo root (Node 18+):

```bash
node tests/studysets-appsscript.test.cjs # server data loads without browser globals
node tests/study-sync.test.cjs  # study sync authorization, conflict and storage
node tests/study-sync.e2e.cjs   # cross-device state and conflict resolution
node tests/sw-shell.test.cjs    # offline cache whitelist and sensitive request bypass
node tests/mobile-menu.e2e.cjs  # mobile drawer open, close, navigation and responsive behavior
node tests/notifications.test.cjs # notifications: authorization, privacy, expiry and read receipts
node tests/backend.test.cjs      # Code.gs against an in-memory Sheets/Gmail mock (73 checks)
node tests/worker.test.mjs       # Cloudflare Worker routing (assets, POST→302→GET, security headers, HTTPS redirect)
npm i --no-save jsdom && node tests/frontend.e2e.cjs   # index.html: XSS escaping, POST logins, quiz flow, CSP/footer/terms/2FA/quiz cap
node tests/live-client.e2e.cjs   # live quiz connection (own domain first, workers.dev fallback) + game screens, private board (v3.78), share links, scheduling, upcoming list (v3.79), guest join form + host CSV (v3.80), admins' manage list (v3.81), live/open on the list + dashboard card and menu badge (v3.82)
node tests/routes.e2e.cjs   # clean addresses: /login, /dashboard, /history …, admin sub-pages, route pages, service worker, live quiz
node tests/google-login.e2e.cjs  # "Continue with Google" (v3.83): button, POST credential, register + Terms, admin second factor, off without a client ID
node tests/live-class.e2e.cjs   # Live Class page (v3.87): class list, ticket handshake with the framed classroom, guest fallback, access modes
node --test tests/daily-post.test.mjs   # daily Facebook post: question rotation, caption, escaping, Graph API upload (mocked)
node --test tests/facebook-scheduler.test.mjs # Facebook post alarm: Kathmandu time, Durable Object alarms, GitHub dispatch, retry/cancel
node --test tests/tiktok-post.test.mjs   # TikTok: encrypted login, connect/renew, inbox + direct upload (mocked), never twice a day, 1080×1920 video (needs ffmpeg)
```

CI: `.github/workflows/tests.yml` runs all of these on every pull request and push to `main`, and fails if `index.html` was not rebuilt with `python3 tools/inline-assets.py`.
