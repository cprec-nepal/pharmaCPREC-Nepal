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

## Chosen address (owner decision, 2026-11-27)

**`support-aushadhi@cprecnepal.org.np`** — apex zone + hyphenated local part.
This sidesteps the subdomain-routing limitation entirely: Email Routing on the
apex zone handles it, and the `aushadhi` part lives in the local-part, not the
domain. Create it as a normal routing rule in Step 3, Option B style.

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

## Sender identity (why the app still sends from `mcqs.cprecnepal.org.np`)

Outbound email in `Code.gs` uses `no-reply@mcqs.cprecnepal.org.np` via Gmail's
send-as. Receiving mail does not change that. To one day send from
`no-reply@aushadhi.cprecnepal.org.np`, add it as a **Gmail "Send mail as" alias**
(Gmail → Settings → Accounts → Send mail as) and verify the code Gmail sends;
`Code.gs` reads the sender from `senderEmail` in two places when you're ready.
Receiving and sending are independent — this step is optional.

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
