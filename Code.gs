/**
 * CPREC MCQ System - COMPLETE PROFESSIONAL BUILD
 * Features: Auth, Profile, PDF Library (in-sheet chunks), Referrals, Quiz, Admin, Password Mgmt
 * Hosting: ONE deployment serves BOTH the app (HtmlService) and the JSON API.
 *   - /exec?type=…          → JSON API (all endpoints, as before)
 *   - /exec (no type)       → the app itself (index.html file in this project)
 * The frontend detects Apps Script hosting and calls apiProxy() directly
 * (google.script.run) — no URL config, redeploy-proof.
 */
// Build/version stamp — keep in sync with APP_VERSION in index.html and the
// newest CHANGELOG.md entry; reported by ?type=diagnose.
const APP_VERSION_ = "3.90";
// v3.83 Google sign-in: the OAuth "Web application" client ID from Google Cloud
// Console (public, not a secret). Must be the same as GOOGLE_CLIENT_ID in
// assets/google-login.js. A Script Property GOOGLE_CLIENT_ID overrides it.
// Empty = Google sign-in is off (the button stays hidden).
const GOOGLE_CLIENT_ID_ = "941488690765-qdp6f6uf1gc5tbpr15lciao1vgsp6kt2.apps.googleusercontent.com";
function googleClientId_() {
  let id = "";
  try { id = PropertiesService.getScriptProperties().getProperty("GOOGLE_CLIENT_ID") || ""; } catch (err) {}
  return String(id || GOOGLE_CLIENT_ID_).trim();
}
function doGet(e) {
  if (e && e.parameter && e.parameter.type) return ridHandle_(e);
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Aushadhi License Hub — CPREC Nepal')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function doPost(e) { return ridHandle_(e); }

// Retry-safe requests (v3.52). The website sends codes/passwords by POST; if
// the browser blocks the reply (cross-site redirect), the app repeats the
// SAME request by GET with the same random request id ("rid"). The first
// answer is kept for 5 minutes under that id, so a one-time code that the
// blocked POST already used still signs the person in instead of failing
// with "invalid code". The rid is random per request and never stored by
// the app, so it cannot be used to replay someone else's sign-in.
function ridKey_(e) {
  const p = (e && e.parameter) || {};
  if (!/^[0-9a-f]{16,40}$/.test(String(p.rid || ""))) return "";
  return "rid_" + p.rid + "_" + String(p.email || "").trim().toLowerCase().slice(0, 100);
}
function ridHandle_(e) {
  const k = ridKey_(e);
  const out = handleRequest(e);
  if (k) {
    try {
      const txt = out.getContent();
      if (txt.length < 90000 && txt.indexOf('"busy":true') === -1) CacheService.getScriptCache().put(k, txt, 300);
      else CacheService.getScriptCache().remove(k);
    } catch (err) {}
  }
  return out;
}

/* NOTE: Avatars are stored as data URIs directly in the sheet — no DriveApp
   and no Drive scope required. Any function run + Review permissions only
   needs Sheets + Gmail, which are already authorized. */

// Bridge for the HtmlService-hosted app: lets index.html call the API
// through google.script.run instead of fetch, so the deployment URL can
// change freely without breaking anything. params: plain object → JSON string.
function apiProxy(params) {
  try {
    return handleRequest({ parameter: params }).getContent();
  } catch (err) {
    return JSON.stringify({ success: false, message: 'Server error: ' + err });
  }
}

// Read-only endpoints may still be answered when the write lock is busy.
const READ_ONLY_TYPES_ = ["getMCQs", "getFilters", "getProfile", "getHistory", "getPdfLibrary", "getPdfChunk", "exportMyData",
  "listAccessCodes", "getPremiumConfig", "getUsers", "getPendingUsers", "getStats", "getLeaderboard"];

function handleRequest(e) {
  const lock = LockService.getScriptLock();
  // v3.49: the lock result is checked. Under heavy load a write that could not
  // get the lock is refused with a retryable "busy" reply (the app queues and
  // retries scores) instead of writing unlocked and risking lost rows.
  const reqType = e && e.parameter ? e.parameter.type : "";
  // v3.65 (many users): pure reads never take the script-wide lock. Before,
  // every dashboard load queued behind every other request (one at a time);
  // reads already ran unlocked when the lock was busy, and their handlers
  // write nothing (housekeeping and session writes only run when locked).
  let locked = READ_ONLY_TYPES_.indexOf(reqType) !== -1 ? false : lock.tryLock(10000);
  // Rare housekeeping writes during a read (ending an expired/blocked session) take the lock briefly then.
  const lockForWrite_ = () => locked || (locked = lock.tryLock(1500));
  if (!locked && READ_ONLY_TYPES_.indexOf(reqType) === -1) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, busy: true, message: "The server is busy — please try again in a few seconds." })).setMimeType(ContentService.MimeType.JSON);
  }
  // v3.52: a repeat of an already-answered request (same rid) gets the same
  // answer. Checked AFTER taking the lock; if the first copy is still being
  // finished, wait briefly for its answer.
  const ridK = ridKey_(e);
  if (ridK) {
    const rc = CacheService.getScriptCache();
    for (let w = 0; w < 24; w++) {
      const hit = rc.get(ridK);
      if (hit === null || hit === undefined) break;
      if (hit !== "PENDING") {
        if (locked) lock.releaseLock();
        return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
      }
      Utilities.sleep(250);
    }
    rc.put(ridK, "PENDING", 120);
  }

  try {
    // --- CONFIGURATION ---
    const SS_ID = "1o3YSXEoqSSiMdZ2oUsjefezrPU7CStd8DxBBwGtOegA";
    // Your provided Drive Folder ID for Avatars
    const DRIVE_FOLDER_ID = "1GTPWmvd2bf2gWCuAd1jVkd2LyybZ5zJl"; 
    
    const ss = SpreadsheetApp.openById(SS_ID);

    // --- INITIALIZE SHEETS --- (auto-create any missing sheet so a fresh
    // spreadsheet can never crash every request with a TypeError)
    const sheets = {
      mcq: ss.getSheetByName("MCQs") || ss.insertSheet("MCQs"),
      verify: ss.getSheetByName("EmailVerifications") || ss.insertSheet("EmailVerifications"),
      backup: ss.getSheetByName("CodeBackups") || ss.insertSheet("CodeBackups"),
      deny: ss.getSheetByName("DeniedLogins") || ss.insertSheet("DeniedLogins"),
      history: ss.getSheetByName("QuizHistory") || ss.insertSheet("QuizHistory"),
      admin: ss.getSheetByName("AdminSettings") || ss.insertSheet("AdminSettings"),
      activity: ss.getSheetByName("UserActivity") || ss.insertSheet("UserActivity"),
      pending: ss.getSheetByName("PendingRequests") || ss.insertSheet("PendingRequests"),
      referrals: ss.getSheetByName("Referrals") || ss.insertSheet("Referrals"),
      pdfLib: ss.getSheetByName("PdfLibrary") || ss.insertSheet("PdfLibrary"),
      pdfChunks: ss.getSheetByName("PdfChunks") || ss.insertSheet("PdfChunks"),
      audit: ss.getSheetByName("AuditLog") || ss.insertSheet("AuditLog"),
      // v3.59: paid access — codes (hashed), who redeemed what, and which content is premium
      access: ss.getSheetByName("AccessCodes") || ss.insertSheet("AccessCodes"),
      redemptions: ss.getSheetByName("Redemptions") || ss.insertSheet("Redemptions"),
      premium: ss.getSheetByName("PremiumContent") || ss.insertSheet("PremiumContent"),
      messages: ss.getSheetByName("Notifications") || ss.insertSheet("Notifications"),
      messageReads: ss.getSheetByName("NotificationReads") || ss.insertSheet("NotificationReads"),
      studySync: ss.getSheetByName("StudySync") || ss.insertSheet("StudySync")
    };

    // --- ENSURE HEADERS ---
    // Standardizing the Verify Sheet Structure (Indices 0-19):
    // 0:Email, 1:Code, 2:Status, 3:Date, 4:Token, 5:Count, 6:Blocked, 7:Online, 8:Activity, 9:Role, 
    // 10:Name, 11:LoginTime, 12:LastActive, 13:Duration, 14:Password, 
    // 15:Avatar, 16:Phone, 17:College, 18:RefCode, 19:RefCount
    
    if (sheets.mcq.getLastRow() === 0) sheets.mcq.appendRow(["Subject", "College", "QNumber", "Question", "OptionA", "OptionB", "OptionC", "OptionD", "Answer", "Image", "Explanation", "CorrectText", "FeedbackA", "FeedbackB", "FeedbackC", "FeedbackD"]);
    if (sheets.verify.getLastRow() === 0) sheets.verify.appendRow(["Email", "Code", "Status", "Date", "Token", "Count", "Blocked", "Online", "Activity", "Role", "Name", "LoginTime", "LastActive", "Duration", "Password", "Avatar", "Phone", "College", "RefCode", "RefCount"]);
    // v3.49: col 21 (index 20) holds an admin's authenticator (TOTP) secret
    if (sheets.verify.getLastRow() > 0 && String(sheets.verify.getRange(1, 21).getValue() || "") !== "TotpSecret") sheets.verify.getRange(1, 21).setValue("TotpSecret");
    // v3.90: student program level is separate from the TOTP secret.
    if (sheets.verify.getLastRow() > 0 && String(sheets.verify.getRange(1, 23).getValue() || "") !== "StudyLevel") sheets.verify.getRange(1, 23).setValue("StudyLevel");
    if (sheets.history.getLastRow() === 0) sheets.history.appendRow(["Date", "Email", "Subject", "College", "Score", "Total", "Percentage"]);
    if (sheets.pdfLib.getLastRow() === 0) sheets.pdfLib.appendRow(["Id", "Name", "Category", "Desc", "SizeBytes", "Parts", "PartChars", "UploadedBy", "UploadedAt", "Active", "Hash"]);
    // Sheets created before v3.30 lack the Hash column — add the header lazily
    if (sheets.pdfLib.getLastRow() > 0 && String(sheets.pdfLib.getRange(1, 11).getValue() || "") !== "Hash") sheets.pdfLib.getRange(1, 11).setValue("Hash");
    if (sheets.pdfChunks.getLastRow() === 0) sheets.pdfChunks.appendRow(["Id", "Part", "C0", "C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11"]);
    if (sheets.pending.getLastRow() === 0) sheets.pending.appendRow(["Date", "Email", "IP", "Location", "Status", "ReferralCode", "TermsAccepted"]);
    // Sheets created before v3.48 lack the consent column — add the header lazily
    if (sheets.pending.getLastRow() > 0 && String(sheets.pending.getRange(1, 7).getValue() || "") !== "TermsAccepted") sheets.pending.getRange(1, 7).setValue("TermsAccepted");
    if (sheets.pending.getLastRow() > 0 && String(sheets.pending.getRange(1, 8).getValue() || "") !== "StudyLevel") sheets.pending.getRange(1, 8).setValue("StudyLevel");
    if (sheets.admin.getLastRow() === 0) sheets.admin.appendRow(["Email", "FullName", "Status", "Role", "Token", "Password", "CreatedOn"]);
    if (sheets.deny.getLastRow() === 0) sheets.deny.appendRow(["Date", "IP", "Location", "Reason"]);
    if (sheets.referrals.getLastRow() === 0) sheets.referrals.appendRow(["Date", "Referrer", "ReferredEmail", "Status"]);
    if (sheets.activity.getLastRow() === 0) sheets.activity.appendRow(["Date", "Email", "Action", "IP", "Location", "Token"]);
    if (sheets.backup.getLastRow() === 0) sheets.backup.appendRow(["Email", "Code", "Date", "D", "IP", "Location"]);
    if (sheets.audit.getLastRow() === 0) sheets.audit.appendRow(["Date", "Admin", "Action", "Target", "Details"]);
    if (sheets.access.getLastRow() === 0) sheets.access.appendRow(["CodeHash", "Hint", "Type", "Seats", "Used", "Days", "Scope", "Label", "CreatedBy", "CreatedAt", "RedeemBy", "Status"]);
    if (sheets.redemptions.getLastRow() === 0) sheets.redemptions.appendRow(["Date", "Email", "CodeHash", "Hint", "Scope", "Days", "StartsAt", "ExpiresAt", "Label"]);
    if (sheets.premium.getLastRow() === 0) sheets.premium.appendRow(["Type", "Key", "Premium", "UpdatedBy", "UpdatedAt"]);

    if (sheets.messages.getLastRow() === 0) sheets.messages.appendRow(["Id", "Kind", "Recipient", "Title", "Body", "CreatedAt", "ExpiresAt", "Sender"]);
    if (sheets.messageReads.getLastRow() === 0) sheets.messageReads.appendRow(["MessageId", "Email", "ReadAt"]);

    if (sheets.studySync.getLastRow() === 0) sheets.studySync.appendRow(["Email", "Revision", "UpdatedAt", "Parts", "Payload chunks (40k chars each)"]);

    // v3.65: one read of the users/admin sheets per request (re-read 3–6 times
    // per click by the session check, isValidUser, isAdmin, getUserRow …).
    // Any write through this wrapper drops the copy, so later reads are fresh.
    ["verify", "admin"].forEach(function (name) {
      const raw = sheets[name];
      let memo = null;
      sheets[name] = {
        getDataRange: () => ({ getValues: () => (memo || (memo = raw.getDataRange().getValues())).map(r => r.slice()) }),
        getRange: function () { memo = null; return raw.getRange.apply(raw, arguments); },
        appendRow: (row) => { memo = null; return raw.appendRow(row); },
        deleteRow: (i) => { memo = null; return raw.deleteRow(i); },
        getLastRow: () => raw.getLastRow(),
        getLastColumn: () => raw.getLastColumn()
      };
    });

    const type = e.parameter.type;
    // v3.47: emails are matched case-insensitively and trimmed everywhere, so
    // "Name@Gmail.com " and "name@gmail.com" are the same account.
    ["email", "targetEmail", "newEmail"].forEach(k => {
      if (e.parameter[k] !== undefined && e.parameter[k] !== null) e.parameter[k] = String(e.parameter[k]).trim().toLowerCase();
    });

    // --- HELPERS ---
    function em_(v) { return String(v || "").trim().toLowerCase(); }
    // v3.63: sheet values typed by hand — accept any capitalisation / stray spaces.
    function isAdminRole_(v) { return /^admin(istrator)?$/i.test(String(v || "").trim()); }
    function isBlocked_(v) { return String(v || "").trim().toLowerCase() === "blocked"; }
    // v3.76: sheet cell → ISO date. A cell typed by hand or kept from an older
    // format ("13/12/2026", "--") is not a date: return it as written instead of
    // throwing (RangeError: Invalid time value turned "Export my data" into "Server error").
    function isoOrText_(v) {
      if (v === "" || v === null || v === undefined) return "";
      const d = v instanceof Date ? v : new Date(v);
      return isNaN(d.getTime()) ? String(v) : d.toISOString();
    }
    // AdminSettings Status: Inactive / Disabled / Blocked / Removed switches that admin row off.
    function adminRowOn_(row) { return isAdminRole_(row[3]) && !/^(inactive|disabled|blocked|removed|revoked)$/i.test(String(row[2] || "").trim()); }
    // Formula-injection guard (v3.47): any user-supplied text starting with
    // = + - @ would be executed by Sheets (e.g. =IMAGE("https://evil/?"&A2)
    // leaks data when an admin opens the sheet). A leading apostrophe stores
    // it as plain text and getValues() returns the exact original string.
    function safe_(v) {
      if (v === undefined || v === null) return "";
      const t = String(v);
      return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
    }
    // Always-text cells (passwords, phones): keeps leading zeros and stops
    // all-digit passwords turning into numbers that never match at login.
    function txt_(v) { return (v === undefined || v === null || v === "") ? "" : "'" + String(v); }
    const EMAIL_RE_ = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    // Append-only audit trail (v3.48, QA F-15): who changed what, when, with a
    // JSON snapshot so a deleted/disputed MCQ can be reconstructed exactly.
    function audit_(who, action, target, details) {
      try {
        sheets.audit.appendRow([new Date(), safe_(who), action, safe_(String(target === undefined || target === null ? "" : target).slice(0, 200)), safe_(String(details === undefined || details === null ? "" : details).slice(0, 45000))]);
      } catch (err) {}
    }
    function sixDigit_() { return String(Math.floor(100000 + Math.random() * 900000)); }

    // ── Retention (v3.49): security logs are purged automatically, at most
    // every 6 h, piggy-backing on normal traffic (no trigger / extra scope).
    //   CodeBackups 30 days · DeniedLogins 90 days · UserActivity 180 days
    const RETENTION_ = [[sheets.backup, 2, 30], [sheets.deny, 0, 90], [sheets.activity, 0, 180]];
    function purgeOldLogs_(force) {
      const c = CacheService.getScriptCache();
      if (!force && c.get("purge_ts")) return 0;
      c.put("purge_ts", "1", 21600);
      let removed = 0;
      RETENTION_.forEach(([sh, col, days]) => {
        const cutoff = Date.now() - days * 86400000;
        const data = sh.getDataRange().getValues();
        let n = 0; // rows are appended in time order → purge the old prefix
        for (let i = 1; i < data.length; i++) {
          const t = data[i][col] ? new Date(data[i][col]).getTime() : NaN;
          if (!isNaN(t) && t < cutoff) n++; else break;
        }
        if (n > 0) { sh.deleteRows(2, n); removed += n; }
      });
      // PendingRequests keeps the consent record, but IP/location are blanked
      // after 90 days (data minimisation).
      const pcut = Date.now() - 90 * 86400000, pd = sheets.pending.getDataRange().getValues();
      for (let i = 1; i < pd.length; i++) {
        const t = pd[i][0] ? new Date(pd[i][0]).getTime() : NaN;
        if (isNaN(t) || t >= pcut) break;
        if (pd[i][2] !== "" || pd[i][3] !== "") { sheets.pending.getRange(i + 1, 3, 1, 2).setValues([["", ""]]); removed++; }
      }
      return removed;
    }
    if (locked) {
      try {
        const ranPurge = !CacheService.getScriptCache().get("purge_ts");
        purgeOldLogs_(false);
        if (ranPurge) migratePasswords_(10);
      } catch (err) {}
    }

    // Upload safety scan (v3.51). bytes: signed Byte[] from base64Decode.
    function scanUpload_(bytes) {
      const u = (i) => bytes[i] & 0xff;
      const str = (from, to) => {
        let out = "";
        for (let i = from; i < to; i += 8192) out += String.fromCharCode.apply(null, bytes.slice(i, Math.min(to, i + 8192)).map(b => b & 0xff));
        return out;
      };
      if (bytes.length < 8) return { ok: false, reason: "The file is empty or too small." };
      const head = str(0, 5);
      if (head === "%PDF-") {
        // Decode #xx escapes in names (/J#61vaScript) before looking.
        const body = str(0, bytes.length).replace(/#([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
        const bad = [
          [/\/JavaScript\b/, "the PDF contains JavaScript"],
          [/\/JS\s*[(<\[]|\/JS\s+\d+\s+\d+\s+R/, "the PDF contains JavaScript"],
          [/\/Launch\b/, "the PDF tries to launch programs"],
          [/\/EmbeddedFiles?\b/, "the PDF has embedded files"],
          [/\/RichMedia\b/, "the PDF has embedded media/Flash"],
          [/\/(SubmitForm|ImportData)\b/, "the PDF sends or imports data"]
        ];
        for (const [re, why] of bad) if (re.test(body)) return { ok: false, reason: why + ". Please export a clean PDF (e.g. Print → Save as PDF) and upload that." };
        return { ok: true, kind: "pdf" };
      }
      if (u(0) === 0x50 && u(1) === 0x4b && u(2) === 0x03 && u(3) === 0x04) {
        // ZIP: read the central directory file names (not compressed data).
        let eocd = -1;
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
          if (u(i) === 0x50 && u(i + 1) === 0x4b && u(i + 2) === 0x05 && u(i + 3) === 0x06) { eocd = i; break; }
        }
        if (eocd < 0) return { ok: false, reason: "the presentation file is damaged." };
        const le16 = (i) => u(i) | (u(i + 1) << 8), le32 = (i) => (u(i) | (u(i + 1) << 8) | (u(i + 2) << 16)) + u(i + 3) * 16777216;
        const count = le16(eocd + 10);
        let p = le32(eocd + 16);
        const names = [];
        for (let k = 0; k < count && p + 46 <= bytes.length; k++) {
          if (le32(p) !== 0x02014b50) break;
          const nl = le16(p + 28), xl = le16(p + 30), cl = le16(p + 32);
          names.push(str(p + 46, p + 46 + nl));
          p += 46 + nl + xl + cl;
        }
        if (!names.some(n => n === "[Content_Types].xml") || !names.some(n => /^ppt\//.test(n))) return { ok: false, reason: "only PDF or PowerPoint (.pptx) files can be uploaded." };
        const badName = names.find(n => /vbaProject\.bin$|(^|\/)activeX\/|oleObject\d*\.bin$|\.(exe|dll|bat|cmd|com|scr|vbs|js|jar|ps1|msi|hta)$/i.test(n));
        if (badName) return { ok: false, reason: "the presentation contains macros or embedded programs (" + badName.split("/").pop() + ")." };
        return { ok: true, kind: "pptx" };
      }
      return { ok: false, reason: "only PDF or PowerPoint (.pptx) files can be uploaded." };
    }

    function sha256Hex_(text) {
      try {
        const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text));
        return d.map(b => ((b & 0xff) < 16 ? "0" : "") + (b & 0xff).toString(16)).join("");
      } catch (err) { return ""; }
    }

    // ── Password hashing (v3.51): passwords are no longer stored readable.
    // Format "h1$<rounds>$<salt>$<hex>" = iterated, salted HMAC-SHA256.
    // Old plain-text passwords still work once and are re-saved hashed at the
    // next successful sign-in (plus a small background batch, see
    // migratePasswords_), so nobody is locked out by the upgrade.
    function pwHash_(pw, salt, rounds) {
      salt = salt || Utilities.getUuid().replace(/-/g, "").slice(0, 16);
      rounds = rounds || 200; // literal: this runs before later const declarations (TDZ)
      const hex = (b) => b.map(x => ((x & 0xff) < 16 ? "0" : "") + (x & 0xff).toString(16)).join("");
      let h = hex(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, salt, String(pw)));
      for (let i = 1; i < rounds; i++) h = hex(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, h + salt, String(pw)));
      return "h1$" + rounds + "$" + salt + "$" + h;
    }
    function isPwHash_(v) { return /^h1\$\d+\$[0-9A-Za-z]+\$[0-9a-f]{64}$/.test(String(v || "")); }
    // → { ok, legacy } ; tolerant of stray leading/trailing spaces (v3.50).
    function pwCheck_(input, stored) {
      stored = String(stored === undefined || stored === null ? "" : stored);
      input = String(input === undefined || input === null ? "" : input);
      if (stored.trim() === "" || input.trim() === "") return { ok: false, legacy: false };
      if (isPwHash_(stored)) {
        const parts = stored.split("$");
        const tryOne = (x) => pwHash_(x, parts[2], Number(parts[1])) === stored;
        return { ok: tryOne(input) || (input.trim() !== input && tryOne(input.trim())), legacy: false };
      }
      return { ok: input === stored || input.trim() === stored.trim(), legacy: true };
    }
    // Background upgrade of remaining plain-text passwords, a few per run.
    function migratePasswords_(limit) {
      let n = 0;
      const vd = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < vd.length && n < limit; i++) {
        const v = String(vd[i][14] === undefined || vd[i][14] === null ? "" : vd[i][14]);
        if (v.trim() !== "" && !isPwHash_(v)) { sheets.verify.getRange(i + 1, 15).setValue(txt_(pwHash_(v.trim()))); n++; }
      }
      const ad = sheets.admin.getDataRange().getValues();
      for (let i = 1; i < ad.length && n < limit; i++) {
        const v = String(ad[i][5] === undefined || ad[i][5] === null ? "" : ad[i][5]);
        if (v.trim() !== "" && !isPwHash_(v)) { sheets.admin.getRange(i + 1, 6).setValue(txt_(pwHash_(v.trim()))); n++; }
      }
      return n;
    }

    // ── Authenticator-app 2FA (v3.49, RFC 6238 TOTP, 30 s, 6 digits) for
    // admin accounts — no network, can't be intercepted like email codes.
    const B32_ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    function b32Encode_(bytes) {
      let bits = 0, val = 0, out = "";
      bytes.forEach(b => { val = (val << 8) | (b & 0xff); bits += 8; while (bits >= 5) { out += B32_[(val >>> (bits - 5)) & 31]; bits -= 5; } });
      if (bits > 0) out += B32_[(val << (5 - bits)) & 31];
      return out;
    }
    function b32Decode_(str) {
      const clean = String(str || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
      let bits = 0, val = 0; const out = [];
      for (let i = 0; i < clean.length; i++) { val = (val << 5) | B32_.indexOf(clean[i]); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; } }
      return out.map(b => b > 127 ? b - 256 : b);
    }
    function newTotpSecret_() {
      const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random());
      return b32Encode_(d.slice(0, 20));
    }
    function totpAt_(secret, step) {
      const counter = [];
      let x = step;
      for (let i = 7; i >= 0; i--) { counter[i] = x % 256; x = Math.floor(x / 256); }
      const h = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, counter.map(b => b > 127 ? b - 256 : b), b32Decode_(secret)).map(b => b & 0xff);
      const o = h[h.length - 1] & 15;
      const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
      return String(bin % 1000000).padStart(6, "0");
    }
    // ±1 step clock drift; a code (step) is accepted once per account.
    function checkTotp_(email, secret, code) {
      code = String(code || "").replace(/\s/g, "");
      if (!secret || !/^\d{6}$/.test(code)) return false;
      const c = CacheService.getScriptCache();
      const now = Math.floor(Date.now() / 30000);
      const last = Number(c.get("totp_last_" + email)) || 0;
      for (let w = -1; w <= 1; w++) {
        const step = now + w;
        if (step > last && totpAt_(secret, step) === code) { c.put("totp_last_" + email, String(step), 300); return true; }
      }
      return false;
    }
    function totpSecretOf_(verifyRow) { return verifyRow ? String(verifyRow[20] || "").trim() : ""; }
    // Admin second factor (v3.48, QA F-04): an admin account that has a
    // password must present BOTH the password and an emailed one-time code.
    function adminAuthInfo_(email, verifyRow) {
      let adminPass = "", sheetAdmin = false;
      const adminData = sheets.admin.getDataRange().getValues();
      for (let j = 1; j < adminData.length; j++) {
        if (em_(adminData[j][0]) === email) {
          adminPass = String(adminData[j][5] === undefined || adminData[j][5] === null ? "" : adminData[j][5]);
          if (adminRowOn_(adminData[j])) sheetAdmin = true;
        }
      }
      const userPass = verifyRow ? String(verifyRow[14] === undefined || verifyRow[14] === null ? "" : verifyRow[14]) : "";
      const admin = sheetAdmin || (verifyRow && isAdminRole_(verifyRow[9])) || isSuperAdmin(email);
      return { admin: !!admin, adminPass: adminPass, userPass: userPass, hasPassword: adminPass !== "" || userPass !== "" };
    }

    function sendJSON(obj) {
      return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
    }

    function getUserRow(email) {
      const data = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (em_(data[i][0]) === email) return i + 1; // 1-based index
      }
      return -1;
    }

    function isAdmin(email, token) {
      if (!email || !token) return false;
      const adminData = sheets.admin.getDataRange().getValues();
      for (let i = 1; i < adminData.length; i++) {
        if (em_(adminData[i][0]) === email && adminData[i][4] === token && adminRowOn_(adminData[i]) && !verifyBlocked_(email)) return true;
      }
      const verifyData = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < verifyData.length; i++) {
        if (em_(verifyData[i][0]) === email && verifyData[i][4] === token && isAdminRole_(verifyData[i][9]) && !isBlocked_(verifyData[i][6])) return true;
      }
      // v3.62: a super admin (fixed list in isSuperAdmin) with a valid session is
      // always an admin, even if their sheet row still says "User".
      return isSuperAdmin(em_(email)) && isValidUser(email, token);
    }

    function isValidUser(email, token) {
      if (!email || !token) return false;
      const rowIdx = getUserRow(email);
      if (rowIdx === -1) return false;
      const row = sheets.verify.getDataRange().getValues()[rowIdx - 1];
      return row[4] === token && !isBlocked_(row[6]); // v3.63: blocked = no access, even mid-session
    }
    function verifyBlocked_(email) {
      const rowIdx = getUserRow(email);
      return rowIdx !== -1 && isBlocked_(sheets.verify.getDataRange().getValues()[rowIdx - 1][6]);
    }

    function isSuperAdmin(email) {
      const supers = ["admin@cprecnepal.org.np", "manish.pharma0512@gmail.com", "manish.thapaliya@cprecnepal.org.np"];
      return supers.includes(email);
    }

    // ── Branded email shell (v3.35): single-column 560px card that renders
    // well in Gmail/Outlook/mobile. All styling is inline (email clients
    // strip <style> blocks); no external images. ──
    function brandMailShell_(inner) {
      return `<div style="margin:0;padding:24px 12px;background:#f3f4f6;">
        <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;color:#111827;">
          <div style="background:#059669;padding:20px 24px;text-align:center;">
            <div style="color:#ffffff;font-size:20px;font-weight:bold;">Aushadhi License Hub</div>
            <div style="color:#d1fae5;font-size:12px;margin-top:4px;letter-spacing:2px;">CPREC NEPAL</div>
          </div>
          <div style="padding:28px 28px 12px;">${inner}</div>
          <div style="padding:16px 28px;background:#f9fafb;border-top:1px solid #e5e7eb;text-align:center;">
            <p style="margin:0;font-size:12px;color:#9ca3af;">Aushadhi License Hub — CPREC Nepal<br>This is an automated message.</p>
          </div>
        </div>
      </div>`;
    }

    // Prominent dashed code box — large spaced monospace digits so the code
    // is easy to read and transcribe from a phone lock-screen to a laptop.
    function brandCodeBox_(code, label) {
      return `<div style="text-align:center;margin:24px 0;">
        <div style="display:inline-block;background:#ecfdf5;border:2px dashed #059669;border-radius:12px;padding:16px 28px;">
          <div style="font-size:12px;color:#047857;letter-spacing:1px;margin-bottom:6px;">${label}</div>
          <span style="font-size:38px;font-weight:bold;letter-spacing:10px;color:#065f46;font-family:'Courier New',monospace;">${code}</span>
        </div>
      </div>`;
    }

    // Amber security note shared by all credential emails.
    function brandSecurityNote_(what) {
      return `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:12px 16px;margin:0 0 20px;font-size:13px;color:#92400e;">
        🔒 Never share ${what} — the Aushadhi License Hub team will never ask for them.
      </div>`;
    }

    // Default mail signature (v3.46) — the support mailbox's assigned Gmail
    // signature, embedded here instead of read from Gmail: GmailApp never
    // appends signatures, and fetching it needs the Advanced Gmail service +
    // extra OAuth scopes (re-consent / profile prompts) — so it is inlined.
    // Banner is hosted on our domain (assets/mail-signature-banner.png).
    const SIG_FONT_ = "font-family:'Times New Roman',Times,serif;font-style:italic;color:#cc0000;";
    function brandSignOff_() {
      return `<div style="margin:16px 0 0;padding-left:1ex;border-left:1px solid #cccccc;${SIG_FONT_}font-size:16px;line-height:1.45;">
        <span style="font-weight:600;">Warm Regards,</span><br>
        <img src="https://aushadhi.cprecnepal.org.np/assets/mail-signature-banner.png" width="200" height="43" alt="Aushadhi License Hub — CPREC Nepal" style="display:block;margin:6px 0;border:0;">
        <span style="font-size:18px;font-weight:600;">Aushadhi License Hub - Support Team</span><br>
        B.Pharmacy License Exam Preparation · CPREC Nepal<br>
        ✉ <a href="mailto:${SUPPORT_EMAIL_}" style="color:#1155cc;">${SUPPORT_EMAIL_}</a>
      </div>`;
    }
    // Plain-text twin for clients that block HTML.
    const SIG_PLAIN_ = "\n\nWarm Regards,\n\nAushadhi License Hub - Support Team\nB.Pharmacy License Exam Preparation · CPREC Nepal\n✉ support@aushadhi.cprecnepal.org.np";

    // Sender (v3.43): all automated mail goes out as support@aushadhi.cprecnepal.org.np.
    // GmailApp throws on a `from` that isn't a verified "Send mail as" alias,
    // which would block every OTP — so only set `from` when the alias is
    // present (or the script already runs as that mailbox); replies always
    // land in the support inbox.
    const SUPPORT_EMAIL_ = "support@aushadhi.cprecnepal.org.np";
    function brandMailOpts_(inner) {
      const opts = { name: "Aushadhi License Hub - Support Team", replyTo: SUPPORT_EMAIL_, htmlBody: brandMailShell_(inner) };
      try { if (GmailApp.getAliases().indexOf(SUPPORT_EMAIL_) !== -1) opts.from = SUPPORT_EMAIL_; } catch (err) {}
      return opts;
    }

    function generatePassword() {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let pass = "";
      for (let i = 0; i < 8; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
      return pass;
    }

    function generateReferralCode(email) {
      const name = email.split('@')[0].toUpperCase().substring(0, 4);
      const num = Math.floor(1000 + Math.random() * 9000);
      return name + num;
    }

    // =========================================
    // 1. PROFILE & SETTINGS ENDPOINTS
    // =========================================

    // GET PROFILE DATA
    // ── Session expiry (v3.51): a sign-in lasts 30 days for students and
    // 24 hours for admins, counted from the sign-in time (col L). Expired
    // tokens are wiped and the app returns to the sign-in screen.
    const SESSION_MS_USER_ = 30 * 86400000, SESSION_MS_ADMIN_ = 24 * 3600000;
    if (e.parameter.token && e.parameter.email && type !== "verifyCode" && type !== "sendCode") {
      const vAll = sheets.verify.getDataRange().getValues();
      let sRow = -1;
      for (let i = 1; i < vAll.length; i++) if (em_(vAll[i][0]) === e.parameter.email) { sRow = i + 1; break; }
      if (sRow > 0) {
        const sv = vAll[sRow - 1];
        if (sv[4] && String(sv[4]) === String(e.parameter.token)) {
          // v3.63: blocking (button or typing "Blocked" in column G) ends the session
          // on the next request — before, a blocked student stayed signed in up to 30 days.
          if (isBlocked_(sv[6])) {
            if (lockForWrite_()) {
              sheets.verify.getRange(sRow, 5).setValue("");
              sheets.verify.getRange(sRow, 8).setValue("No");
              const ad0 = sheets.admin.getDataRange().getValues();
              for (let k = 1; k < ad0.length; k++) if (em_(ad0[k][0]) === e.parameter.email) sheets.admin.getRange(k + 1, 5).setValue("");
            }
            return sendJSON({ success: false, sessionExpired: true, blocked: true, message: "🚫 This account has been blocked, so your session has ended. Contact support@aushadhi.cprecnepal.org.np if this is a mistake." });
          }
          const lt = sv[11] ? new Date(sv[11]).getTime() : NaN;
          const age = Date.now() - lt;
          // The admin sheet is only consulted when the age is between the two limits.
          const expired = !isNaN(lt) && (age > SESSION_MS_USER_ || (age > SESSION_MS_ADMIN_ &&
            (isAdminRole_(sv[9]) || isSuperAdmin(e.parameter.email) || adminAuthInfo_(e.parameter.email, sv).admin)));
          if (isNaN(lt)) {
            if (lockForWrite_()) sheets.verify.getRange(sRow, 12).setValue(new Date()); // pre-v3.51 session: start the clock now
          } else if (expired) {
            if (lockForWrite_()) {
              sheets.verify.getRange(sRow, 5).setValue("");
              sheets.verify.getRange(sRow, 8).setValue("No");
              const ad = sheets.admin.getDataRange().getValues();
              for (let k = 1; k < ad.length; k++) if (em_(ad[k][0]) === e.parameter.email) sheets.admin.getRange(k + 1, 5).setValue("");
            }
            return sendJSON({ success: false, sessionExpired: true, message: "Your session has expired — please sign in again." });
          }
        }
      }
    }

    // =========================================
    // ACCESS CODES & PREMIUM CONTENT (v3.59)
    // =========================================
    // • PremiumContent lists what is premium (Type set|material|live, Key).
    //   Nothing is premium until a super admin marks it, so everything stays
    //   free after the upgrade until the owner decides otherwise.
    // • AccessCodes stores each code only as a SHA-256 hash plus its last 4
    //   characters (hint). The full code is shown once, when generated.
    //   Type single = 1 seat; batch = N seats (one per student).
    // • Redemptions: one row per unlocked scope with its expiry date. A new
    //   code for a scope the student already has extends it (days stack).
    // • Admins and super admins always have full access.
    const ACCESS_SCOPES_ = ["all", "quiz", "materials", "live"];
    const SCOPE_LABEL_ = { all: "All premium content", quiz: "Premium quiz sets", materials: "Premium study materials", live: "Live Quiz" };
    function codeNorm_(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
    function codeHash_(c) { return sha256Hex_("alh-access:" + codeNorm_(c)); }
    function newAccessCode_() {
      const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I — easy to read out
      const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random());
      let t = "";
      for (let i = 0; i < 12; i++) t += A.charAt(d[i] & 31); // 32 symbols → no bias; 60 bits
      return "ALH-" + t.slice(0, 4) + "-" + t.slice(4, 8) + "-" + t.slice(8, 12);
    }
    function setKey_(subject, college) { return String(subject || "").trim() + " || " + String(college || "").trim(); }
    // v3.64: master switch — PremiumContent row "codes | enabled | TRUE/FALSE".
    // No row yet = ON (keeps the behaviour of v3.59–3.63). When OFF everything
    // is free, the Premium access card is hidden and codes can't be redeemed;
    // the ticked items are kept and come back when it is switched ON again.
    function premiumRaw_() {
      const cfg = { sets: {}, materials: {}, live: false, enabled: true };
      const rows = sheets.premium.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        const t = String(rows[i][0] || ""), k = String(rows[i][1] || ""), on = String(rows[i][2]).toUpperCase() === "TRUE";
        if (t === "codes") { cfg.enabled = on; continue; }
        if (!on) continue;
        if (t === "set" && k) cfg.sets[k] = true;
        else if (t === "material" && k) cfg.materials[k] = true;
        else if (t === "live") cfg.live = true;
      }
      return cfg;
    }
    function premiumCfg_() {
      const raw = premiumRaw_();
      return raw.enabled ? raw : { sets: {}, materials: {}, live: false, enabled: false };
    }
    function accessOf_(email) {
      const out = { quiz: 0, materials: 0, live: 0 };
      const rows = sheets.redemptions.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][1]) !== email) continue;
        const exp = rows[i][7] ? new Date(rows[i][7]).getTime() : 0;
        const sc = String(rows[i][4] || "");
        if (out[sc] !== undefined && exp > out[sc]) out[sc] = exp;
      }
      return out;
    }
    function accessIso_(acc) {
      const o = {};
      Object.keys(acc).forEach(k => { o[k] = acc[k] > Date.now() ? new Date(acc[k]).toISOString() : ""; });
      return o;
    }
    function superAdminOk_(email, token) { return isSuperAdmin(email) && isAdmin(email, token); }

    // Optimistic concurrency: one private snapshot per authenticated account.
    // Chunks stay below Sheets' 50,000-character cell limit; all writes take
    // the script lock, so two devices cannot silently overwrite one another.
    if (type === "getStudySync" || type === "putStudySync") {
      const p = e.parameter, email = p.email;
      if (!isValidUser(email, p.token)) return sendJSON({ success: false, message: "Unauthorized" });
      const rows = sheets.studySync.getDataRange().getValues();
      let row = -1;
      for (let i = 1; i < rows.length; i++) if (em_(rows[i][0]) === email) { row = i; break; }
      const previous = row < 0 ? null : rows[row], revision = previous ? Number(previous[1]) || 0 : 0;
      if (type === "getStudySync") {
        const parts = previous ? Number(previous[3]) || 0 : 0;
        let data = null;
        if (parts) { try { data = JSON.parse(previous.slice(4, 4 + parts).join("")); } catch (_) { return sendJSON({ success: false, message: "Saved study data is damaged; contact support." }); } }
        return sendJSON({ success: true, revision: revision, data: data });
      }
      if (!/^\d+$/.test(String(p.revision || "")) || Number(p.revision) !== revision)
        return sendJSON({ success: false, conflict: true, revision: revision, message: "Study data changed on another device. Your local changes have not been overwritten." });
      const raw = String(p.data || "");
      if (!raw || raw.length > 800000) return sendJSON({ success: false, message: "Study data exceeds the sync limit." });
      let data;
      try { data = JSON.parse(raw); } catch (_) { return sendJSON({ success: false, message: "Invalid study data." }); }
      if (!data || typeof data !== "object" || Array.isArray(data)) return sendJSON({ success: false, message: "Invalid study data." });
      const chunks = [];
      for (let n = 0; n < raw.length;) {
        let end = Math.min(n + 40000, raw.length);
        if (end < raw.length && /[\uD800-\uDBFF]/.test(raw.charAt(end - 1)) && /[\uDC00-\uDFFF]/.test(raw.charAt(end))) end--;
        chunks.push(raw.slice(n, end)); n = end;
      }
      const values = [safe_(email), revision + 1, new Date().toISOString(), chunks.length].concat(chunks.map(safe_));
      if (row < 0) sheets.studySync.appendRow(values);
      else { const oldWidth = Math.max(previous.length, values.length); while (values.length < oldWidth) values.push(""); sheets.studySync.getRange(row + 1, 1, 1, oldWidth).setValues([values]); }
      return sendJSON({ success: true, revision: revision + 1 });
    }

    // Admin announcements and private messages. A selected-account batch is
    // validated completely and stored in one locked request; duplicate emails
    // are removed before delivery so each selected account gets one copy.
    if (type === "sendNotification") {
      const p = e.parameter, email = p.email, token = p.token;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Admins only." });
      const kind = String(p.kind || ""), title = String(p.title || "").trim(), body = String(p.body || "").trim();
      const hours = Number(p.hours);
      if (!["update", "inbox"].includes(kind) || !title || title.length > 120 || !body || body.length > 4000)
        return sendJSON({ success: false, message: "Enter a title (up to 120 characters) and message (up to 4000 characters)." });
      if (kind === "update" && (!Number.isInteger(hours) || hours < 1 || hours > 8760))
        return sendJSON({ success: false, message: "Choose an expiry from 1 to 8760 hours." });

      let recipients = [];
      if (String(p.targetEmails || "").trim()) {
        let selected;
        try { selected = JSON.parse(String(p.targetEmails)); } catch (err) { selected = null; }
        if (!Array.isArray(selected) || selected.length < 1 || selected.length > 100 || selected.some(x => typeof x !== "string"))
          return sendJSON({ success: false, message: "Enter 1 to 100 recipient email addresses." });
        const seen = new Set();
        for (const value of selected) {
          const recipient = em_(value);
          if (!EMAIL_RE_.test(recipient)) return sendJSON({ success: false, message: "One or more recipient email addresses are invalid." });
          if (seen.has(recipient)) continue;
          if (getUserRow(recipient) < 0) return sendJSON({ success: false, message: "Recipient account not found: " + recipient });
          seen.add(recipient);
          recipients.push(recipient);
        }
        if (!recipients.length) return sendJSON({ success: false, message: "Enter at least one recipient email address." });
      } else {
        const recipient = em_(p.targetEmail || "");
        if (recipient && (!EMAIL_RE_.test(recipient) || getUserRow(recipient) < 0))
          return sendJSON({ success: false, message: "Recipient account not found." });
        recipients = [recipient]; // blank means the existing all-users broadcast
      }

      const now = new Date(), createdAt = now.toISOString();
      const expiresAt = kind === "update" ? new Date(now.getTime() + hours * 3600000).toISOString() : "";
      const ids = recipients.map(() => Utilities.getUuid());
      const values = recipients.map((recipient, index) => [ids[index], kind, safe_(recipient), safe_(title), safe_(body), createdAt, expiresAt, safe_(email)]);
      const firstRow = sheets.messages.getLastRow() + 1;
      sheets.messages.getRange(firstRow, 1, values.length, 8).setValues(values);
      const broadcast = recipients.length === 1 && !recipients[0];
      const target = broadcast ? "all" : recipients.length === 1 ? recipients[0] : "selected:" + recipients.length;
      audit_(email, "sendNotification", target, kind + ": " + values.length + " delivery(ies)");
      return sendJSON({ success: true, id: ids[0], ids: ids, count: broadcast ? 0 : recipients.length, broadcast: broadcast });
    }
    if (type === "getNotifications" || type === "readNotification") {
      const p = e.parameter, email = p.email;
      if (!isValidUser(email, p.token)) return sendJSON({ success: false, message: "Unauthorized" });
      const now = Date.now();
      const visible = sheets.messages.getDataRange().getValues().slice(1).filter(r =>
        (r[1] === "inbox" || r[1] === "update") && (!r[2] || em_(r[2]) === email) &&
        (r[1] !== "update" || (r[6] && new Date(r[6]).getTime() > now)));
      const read = new Set(sheets.messageReads.getDataRange().getValues().slice(1).filter(r => em_(r[1]) === email).map(r => String(r[0])));
      if (type === "readNotification") {
        const id = String(p.id || "");
        if (!visible.some(r => String(r[0]) === id && r[1] === "inbox")) return sendJSON({ success: false, message: "Message not found." });
        if (!read.has(id)) sheets.messageReads.appendRow([safe_(id), safe_(email), new Date().toISOString()]);
        return sendJSON({ success: true });
      }
      return sendJSON({ success: true, messages: visible.reverse().map(r => ({ id: String(r[0]), kind: r[1], title: String(r[3]), body: String(r[4]), createdAt: isoOrText_(r[5]), expiresAt: isoOrText_(r[6]), read: read.has(String(r[0])) })) });
    }

    if (type === "getProfile") {
      const { email, token } = e.parameter;
      const rowIdx = getUserRow(email);
      if (rowIdx === -1) return sendJSON({ success: false, message: "User not found" });

      const rows = sheets.verify.getDataRange().getValues();
      const userData = rows[rowIdx - 1];

      // Validate Token (Col 4 / Index 4)
      if (userData[4] !== token) return sendJSON({ success: false, message: "Unauthorized" });

      return sendJSON({
        success: true,
        profile: {
          email: userData[0],
          fullName: userData[10] || email.split('@')[0],
          phone: userData[16] || "",
          college: userData[17] || "",
          studyLevel: String(userData[22] || ""),
          avatar: userData[15] || "",
          referralCode: userData[18] || generateReferralCode(email),
          referralsCount: userData[19] || 0,
          totpEnabled: !!totpSecretOf_(userData),
          // v3.59: premium access (ISO expiry per area, "" = none) and what is premium
          ...(function () {
            const cfg = premiumCfg_(), acc = accessOf_(em_(email)), adm = isAdmin(email, token);
            return {
              access: accessIso_(acc), accessAdmin: adm, codesEnabled: cfg.enabled,
              role: adm ? "Admin" : "User", // v3.63: the app follows role changes made in the sheet
              premium: { sets: Object.keys(cfg.sets).length, materials: Object.keys(cfg.materials).length, live: cfg.live },
              liveLocked: cfg.live && !adm && !(acc.live > Date.now())
            };
          })()
        }
      });
    }

    // UPDATE PROFILE (Name, Phone, College, Password)
    if (type === "updateProfile") {
      const { email, token, fullName, phone, college, newPassword } = e.parameter;
      const rowIdx = getUserRow(email);
      if (rowIdx === -1) return sendJSON({ success: false, message: "User not found" });

      const rows = sheets.verify.getDataRange().getValues();
      if (rows[rowIdx - 1][4] !== token) return sendJSON({ success: false, message: "Unauthorized" });
      // Password policy (v3.48, QA TC-AUTH-05): weak passwords are rejected
      // with guidance instead of being silently ignored.
      if (newPassword && (String(newPassword).length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword) || String(newPassword).toLowerCase() === email)) {
        return sendJSON({ success: false, message: "Password must be at least 8 characters and include letters and numbers." });
      }

      if (fullName) sheets.verify.getRange(rowIdx, 11).setValue(safe_(String(fullName).slice(0, 100))); // Col K
      if (phone) sheets.verify.getRange(rowIdx, 17).setValue(txt_(String(phone).slice(0, 30)));         // Col Q
      if (college) sheets.verify.getRange(rowIdx, 18).setValue(safe_(String(college).slice(0, 150)));   // Col R
      
      // Update Password if provided (Optional)
      if (newPassword) {
        const newHash = pwHash_(newPassword);
        sheets.verify.getRange(rowIdx, 15).setValue(txt_(newHash)); // Col O (hashed, v3.51)
        // Also update in Admin sheet if exists
        const adminRows = sheets.admin.getDataRange().getValues();
        for(let i=1; i<adminRows.length; i++) {
          if(em_(adminRows[i][0]) === email) {
            sheets.admin.getRange(i+1, 6).setValue(txt_(newHash));
          }
        }
      }
      
      // Ensure Referral Code exists
      if (!rows[rowIdx - 1][18]) {
        sheets.verify.getRange(rowIdx, 19).setValue(generateReferralCode(email));
      }

      return sendJSON({ success: true, message: "Profile updated successfully" });
    }

    // UPLOAD AVATAR TO DRIVE
    if (type === "uploadAvatar") {
      const { email, token, base64Data, mimeType } = e.parameter;
      const rowIdx = getUserRow(email);
      if (rowIdx === -1) return sendJSON({ success: false, message: "User not found" });

      const rows = sheets.verify.getDataRange().getValues();
      if (rows[rowIdx - 1][4] !== token) return sendJSON({ success: false, message: "Unauthorized" });
      
      const fullName = rows[rowIdx - 1][10] || email.split('@')[0];

      try {
        // Store the image ITSELF in the sheet as a data URI (Col P / Index 15).
        // No Drive scope is needed at all — the recurring authorization problem
        // disappears, and avatars are only served to authenticated profile
        // fetches (more private than public Drive files).
        // The client resizes to 256×256 JPEG (~15 KB → ~20 KB base64), well
        // under the 50,000-character cell limit.
        if (!base64Data) return sendJSON({ success: false, message: "No image data received." });
        if (base64Data.length > 45000) {
          return sendJSON({ success: false, message: "Image too large — please choose a smaller photo." });
        }
        const mime = /^image\/(jpeg|png|webp|gif)$/.test(mimeType || "") ? mimeType : "image/jpeg";
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64Data)) return sendJSON({ success: false, message: "Invalid image data." });
        const avatarUrl = "data:" + mime + ";base64," + base64Data;

        sheets.verify.getRange(rowIdx, 16).setValue(avatarUrl);

        return sendJSON({ success: true, url: avatarUrl });
      } catch (err) {
        return sendJSON({ success: false, message: "Avatar Error: " + err });
      }
    }

    // APPLY REFERRAL
    if (type === "applyReferral") {
      const { email, token } = e.parameter;
      const code = String(e.parameter.code || "").trim().toUpperCase();
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (!code) return sendJSON({ success: false, message: "Enter a referral code" });
      // One referral per account (stops count inflation by re-applying)
      const refLog = sheets.referrals.getDataRange().getValues();
      for (let i = 1; i < refLog.length; i++) {
        if (em_(refLog[i][2]) === email) return sendJSON({ success: false, message: "A referral has already been applied to this account." });
      }

      // Find Referrer
      const data = sheets.verify.getDataRange().getValues();
      let referrerEmail = "";
      
      for (let i = 1; i < data.length; i++) {
        // Col S (Index 18) is Referral Code
        if (String(data[i][18] || "").trim().toUpperCase() === code) {
          referrerEmail = data[i][0];
          break;
        }
      }
      
      if (!referrerEmail) return sendJSON({ success: false, message: "Invalid Referral Code" });
      if (em_(referrerEmail) === email) return sendJSON({ success: false, message: "Cannot refer yourself" });

      // Log Referral
      sheets.referrals.appendRow([new Date(), referrerEmail, email, "Success"]);
      
      // Increment Referrer's Count (Col T / Index 19)
      const refRow = getUserRow(referrerEmail);
      if (refRow > 0) {
        const currentCount = Number(data[refRow - 1][19]) || 0;
        sheets.verify.getRange(refRow, 20).setValue(currentCount + 1);
      }
      
      return sendJSON({ success: true, message: "Referral applied successfully!" });
    }

    // =========================================
    // 2. AUTHENTICATION FLOWS
    // =========================================

    // REGISTER USER (Request Only)
    if (type === "registerUser") {
      const { email, ip, location, referralCode } = e.parameter;
      if (!email) return sendJSON({ success: false, message: "Missing email" });

      const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.(com|org|edu|net|gov|np|org\.np)$/;
      if (!emailRegex.test(email)) return sendJSON({ success: false, message: "Invalid email format" });
      // v3.48 (QA F-02): Terms of Service + Privacy Policy must be accepted
      if (e.parameter.acceptTerms !== "yes") return sendJSON({ success: false, message: "Please accept the Terms of Service and Privacy Policy (reload the page if you don't see the checkbox)." });
      const studyLevel = String(e.parameter.studyLevel || "").trim().toLowerCase();
      if (studyLevel !== "diploma" && studyLevel !== "bachelor") return sendJSON({ success: false, message: "Choose Diploma or Bachelor before requesting access." });
      const savedStudyLevel = studyLevel === "diploma" ? "Diploma" : "Bachelor";

      const rows = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][0]) === email) return sendJSON({ success: false, message: "Email already registered." });
      }

      const pendingData = sheets.pending.getDataRange().getValues();
      for(let i=1; i<pendingData.length; i++) {
        if(em_(pendingData[i][1]) === email && pendingData[i][4] !== "Approved") {
           return sendJSON({ success: false, message: "Request already pending approval." });
        }
      }

      // Log to Pending (Col F stores referral code used during registration)
      sheets.pending.appendRow([new Date(), email, safe_(String(ip || "").slice(0, 60)), safe_(String(location || "").slice(0, 120)), "Pending", safe_(String(referralCode || "").trim().toUpperCase().slice(0, 20)), "Yes · v" + String(e.parameter.termsVersion || "").replace(/[^0-9.]/g, "").slice(0, 10) + " · " + new Date().toISOString(), savedStudyLevel]);
      return sendJSON({ success: true, message: "Request sent to Admin. Please wait for approval email." });
    }

    // ADMIN: APPROVE USER
    if (type === "approveUser") {
      const { email, token, targetEmail } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });

      const pendingData = sheets.pending.getDataRange().getValues();
      let pendingRowIdx = -1;
      let pendingReferralCode = "";

      for(let i=1; i<pendingData.length; i++) {
        if(em_(pendingData[i][1]) === targetEmail && pendingData[i][4] === "Pending") {
          pendingRowIdx = i + 1;
          pendingReferralCode = pendingData[i][5] || "";
          break;
        }
      }
      if (pendingRowIdx === -1) return sendJSON({ success: false, message: "Pending request not found." });

      const verifyRows = sheets.verify.getDataRange().getValues();
      for(let i=1; i<verifyRows.length; i++) {
        if(em_(verifyRows[i][0]) === targetEmail) return sendJSON({ success: false, message: "User already exists." });
      }

      // GENERATE CREDENTIALS
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const password = generatePassword();
      const refCode = generateReferralCode(targetEmail);

      // Append to EmailVerifications (Standardized Columns)
      // 0:Email, 1:Code, 2:Status, 3:Date, 4:Token, 5:Count, 6:Blocked, 7:Online, 8:Activity, 9:Role, 
      // 10:Name, 11:LoginTime, 12:LastActive, 13:Duration, 14:Password, 15:Avatar, 16:Phone, 17:College, 18:RefCode, 19:RefCount
      sheets.verify.appendRow([
        targetEmail, code, "Pending", new Date(), "", 0, "", "No", "", "User", 
        targetEmail.split('@')[0], "", "", "", txt_(pwHash_(password)), 
        "", "", "", refCode, 0, "", "", String(pendingData[pendingRowIdx - 1][7] || "")
      ]);

      // Update Pending Status
      sheets.pending.getRange(pendingRowIdx, 5).setValue("Approved");
      audit_(email, "approveUser", targetEmail, "");

      // Credit Referrer (if referral code was supplied at registration)
      if (pendingReferralCode) {
        const allUsers = sheets.verify.getDataRange().getValues();
        for (let i = 1; i < allUsers.length; i++) {
          if (String(allUsers[i][18] || "").trim().toUpperCase() === String(pendingReferralCode).trim().toUpperCase() && em_(allUsers[i][0]) !== targetEmail) {
            sheets.referrals.appendRow([new Date(), allUsers[i][0], targetEmail, "Success"]);
            const refRow = getUserRow(allUsers[i][0]);
            if (refRow > 0) {
              const currentCount = Number(allUsers[refRow - 1][19]) || 0;
              sheets.verify.getRange(refRow, 20).setValue(currentCount + 1);
            }
            break;
          }
        }
      }

      // Send Email
      try {
        // v3.35 branded approval mail: same shell/code-box as the OTP mail.
        const inner = `
          <h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">You're approved! 🎉</h2>
          <p style="margin:0 0 20px;font-size:14px;color:#4b5563;text-align:center;">Your <b>Aushadhi License Hub</b> account is ready — here are your sign-in details:</p>
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px 18px;margin:0 0 20px;">
            <p style="margin:0;font-size:12px;color:#6b7280;">EMAIL</p>
            <p style="margin:0 0 12px;font-size:14px;font-weight:bold;color:#111827;">${targetEmail}</p>
            <p style="margin:0;font-size:12px;color:#6b7280;">TEMPORARY PASSWORD (OPTIONAL)</p>
            <p style="margin:0;font-size:16px;font-weight:bold;color:#065f46;font-family:'Courier New',monospace;letter-spacing:1px;">${password}</p>
          </div>
          <p style="margin:0 0 8px;font-size:14px;color:#4b5563;text-align:center;">Verify your email with this code, then set your own password:</p>
          ${brandCodeBox_(code, "VERIFY WITH THIS CODE")}
          ${brandSecurityNote_("this code or password")}
          <p style="margin:0 0 16px;font-size:13px;color:#6b7280;">The password above is optional — you can always sign in with a code (OTP) and change it later in Settings.</p>
          ${brandSignOff_()}`;
        const plain = `Your Aushadhi License Hub account has been approved!\n\nEmail: ${targetEmail}\nTemporary password (optional): ${password}\n\nVerify your email with this code: ${code}\n\nNever share these details — the Aushadhi License Hub team will never ask for them.${SIG_PLAIN_}`;
        GmailApp.sendEmail(targetEmail, "You're approved — welcome to Aushadhi License Hub", plain, brandMailOpts_(inner));
        return sendJSON({ success: true, message: "User approved and credentials sent." });
      } catch (err) { return sendJSON({ success: false, message: "Email failed: " + err.toString() }); }
    }

    // ADMIN: GET PENDING USERS
    if (type === "getPendingUsers") {
      const { email, token } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });

      const data = sheets.pending.getDataRange().getValues();
      const pending = [];
      for(let i=1; i<data.length; i++) {
        if(data[i][4] === "Pending") {
          pending.push({
            date: data[i][0],
            email: data[i][1],
            studyLevel: String(data[i][7] || ""),
            ip: data[i][2],
            location: data[i][3]
          });
        }
      }
      return sendJSON({ success: true, pending });
    }

    // SEND CODE (For Existing Users)
    if (type === "sendCode") {
      const { email, ip, location } = e.parameter;
      if (!email) return sendJSON({ success: false, message: "Missing email" });

      const rows = sheets.verify.getDataRange().getValues();
      let foundRow = -1, isBlocked = false;

      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][0]) === email) {
          foundRow = i + 1;
          if (isBlocked_(rows[i][6])) isBlocked = true;
          break;
        }
      }

      if (foundRow === -1) {
        // Distinguish pending-approval from never-registered
        const pendingData = sheets.pending.getDataRange().getValues();
        for (let i = 1; i < pendingData.length; i++) {
          if (em_(pendingData[i][1]) === email && pendingData[i][4] === "Pending") {
            return sendJSON({ success: false, message: "⏳ Account pending admin approval. Please wait for the approval email." });
          }
        }
        sheets.deny.appendRow([new Date(), safe_(ip), safe_(location), "Not Registered: " + email]);
        return sendJSON({ success: false, message: "🚫 Email not found. Please register first." });
      }

      if (isBlocked) return sendJSON({ success: false, message: "🚫 Account is blocked." });
      // v3.48 admin 2FA: code-only sign-in is a single factor — admins with
      // a password are sent to the password + emailed-code flow instead.
      if (adminAuthInfo_(email, rows[foundRow - 1]).admin && adminAuthInfo_(email, rows[foundRow - 1]).hasPassword) {
        return sendJSON({ success: false, adminPasswordRequired: true, message: "Admin accounts sign in with password + emailed code. Choose \"Login with Password\"." });
      }

      // v3.50: the 60 s resend throttle applies only while a code is actually
      // outstanding (a recent sign-in no longer blocks a new code), and tells
      // the app the code already sent is still valid so it can be entered.
      const lastSent = rows[foundRow - 1][3];
      const outstanding = rows[foundRow - 1][2] === "Pending" && String(rows[foundRow - 1][1] || "") !== "";
      if (lastSent && outstanding) {
        const waitMs = 60000 - (new Date() - new Date(lastSent));
        if (waitMs > 0) {
          const wait = Math.ceil(waitMs / 1000);
          return sendJSON({ success: false, cooldown: true, wait: wait, message: "A code was just sent — check your inbox (and spam). You can request a new one in " + wait + " s." });
        }
      }

      const code = Math.floor(100000 + Math.random() * 900000);
      sheets.verify.getRange(foundRow, 2).setValue(code);
      sheets.verify.getRange(foundRow, 3).setValue("Pending");
      sheets.verify.getRange(foundRow, 4).setValue(new Date());
      sheets.verify.getRange(foundRow, 5).setValue("");
      sheets.verify.getRange(foundRow, 8).setValue("No");

      if (sheets.backup) sheets.backup.appendRow([email, code, new Date(), "", safe_(ip), safe_(location)]);
      // v3.48: sign-in codes expire 10 minutes after sending (see verifyCode)
      CacheService.getScriptCache().put("otpsent_" + email, String(Date.now()), 21600);

      try {
        // v3.35 branded code mail: code in the subject (visible on the
        // lock screen), prominent copy-friendly box, security note, plain-
        // text fallback for clients that block HTML.
        const inner = `
          <h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">Your sign-in code</h2>
          <p style="margin:0 0 8px;font-size:14px;color:#4b5563;text-align:center;">Use this 6-digit code to sign in to <b>Aushadhi License Hub</b> as<br><b>${email}</b></p>
          ${brandCodeBox_(code, "ENTER THIS CODE")}
          <p style="margin:0 0 20px;font-size:13px;color:#6b7280;text-align:center;">This code expires in 10 minutes. Requesting a new code replaces this one.</p>
          ${brandSecurityNote_("this code")}
          <p style="margin:0 0 16px;font-size:13px;color:#6b7280;">Didn't request a code? You can safely ignore this email — your account stays protected.</p>
          ${brandSignOff_()}`;
        const plain = `Your Aushadhi License Hub sign-in code: ${code}\n\nEnter this code on the sign-in screen. It expires in 10 minutes; requesting a new code replaces this one.\n\nNever share this code — the Aushadhi License Hub team will never ask for it.${SIG_PLAIN_}`;
        GmailApp.sendEmail(email, code + " is your Aushadhi License Hub sign-in code", plain, brandMailOpts_(inner));
      } catch (err) { return sendJSON({ success: false, message: "Email failed to send." }); }

      return sendJSON({ success: true, message: "Verification code sent" });
    }

    // v3.83: the admin second factor (emailed code) is shared by the password and
    // the Google sign-in. false = the email could not be sent.
    const sendAdminCode_ = (email, rowIdx, row, how) => {
      const cache = CacheService.getScriptCache();
      const warn = /Google/.test(how) ? "Someone may be signed in to your Google account — secure it and tell a super admin right away." : "Someone may know your password — change it in Settings right away.";
      const lastSent = row[3];
      const recent = row[2] === "Pending2FA" && row[1] && lastSent && (new Date() - new Date(lastSent)) < 60000;
      if (!recent) {
        const code2 = sixDigit_();
        sheets.verify.getRange(rowIdx, 2).setValue(code2);
        sheets.verify.getRange(rowIdx, 3).setValue("Pending2FA");
        sheets.verify.getRange(rowIdx, 4).setValue(new Date());
        cache.put("otpsent_" + email, String(Date.now()), 21600);
        try {
          const inner = `
            <h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">Admin sign-in confirmation</h2>
            <p style="margin:0 0 8px;font-size:14px;color:#4b5563;text-align:center;">${how} for the admin account<br><b>${email}</b>. Enter this code to finish signing in:</p>
            ${brandCodeBox_(code2, "ADMIN SIGN-IN CODE")}
            <p style="margin:0 0 20px;font-size:13px;color:#6b7280;text-align:center;">This code expires in 10 minutes.</p>
            ${brandSecurityNote_("this code")}
            <p style="margin:0 0 16px;font-size:13px;color:#6b7280;">Didn't try to sign in? ${warn}</p>
            ${brandSignOff_()}`;
          const plain = `Admin sign-in code for Aushadhi License Hub: ${code2}\n\n${how} for ${email}. Enter this code to finish signing in. It expires in 10 minutes.\n\nDidn't try to sign in? ${warn}${SIG_PLAIN_}`;
          GmailApp.sendEmail(email, code2 + " is your Aushadhi License Hub admin sign-in code", plain, brandMailOpts_(inner));
        } catch (err) { return false; }
      }
      return true;
    };
    // v3.83: start a session (shared by code/password sign-in and Google sign-in)
    const issueSession_ = (email, rowIdx, row, method, role, fullName, avatar, ip, location) => {
      const cache = CacheService.getScriptCache(), failKey = "vfail_" + email, pwKey = "pw2fa_" + email;
      const token = Utilities.getUuid();
      const now = new Date();

      cache.remove(failKey);
      cache.remove(pwKey);
      cache.remove("otpsent_" + email);
      if (method !== 'password') sheets.verify.getRange(rowIdx, 2).setValue(""); // one-time code
      sheets.verify.getRange(rowIdx, 3).setValue("Verified");
      sheets.verify.getRange(rowIdx, 4).setValue(now);
      sheets.verify.getRange(rowIdx, 5).setValue(token);
      sheets.verify.getRange(rowIdx, 8).setValue("Yes");
      
      let loginCount = (Number(row[5]) || 0) + 1;
      sheets.verify.getRange(rowIdx, 6).setValue(loginCount);
      sheets.verify.getRange(rowIdx, 12).setValue(now);

      // Sync Admin Token
      const adminData = sheets.admin.getDataRange().getValues();
      for (let k = 1; k < adminData.length; k++) {
        if (em_(adminData[k][0]) === email) sheets.admin.getRange(k + 1, 5).setValue(token);
      }

      logActivity(sheets.activity, email, method === "google" ? "Login (Google)" : "Login", token, ip, location);

      return { success: true, token: token, role: role, email: email, fullName: fullName, avatar: avatar, studyLevel: String(row[22] || "") };
    };

    // VERIFY CODE / PASSWORD
    if (type === "verifyCode") {
      const method = e.parameter.method || 'code'; 
      const email = e.parameter.email;
      const rawSecret = String(e.parameter.code === undefined || e.parameter.code === null ? "" : e.parameter.code);
      // Codes: tolerate "123 456" / "123-456" as pasted from email or SMS apps.
      const secret = method === 'password' ? rawSecret : rawSecret.replace(/[\s-]/g, "");
      const ip = e.parameter.ip || "";
      const location = e.parameter.location || "";
      if (!email || !secret) return sendJSON({ success: false, message: method === 'password' ? "Enter your email and password." : "Enter the code from your email." });
      // Brute-force guard (v3.47): 5 wrong tries → 15-minute lock; a code
      // that has been guessed at 5 times is also burned.
      const cache = CacheService.getScriptCache();
      const failKey = "vfail_" + email;
      const fails = Number(cache.get(failKey)) || 0;
      if (fails >= 5) return sendJSON({ success: false, message: "Too many failed attempts. Please wait 15 minutes, then request a new code." });
      const noteFail_ = (rowIdx) => {
        cache.put(failKey, String(fails + 1), 900);
        if (fails + 1 >= 5 && method !== 'password' && rowIdx > 0) sheets.verify.getRange(rowIdx, 2).setValue("");
      };

      let isValid = false;
      let role = "User";
      let fullName = String(email || "").split('@')[0];
      let avatar = "";
      let foundRowIdx = -1;

      const rows = sheets.verify.getDataRange().getValues();

      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][0]) === email) {
          foundRowIdx = i + 1;
          if (isBlocked_(rows[i][6])) return sendJSON({ success: false, message: "🚫 Account is blocked." });
          role = isAdminRole_(rows[i][9]) ? "Admin" : "User"; // v3.63: "admin", "ADMIN " … all count
          fullName = rows[i][10] || fullName;
          avatar = rows[i][15] || "";
          break;
        }
      }

      if (foundRowIdx === -1) return sendJSON({ success: false, message: "User not found" });
      if (isSuperAdmin(email)) role = "Admin"; // v3.62: super admins always sign in as Admin

      const auth = adminAuthInfo_(email, rows[foundRowIdx - 1]);
      const pwKey = "pw2fa_" + email;

      if (method === 'password') {
        const adminPass = auth.adminPass, userPass = auth.userPass; // Col O

        // Empty stored passwords never match (previously "" === "" let anyone in).
        // v3.50: stray leading/trailing spaces (copy-paste from the approval
        // email, phone keyboards) no longer cause a false "wrong password".
        const okA = pwCheck_(secret, adminPass), okU = pwCheck_(secret, userPass);
        if (okA.ok || okU.ok) {
          isValid = true;
          // v3.51: upgrade a plain-text password to a hash on first use
          try {
            if (okU.ok && okU.legacy) sheets.verify.getRange(foundRowIdx, 15).setValue(txt_(pwHash_(userPass.trim())));
            if (okA.ok && okA.legacy) {
              const ad = sheets.admin.getDataRange().getValues();
              for (let k = 1; k < ad.length; k++) if (em_(ad[k][0]) === email) sheets.admin.getRange(k + 1, 6).setValue(txt_(pwHash_(adminPass.trim())));
            }
          } catch (err) {}
        } else {
          noteFail_(foundRowIdx);
          return sendJSON({ success: false, message: "Invalid email or password." });
        }
        // v3.48 admin 2FA (QA F-04): password alone never opens an admin
        // session — a one-time code is emailed and must be entered next.
        if (auth.admin && totpSecretOf_(rows[foundRowIdx - 1])) {
          cache.remove(failKey);
          cache.put(pwKey, "1", 600);
          return sendJSON({ success: false, otpRequired: true, totp: true, message: "Password accepted — enter the 6-digit code from your authenticator app." });
        }
        if (auth.admin) {
          cache.remove(failKey);
          if (!sendAdminCode_(email, foundRowIdx, rows[foundRowIdx - 1], "Your password was accepted")) return sendJSON({ success: false, message: "Email failed to send." });
          cache.put(pwKey, "1", 600);
          return sendJSON({ success: false, otpRequired: true, message: "Password accepted — enter the 6-digit code we emailed you." });
        }
      } else {
        // Admins with a password must have passed the password step first.
        if (auth.admin && auth.hasPassword && !cache.get(pwKey)) {
          return sendJSON({ success: false, adminPasswordRequired: true, message: "Admin accounts sign in with password + emailed code. Choose \"Login with Password\"." });
        }
        const totpSecret = auth.admin ? totpSecretOf_(rows[foundRowIdx - 1]) : "";
        if (totpSecret) {
          if (!checkTotp_(email, totpSecret, secret)) {
            noteFail_(-1);
            return sendJSON({ success: false, message: "Invalid authenticator code." });
          }
        } else {
        const stored = String(rows[foundRowIdx - 1][1] === undefined || rows[foundRowIdx - 1][1] === null ? "" : rows[foundRowIdx - 1][1]).trim();
        if (!stored || stored !== secret) {
          noteFail_(foundRowIdx);
          return sendJSON({ success: false, message: stored ? "Invalid Code" : "No active code — please request a new one." });
        }
        // Expiry (v3.48): emailed sign-in/2FA codes live 10 minutes; codes
        // from the approval email (no send stamp) are honoured for 7 days.
        const sentStamp = Number(cache.get("otpsent_" + email)) || 0;
        const sheetSent = rows[foundRowIdx - 1][3] ? new Date(rows[foundRowIdx - 1][3]).getTime() : 0;
        if ((sentStamp && Date.now() - sentStamp > 600000) || (!sentStamp && sheetSent && Date.now() - sheetSent > 7 * 86400000)) {
          sheets.verify.getRange(foundRowIdx, 2).setValue("");
          return sendJSON({ success: false, message: "This code has expired — please request a new one." });
        }
        }
        isValid = true;
      }

      if (isValid) {
        const userRow = rows[foundRowIdx - 1];
        if (role !== "Admin") {
          const saved = String(userRow[22] || "").trim().toLowerCase();
          const requested = String(e.parameter.studyLevel || saved || "bachelor").trim().toLowerCase();
          if (requested !== "diploma" && requested !== "bachelor") return sendJSON({ success: false, message: "Choose Diploma or Bachelor first." });
          if (saved && saved !== requested) return sendJSON({ success: false, message: "This account is registered for " + (saved === "diploma" ? "Diploma" : "Bachelor") + ". Please choose that section to sign in." });
          const canonical = requested === "diploma" ? "Diploma" : "Bachelor";
          if (!saved) sheets.verify.getRange(foundRowIdx, 23).setValue(canonical);
          userRow[22] = canonical;
        }
        return sendJSON(issueSession_(email, foundRowIdx, userRow, method, role, fullName, avatar, ip, location));
      }
    }

    // GOOGLE SIGN-IN (v3.83)
    // The website gets a Google ID token ("credential") from Google Identity
    // Services and sends it here. Google checks the signature and expiry
    // (tokeninfo); we check it was made for OUR client ID, by Google, for a
    // verified email, and only once (jti). Then:
    //  • approved student → signed in (same 30-day session as a code login)
    //  • admin → still needs the second factor (emailed / authenticator code)
    //  • new email → goes straight on to a normal "Request access" (pending,
    //    admin approval; v3.85: no second press, consent = "By continuing you
    //    agree…" on the sign-in card); pending → told to wait for approval.
    if (type === "googleSignIn") {
      const clientId = googleClientId_();
      if (!clientId) return sendJSON({ success: false, message: "Google sign-in is not set up yet — please use your email." });
      const cred = String(e.parameter.credential || "");
      if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cred) || cred.length > 4096) return sendJSON({ success: false, message: "Google sign-in failed — please try again." });
      let claims = null;
      try {
        const res = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(cred), { muteHttpExceptions: true });
        if (res.getResponseCode() === 200) claims = JSON.parse(res.getContentText());
      } catch (err) {
        // v3.85: say why (e.g. the "Connect to an external service" permission is missing → run authorizeGoogleSignIn once)
        const why = String(err && err.message || err).slice(0, 200);
        return sendJSON({ success: false, message: /permission/i.test(why) ? "Google sign-in is waiting for the site owner to allow it (Apps Script → run authorizeGoogleSignIn). Please use your email for now." : "Could not reach Google — please try again.", detail: why });
      }
      const now = Date.now();
      if (!claims || claims.aud !== clientId || !/^(https:\/\/)?accounts\.google\.com$/.test(String(claims.iss || "")) ||
          !(Number(claims.exp) * 1000 > now) || !claims.email || String(claims.email_verified) !== "true") {
        return sendJSON({ success: false, message: "Google sign-in failed — please try again." });
      }
      const cache = CacheService.getScriptCache();
      const jtiKey = "gjti_" + String(claims.jti || claims.sub + "_" + claims.iat).slice(0, 120);
      if (cache.get(jtiKey)) return sendJSON({ success: false, message: "This Google sign-in was already used — please try again." });
      cache.put(jtiKey, "1", 3600);
      const email = em_(claims.email);
      const ip = e.parameter.ip || "", location = "Google sign-in";
      const requestedStudyLevel = String(e.parameter.studyLevel || "").trim().toLowerCase();
      const normalizedRequestedLevel = requestedStudyLevel === "diploma" || requestedStudyLevel === "bachelor" ? requestedStudyLevel : "bachelor";

      const rows = sheets.verify.getDataRange().getValues();
      let rowIdx = -1;
      for (let i = 1; i < rows.length; i++) if (em_(rows[i][0]) === email) { rowIdx = i + 1; break; }

      if (rowIdx === -1) {
        const pend = sheets.pending.getDataRange().getValues();
        for (let i = 1; i < pend.length; i++) {
          if (em_(pend[i][1]) === email && pend[i][4] !== "Approved") return sendJSON({ success: false, pending: true, email: email, message: "Your request for " + email + " is waiting for admin approval. You will get an email when it is approved." });
        }
        const how = e.parameter.acceptTerms === "yes" ? "ticked box" : "continued with Google";
        sheets.pending.appendRow([new Date(), email, safe_(String(ip).slice(0, 60)), "Google sign-in (email verified by Google)", "Pending", safe_(String(e.parameter.referralCode || "").trim().toUpperCase().slice(0, 20)), "Yes · v" + String(e.parameter.termsVersion || "").replace(/[^0-9.]/g, "").slice(0, 10) + " · " + new Date().toISOString() + " · " + how, normalizedRequestedLevel === "diploma" ? "Diploma" : "Bachelor"]);
        return sendJSON({ success: true, requested: true, email: email, message: "Request sent to Admin for " + email + ". You will get an email when it is approved — after that, just press \"Continue with Google\"." });
      }

      const row = rows[rowIdx - 1];
      if (isBlocked_(row[6])) return sendJSON({ success: false, message: "🚫 Account is blocked." });
      let role = isAdminRole_(row[9]) || isSuperAdmin(email) ? "Admin" : "User";
      if (role !== "Admin") {
        const saved = String(row[22] || "").trim().toLowerCase();
        if (saved && saved !== normalizedRequestedLevel) return sendJSON({ success: false, message: "This account is registered for " + (saved === "diploma" ? "Diploma" : "Bachelor") + ". Please choose that section to sign in." });
        const canonical = normalizedRequestedLevel === "diploma" ? "Diploma" : "Bachelor";
        if (!saved) sheets.verify.getRange(rowIdx, 23).setValue(canonical);
        row[22] = canonical;
      }
      const auth = adminAuthInfo_(email, row);
      if (auth.admin) {
        // Google replaces the password step only; the second factor is still required.
        cache.put("pw2fa_" + email, "1", 600);
        if (totpSecretOf_(row)) return sendJSON({ success: false, otpRequired: true, totp: true, email: email, message: "Google account confirmed — enter the 6-digit code from your authenticator app." });
        if (!sendAdminCode_(email, rowIdx, row, "Your Google account was confirmed")) return sendJSON({ success: false, message: "Email failed to send." });
        return sendJSON({ success: false, otpRequired: true, email: email, message: "Google account confirmed — enter the 6-digit code we emailed you." });
      }
      // First Google sign-in fills in a name that is still the email prefix.
      let fullName = String(row[10] || "") || email.split("@")[0];
      const gName = String(claims.name || "").replace(/[<>"]/g, "").trim().slice(0, 60);
      if (gName && fullName === email.split("@")[0]) { fullName = gName; sheets.verify.getRange(rowIdx, 11).setValue(safe_(gName)); }
      return sendJSON(issueSession_(email, rowIdx, row, "google", role, fullName, row[15] || "", ip, location));
    }

    // =========================================
    // 3. QUIZ & USER ENDPOINTS
    // =========================================
    if (type === "getFilters") {
      // v3.33: derive filters through the header-aware parser so owner-formatted
      // sheets (label column A, renamed headers) list their real subjects/colleges.
      const mcqs = mcqBank_().list;
      const subjects = [...new Set(mcqs.map(q => q.subject).filter(Boolean))].sort();
      const colleges = [...new Set(mcqs.map(q => q.college).filter(Boolean))].sort();
      return sendJSON({ success: true, subjects, colleges });
    }

    // ── MCQ sheet parsing (v3.33): HEADER-NAME based, so owner-formatted
    // sheets work as-is — e.g. an "MCQs" banner in column A, headers like
    // Subject / College Name / QNumber / Question / Option A..D / Correct
    // Answer / Feedback A..D / Explanation in any order. The legacy
    // positional schema (Subject..FeedbackD) still parses because its
    // headers match the same aliases. ──
    function mcqCols_(data) {
      const norm = (h) => String(h || "").toLowerCase().replace(/[^a-z]/g, "");
      const ALIAS = {
        subject: "subject", collegename: "college", college: "college",
        programlevel: "programLevel", educationlevel: "programLevel", studylevel: "programLevel",
        qnumber: "qnumber", qno: "qnumber", qnum: "qnumber", no: "qnumber",
        question: "question",
        optiona: "optA", optionb: "optB", optionc: "optC", optiond: "optD",
        answer: "answer", correctanswer: "answer", correct: "answer", key: "answer",
        image: "image", explanation: "explanation", correcttext: "correctText",
        feedbacka: "fbA", feedbackb: "fbB", feedbackc: "fbC", feedbackd: "fbD"
      };
      // Header row = first of the top 5 rows with ≥3 known headers (tolerates
      // banner/title rows above the real header row).
      for (let i = 0; i < Math.min(5, data.length); i++) {
        const c = {}; let hits = 0;
        for (let j = 0; j < data[i].length; j++) {
          const k = ALIAS[norm(data[i][j])];
          if (k && c[k] === undefined) { c[k] = j; hits++; }
        }
        if (hits >= 3) {
          // Owner sheets sometimes leave the Option D header blank — if exactly
          // one unnamed column sits between Option C and the answer column, it
          // is Option D.
          if (c.optA !== undefined && c.optC !== undefined && c.answer !== undefined && c.optD === undefined) {
            for (let j = c.optC + 1; j < c.answer; j++) {
              if (!String(data[i][j] || "").trim()) { c.optD = j; break; }
            }
          }
          return { cols: c, headerIdx: i };
        }
      }
      return null;
    }

    // v3.65: parsed question bank cached for 5 minutes (chunked: CacheService
    // keeps ≤100 KB per value). The key includes a generation counter (bumped
    // by addMCQ/deleteMCQ) and the sheet's row/column counts, so new rows —
    // also ones pasted into the sheet — show at once; in-place edits of
    // existing cells show within 5 minutes. `hash` fingerprints the content
    // so the app can skip re-downloading an unchanged bank.
    function mcqBank_() {
      const c = CacheService.getScriptCache();
      const sig = "mcqb_" + (c.get("mcq_gen") || "0") + "_" + sheets.mcq.getLastRow() + "_" + sheets.mcq.getLastColumn();
      try {
        const head = c.get(sig);
        if (head) {
          const meta = JSON.parse(head), keys = [];
          for (let i = 0; i < meta.n; i++) keys.push(sig + "_" + i);
          const got = c.getAll(keys);
          if (keys.every(k => typeof got[k] === "string")) return { list: JSON.parse(keys.map(k => got[k]).join("")), hash: meta.hash };
        }
      } catch (err) {}
      const list = parseMcqSheet_(sheets.mcq.getDataRange().getValues());
      const txt = JSON.stringify(list), hash = sha256Hex_(txt).slice(0, 20);
      try {
        const CH = 30000, parts = {}; let n = 0; // 30k chars ≤ 90 KB even for 3-byte (Nepali) text
        for (let i = 0; i < txt.length; i += CH) parts[sig + "_" + (n++)] = txt.slice(i, i + CH);
        if (n <= 200) { c.putAll(parts, 300); c.put(sig, JSON.stringify({ n: n, hash: hash }), 300); }
      } catch (err) {}
      return { list: list, hash: hash };
    }
    function mcqBankChanged_() {
      try { const c = CacheService.getScriptCache(); c.put("mcq_gen", String((Number(c.get("mcq_gen")) || 0) + 1), 21600); } catch (err) {}
    }

    function parseMcqSheet_(data) {
      const info = mcqCols_(data);
      if (!info) return [];
      const cols = info.cols;
      const pick = (r, k) => (cols[k] !== undefined ? r[cols[k]] : "");
      const mcqs = [];
      for (let i = info.headerIdx + 1; i < data.length; i++) {
        const r = data[i];
        const q = String(pick(r, "question") || "").trim();
        if (!q) continue;
        // Guardrail: the quiz must never teach a wrong answer. Accept a clean
        // A–D letter or an exact option-text match; anything else → "" so no
        // option is ever marked correct and no score is awarded for it.
        const rawAns = String(pick(r, "answer") || "").trim();
        const opts = ["optA", "optB", "optC", "optD"].map(k => String(pick(r, k) === undefined ? "" : pick(r, k)).trim());
        let ans = rawAns.toUpperCase();
        if (!/^[A-D]$/.test(ans)) {
          // Tolerant letter forms: "Option C", "C)", "(C)", "C.", "c:"
          const lm = rawAns.toUpperCase().match(/^(?:OPTION\s*)?\(?([A-D])[\).:\]]?$/) || rawAns.toUpperCase().match(/^\(?([A-D])[\).:\]]/);
          if (lm) ans = lm[1].toUpperCase();
          else {
            const idx = opts.findIndex(o => o && o === rawAns);
            ans = idx >= 0 ? ["A", "B", "C", "D"][idx] : "";
          }
        }
        mcqs.push({
          id: pick(r, "qnumber") || i, subject: String(pick(r, "subject") || "").trim(),
          college: String(pick(r, "college") || "").trim(), qnumber: pick(r, "qnumber") || i,
          programLevel: String(pick(r, "programLevel") || "").trim(),
          q: q, options: opts, answer: ans,
          image: String(pick(r, "image") || "").trim(),
          explanation: String(pick(r, "explanation") || "").trim(),
          correctText: String(pick(r, "correctText") || "").trim(),
          feedback: { A: String(pick(r, "fbA") || "").trim(), B: String(pick(r, "fbB") || "").trim(), C: String(pick(r, "fbC") || "").trim(), D: String(pick(r, "fbD") || "").trim() }
        });
      }
      return mcqs;
    }

    if (type === "getMCQs") {
      // v3.48 (QA F-06/RBAC): the live question bank is served to signed-in,
      // approved accounts only — never to anonymous callers.
      if (!isValidUser(e.parameter.email, e.parameter.token)) return sendJSON({ success: false, message: "Unauthorized" });
      // v3.51: the bundled study sets live in StudySets.gs (server side) and
      // are no longer shipped inside the public page.
      const studySets = (typeof STUDY_SETS_DATA_ !== "undefined" && Array.isArray(STUDY_SETS_DATA_)) ? STUDY_SETS_DATA_ : [];
      const bank = mcqBank_();
      let allQ = studySets.concat(bank.list);
      const requesterIsAdmin = isAdmin(e.parameter.email, e.parameter.token);
      const requesterRow = getUserRow(e.parameter.email);
      const requesterData = requesterRow > 0 ? sheets.verify.getDataRange().getValues()[requesterRow - 1] : [];
      const studyLevel = String(requesterData[22] || "").trim().toLowerCase();
      // Untagged/Shared questions remain common to both programs; tagged rows
      // appear only for the matching student level. Admins can preview all.
      if (!requesterIsAdmin && (studyLevel === "diploma" || studyLevel === "bachelor")) {
        allQ = allQ.filter(q => {
          const level = String(q.programLevel || "").trim().toLowerCase();
          return !level || level === "shared" || level === studyLevel;
        });
      }
      // v3.65: "ver" fingerprints exactly what this account receives; when the
      // app already holds that version it gets a tiny "same" reply instead.
      const sendBank_ = (mcqs, locked) => {
        const ver = sha256Hex_(APP_VERSION_ + "|" + bank.hash + "|" + sha256Hex_(JSON.stringify(studySets)) + "|" + (requesterIsAdmin ? "admin" : studyLevel) + "|" + JSON.stringify(locked)).slice(0, 20);
        if (String(e.parameter.ver || "") === ver) return sendJSON({ success: true, same: true, ver: ver });
        return sendJSON({ success: true, mcqs: mcqs, locked: locked, ver: ver });
      };
      // v3.59: premium sets are sent only to students with quiz access; others
      // get the set names and question counts so the app can show them locked.
      const qcfg = premiumCfg_();
      if (!Object.keys(qcfg.sets).length || isAdmin(e.parameter.email, e.parameter.token) || accessOf_(e.parameter.email).quiz > Date.now()) {
        return sendBank_(allQ, []);
      }
      const lockedMap = {}, freeQ = [];
      allQ.forEach(q => {
        const k = setKey_(q.subject, q.college);
        if (qcfg.sets[k]) { (lockedMap[k] = lockedMap[k] || { subject: String(q.subject || "").trim(), college: String(q.college || "").trim(), count: 0 }).count++; }
        else freeQ.push(q);
      });
      // v3.60: premium sets that exist only in the page's built-in copy (e.g. the
      // bundled "Pharmacy || NPC" set) are listed too, so the app hides that copy.
      Object.keys(qcfg.sets).forEach(k => {
        if (lockedMap[k]) return;
        const at = k.indexOf(" || ");
        if (at > 0) lockedMap[k] = { subject: k.slice(0, at), college: k.slice(at + 4), count: 0 };
      });
      return sendBank_(freeQ, Object.keys(lockedMap).map(k => lockedMap[k]));
    }

    if (type === "saveScore") {
      const { email, token, subject, college, score, total, percentage } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      // v3.65: numbers are checked here — the page's percentage is no longer trusted
      // (it feeds the leaderboard and the stats dashboard).
      const tot = Math.max(0, Math.min(200, Math.floor(Number(total) || 0)));
      const sc = Math.max(0, Math.min(tot, Math.floor(Number(score) || 0)));
      if (!tot) return sendJSON({ success: false, message: "Nothing to save — no questions." });
      sheets.history.appendRow([new Date(), email, safe_(String(subject || "General").slice(0, 120)), safe_(String(college || "").slice(0, 120)), sc, tot, Math.round(sc * 100 / tot)]);
      try { CacheService.getScriptCache().remove("lb_week"); } catch (err) {}
      return sendJSON({ success: true, message: "Score saved" });
    }

    // GET USER QUIZ HISTORY (token-validated, own history only)
    if (type === "getHistory") {
      const { email, token } = e.parameter;
      const rowIdx = getUserRow(email);
      if (rowIdx === -1) return sendJSON({ success: false, message: "User not found" });
      const rows = sheets.verify.getDataRange().getValues();
      if (rows[rowIdx - 1][4] !== token) return sendJSON({ success: false, message: "Unauthorized" });

      const data = sheets.history.getDataRange().getValues();
      const history = [];
      for (let i = 1; i < data.length; i++) {
        if (em_(data[i][1]) === email) {
          history.push({
            date: data[i][0] ? new Date(data[i][0]).toLocaleString() : "",
            subject: data[i][2] || "",
            college: data[i][3] || "",
            score: data[i][4],
            total: data[i][5],
            percentage: data[i][6]
          });
        }
      }
      history.reverse(); // newest first
      return sendJSON({ success: true, history });
    }

    // =========================================
    // 3B. SELF-SERVICE PRIVACY (v3.49): export, referral removal, deletion
    // =========================================
    // EXPORT MY DATA — everything stored about the caller, minus secrets
    // (password, session token, sign-in code, authenticator secret).
    if (type === "exportMyData") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const vr = sheets.verify.getDataRange().getValues()[getUserRow(email) - 1] || [];
      const iso_ = isoOrText_;
      const out = {
        exportedAt: new Date().toISOString(),
        service: "Aushadhi License Hub — CPREC Nepal",
        account: {
          email: vr[0], status: vr[2], role: vr[9] || "User", fullName: vr[10] || "", phone: vr[16] || "", college: vr[17] || "",
          hasAvatar: !!vr[15], hasPassword: !!vr[14], authenticatorEnabled: !!totpSecretOf_(vr),
          lastVerified: iso_(vr[3]), loginCount: vr[5] || 0, blocked: isBlocked_(vr[6]),
          lastActive: iso_(vr[12]), referralCode: vr[18] || "", peopleYouReferred: Number(vr[19]) || 0
        },
        quizHistory: [], referredBy: "", registration: null, activity: [], notifications: [], notificationReads: []
      };
      sheets.history.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[1]) === email) out.quizHistory.push({ date: iso_(r[0]), subject: r[2], set: r[3], score: r[4], total: r[5], percentage: r[6] }); });
      sheets.referrals.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[2]) === email) out.referredBy = String(r[1] || ""); });
      sheets.pending.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[1]) === email) out.registration = { requested: iso_(r[0]), status: r[4], referralCodeUsed: r[5] || "", termsAccepted: r[6] || "" }; });
      sheets.activity.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[1]) === email) out.activity.push({ date: iso_(r[0]), action: r[2] }); });
      const syncRow = sheets.studySync.getDataRange().getValues().slice(1).find(r => em_(r[0]) === email);
      if (syncRow && Number(syncRow[3])) { try { out.syncedStudyData = JSON.parse(syncRow.slice(4, 4 + Number(syncRow[3])).join("")); } catch (_) { out.syncedStudyDataError = "Saved study data could not be read."; } }
      sheets.messages.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[2]) === email) out.notifications.push({ id: String(r[0]), kind: r[1], title: r[3], body: r[4], createdAt: iso_(r[5]), expiresAt: iso_(r[6]) }); });
      sheets.messageReads.getDataRange().getValues().slice(1).forEach(r => { if (em_(r[1]) === email) out.notificationReads.push({ id: String(r[0]), readAt: iso_(r[2]) }); });
      return sendJSON({ success: true, data: out });
    }

    // REMOVE MY REFERRAL LINK — sever "referred by" and un-credit the referrer
    if (type === "removeMyReferral") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const refs = sheets.referrals.getDataRange().getValues();
      let removed = 0;
      for (let i = refs.length - 1; i >= 1; i--) {
        if (em_(refs[i][2]) !== email) continue;
        const rr = getUserRow(em_(refs[i][1]));
        if (rr > 0) {
          const cur = Number(sheets.verify.getDataRange().getValues()[rr - 1][19]) || 0;
          sheets.verify.getRange(rr, 20).setValue(Math.max(0, cur - 1));
        }
        sheets.referrals.deleteRow(i + 1);
        removed++;
      }
      return sendJSON({ success: true, removed: removed, message: removed ? "Referral link removed." : "Your account isn't linked to a referrer." });
    }

    // DELETE MY ACCOUNT — step 1: email a one-time confirmation code
    if (type === "requestAccountDeletion") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (adminAuthInfo_(email, sheets.verify.getDataRange().getValues()[getUserRow(email) - 1]).admin) return sendJSON({ success: false, message: "Admin accounts can't be self-deleted — ask a super admin." });
      const dc = CacheService.getScriptCache();
      if (dc.get("delts_" + email)) return sendJSON({ success: true, message: "A code was sent less than a minute ago — check your inbox." });
      const code = sixDigit_();
      dc.put("del_" + email, code, 600);
      dc.remove("delf_" + email);
      dc.put("delts_" + email, "1", 60);
      try {
        const inner = `
          <h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">Confirm account deletion</h2>
          <p style="margin:0 0 8px;font-size:14px;color:#4b5563;text-align:center;">You asked to permanently delete the Aushadhi License Hub account<br><b>${email}</b> and its data. Enter this code to confirm:</p>
          ${brandCodeBox_(code, "DELETION CODE")}
          <p style="margin:0 0 20px;font-size:13px;color:#6b7280;text-align:center;">This code expires in 10 minutes. Deletion cannot be undone.</p>
          <p style="margin:0 0 16px;font-size:13px;color:#6b7280;">Didn't ask for this? Ignore this email — nothing will be deleted.</p>
          ${brandSignOff_()}`;
        const plain = `Aushadhi License Hub account deletion code: ${code}\n\nYou asked to permanently delete the account ${email} and its data. Enter this code to confirm. It expires in 10 minutes and deletion cannot be undone.\n\nDidn't ask for this? Ignore this email.${SIG_PLAIN_}`;
        GmailApp.sendEmail(email, code + " is your Aushadhi License Hub account deletion code", plain, brandMailOpts_(inner));
      } catch (err) { return sendJSON({ success: false, message: "Email failed to send." }); }
      return sendJSON({ success: true, message: "Confirmation code sent to " + email });
    }

    // DELETE MY ACCOUNT — step 2: verify code, erase personal data
    if (type === "deleteMyAccount") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (adminAuthInfo_(email, sheets.verify.getDataRange().getValues()[getUserRow(email) - 1]).admin) return sendJSON({ success: false, message: "Admin accounts can't be self-deleted — ask a super admin." });
      const dc = CacheService.getScriptCache();
      const want = dc.get("del_" + email), tries = Number(dc.get("delf_" + email)) || 0;
      if (!want || tries >= 5) return sendJSON({ success: false, message: "Confirmation code missing or expired — request a new one." });
      if (String(e.parameter.code || "").trim() !== String(want)) { dc.put("delf_" + email, String(tries + 1), 600); return sendJSON({ success: false, message: "Wrong confirmation code." }); }
      dc.remove("del_" + email); dc.remove("delf_" + email);
      const counts = {};
      const wipe_ = (name, sh, match) => {
        const d = sh.getDataRange().getValues(); let n = 0;
        for (let i = d.length - 1; i >= 1; i--) if (match(d[i])) { sh.deleteRow(i + 1); n++; }
        counts[name] = n;
      };
      // Referrers' counts drop for links where this user was the referee
      sheets.referrals.getDataRange().getValues().slice(1).forEach(r => {
        if (em_(r[2]) !== email) return;
        const rr = getUserRow(em_(r[1]));
        if (rr > 0) sheets.verify.getRange(rr, 20).setValue(Math.max(0, (Number(sheets.verify.getDataRange().getValues()[rr - 1][19]) || 0) - 1));
      });
      wipe_("referrals", sheets.referrals, r => em_(r[2]) === email);
      // Where this user referred others, keep the other person's row but drop our email
      const refs = sheets.referrals.getDataRange().getValues();
      for (let i = 1; i < refs.length; i++) if (em_(refs[i][1]) === email) sheets.referrals.getRange(i + 1, 2).setValue("(deleted account)");
      wipe_("studySync", sheets.studySync, r => em_(r[0]) === email);
      wipe_("notificationReads", sheets.messageReads, r => em_(r[1]) === email);
      wipe_("privateNotifications", sheets.messages, r => em_(r[2]) === email);
      wipe_("quizHistory", sheets.history, r => em_(r[1]) === email);
      wipe_("registration", sheets.pending, r => em_(r[1]) === email);
      wipe_("activity", sheets.activity, r => em_(r[1]) === email);
      wipe_("codeLog", sheets.backup, r => em_(r[0]) === email);
      wipe_("deniedLog", sheets.deny, r => String(r[3] || "").toLowerCase().indexOf(email) !== -1);
      wipe_("account", sheets.verify, r => em_(r[0]) === email);
      // Audit trail stays intact but is pseudonymised for this person
      const hashed = "sha256:" + sha256Hex_(email);
      const aud = sheets.audit.getDataRange().getValues();
      for (let i = 1; i < aud.length; i++) if (em_(aud[i][3]) === email) sheets.audit.getRange(i + 1, 4).setValue(hashed);
      audit_("(self-service)", "deleteAccount", hashed, JSON.stringify(counts));
      try {
        const inner = `<h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">Your account has been deleted</h2>
          <p style="margin:0 0 16px;font-size:14px;color:#4b5563;text-align:center;">The Aushadhi License Hub account <b>${email}</b> and its quiz history, profile and logs have been erased. You're welcome to register again any time.</p>
          ${brandSignOff_()}`;
        GmailApp.sendEmail(email, "Your Aushadhi License Hub account has been deleted", `The Aushadhi License Hub account ${email} and its quiz history, profile and logs have been erased.${SIG_PLAIN_}`, brandMailOpts_(inner));
      } catch (err) {}
      return sendJSON({ success: true, message: "Your account and data have been deleted.", removed: counts });
    }

    // AUTHENTICATOR APP (TOTP) — admin opt-in. Requires a password on the
    // account (TOTP replaces the emailed code, not the password).
    if (type === "totpSetup") {
      const { email, token } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Admins only." });
      const vr = sheets.verify.getDataRange().getValues()[getUserRow(email) - 1];
      if (!adminAuthInfo_(email, vr).hasPassword) return sendJSON({ success: false, message: "Set a password in Settings first — the authenticator code is used together with it." });
      const secret = newTotpSecret_();
      CacheService.getScriptCache().put("totp_pending_" + email, secret, 600);
      const label = encodeURIComponent("Aushadhi License Hub:" + email);
      return sendJSON({ success: true, secret: secret, uri: "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + encodeURIComponent("Aushadhi License Hub") + "&algorithm=SHA1&digits=6&period=30" });
    }
    if (type === "totpConfirm") {
      const { email, token, code } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Admins only." });
      const tc = CacheService.getScriptCache();
      const pending = tc.get("totp_pending_" + email);
      if (!pending) return sendJSON({ success: false, message: "Setup expired — start again." });
      if (!checkTotp_(email, pending, code)) return sendJSON({ success: false, message: "That code didn't match — check the time on your phone and try the newest code." });
      tc.remove("totp_pending_" + email);
      sheets.verify.getRange(getUserRow(email), 21).setValue(pending);
      audit_(email, "enableTotp", email, "");
      return sendJSON({ success: true, message: "Authenticator app enabled. From now on, admin sign-in asks for its code instead of an email code." });
    }
    if (type === "totpDisable") {
      const { email, token, code } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Admins only." });
      const rIdx = getUserRow(email);
      const cur = totpSecretOf_(sheets.verify.getDataRange().getValues()[rIdx - 1]);
      if (!cur) return sendJSON({ success: false, message: "Authenticator app is not enabled." });
      if (!checkTotp_(email, cur, code)) return sendJSON({ success: false, message: "Wrong authenticator code." });
      sheets.verify.getRange(rIdx, 21).setValue("");
      audit_(email, "disableTotp", email, "");
      return sendJSON({ success: true, message: "Authenticator app removed — admin sign-in uses emailed codes again." });
    }

    // =========================================
    // 4. ADMIN ENDPOINTS
    // =========================================
    if (type === "getUsers") {
      const { email, token } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const rows = sheets.verify.getDataRange().getValues();
      const users = rows.slice(1).map(r => ({
        email: r[0], status: r[2], verifiedOn: r[3] ? new Date(r[3]).toLocaleString() : "",
        isBlocked: isBlocked_(r[6]), loginCount: r[5] || 0, activeStatus: r[7] === "Yes" ? "Online" : "Offline",
        currentActivity: r[8] || "Idle", role: r[9] || "User", fullName: r[10] || "",
        loginTime: r[11] ? new Date(r[11]).toLocaleString() : "", lastActive: r[12] ? new Date(r[12]).toLocaleString() : "", duration: r[13] || "--",
        avatar: r[15] || "", studyLevel: String(r[22] || ""), superAdmin: isSuperAdmin(em_(r[0])) // v3.64: no action buttons on these
      }));
      return sendJSON({ success: true, users });
    }

    if (type === "toggleBlock") {
      const { email, token, targetEmail } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      // v3.63: blocking now ends the session at once, so guard against lock-outs
      if (isSuperAdmin(targetEmail)) return sendJSON({ success: false, message: "Super admin accounts can't be blocked." });
      if (targetEmail === email) return sendJSON({ success: false, message: "You can't block your own account." });
      const rows = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][0]) === targetEmail) {
          const newVal = isBlocked_(rows[i][6]) ? "" : "Blocked";
          sheets.verify.getRange(i + 1, 7).setValue(newVal);
          audit_(email, newVal ? "blockUser" : "unblockUser", targetEmail, "");
          return sendJSON({ success: true, blocked: newVal });
        }
      }
      return sendJSON({ success: false, message: "User not found" });
    }

    if (type === "forceLogout") {
      const { email, token, targetEmail } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (isSuperAdmin(targetEmail)) return sendJSON({ success: false, message: "Super admin accounts can't be signed out by others." }); // v3.64
      const rows = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (em_(rows[i][0]) === targetEmail) {
          sheets.verify.getRange(i + 1, 5).setValue("");
          sheets.verify.getRange(i + 1, 8).setValue("No");
          return sendJSON({ success: true, message: "User logged out" });
        }
      }
      return sendJSON({ success: false, message: "User not found" });
    }

    if (type === "addMCQ") {
      const { email, token, subject, college, qnumber, question, optionA, optionB, optionC, optionD, answer, image, explanation, correctText, fbA, fbB, fbC, fbD } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      // Header-aware append (v3.33): values land under the sheet's OWN
      // headings — legacy (Subject..FeedbackD) or owner-formatted alike.
      let data = sheets.mcq.getDataRange().getValues();
      let info = mcqCols_(data);
      if (!info) return sendJSON({ success: false, message: "MCQ sheet has no recognizable header row" });
      // Add the optional program tag to older sheets without shifting columns.
      if (info.cols.programLevel === undefined) {
        const headerRow = info.headerIdx + 1;
        const newCol = data[info.headerIdx].length + 1;
        sheets.mcq.getRange(headerRow, newCol).setValue("ProgramLevel");
        data = sheets.mcq.getDataRange().getValues();
        info = mcqCols_(data);
      }
      const programLevel = String(e.parameter.programLevel || "shared").trim().toLowerCase();
      if (!["shared", "diploma", "bachelor"].includes(programLevel)) return sendJSON({ success: false, message: "Program level must be Shared, Diploma, or Bachelor." });
      const vals = { subject, college, qnumber, question, optA: optionA, optB: optionB, optC: optionC, optD: optionD, answer, image: image || "", explanation: explanation || "", correctText: correctText || "", fbA: fbA || "", fbB: fbB || "", fbC: fbC || "", fbD: fbD || "", programLevel: programLevel === "shared" ? "" : programLevel === "diploma" ? "Diploma" : "Bachelor" };
      let width = 0;
      for (const k in vals) if (info.cols[k] !== undefined) width = Math.max(width, info.cols[k] + 1);
      const row = new Array(width).fill("");
      for (const k in vals) if (info.cols[k] !== undefined) row[info.cols[k]] = safe_(vals[k]);
      sheets.mcq.appendRow(row);
      mcqBankChanged_();
      audit_(email, "addMCQ", qnumber, JSON.stringify(vals));
      return sendJSON({ success: true, message: "MCQ Added" });
    }

    if (type === "deleteMCQ") {
      const { email, token, qnumber } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      // Header-aware match (v3.33): QNumber is found by its heading, not position.
      const data = sheets.mcq.getDataRange().getValues();
      const info = mcqCols_(data);
      const qCol = info && info.cols.qnumber !== undefined ? info.cols.qnumber : 2;
      for (let i = (info ? info.headerIdx + 1 : 1); i < data.length; i++) {
        if (String(data[i][qCol]) == String(qnumber)) {
          // Snapshot the full row (with its headings) BEFORE deleting it.
          const snap = {};
          (data[info ? info.headerIdx : 0] || []).forEach((h, c) => { snap[String(h || ("Col" + (c + 1)))] = data[i][c]; });
          audit_(email, "deleteMCQ", qnumber, JSON.stringify(snap));
          sheets.mcq.deleteRow(i + 1);
          mcqBankChanged_();
          return sendJSON({ success: true, message: "MCQ Deleted" });
        }
      }
      return sendJSON({ success: false, message: "MCQ not found" });
    }

    // v3.48 (QA F-04 / TC-RBAC-03): Create Admin needs a FRESH one-time
    // code emailed to the super admin — a stolen session token alone cannot
    // grant privileges. Code: 10 min, single use, 5 wrong tries burn it.
    if (type === "sendAdminActionCode") {
      const { email, token } = e.parameter;
      if (!isSuperAdmin(email) || !isAdmin(email, token)) return sendJSON({ success: false, message: "Super Admin only." });
      const ac = CacheService.getScriptCache();
      const meRowA = getUserRow(email);
      if (meRowA > 0 && totpSecretOf_(sheets.verify.getDataRange().getValues()[meRowA - 1])) {
        return sendJSON({ success: true, totp: true, message: "Enter the 6-digit code from your authenticator app." });
      }
      if (ac.get("aotpts_" + email)) return sendJSON({ success: true, message: "A confirmation code was sent less than a minute ago — check your inbox." });
      const code = sixDigit_();
      ac.put("aotp_" + email, code, 600);
      ac.remove("aotpf_" + email);
      ac.put("aotpts_" + email, "1", 60);
      try {
        const inner = `
          <h2 style="margin:0 0 8px;font-size:20px;color:#111827;text-align:center;">Confirm admin action</h2>
          <p style="margin:0 0 8px;font-size:14px;color:#4b5563;text-align:center;">Someone signed in as <b>${email}</b> is creating or changing an account in the Admin panel. Enter this code to confirm:</p>
          ${brandCodeBox_(code, "CONFIRMATION CODE")}
          <p style="margin:0 0 20px;font-size:13px;color:#6b7280;text-align:center;">This code expires in 10 minutes and works once.</p>
          ${brandSecurityNote_("this code")}
          <p style="margin:0 0 16px;font-size:13px;color:#6b7280;">Not you? Do not enter the code, sign out everywhere and change your password.</p>
          ${brandSignOff_()}`;
        const plain = `Aushadhi License Hub admin confirmation code: ${code}\n\nSomeone signed in as ${email} is creating or changing an account. Enter this code to confirm. It expires in 10 minutes.\n\nNot you? Do not enter the code and change your password.${SIG_PLAIN_}`;
        GmailApp.sendEmail(email, code + " is your Aushadhi License Hub admin confirmation code", plain, brandMailOpts_(inner));
      } catch (err) { return sendJSON({ success: false, message: "Email failed to send." }); }
      return sendJSON({ success: true, message: "Confirmation code sent to " + email });
    }

    if (type === "addAdminUser") {
      const { email, token, newEmail, password } = e.parameter;
      // v3.47: the super-admin email alone is NOT proof of identity — the
      // caller must also hold that account's live session token.
      if (!isSuperAdmin(email) || !isAdmin(email, token)) return sendJSON({ success: false, message: "Super Admin only." });
      if (!newEmail || !EMAIL_RE_.test(newEmail)) return sendJSON({ success: false, message: "Enter a valid email address." });
      const role = e.parameter.role === "User" ? "User" : "Admin";
      const fullName = String(e.parameter.fullName || newEmail.split('@')[0]).slice(0, 100);
      if (!password || String(password).length < 8) return sendJSON({ success: false, message: "Password must be at least 8 characters." });
      const ac = CacheService.getScriptCache();
      const meRowB = getUserRow(email);
      const myTotp = meRowB > 0 ? totpSecretOf_(sheets.verify.getDataRange().getValues()[meRowB - 1]) : "";
      if (myTotp) {
        if (!checkTotp_(email, myTotp, e.parameter.otp)) return sendJSON({ success: false, otpRequired: true, totp: true, message: "Wrong authenticator code." });
      } else {
      const wantCode = ac.get("aotp_" + email);
      const codeTries = Number(ac.get("aotpf_" + email)) || 0;
      if (!wantCode || codeTries >= 5) return sendJSON({ success: false, otpRequired: true, message: "Confirmation code missing or expired — request a new one." });
      if (String(e.parameter.otp || "").trim() !== String(wantCode)) {
        ac.put("aotpf_" + email, String(codeTries + 1), 600);
        return sendJSON({ success: false, otpRequired: true, message: "Wrong confirmation code." });
      }
      ac.remove("aotp_" + email);
      ac.remove("aotpf_" + email);
      }
      // Admin sheet: update the existing row or append one
      const adminRows = sheets.admin.getDataRange().getValues();
      let adminRow = -1;
      for (let i = 1; i < adminRows.length; i++) if (em_(adminRows[i][0]) === newEmail) { adminRow = i + 1; break; }
      if (adminRow > 0) {
        sheets.admin.getRange(adminRow, 2, 1, 5).setValues([[safe_(fullName), "Active", role, adminRows[adminRow - 1][4], txt_(pwHash_(password))]]);
      } else {
        sheets.admin.appendRow([newEmail, safe_(fullName), "Active", role, "", txt_(pwHash_(password)), new Date()]);
      }
      // Verify sheet: update role/name/password, or append with the standard
      // 20 columns (5:Count=0, 6:Blocked="").
      const vRow = getUserRow(newEmail);
      if (vRow > 0) {
        sheets.verify.getRange(vRow, 10, 1, 2).setValues([[role, safe_(fullName)]]);
        sheets.verify.getRange(vRow, 15).setValue(txt_(pwHash_(password)));
      } else {
        sheets.verify.appendRow([newEmail, "", "Active", "", "", 0, "", "No", "", role, safe_(fullName), "", "", "", txt_(pwHash_(password)), "", "", "", generateReferralCode(newEmail), 0]);
      }
      audit_(email, adminRow > 0 || vRow > 0 ? "updateAccount" : "createAccount", newEmail, JSON.stringify({ role: role, fullName: fullName }));
      return sendJSON({ success: true, message: (adminRow > 0 || vRow > 0 ? "Account updated: " : "Account created: ") + newEmail + " (" + role + ")" });
    }

    // =========================================
    // 5B. PDF LIBRARY — admin uploads stored IN-SHEET (no Drive)
    // =========================================
    // The client splits a PDF (≤10 MB) into base64 parts of 500,000 chars
    // (~375 KB each). Each part arrives as one uploadPdfChunk request and is
    // stored in a PdfChunks row, split across cells of 45,000 chars (sheet
    // cell limit is 50,000). uploadPdfFinalize verifies all parts arrived and
    // registers the document; readers reassemble parts through getPdfChunk
    // (authenticated) and render via the secure in-app viewer.

    if (type === "uploadPdfChunk") {
      const { email, token, id, part, pdfData } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (!id || part === undefined || part === null || !pdfData) return sendJSON({ success: false, message: "Missing upload parameters" });
      if (pdfData.length > 500000) return sendJSON({ success: false, message: "Chunk too large" });
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(pdfData)) return sendJSON({ success: false, message: "Invalid base64 payload" });
      // Each cell is stored with a leading "#" so Sheets' USER_ENTERED parsing
      // can never mangle it: base64 chunks can START with "+" or "=" and
      // appendRow would otherwise store them as formulas (#NAME? errors), which
      // corrupts the reassembled base64 (atob failure). "#" is not in the
      // base64 alphabet, so the reader can strip it unambiguously.
      const cells = [];
      for (let i = 0; i < pdfData.length; i += 45000) cells.push("#" + pdfData.substr(i, 45000));
      const row = [id, Number(part)];
      for (let c = 0; c < 12; c++) row.push(cells[c] || "");
      sheets.pdfChunks.appendRow(row);
      return sendJSON({ success: true });
    }

    if (type === "uploadPdfFinalize") {
      const { email, token, id, name, category, desc, sizeBytes, parts, partChars, hash } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (!id || !name) return sendJSON({ success: false, message: "Missing parameters" });
      const data = sheets.pdfChunks.getDataRange().getValues();
      const have = {};
      const partsB64 = {};
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(id)) {
          have[data[i][1]] = true;
          let b64 = "";
          for (let c = 2; c < data[i].length; c++) {
            const v = String(data[i][c] || "");
            if (!v) continue;
            b64 += v.charAt(0) === "#" ? v.substring(1) : v;
          }
          partsB64[Number(data[i][1])] = b64;
        }
      }
      const nParts = Number(parts) || 1;
      for (let p = 0; p < nParts; p++) {
        if (!have[p]) return sendJSON({ success: false, message: "Upload incomplete — part " + p + " missing. Please retry the upload." });
      }
      // CONTENT SCAN (v3.51): only real PDF / PPTX files are published, and
      // files carrying active content (PDF JavaScript, launch actions,
      // embedded files; PPTX macros, ActiveX, OLE objects or executables)
      // are refused. Heuristic, not an antivirus — see SOP.
      let fileBytes = null;
      try {
        const all = [];
        for (let p = 0; p < nParts; p++) all.push(partsB64[p] || "");
        fileBytes = Utilities.base64Decode(all.join(""));
      } catch (err) { fileBytes = null; }
      const scan = fileBytes ? scanUpload_(fileBytes) : { ok: false, reason: "The file could not be read." };
      if (!scan.ok) {
        const cd = sheets.pdfChunks.getDataRange().getValues();
        for (let j = cd.length - 1; j >= 1; j--) if (String(cd[j][0]) === String(id)) sheets.pdfChunks.deleteRow(j + 1);
        audit_(email, "rejectUpload", id, String(name || "") + " · " + scan.reason);
        return sendJSON({ success: false, message: "Upload refused: " + scan.reason });
      }
      // INTEGRITY GATE (v3.30): the client sends the SHA-256 of the ORIGINAL
      // file bytes. If the bytes reassembled from the sheet do not hash to
      // the same value, Sheets mangled something (the #NAME? class of bugs) —
      // refuse to publish so students can never receive a corrupted copy.
      const expected = String(hash || "").toLowerCase();
      if (/^[0-9a-f]{64}$/.test(expected)) {
        let match = false;
        try {
          const all = [];
          for (let p = 0; p < nParts; p++) all.push(partsB64[p] || "");
          const bytes = Utilities.base64Decode(all.join(""));
          const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
          let hex = "";
          for (let i = 0; i < digest.length; i++) { const b = digest[i] & 0xff; hex += (b < 16 ? "0" : "") + b.toString(16); }
          match = hex === expected;
        } catch (e) { match = false; }
        if (!match) return sendJSON({ success: false, message: "Stored data does not match the original file — the upload was corrupted. Please retry the upload." });
      }
      sheets.pdfLib.appendRow([safe_(id), safe_(name), safe_(category || "Notes"), safe_(desc || ""), Number(sizeBytes) || 0, nParts, Number(partChars) || 500000, email, new Date(), true, expected]);
      audit_(email, "publishPdf", id, String(name || "") + " · sha256 " + expected);
      return sendJSON({ success: true, message: "PDF published to the Study Materials panel" });
    }

    if (type === "getPdfLibrary") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const data = sheets.pdfLib.getDataRange().getValues();
      const entries = [];
      const lcfg = premiumCfg_();
      const matOk = isAdmin(email, token) || accessOf_(email).materials > Date.now();
      for (let i = 1; i < data.length; i++) {
        // Sheets auto-converts "TRUE"/"FALSE" text to booleans, so compare
        // case-insensitively and exclude only explicit FALSE (empty cell = active).
        if (String(data[i][9]).toUpperCase() === "FALSE") continue;
        entries.push({
          id: String(data[i][0]), name: String(data[i][1]), category: String(data[i][2] || "Notes"),
          desc: String(data[i][3] || ""), sizeKb: Math.round((Number(data[i][4]) || 0) / 1024),
          parts: Number(data[i][5]) || 1, partChars: Number(data[i][6]) || 500000,
          uploadedAt: data[i][8] ? new Date(data[i][8]).toLocaleString() : "", by: String(data[i][7] || ""),
          hash: String(data[i][10] || ""),
          premium: !!lcfg.materials[String(data[i][0])],
          locked: !!lcfg.materials[String(data[i][0])] && !matOk
        });
      }
      return sendJSON({ success: true, entries: entries });
    }

    if (type === "getPdfChunk") {
      const { email, token, id, part } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (premiumCfg_().materials[String(id)] && !isAdmin(email, token) && !(accessOf_(email).materials > Date.now())) {
        return sendJSON({ success: false, locked: true, message: "This is premium study material — redeem an access code to open it." });
      }
      const data = sheets.pdfChunks.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(id) && Number(data[i][1]) === Number(part)) {
          let b64 = "";
          for (let c = 2; c < data[i].length; c++) {
            const v = String(data[i][c] || "");
            if (!v) continue;
            // v2 rows carry a "#" prefix per cell (formula-proof storage);
            // legacy rows (pre-fix) are included raw.
            b64 += v.charAt(0) === "#" ? v.substring(1) : v;
          }
          return sendJSON({ success: true, data: b64 });
        }
      }
      return sendJSON({ success: false, message: "PDF data not found" });
    }

    if (type === "deletePdf") {
      const { email, token, id } = e.parameter;
      if (!isAdmin(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const lib = sheets.pdfLib.getDataRange().getValues();
      for (let i = 1; i < lib.length; i++) {
        if (String(lib[i][0]) === String(id)) {
          sheets.pdfLib.getRange(i + 1, 10).setValue("FALSE"); // Active → FALSE
          audit_(email, "deletePdf", id, String(lib[i][1] || ""));
          const chunks = sheets.pdfChunks.getDataRange().getValues();
          for (let j = chunks.length - 1; j >= 1; j--) {
            if (String(chunks[j][0]) === String(id)) sheets.pdfChunks.deleteRow(j + 1);
          }
          return sendJSON({ success: true, message: "PDF removed from the library" });
        }
      }
      return sendJSON({ success: false, message: "PDF not found" });
    }

    // =========================================
    // 4b. ACCESS CODES (v3.59)
    // =========================================
    // Student: redeem a code.
    if (type === "redeemAccessCode") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      if (!premiumRaw_().enabled) return sendJSON({ success: false, message: "Access codes are switched off right now — all content is free. Keep your code; it will work when codes are switched on again." });
      const rc = CacheService.getScriptCache(), failKey = "redeem_fail_" + email;
      const fails = Number(rc.get(failKey)) || 0;
      if (fails >= 5) return sendJSON({ success: false, message: "Too many wrong codes. Please wait 15 minutes and try again." });
      const fail = (msg) => { rc.put(failKey, String(fails + 1), 900); return sendJSON({ success: false, message: msg }); };
      const norm = codeNorm_(e.parameter.code);
      if (norm.length < 8 || norm.length > 32) return fail("That code is not valid. Check it and try again.");
      const hash = codeHash_(norm);
      const codes = sheets.access.getDataRange().getValues();
      let row = -1;
      for (let i = 1; i < codes.length; i++) if (String(codes[i][0]) === hash) { row = i; break; }
      if (row === -1) return fail("That code is not valid. Check it and try again.");
      const c = codes[row];
      if (String(c[11]) !== "Active") return sendJSON({ success: false, message: "This code has been cancelled. Please contact the seller." });
      if (c[10] && new Date(c[10]).getTime() < Date.now()) return sendJSON({ success: false, message: "This code's redeem-by date has passed." });
      const reds = sheets.redemptions.getDataRange().getValues();
      for (let i = 1; i < reds.length; i++) if (String(reds[i][2]) === hash && em_(reds[i][1]) === email) return sendJSON({ success: false, message: "You have already used this code." });
      const seats = Number(c[3]) || 1, used = Number(c[4]) || 0;
      if (used >= seats) return sendJSON({ success: false, message: "This code has already been used" + (seats > 1 ? " by all " + seats + " students." : ".") });
      const days = Math.max(1, Number(c[5]) || 30), scope = ACCESS_SCOPES_.indexOf(String(c[6])) !== -1 ? String(c[6]) : "all";
      const acc = accessOf_(email), now = Date.now();
      let until = 0;
      (scope === "all" ? ["quiz", "materials", "live"] : [scope]).forEach(sc => {
        const start = Math.max(now, acc[sc] || 0), exp = start + days * 86400000;
        sheets.redemptions.appendRow([new Date(), email, hash, String(c[1]), sc, days, new Date(start), new Date(exp), safe_(String(c[7] || ""))]);
        acc[sc] = exp; until = Math.max(until, exp);
      });
      sheets.access.getRange(row + 1, 5).setValue(used + 1);
      rc.remove(failKey);
      audit_(email, "redeemAccessCode", "…" + String(c[1]), JSON.stringify({ scope, days, seat: (used + 1) + "/" + seats }));
      return sendJSON({ success: true, scope, days, until: new Date(until).toISOString(), access: accessIso_(acc),
        message: SCOPE_LABEL_[scope] + " unlocked until " + Utilities.formatDate(new Date(until), "Asia/Kathmandu", "d MMM yyyy") + "." });
    }

    // Super admin: create codes. The plain codes are returned ONCE and never stored.
    if (type === "generateAccessCodes") {
      const { email, token } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can create access codes." });
      const kind = e.parameter.kind === "batch" ? "batch" : "single";
      const count = Math.floor(Number(e.parameter.count) || 1);
      const seats = kind === "batch" ? Math.floor(Number(e.parameter.seats) || 0) : 1;
      const days = Math.floor(Number(e.parameter.days) || 0);
      const scope = String(e.parameter.scope || "all");
      const label = String(e.parameter.label || "").trim().slice(0, 80);
      if (kind === "single" && (count < 1 || count > 200)) return sendJSON({ success: false, message: "Create between 1 and 200 single codes at a time." });
      if (kind === "batch" && (count < 1 || count > 20)) return sendJSON({ success: false, message: "Create between 1 and 20 batch codes at a time." });
      if (kind === "batch" && (seats < 2 || seats > 2000)) return sendJSON({ success: false, message: "A batch code needs 2–2000 seats." });
      if (days < 1 || days > 1095) return sendJSON({ success: false, message: "Validity must be 1–1095 days." });
      if (ACCESS_SCOPES_.indexOf(scope) === -1) return sendJSON({ success: false, message: "Unknown access type." });
      let redeemBy = "";
      if (e.parameter.redeemBy) {
        const m = String(e.parameter.redeemBy).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return sendJSON({ success: false, message: "Redeem-by date must look like 2027-03-31." });
        redeemBy = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 18, 14, 59)); // 23:59:59 Nepal time
        if (isNaN(redeemBy.getTime()) || redeemBy.getTime() < Date.now()) return sendJSON({ success: false, message: "Redeem-by date must be in the future." });
      }
      const existing = {};
      sheets.access.getDataRange().getValues().forEach(r => { existing[String(r[0])] = true; });
      const plain = [], rows = [], now = new Date();
      while (plain.length < count) {
        const code = newAccessCode_(), h = codeHash_(code);
        if (existing[h]) continue;
        existing[h] = true;
        plain.push(code);
        rows.push([h, code.slice(-4), kind, seats, 0, days, scope, safe_(label), email, now, redeemBy, "Active"]);
      }
      sheets.access.getRange(sheets.access.getLastRow() + 1, 1, rows.length, 12).setValues(rows);
      audit_(email, "generateAccessCodes", label || "(no label)", JSON.stringify({ kind, count, seats, days, scope, redeemBy: redeemBy ? redeemBy.toISOString() : "" }));
      return sendJSON({ success: true, codes: plain, kind, seats, days, scope, label, redeemBy: redeemBy ? redeemBy.toISOString() : "",
        message: count + " code" + (count === 1 ? "" : "s") + " created. Copy or download them now — they cannot be shown again." });
    }

    // Super admin: list codes (hint only) with seat use and who redeemed.
    if (type === "listAccessCodes") {
      const { email, token } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can view access codes." });
      const by = {};
      const reds = sheets.redemptions.getDataRange().getValues();
      for (let i = 1; i < reds.length; i++) {
        const h = String(reds[i][2]), who = em_(reds[i][1]);
        (by[h] = by[h] || []).indexOf(who) === -1 && by[h].push(who);
      }
      const codes = sheets.access.getDataRange().getValues();
      const list = [];
      for (let i = codes.length - 1; i >= 1 && list.length < 500; i--) {
        const c = codes[i], h = String(c[0]);
        if (!h) continue;
        list.push({ id: h.slice(0, 16), hint: String(c[1]), kind: String(c[2]), seats: Number(c[3]) || 1, used: Number(c[4]) || 0,
          days: Number(c[5]) || 0, scope: String(c[6]), label: String(c[7] || ""), createdBy: String(c[8] || ""),
          createdAt: isoOrText_(c[9]), redeemBy: isoOrText_(c[10]),
          status: String(c[11] || ""), redeemedBy: (by[h] || []).slice(0, 200) });
      }
      return sendJSON({ success: true, codes: list });
    }

    // Super admin: cancel a code (no new redemptions; students who already redeemed keep their access).
    if (type === "revokeAccessCode") {
      const { email, token, id } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can cancel access codes." });
      const key = String(id || "");
      if (!/^[0-9a-f]{16}$/.test(key)) return sendJSON({ success: false, message: "Unknown code." });
      const codes = sheets.access.getDataRange().getValues();
      for (let i = 1; i < codes.length; i++) {
        if (String(codes[i][0]).slice(0, 16) === key) {
          sheets.access.getRange(i + 1, 12).setValue("Revoked");
          // v3.60: optionally end the access already given by this code (refund / misuse)
          let ended = 0;
          if (e.parameter.removeAccess === "1") {
            const red = sheets.redemptions.getDataRange().getValues(), now = new Date();
            for (let r = 1; r < red.length; r++) {
              if (String(red[r][2]) === String(codes[i][0]) && red[r][7] && new Date(red[r][7]).getTime() > now.getTime()) {
                sheets.redemptions.getRange(r + 1, 8).setValue(now.toISOString());
                ended++;
              }
            }
          }
          audit_(email, "revokeAccessCode", "…" + String(codes[i][1]), String(codes[i][7] || "") + (e.parameter.removeAccess === "1" ? " · access removed (" + ended + ")" : ""));
          return sendJSON({ success: true, ended: ended, message: "Code …" + String(codes[i][1]) + " cancelled. " + (e.parameter.removeAccess === "1" ? "Access removed from " + ended + " redemption(s)." : "Students who already redeemed it keep their access.") });
        }
      }
      return sendJSON({ success: false, message: "Unknown code." });
    }

    // =========================================
    // v3.65 — leaderboard (students) and usage & sales stats (super admins)
    // =========================================
    // Display name on the leaderboard: first name + last initial, never the email.
    function lbName_(name, email) {
      const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return String(email || "").split("@")[0].slice(0, 2) + "•••";
      return (parts[0].slice(0, 20) + (parts.length > 1 ? " " + parts[parts.length - 1][0].toUpperCase() + "." : ""));
    }
    function lbHidden_(v) { return String(v || "").trim().toLowerCase() === "yes"; }
    // Weekly board: points = correct answers in the last 7 days. Admins, blocked
    // and opted-out accounts are left out. Cached 5 min (cleared by saveScore).
    function leaderboard_() {
      const c = CacheService.getScriptCache();
      try { const hit = c.get("lb_week"); if (hit) return JSON.parse(hit); } catch (err) {}
      const users = {}, vr = sheets.verify.getDataRange().getValues();
      for (let i = 1; i < vr.length; i++) {
        const em = em_(vr[i][0]);
        if (!em || isBlocked_(vr[i][6]) || isAdminRole_(vr[i][9]) || isSuperAdmin(em) || lbHidden_(vr[i][21])) continue;
        users[em] = lbName_(vr[i][10], em);
      }
      const cut = Date.now() - 7 * 86400000, agg = {}, h = sheets.history.getDataRange().getValues();
      for (let i = h.length - 1; i >= 1; i--) {
        const t = h[i][0] ? new Date(h[i][0]).getTime() : NaN;
        if (isNaN(t) || t < cut) continue;
        const em = em_(h[i][1]);
        if (!users[em]) continue;
        const a = agg[em] || (agg[em] = { points: 0, quizzes: 0, total: 0 });
        const tot = Math.min(200, Number(h[i][5]) || 0);
        a.points += Math.min(tot, Number(h[i][4]) || 0); a.quizzes++; a.total += tot;
      }
      const rows = Object.keys(agg).map(em => ({ em: em, name: users[em], points: agg[em].points, quizzes: agg[em].quizzes, avg: agg[em].total ? Math.round(agg[em].points * 100 / agg[em].total) : 0 }))
        .sort((a, b) => b.points - a.points || b.avg - a.avg || a.name.localeCompare(b.name));
      rows.forEach((r, i) => { r.rank = (i && rows[i - 1].points === r.points && rows[i - 1].avg === r.avg) ? rows[i - 1].rank : i + 1; });
      // Only hashed ids are cached/compared; emails never leave the server.
      const out = rows.slice(0, 200).map(r => ({ id: sha256Hex_("lb:" + r.em).slice(0, 12), rank: r.rank, name: r.name, points: r.points, quizzes: r.quizzes, avg: r.avg }));
      try { c.put("lb_week", JSON.stringify(out), 300); } catch (err) {}
      return out;
    }
    if (type === "getLeaderboard") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const all = leaderboard_(), myId = sha256Hex_("lb:" + email).slice(0, 12);
      const me = all.filter(r => r.id === myId)[0] || null;
      const vr = sheets.verify.getDataRange().getValues()[getUserRow(email) - 1];
      return sendJSON({ success: true, top: all.slice(0, 10).map(r => Object.assign({}, r, { me: r.id === myId })), me: me, hidden: lbHidden_(vr[21]), admin: isAdminRole_(vr[9]) || isSuperAdmin(email) });
    }
    // Show / hide me on the leaderboard (column V, "LeaderboardHidden").
    if (type === "setLeaderboardPref") {
      const { email, token } = e.parameter;
      if (!isValidUser(email, token)) return sendJSON({ success: false, message: "Unauthorized" });
      const hide = String(e.parameter.hidden) === "true";
      if (String(sheets.verify.getRange(1, 22).getValue() || "") !== "LeaderboardHidden") sheets.verify.getRange(1, 22).setValue("LeaderboardHidden");
      sheets.verify.getRange(getUserRow(email), 22).setValue(hide ? "Yes" : "");
      try { CacheService.getScriptCache().remove("lb_week"); } catch (err) {}
      return sendJSON({ success: true, hidden: hide, message: hide ? "You are hidden from the leaderboard." : "You are shown on the leaderboard." });
    }

    // Super admin: usage & sales numbers. Cached 5 min; fresh=1 recounts.
    if (type === "getStats") {
      const { email, token } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can see the stats." });
      const c = CacheService.getScriptCache();
      if (String(e.parameter.fresh) !== "1") {
        try { const hit = c.get("stats_v1"); if (hit) return sendJSON(Object.assign(JSON.parse(hit), { cached: true })); } catch (err) {}
      }
      const now = Date.now(), DAY = 86400000;
      let tz = "Asia/Kathmandu";
      try { tz = Session.getScriptTimeZone() || tz; } catch (err) {}
      const dayKey = (t) => Utilities.formatDate(new Date(t), tz, "yyyy-MM-dd");
      const todayKey = dayKey(now);
      const ts_ = (v) => { const t = v ? new Date(v).getTime() : NaN; return isNaN(t) ? 0 : t; };
      const st = { users: {}, quizzes: {}, codes: {}, topSets: [], topStudents: [], daily: [] };
      // Users
      const vr = sheets.verify.getDataRange().getValues(), names = {};
      // "Active" = signed in or finished a quiz (sessions last 30 days, so sign-ins alone undercount).
      let total = 0, blocked = 0, admins = 0;
      const actDay = {}, act7 = {};
      for (let i = 1; i < vr.length; i++) {
        const em = em_(vr[i][0]); if (!em) continue;
        total++; names[em] = String(vr[i][10] || "") || em;
        if (isBlocked_(vr[i][6])) blocked++;
        if (isAdminRole_(vr[i][9]) || isSuperAdmin(em)) admins++;
        const la = Math.max(ts_(vr[i][12]), ts_(vr[i][11]));
        if (la && dayKey(la) === todayKey) actDay[em] = true;
        if (la > now - 7 * DAY) act7[em] = true;
      }
      const pend = sheets.pending.getDataRange().getValues();
      let signups7 = 0, waiting = 0;
      for (let i = 1; i < pend.length; i++) {
        if (ts_(pend[i][0]) > now - 7 * DAY) signups7++;
        if (String(pend[i][4] || "").toLowerCase() === "pending") waiting++;
      }
      st.users = { total: total, blocked: blocked, admins: admins, signups7: signups7, pending: waiting };
      // Quizzes
      const h = sheets.history.getDataRange().getValues(), byDay = {}, sets = {}, studs = {};
      let qToday = 0, q7 = 0, pct7 = 0, q30 = 0;
      for (let i = 1; i < h.length; i++) {
        const t = ts_(h[i][0]); if (!t) continue;
        const k = dayKey(t), pct = Number(h[i][6]) || 0;
        if (k === todayKey) { qToday++; actDay[em_(h[i][1])] = true; }
        if (t > now - 14 * DAY) byDay[k] = (byDay[k] || 0) + 1;
        if (t > now - 7 * DAY) { q7++; pct7 += pct; const em = em_(h[i][1]); studs[em] = (studs[em] || 0) + 1; act7[em] = true; }
        if (t > now - 30 * DAY) {
          q30++;
          const sk = String(h[i][2] || "General") + (h[i][3] && h[i][3] !== "Web" ? " · " + h[i][3] : "");
          const o = sets[sk] || (sets[sk] = { name: sk, quizzes: 0, pct: 0 }); o.quizzes++; o.pct += pct;
        }
      }
      st.users.activeToday = Object.keys(actDay).length; st.users.active7 = Object.keys(act7).length;
      st.quizzes = { total: Math.max(0, h.length - 1), today: qToday, last7: q7, last30: q30, avg7: q7 ? Math.round(pct7 / q7) : 0 };
      for (let d = 13; d >= 0; d--) { const k = dayKey(now - d * DAY); st.daily.push({ day: k, quizzes: byDay[k] || 0 }); }
      st.topSets = Object.keys(sets).map(k => ({ name: sets[k].name, quizzes: sets[k].quizzes, avg: Math.round(sets[k].pct / sets[k].quizzes) }))
        .sort((a, b) => b.quizzes - a.quizzes).slice(0, 8);
      st.topStudents = Object.keys(studs).map(em => ({ email: em, name: names[em] || em, quizzes: studs[em] }))
        .sort((a, b) => b.quizzes - a.quizzes).slice(0, 8);
      // Access codes (sales)
      const ac = sheets.access.getDataRange().getValues();
      let codes = 0, seats = 0, used = 0, cancelled = 0, made30 = 0;
      for (let i = 1; i < ac.length; i++) {
        if (!ac[i][0]) continue;
        codes++; seats += Number(ac[i][3]) || 0; used += Number(ac[i][4]) || 0;
        if (String(ac[i][11] || "").toLowerCase() === "revoked") cancelled++;
        if (ts_(ac[i][9]) > now - 30 * DAY) made30++;
      }
      const rd = sheets.redemptions.getDataRange().getValues(), seen = {}, premium = {};
      let r7 = 0, r30 = 0;
      for (let i = 1; i < rd.length; i++) {
        const t = ts_(rd[i][0]), em = em_(rd[i][1]);
        if (ts_(rd[i][7]) > now) premium[em] = true;
        const key = t + "|" + em + "|" + rd[i][2]; // one redemption of "all" writes one row per scope
        if (seen[key]) continue; seen[key] = true;
        if (t > now - 7 * DAY) r7++;
        if (t > now - 30 * DAY) r30++;
      }
      st.codes = { enabled: premiumRaw_().enabled, codes: codes, seats: seats, redeemed: used, cancelled: cancelled, created30: made30, redeemed7: r7, redeemed30: r30, premiumStudents: Object.keys(premium).length };
      st.generatedAt = new Date().toISOString();
      const out = Object.assign({ success: true }, st);
      try { c.put("stats_v1", JSON.stringify(out), 300); } catch (err) {}
      return sendJSON(out);
    }

    // Super admin: what is premium (sets from the server bank, uploaded materials, Live Quiz).
    if (type === "getPremiumConfig") {
      const { email, token } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can change premium content." });
      const cfg = premiumRaw_(); // v3.64: show the ticks even while codes are switched off
      const studySets = (typeof STUDY_SETS_DATA_ !== "undefined" && Array.isArray(STUDY_SETS_DATA_)) ? STUDY_SETS_DATA_ : [];
      const counts = {};
      studySets.concat(mcqBank_().list).forEach(q => {
        const k = setKey_(q.subject, q.college);
        (counts[k] = counts[k] || { subject: String(q.subject || "").trim(), college: String(q.college || "").trim(), count: 0 }).count++;
      });
      // v3.60: keep ticked sets that are not in the server bank (built into the page)
      Object.keys(cfg.sets).forEach(k => {
        const at = k.indexOf(" || ");
        if (!counts[k] && at > 0) counts[k] = { subject: k.slice(0, at), college: k.slice(at + 4), count: 0 };
      });
      const sets = Object.keys(counts).sort().map(k => ({ key: k, subject: counts[k].subject, college: counts[k].college, count: counts[k].count, premium: !!cfg.sets[k] }));
      const lib = sheets.pdfLib.getDataRange().getValues(), materials = [];
      for (let i = 1; i < lib.length; i++) {
        if (String(lib[i][9]).toUpperCase() === "FALSE") continue;
        materials.push({ id: String(lib[i][0]), name: String(lib[i][1]), category: String(lib[i][2] || "Notes"), premium: !!cfg.materials[String(lib[i][0])] });
      }
      return sendJSON({ success: true, sets, materials, live: cfg.live, enabled: cfg.enabled });
    }

    if (type === "setPremium") {
      const { email, token } = e.parameter;
      if (!superAdminOk_(email, token)) return sendJSON({ success: false, message: "Only super admins can change premium content." });
      const kind = String(e.parameter.kind || ""), on = e.parameter.premium === "1";
      if (["set", "material", "live", "codes"].indexOf(kind) === -1) return sendJSON({ success: false, message: "Unknown item." });
      const key = kind === "live" ? "live" : kind === "codes" ? "enabled" : String(e.parameter.key || "").trim().slice(0, 300);
      if (!key) return sendJSON({ success: false, message: "Unknown item." });
      const rows = sheets.premium.getDataRange().getValues();
      let found = -1;
      for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === kind && String(rows[i][1]) === key) { found = i + 1; break; }
      if (found > 0) sheets.premium.getRange(found, 3, 1, 3).setValues([[on ? "TRUE" : "FALSE", email, new Date()]]);
      else sheets.premium.appendRow([kind, safe_(key), on ? "TRUE" : "FALSE", email, new Date()]);
      audit_(email, "setPremium", kind + ": " + key, kind === "codes" ? (on ? "switched ON" : "switched OFF") : (on ? "premium" : "free"));
      if (kind === "codes") return sendJSON({ success: true, enabled: on, message: on ? "Access codes switched ON — premium items now need a code." : "Access codes switched OFF — everything is free for now." });
      return sendJSON({ success: true, message: (kind === "live" ? "Live Quiz" : key) + (on ? " is now premium." : " is now free.") });
    }

    // =========================================
    // 5. DIAGNOSTICS (safe to open in a browser)
    // =========================================
    // Reports sheet structure only (names, row/col counts, headers) — never
    // user data. Missing sheets/headers are auto-created before this runs,
    // so a success response also proves initialization worked. Use:
    //   …/exec?type=diagnose
    if (type === "diagnose" || type === "setupSheets") {
      // v3.51: anonymous callers only learn that the backend is up and its
      // version; sheet names, headers and row counts need an admin session.
      if (!isAdmin(e.parameter.email, e.parameter.token)) {
        return sendJSON({ success: true, version: APP_VERSION_, googleSignIn: !!googleClientId_(), message: "Backend OK. Sign in as an admin for the full sheet report." });
      }
      const report = {};
      Object.keys(sheets).forEach(name => {
        const sh = sheets[name];
        const lastCol = sh.getLastColumn();
        const headers = sh.getLastRow() > 0
          ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v || ""))
          : [];
        report[name] = { rows: sh.getLastRow(), cols: lastCol, headers };
      });
      return sendJSON({
        success: true,
        spreadsheet: ss.getName(),
        version: APP_VERSION_,
        message: "All sheets verified. Missing sheets/headers were auto-created.",
        sheets: report
      });
    }

    return sendJSON({ success: false, message: "Invalid Request" });

  } catch (err) {
    // sendJSON is declared inside try{} and may not exist yet if the failure
    // happened early (e.g. openById) — build the reply directly.
    return ContentService.createTextOutput(JSON.stringify({ success: false, message: "Server error", error: err.toString() })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (locked) lock.releaseLock();
  }
}

