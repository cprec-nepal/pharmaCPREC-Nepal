/* Aushadhi License Hub — service worker (v3.49; clean addresses v3.73)
 * Network-first for same-origin GETs: users always get the latest release when
 * online; the last good copy is used only when the network fails, so the app
 * shell (and a quiz in progress) still opens offline.
 * Never touches the API (script.google.com), the Worker, uploads, or any
 * cross-origin request.
 */
const CACHE = 'alh-v3.85-worker-shell';   // v3.76: new name → old shells are dropped
const SHELL = ['./', './index.html', './privacy.html', './terms.html', './manifest.webmanifest', './assets/logo-512.png'];

self.addEventListener('install', (e) => {
   e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
   e.waitUntil(caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// v3.73: app pages with clean addresses (/dashboard, /quiz …) are the app itself —
// serve index.html at once instead of the little redirect page.
const ROUTE = /^\/(login|dashboard|settings|history|study|materials|live|admin(\/(users|questions|library|codes))?|quiz|results)(\.html)?\/?$/;

self.addEventListener('fetch', (e) => {
   const req = e.request;
   if (req.method !== 'GET') return;
   const url = new URL(req.url);
   if (url.origin !== self.location.origin) return;
   const appNav = req.mode === 'navigate' && (ROUTE.test(url.pathname) || (url.pathname === '/' && url.searchParams.has('route')));
   if (appNav) {
      e.respondWith(fetch('./', { credentials: 'same-origin' }).then((res) => {
         if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)).catch(() => {}); }
         return res;
      }).catch(() => caches.match('./').then((hit) => hit || caches.match('./index.html'))));
      return;
   }
   // Behind the Cloudflare Worker, API calls are same-origin "?type=…" GETs —
   // they carry tokens and personal data and must never enter Cache Storage.
   if (url.search || /\/(api|exec|dev)$/.test(url.pathname)) return;
   if (url.pathname.startsWith('/live/ws')) return;     // v3.82: live quiz lists are always fresh
   if (/\.(xlsx|xls|csv|pdf|pptx)$/i.test(url.pathname)) return;
   e.respondWith(
      fetch(req).then((res) => {
         if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
         }
         return res;
      }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
   );
});
