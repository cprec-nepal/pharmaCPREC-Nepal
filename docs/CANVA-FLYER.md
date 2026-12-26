# Flyer editor + Canva hand-off (v3.91)

Admin Panel → **Flyer editor** (`/admin/flyer`, admins only). Makes a promo poster for a
Live Quiz room: headline, support lines, feature chips, the 6-letter room code, the join
link and a **QR generated in the browser** from `vendor/qrcode.min.js` — the same library
and the same no-network rule as Settings › Authenticator app (v3.53).

The editor is a client-only tool: `assets/flyer-editor.js` draws on a `<canvas>`, nothing is
uploaded anywhere until you press **Send to Canva**.

## What the admin sees

| Control | Effect |
|---|---|
| Format | Feed 1080×1350 · Story 1080×1920 · Square 1080×1080 · A4 2480×3508 |
| Accent colour | amber / lime / sky / rose / white |
| Room code | upper-cased, non-alphanumerics stripped, 6 chars — builds `https://<host>/live?join=CODE` |
| **From live rooms** | reads `GET /live/ws/upcoming` and fills the code + title of a listed room |
| Site host | the domain students type (default `aushadhi.cprecnepal.org.np`) |
| Headline / support / chips / when / how-to / footer | all copy is editable; every line is fitted to the canvas width at draw time |
| Toggles | QR, logo chip, LIVE badge, decorative motifs |
| Buttons | Download PNG · Download SVG (Canva) · Copy join link · Download JSON spec |
| Canva box | **Connect Canva** / **Send to Canva** when configured, otherwise the SVG instructions |

Drafts persist in `localStorage` (`alh-flyer-draft-v1`) so a refresh does not lose the design.

## Two ways into Canva

### 1. Without any credentials (works today)

**Download SVG (Canva)** → in Canva: *Projects → Add new → Upload* (or drag the file in) →
place it on a design. Canva imports SVG **text as text elements**, so the headline, the room
code and the chips stay editable and re-colourable; the QR arrives as vector shapes. The PNG is
the fallback for accounts that flatten SVG.

This path needs nothing from the owner and never sends the design to a third-party server.

### 2. "Send to Canva" (needs one-time owner setup)

Canva's API cannot be called from the page: the site CSP has no `canva.com` in `connect-src`,
and Canva blocks browser clients with CORS because the token exchange needs a client secret.
So the flow runs through the Worker module `worker/canva.mjs`:

```
Browser (canvas PNG) → POST /canva/design → Worker → api.canva.com
   1. POST /rest/v1/asset-uploads      (octet-stream + Asset-Upload-Metadata: name_base64)
   2. GET  /rest/v1/asset-uploads/{job} (poll until status success → asset.id)
   3. POST /rest/v1/designs             ({type:"type_and_asset", design_type:{type:"custom",width,height}, asset_id, title})
   4. → design.urls.edit_url            (the UI opens it in a new tab)
```

Authorization is Canva's documented OAuth 2.0 **authorization code + PKCE (S256)**:
`GET /canva/auth` builds `https://www.canva.com/api/oauth/authorize?...` and stores the verifier
and a high-entropy `state` in an httpOnly cookie; `GET /canva/callback` refuses to exchange the
code unless the returned `state` matches. Tokens live in httpOnly, SameSite=Lax cookies scoped to
`Path=/canva` — `Secure` is set on every origin except the loopback dev server, where WebKit would
silently drop such a cookie and the state check could never pass — page scripts can never read them, and the Worker is stateless (no KV
binding in this project), so it is one Canva account per browser. Access tokens are refreshed
when they are within 60 s of expiry; Canva refresh tokens are single-use, so the rotated value is
rewritten to the cookie. `/canva/logout` clears it.

### Owner setup (once)

1. <https://canva.dev> → Developer Portal → **Create an integration** → *Public* app
   (a *Service* app would put designs in the app's own account, not the admin's).
   MFA must be enabled on the Canva account.
2. **Outside Canva → Configuration**: confirm *Canva REST APIs* is on, then **Generate secret**.
3. **Scopes**: `asset:write` and `design:content:write` (add `asset:read` if you later list
   library images). Enable them on the integration *and* leave `CANVA_SCOPES` matching.
4. **Redirect URLs**: add `https://aushadhi.cprecnepal.org.np/canva/callback`
   (and `http://127.0.0.1:8787/canva/callback` for `wrangler dev`; remove the local one before
   Canva review).