function logActivity(sheet, email, action, token, ip, location) {
  const safe = (v) => { const t = String(v || ""); return /^[=+\-@]/.test(t) ? "'" + t : t; };
  if (sheet) sheet.appendRow([new Date(), email, action, safe(ip), safe(location), token || ""]);
}

/* =========================================
   ONE-TIME CLEANUP HELPER (editor-run only)
   Removes EVERY admin-uploaded PDF: clears all data rows from PdfLibrary
   and PdfChunks (headers are kept). Run it from the Apps Script editor:
   select the function in the toolbar dropdown → Run ▶.
   It is NOT reachable through the web API (doGet/doPost/apiProxy never
   call it), so users can never trigger it. Built for dropping pre-v3.21
   uploads whose base64 cells were mangled by Sheets' formula parsing.
   Returns/removes: { library: <rows>, chunks: <rows> }.
   ========================================= */
function deleteAllUploadedPdfs() {
  const ss = SpreadsheetApp.openById("1o3YSXEoqSSiMdZ2oUsjefezrPU7CStd8DxBBwGtOegA");
  const lib = ss.getSheetByName("PdfLibrary");
  const chunks = ss.getSheetByName("PdfChunks");
  const report = { library: 0, chunks: 0 };
  if (lib && lib.getLastRow() > 1) {
    report.library = lib.getLastRow() - 1;
    lib.deleteRows(2, report.library);
  }
  if (chunks && chunks.getLastRow() > 1) {
    report.chunks = chunks.getLastRow() - 1;
    chunks.deleteRows(2, report.chunks);
  }
  Logger.log("deleteAllUploadedPdfs done — removed " + report.library + " library entries and " + report.chunks + " chunk rows. Headers kept.");
  return report;
}

/* =========================================
   GOOGLE SIGN-IN PERMISSION (v3.85, editor-run only)
   Google sign-in checks each sign-in with Google (UrlFetchApp), which needs
   the "Connect to an external service" permission. Select this function in
   the toolbar dropdown → Run ▶ → Review permissions → Allow. The log then
   says whether Google can be reached. Not reachable through the web API.
   ========================================= */
function authorizeGoogleSignIn() {
  const res = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=test", { muteHttpExceptions: true });
  const ok = res.getResponseCode() === 400; // 400 = Google answered ("invalid token") → connection works
  Logger.log(ok ? "OK — Google can be reached. Client ID: " + (googleClientId_() || "(missing!)") + ". Google sign-in is ready."
                : "Unexpected answer from Google: HTTP " + res.getResponseCode());
  return ok;
}
