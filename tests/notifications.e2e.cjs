const fs = require('fs');
const { JSDOM } = require('jsdom');
const calls = [];
const html = fs.readFileSync('index.html', 'utf8');
const dom = new JSDOM(html, { url:'https://aushadhi.cprecnepal.org.np/', runScripts:'dangerously', pretendToBeVisual:true, beforeParse(w) {
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = async (url, init) => {
    const p = Object.fromEntries(new URLSearchParams(init && init.body ? String(init.body) : new URL(String(url)).search));
    calls.push({p, method:init?.method || 'GET'});
    if (p.type === 'getNotifications') return {json:async()=>({success:true,messages:[{id:'1',kind:'inbox',title:'<img src=x onerror=alert(1)>',body:'<script>alert(1)</script>',createdAt:'2026-01-01T00:00:00Z',read:false}]})};
    return {json:async()=>({success:true})};
  };
}});
(async()=>{
 const w=dom.window, d=w.document;
 await new Promise(r=>setTimeout(r,50));
 w.eval("state.email='admin@example.com'; state.token='token'; state.isAdmin=true; state.demo=false");
 await w.eval('loadNotifications()');
 const box=d.getElementById('notifications-inbox');
 if (box.querySelector('img,script') || !box.textContent.includes('<script>alert(1)</script>') || !d.getElementById('notifications-unread').textContent.includes('1')) throw Error('Inbox is unsafe or unread count missing');
 box.querySelector('button').click(); await new Promise(r=>setTimeout(r,20));
 if (!calls.some(x=>x.p.type==='readNotification' && x.method==='POST')) throw Error('Read receipt not posted');
 d.getElementById('notification-audience').value='individual'; d.getElementById('notification-audience').dispatchEvent(new w.Event('change'));
 if (d.getElementById('notification-recipient-wrap').classList.contains('hidden')) throw Error('Recipient missing');
 d.getElementById('notification-recipient').value='user@example.com'; d.getElementById('notification-title').value='Hello'; d.getElementById('notification-body').value='News';
 d.getElementById('notification-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await new Promise(r=>setTimeout(r,20));
 if (!calls.some(x=>x.p.type==='sendNotification' && x.p.targetEmail==='user@example.com' && x.method==='POST')) throw Error('Message not posted');
 console.log('Notification UI: render, read and send passed'); dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
