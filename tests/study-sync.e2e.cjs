const fs=require('fs'), {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8'); let cloud=null, revision=0, writes=0;
const dom=new JSDOM(html,{url:'https://aushadhi.cprecnepal.org.np/',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
 w.confirm=()=>true; w.HTMLElement.prototype.scrollIntoView=function(){};
 w.fetch=async(url,init)=>{ const p=Object.fromEntries(new URLSearchParams(init?.body ? String(init.body) : new URL(String(url)).search));
  if(p.type==='getStudySync') return {json:async()=>({success:true,revision,data:cloud})};
  if(p.type==='putStudySync'){if(Number(p.revision)!==revision)return {json:async()=>({success:false,conflict:true,revision})}; cloud=JSON.parse(p.data); revision++; writes++; return {json:async()=>({success:true,revision})};}
  return {json:async()=>({success:false,message:'offline'})};
 };
}});
const w=dom.window,d=w.document; function assert(c,m){if(!c)throw Error(m);console.log('ok',m)}
(async()=>{await new Promise(r=>setTimeout(r,40)); w.eval("state.email='one@example.com'; state.token='t'; state.demo=false");
 await w.eval('syncStudy()'); assert(d.getElementById('study-sync-status').textContent.includes('up to date'),'initial load');
 w.eval("stSet('bm',[{q:'A',options:['a','b'],answer:'A'}])"); await w.eval('syncStudy()');
 assert(cloud.bookmarks[0].q==='A' && revision===1,'bookmark saved online');
 cloud={quiz:null,bookmarks:[{q:'other'}],mistakes:null,seen:null};revision++;
 w.eval("stSet('miss',[{q:'local'}])"); await w.eval('syncStudy()');
 assert(!d.getElementById('study-sync-cloud').classList.contains('hidden') && cloud.bookmarks[0].q==='other','conflict preserves online data');
 await w.eval("syncStudy('cloud')"); assert(w.eval("stGet('bm')[0].q")==='other' && w.eval("stGet('miss').length")===0,'explicit cloud selection restores online copy');
 w.eval("stSet('bm',[{q:'new local'}])"); await w.eval('syncStudy()'); assert(cloud.bookmarks[0].q==='new local','new changes sync against new revision');
 console.log('Study sync UI passed');dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
