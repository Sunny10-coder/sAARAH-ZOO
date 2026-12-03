/* Offline-ready PWA: install the complete generated application before activation. */
importScripts('./precache-manifest.js');
const PREFIX = 'saarah-zoo-';
const CACHE = PREFIX + self.__SZ_BUILD;
const ROOT = new URL('./', self.location.href);
const absolute = (path) => new URL(path, ROOT).href;
const SHELL = absolute('index.html');
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'assets/manifest.json', ...self.__SZ_PRECACHE];
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...new Set(CORE.map(absolute))]);
    const res = await cache.match(absolute('assets/manifest.json'));
    const manifest = res ? await res.json() : {};
    // Optional bundled assets are installed too; reject paths outside the assets folder.
    const files = Object.values(manifest).map(e => e.file).filter(file => typeof file === 'string' && /^[a-zA-Z0-9_-]+\.glb$/.test(file));
    await cache.addAll([...new Set(files)].map(file => absolute('assets/' + file)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      try {
        const res = await fetch(req);
        if (res.ok) return res;
        return (await cache.match(SHELL)) ?? res;
      } catch { return (await cache.match(SHELL)) ?? Response.error(); }
    }
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res.ok && url.pathname.startsWith(new URL('assets/', ROOT).pathname)) {
        try { await cache.put(req, res.clone()); } catch { /* quota or storage denied */ }
      }
      return res;
    } catch { return Response.error(); }
  })());
});
