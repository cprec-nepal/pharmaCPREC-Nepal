const fs = require('fs');
const { JSDOM } = require('jsdom');
const calls = [];
const html = fs.readFileSync('index.html', 'utf8');
const dom = new JSDOM(html, { url:'https://aushadhi.cprecnepal.org.np/', runScripts:'dangerously', pretendToBeVisual:true, beforeParse(w) {
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.fetch = async (url, init) => {
    const p = Object.fromEntries(new URLSearchParams(init && init.body ? String(init.body) : new URL(String(url)).search));
    calls.push({p, method:init?.method || 'GET'});
    if (p.type === 'getNotifications') return {json:async()=>({success:true,messages:[{id:'1',kind:'inbox',title:'<img src=x onerror=alert(1)>',body:'Visit https://aushadhi.cprecnepal.org.np/class?room=room-one, or www.cprecnepal.org.np. Ignore <script>alert(1)</script> and javascript:alert(1)',createdAt:'2026-01-01T00:00:00Z',read:false}]})};
    return {json:async()=>({success:true})};
  };
}});
(async()=>{
 const w=dom.window, d=w.document;
 await new Promise(r=>setTimeout(r,50));
 w.eval("state.email='admin@example.com'; state.token='token'; state.isAdmin=true; state.demo=false");
 await w.eval('loadNotifications()');
 const box=d.getElementById('notifications-inbox');
 const links = [...box.querySelectorAll('a')];
 if (box.querySelector('img,script') || !box.textContent.includes('<script>alert(1)</script>') || !d.getElementById('notifications-unread').textContent.includes('1')) throw Error('Inbox is unsafe or unread count missing');
 if (links.length !== 2 || links[0].href !== 'https://aushadhi.cprecnepal.org.np/class?room=room-one' || links[0].textContent !== 'https://aushadhi.cprecnepal.org.np/class?room=room-one' || links[1].href !== 'https://www.cprecnepal.org.np/' || links.some(a => a.target !== '_blank' || !a.rel.includes('noopener') || !a.rel.includes('noreferrer')) || box.querySelector('a[href^="javascript:"]')) throw Error('Notification URLs were not safely linked');
 const popup=d.getElementById('message-popup');
 if (popup.classList.contains('hidden') || popup.querySelector('img') || !popup.textContent.includes('<img src=x')) throw Error('New message popup missing or unsafe');
 if (calls.some(x=>x.p.type==='readNotification')) throw Error('Popup must not mark messages as read');
 d.getElementById('message-popup-dismiss').click();
 await w.eval('loadNotifications()');
 if (!popup.classList.contains('hidden')) throw Error('Dismissed popup reappeared');
 w.eval("state.email='other@example.com'"); await w.eval('loadNotifications()');
 if (popup.classList.contains('hidden')) throw Error('Popup history leaked between accounts');
 w.eval("state.email='admin@example.com'"); await w.eval('loadNotifications()');
 if (!popup.classList.contains('hidden')) throw Error('Popup history was not restored per account');
 w.eval("openMessagePopup([{id:'update-2',kind:'update',title:'A new update'}], state.email)");
 if (popup.classList.contains('hidden') || !popup.textContent.includes('A new update')) throw Error('New update did not trigger popup');
 d.getElementById('message-popup-dismiss').click();

 box.querySelector('button').click(); await new Promise(r=>setTimeout(r,20));
 if (!calls.some(x=>x.p.type==='readNotification' && x.method==='POST')) throw Error('Read receipt not posted');
 const chooseAudience = value => { const r=d.querySelector(`input[name="notification-audience"][value="${value}"]`); r.checked=true; r.dispatchEvent(new w.Event('change',{bubbles:true})); };
 const submitNotification = async (title) => {
   d.getElementById('notification-title').value=title; d.getElementById('notification-body').value='News';
   d.getElementById('notification-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await new Promise(r=>setTimeout(r,20));
 };
 chooseAudience('all'); await submitNotification('For everyone');
 if (!calls.some(x=>x.p.type==='sendNotification' && !x.p.targetEmail && !x.p.targetEmails && x.method==='POST')) throw Error('All-users notification not posted');
 chooseAudience('individual');
 if (d.getElementById('notification-recipient-wrap').classList.contains('hidden')) throw Error('Single-recipient field missing');
 d.getElementById('notification-recipient').value='user@example.com'; await submitNotification('For one');
 if (!calls.some(x=>x.p.type==='sendNotification' && x.p.targetEmail==='user@example.com' && x.method==='POST')) throw Error('Single-recipient notification not posted');
 chooseAudience('selected');
 d.getElementById('notification-recipients').value='user@example.com, USER@example.com; second@example.com';
 d.getElementById('notification-recipients').dispatchEvent(new w.Event('input',{bubbles:true}));
 if (d.getElementById('notification-recipient-preview').textContent.indexOf('2 unique recipients') < 0) throw Error('Multiple-recipient preview did not deduplicate');
 await submitNotification('For selected');
 const multi = calls.findLast ? calls.findLast(x=>x.p.type==='sendNotification') : calls.filter(x=>x.p.type==='sendNotification').at(-1);
 if (!multi || JSON.stringify(JSON.parse(multi.p.targetEmails)) !== JSON.stringify(['user@example.com','second@example.com'])) throw Error('Selected-recipient notification not posted once per unique account');
 console.log('Notification UI: safe links, all/single/multiple audience, read and send passed'); dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
