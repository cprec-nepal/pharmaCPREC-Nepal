const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync('index.html','utf8');
const dom = new JSDOM(html,{url:'https://aushadhi.cprecnepal.org.np/',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
 Object.defineProperty(w,'innerWidth',{value:390,writable:true});
 w.fetch=async()=>({json:async()=>({success:false})});
 w.HTMLElement.prototype.scrollIntoView=function(){};
}});
const w=dom.window,d=w.document, menu=d.getElementById('dashboard-sidebar'),button=d.getElementById('mobile-menu-toggle');
function check(msg,cond){if(!cond)throw Error(msg); console.log('ok',msg)}
(async()=>{
 await new Promise(r=>setTimeout(r,20));
 d.getElementById('step-dashboard').classList.remove('hidden');
 check('closed by default on mobile', button.getAttribute('aria-expanded')==='false' && menu.hasAttribute('inert') && !menu.classList.contains('drawer-open'));
 button.click(); check('button opens drawer',button.getAttribute('aria-expanded')==='true' && menu.classList.contains('drawer-open') && !menu.hasAttribute('inert') && d.body.classList.contains('drawer-lock'));
 d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true})); check('Escape closes and returns focus',!menu.classList.contains('drawer-open') && d.activeElement===button);
 button.click(); w.history.back(); await new Promise(r=>setTimeout(r,30)); check('phone Back closes the drawer', !menu.classList.contains('drawer-open'));
 button.click(); d.getElementById('menu-backdrop').click(); check('backdrop closes',!menu.classList.contains('drawer-open'));
 button.click(); menu.querySelector("button[onclick*=panel-history]").click(); check('navigation closes drawer and opens panel',!menu.classList.contains('drawer-open') && !d.getElementById('panel-history').classList.contains('hidden'));
 button.click(); d.getElementById('mobile-menu-close').click(); check('close button closes drawer',!menu.classList.contains('drawer-open'));
 button.click(); w.innerWidth=1200; w.dispatchEvent(new w.Event('resize')); check('desktop restores sidebar and scroll',!menu.hasAttribute('inert') && !menu.hasAttribute('aria-hidden') && !d.body.classList.contains('drawer-lock'));
 check('document toolbar exposes all controls and a named close button', d.querySelectorAll('.pdf-controls button').length===5 && d.getElementById('btn-pdf-close').getAttribute('aria-label')==='Close document' && d.getElementById('pdf-modal').getAttribute('role')==='dialog');
 check('mobile quick navigation has four sections', d.querySelectorAll('.mobile-bottom-nav button').length===4);
 w.innerWidth=390; w.dispatchEvent(new w.Event('resize')); check('return to mobile starts closed',menu.hasAttribute('inert') && button.getAttribute('aria-expanded')==='false');
 dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