5. On the Worker:

   ```bash
   wrangler secret put CANVA_CLIENT_ID        # from Configuration → Credentials
   wrangler secret put CANVA_CLIENT_SECRET    # shown once — store it in a password manager
   wrangler deploy
   ```

6. Reload `/admin/flyer`. The Canva box now offers **Connect Canva**. Before that, every
   `/canva/*` route answers `501 {enabled:false}` and `/canva/status` reports
   `enabled:false` so the UI degrades to the SVG path instead of erroring.

### Plan and cost caveats (read before promising this to faculty)

- Canva's docs put **Autofill / brand-template** features behind Canva Pro, Teams or Education.
  Plain *create design from an uploaded image* needs only the OAuth grant, but Canva's
  [credit rates](https://www.canva.dev) may bill per API use for some endpoints, and the
  API surface moves — re-check the doc page for each endpoint before changing this code.
- The design Canva returns holds the flyer as **one flat image**; Canva's *image-to-design
  import job* (`POST /rest/v1/design-imports/image-to-design`) is the documented way to get
  editable layers back out of a raster, and is **not** implemented here. Use the SVG export
  for layers today.
- `edit_url` is temporary and only usable by the account that made the call (Canva documents
  30 days); the permanent link is the normal `canva.com/design/<id>/edit`, which the admin can
  share from inside Canva.
- Blank/unused designs created through the API are auto-deleted by Canva after 7 days.

## Limits enforced by the code

| Rule | Where |
|---|---|
| Custom Canva design: sides 40–8000 px, area ≤ 25,000,000 px² | `worker/canva.mjs` rejects before any network call |
| Only `data:image/png` / `data:image/jpeg` payloads, ≤ ~4.5 MB base64 | same |
| Admin session re-verified server-side (`isAdmin`), never trusted from the client | same |
| Titles truncated to 46 chars for the Canva asset name (Canva max 50) and 255 for the design title | same |
| No secret, bearer token or refresh token ever returned to the browser | `tests/flyer.test.cjs` asserts this |
| QR drawn locally; the room code never goes to a QR web service | `assets/flyer-editor.js` |
| Every size/format keeps all text, the card and the QR inside the canvas | `tests/flyer.test.cjs` |
| Monospace lines (room code, join URL) are measured with a 0.62 em lower bound so a wide fallback font cannot push them under the QR panel | `assets/flyer-editor.js` `tw()` |

## Tests

`node tests/flyer.test.cjs` (82 assertions, also in CI): index.html wiring and the
`?v=`/`APP_VERSION` release rule, `sw.js` route regex acceptance, the `/admin/flyer` route page,
the editor run under a DOM/canvas shim (scene geometry, QR payload, SVG export sanity), **the tab mounted for real in jsdom against `index.html`** (visible section, placeholder replaced, QR shape present),
an **independent jsQR decode of the drawn QR**, the join URL clearing the QR panel in all four
formats (measured with the widest common monospace advance), and the Canva module with a mocked
`fetch` (disabled state, PKCE URL shape, state-mismatch rejection, the upload → create chain,
size/auth/permission guards, no secret leakage).

## Files

- `assets/flyer-editor.js` — editor + renderer + PNG/SVG/JSON export
- `worker/canva.mjs` — OAuth PKCE + asset upload + design creation, `/canva/*`
- `worker/worker.js` — routes `/canva/*`, allows `/admin/flyer` on the shell path
- `admin/flyer.html` — clean-address route page
- `index.html` — admin sub-tab, section, overview card, mount hook, `/assets/flyer-editor.js` script tag
- `sw.js` — shell route + cache bump `alh-shell-only-v3`
- `tests/flyer.test.cjs` — the suite above

## One trap worth remembering (v3.92)

`index.html` is served at `/`, `/login`, `/admin`, `/admin/flyer` … so **every** same-origin
reference in it must start with `/`. A relative `src="assets/flyer-editor.js"` becomes
`/admin/assets/flyer-editor.js` on the two-segment route, the Worker proxies that unknown path
to Apps Script and answers 200 with an HTML error page — the script fails on MIME type, the
placeholder stays, and nothing looks like a 404. `tests/flyer.test.cjs` now asserts there are no
relative `<script>`/`<link>` URLs in the shell, and `worker/worker.js` answers 404 for missing
static-file extensions so the next one is obvious.
