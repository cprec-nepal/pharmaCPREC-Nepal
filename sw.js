/* Offline cache: public app shell only. API, personal responses, uploads and
 * premium material always use the network. No arbitrary runtime caching. */
const CACHE = 'alh-shell-only-v2';
const SHELL = ['/', '/manifest.webmanifest', '/assets/logo-512.png'];
self.addEventListener('install', e => {
   e.waitUntil(caches.open(CACHE).then(async c => {
      for (const path of SHELL) {
         try { const res = await fetch(path); if (res.ok && res.type === 'basic' && !/no-store/i.test(res.headers.get('cache-control') || '')) await c.put(path, res); } catch (_) {}
      }
   }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
   e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('alh-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Shell navigation only; no query strings, except the legacy route parameter.
const ROUTE = /^\/(login|dashboard|settings|history|study|materials|live|admin(\/(users|questions|library|codes|flyer))?|quiz|results)(\.html)?\/?$/;
self.addEventListener('fetch', e => {
   const req = e.request, url = new URL(req.url);
   if (req.method !== 'GET' || url.origin !== self.location.origin) return;
   if (url.pathname.startsWith('/live/ws')) return; // live data is never cached
   const routeQuery = url.pathname === '/' && [...url.searchParams.keys()].length === 1 && url.searchParams.has('route');
   const appNav = req.mode === 'navigate' && (!url.search || routeQuery) && (url.pathname === '/' || url.pathname === '/index.html' || ROUTE.test(url.pathname));
   const shellAsset = !url.search && SHELL.includes(url.pathname);
   if (!appNav && !shellAsset) return;
   const key = appNav ? '/' : url.pathname;
   e.respondWith(fetch(appNav ? '/' : req).then(async res => {
      if (res.ok && res.type === 'basic' && !/no-store/i.test(res.headers.get('cache-control') || '')) {
         const c = await caches.open(CACHE); await c.put(key, res.clone());
      }
      return res;
   }).catch(async () => (await caches.match(key)) || Response.error()));
});
