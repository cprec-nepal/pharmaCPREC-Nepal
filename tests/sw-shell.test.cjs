const vm = require('vm'), fs = require('fs'), assert = require('assert');
const events = {}, writes = [], stored = new Map();
const caches = { open:async()=>({put:async(k,v)=>{writes.push(k);stored.set(k,v)}}), match:async k=>stored.get(k), keys:async()=>[], delete:async()=>true };
const ctx = { URL, Response, caches, self:{ location:{origin:'https://example.org'}, addEventListener:(name,fn)=>events[name]=fn, skipWaiting:async()=>{},clients:{claim:async()=>{}} }, fetch:async()=>({ok:true,type:'basic',headers:new Headers(),clone(){return this}}) };
vm.runInNewContext(fs.readFileSync('sw.js','utf8'),ctx);
function req(path,mode='cors'){ let result; events.fetch({request:{url:'https://example.org'+path,method:'GET',mode}, respondWith:p=>{result=p}}); return result; }
(async()=>{
 for(const url of ['/api?type=getProfile','/?type=getProfile','/materials.pdf','/assets/private.pdf','/live/ws/upcoming','/live-quiz.js','/dashboard?token=secret']) assert.strictEqual(req(url,url.startsWith('/dashboard')?'navigate':'cors'),undefined, url+' must bypass cache');
 assert.ok(await req('/dashboard','navigate')); assert.deepStrictEqual(writes,['/']);
 assert.ok(await req('/assets/logo-512.png')); assert.deepStrictEqual(writes,['/','/assets/logo-512.png']);
 ctx.fetch=async()=>({ok:true,type:'basic',headers:new Headers({'cache-control':'no-store'}),clone(){return this}});
 await req('/','navigate'); assert.deepStrictEqual(writes,['/','/assets/logo-512.png']);
 console.log('ok shell-only caching and no-store bypass');
})().catch(e=>{console.error(e);process.exitCode=1});
