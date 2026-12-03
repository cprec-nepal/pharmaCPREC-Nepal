# Mailbox setup — receiving mail for Aushadhi License Hub

Goal: a working inbox at the new domain (e.g. `support@aushadhi.cprecnepal.org.np`)
that **forwards to the owner's Gmail** — free, using **Cloudflare Email Routing**.
No mail server is hosted anywhere; Cloudflare forwards, Gmail receives.

**Prerequisite:** the `cprecnepal.org.np` zone is already on Cloudflare (it is —
the Worker build integration runs from it).

---

## Step 1 — Enable Email Routing (zone apex)

1. Cloudflare dashboard → select the zone **cprecnepal.org.np**.
2. Left menu → **Email → Email Routing**.
3. Click **Enable Email Routing**. Cloudflare automatically adds:
   - 3 MX records (`route1/2/3.mx.cloudflare.net`)
   - 1 TXT record (SPF: `v=spf1 include:_spf.mx.cloudflare.net ~all`)
   Do **not** edit these — they are what proves the zone receives mail.

## Step 2 — Add a destination address (your Gmail)

1. Email Routing → **Settings → Destination addresses → Add destination**.
2. Enter your Gmail address → Cloudflare sends a verification email →
   click **Confirm** in that email. Forwarding stays disabled until this is done.

## Chosen address (owner decision, updated 2026-11-27)

**`support@aushadhi.cprecnepal.org.np`** — Option A (subdomain inbox). It is the
single public support address (website, email footers, Gmail signature) **and**
the sender of every automated email from `Code.gs`. The earlier
`support-aushadhi@cprecnepal.org.np` is retired.

## Step 3 — Decide WHERE the inbox lives (important)

| Option | Address | How | Notes |
|---|---|---|---|
| **A. Subdomain inbox (preferred)** | `support@aushadhi.cprecnepal.org.np` | Email Routing → Routing rules → **Create address** → type `support@aushadhi.cprecnepal.org.np` → destination = your Gmail → **Enable** | If Cloudflare accepts it, the required subdomain MX/TXT records are created automatically. If the UI **rejects** the subdomain (apex-only zones), fall back to B. |
| **B. Apex inbox (always works)** | `support@cprecnepal.org.np` | Same as A, without the subdomain part | Guaranteed supported. |
| **C. Full mailbox (paid)** | anything @ the domain | Google Workspace (MX → Google) | Only needed if you want to *send* from that mailbox with a normal webmail login. Not required for receiving + forwarding. |

## Step 4 — Catch-all (optional)

Email Routing → Routing rules → **Catch-all** → forward to your Gmail → **Enable**.
Any address at the domain (`anything@…`) then lands in your Gmail — handy while
you figure out which public address you want on the website.

## Step 5 — Verify by sending mail

Send a test email from any outside account (e.g. a friend's or a second Gmail)
to the new address. It should arrive in your Gmail within ~30 seconds, with the
original sender preserved (forwarded, not replied-from).

---

## Sender identity

`Code.gs` sends OTP and approval mail as **`support@aushadhi.cprecnepal.org.np`**
(constant `SUPPORT_EMAIL_`, used by `brandMailOpts_()`), with replies going to the
same inbox. For the `From:` header to show that address, the Gmail account that
owns the Apps Script deployment must have it as a verified **"Send mail as"**
alias (Gmail → Settings → Accounts → Send mail as → Add → verify the code).

If the alias is missing or unverified, `Code.gs` does **not** fail: it omits
`from`, so mail is sent from the script owner's own Gmail address (reply-to still
points at support). Check the `From:` of a test OTP after each deploy.

## Troubleshooting

- **Mail doesn't arrive:** Email Routing → Email DNS → run **Check DNS records**;
  all MX/TXT rows must be green. For subdomain addresses, MX must sit on the
  `aushadhi` host, not `@`.
- **"Destination not confirmed":** re-send the verification from Settings →
  Destination addresses (Resend).
- **Mail goes to Gmail spam:** mark "not spam" once; forwarding keeps the
  original sender, and Google's filter judges it as usual.
- **Never delete the MX/TXT records** Cloudflare created — the domain stops
  receiving mail without them.

## Signature for the support mailbox

A paste-ready HTML signature lives at **`docs/mail-signature.html`** — open it,
copy the block, and paste into Gmail → Settings → General → Signature. Pairs
with the app's built-in "Warm regards, The Aushadhi License Hub Team" sign-off.

## Cost

₨0. Cloudflare Email Routing is free (forwarding only, ~200 rules); Gmail
receives as normal. Google Workspace is only for Option C.
