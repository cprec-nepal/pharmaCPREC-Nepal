const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../Code.gs', 'utf8');
// ---- mocks (Sheets semantics: "'" prefix → stored as text; leading = + - @ → formula) ----
class Sheet {
  constructor(name){ this.name=name; this.rows=[]; }
  getLastRow(){ return this.rows.length; }
  getLastColumn(){ return Math.max(0,...this.rows.map(r=>r.length)); }
  store(v){ return (typeof v==='string' && v.startsWith("'")) ? v.slice(1) : (typeof v==='string' && /^[=+\-@]/.test(v) ? '#FORMULA:'+v : v); }
  appendRow(r){ this.rows.push(r.map(v=>this.store(v))); }
  getDataRange(){ const self=this; const w=this.getLastColumn(); return { getValues:()=> self.rows.map(r=>{const c=r.slice(); while(c.length<w)c.push(''); return c;}) }; }
  getRange(r,c,nr=1,nc=1){ const self=this; return {
    getValue:()=> (self.rows[r-1]||[])[c-1] ?? '',
    setValue:(v)=>{ while(self.rows.length<r) self.rows.push([]); const row=self.rows[r-1]; while(row.length<c-1) row.push(''); row[c-1]=self.store(v); },
    setValues:(vals)=>{ vals.forEach((vr,i)=>vr.forEach((v,j)=>{ while(self.rows.length<r+i) self.rows.push([]); const row=self.rows[r-1+i]; while(row.length<c-1+j) row.push(''); row[c-1+j]=self.store(v); })); },
    getValues:()=> [ (self.rows[r-1]||[]).slice(c-1,c-1+nc) ] }; }
  deleteRow(i){ this.rows.splice(i-1,1); }
  deleteRows(i,n){ this.rows.splice(i-1,n); }
}
const book = {};
const ss = { getSheetByName:n=>book[n]||null, insertSheet:n=>(book[n]=new Sheet(n)), getName:()=>'Mock' };
const sent = [];
const cacheStore = {};
global.SpreadsheetApp = { openById:()=>ss };
global.LockService = { getScriptLock:()=>({ tryLock(){global.__lockCalls=(global.__lockCalls||0)+1; return global.__lockFree !== false}, releaseLock(){} }) };
global.ContentService = { MimeType:{JSON:'json'}, createTextOutput:(t)=>({ setMimeType(){return this}, getContent:()=>t }) };
global.GmailApp = { getAliases:()=>['support@aushadhi.cprecnepal.org.np'], sendEmail:(to,sub,plain,o)=>sent.push({to,sub,plain,o}) };
const nodeCrypto = require('crypto');
const toBuf = (v) => Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : Buffer.from(String(v), 'utf8');
const toSigned = (buf) => Array.from(buf).map(b => b > 127 ? b - 256 : b);
global.Utilities = { sleep:()=>{}, formatDate:(d)=> new Date(d).toISOString().slice(0,10), getUuid:()=>'tok-'+Math.random().toString(36).slice(2), base64Decode:(b)=> toSigned(Buffer.from(String(b), 'base64')),
  computeDigest:(alg, v)=> toSigned(nodeCrypto.createHash('sha256').update(toBuf(v)).digest()), DigestAlgorithm:{SHA_256:1},
  computeHmacSignature:(alg, v, k)=> toSigned(nodeCrypto.createHmac(alg === 2 ? 'sha256' : 'sha1', toBuf(k)).update(toBuf(v)).digest()), MacAlgorithm:{HMAC_SHA_1:1, HMAC_SHA_256:2} };
global.CacheService = { getScriptCache:()=>({ get:k=>cacheStore[k]??null, put:(k,v)=>{cacheStore[k]=v}, remove:k=>{delete cacheStore[k]}, getAll:ks=>{const o={}; ks.forEach(k=>{ if (k in cacheStore) o[k]=cacheStore[k]; }); return o;}, putAll:(o)=>{Object.assign(cacheStore,o)} }) };
global.HtmlService = {}; global.Logger = { log(){} };
eval(src + '\nglobal.handleRequest = handleRequest; global.apiProxy = apiProxy; global.doGet = doGet; global.doPost = doPost;');
const call = (p) => JSON.parse(apiProxy(p));
let failed = 0, passed = 0;
const ok = (n,c,extra) => { if(!c){ failed++; console.error('FAIL:',n, extra!==undefined?JSON.stringify(extra).slice(0,300):''); } else { passed++; console.log('ok', n); } };
const done = () => { console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); };
module.exports = { call, ok, book, sent, cacheStore, done, nodeCrypto };
