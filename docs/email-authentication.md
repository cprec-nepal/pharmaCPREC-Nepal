# Email authentication (SPF / DKIM / DMARC) — Aushadhi License Hub

**Status (2026-11-27):** DMARC is `p=none` and outgoing mail has **no DKIM signature
for `aushadhi.cprecnepal.org.np`**. Gmail and Outlook therefore can't confirm the
mail really comes from us. Codes may land in spam, and anyone can spoof the address.
Nothing in the code can fix this: it needs a DNS change and an owner decision.

The app sends through Apps Script `GmailApp`, using the alias `support@aushadhi.cprecnepal.org.np`.
That signs mail as **gmail.com**, not as our domain, so DMARC alignment fails.

## Options (pick one)

| | Option | What changes | Code change | New OAuth scope | Cost |
|---|---|---|---|---|---|
| **A** | Transactional provider (Brevo / Resend) | DNS: provider's DKIM CNAMEs + SPF include; mail sent via provider API | Yes (`UrlFetchApp`) | **Yes** (`script.external_request`, one-time re-consent) | Free tier (Brevo 300/day) |
| **B** | Google Workspace for `cprecnepal.org.np` | Workspace Admin → Apps → Gmail → Authenticate email → DKIM TXT `google._domainkey` | None | None | Workspace licence |
| **C** | Cloudflare Email Sending via the Worker | DNS DKIM from Cloudflare; Worker endpoint sends mail | Yes (Worker + Code.gs call) | **Yes** (`script.external_request`) | Cloudflare plan dependent |

**Recommendation:**
- If CPREC already has (or will get) Workspace, choose **B**. It needs no code change and keeps the "no new OAuth scopes" rule.
- Otherwise choose **A** (Brevo). It needs one Apps Script re-authorisation, because the "no new scopes" rule has to be relaxed once for `UrlFetchApp`.

## Safe now, whatever you choose
1. Add DMARC **reporting** to learn who sends as the domain (still `p=none`, so nothing gets blocked):
   ```
   _dmarc.aushadhi.cprecnepal.org.np  TXT  "v=DMARC1; p=none; rua=mailto:support@aushadhi.cprecnepal.org.np; fo=1"
   ```
2. Once DKIM passes for 1–2 weeks of reports, tighten to `p=quarantine; pct=25`, then `p=quarantine`, then `p=reject`.

## Verify
Send a sign-in code to a Gmail address, then open **⋮ → Show original**. You want:
- `DKIM: PASS` with domain `aushadhi.cprecnepal.org.np` (or `cprecnepal.org.np`);
- `DMARC: PASS`.
