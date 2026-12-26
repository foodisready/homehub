// The shopping try-out's service worker: everything it needs is kept, so it opens with no signal in a store.
// The page is fetched fresh when it can be (a new version), or the kept one after 3 seconds; build files are
// named by their contents and kept as they are. There's no server: the list lives in the browser.
const CACHE = 'tryout-v1';
/** The receipt reader's files (ocr/<name-and-version>/, about 9 MB): their folder is named by version, so kept for good once fetched. */
const OCR = 'tryout-ocr-v1';
const NAMED = /-[A-Z0-9]{8,}\.(?:js|css)$/;
const MAX = 80;

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add('./')).catch(() => undefined)); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tryout-') && k !== CACHE && k !== OCR).map((k) => caches.delete(k)))));
  self.clients.claim();
});

async function keep(key, res) {
  const c = await caches.open(CACHE);
  await c.put(key, res);
  const keys = await c.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) if (!old.url.endsWith('/')) await c.delete(old);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (req.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (req.mode === 'navigate') {
    // A page of its own beside the app (tags.html, the price tags to practise with) is kept as itself, not as the app.
    const page = /\.html$/.test(url.pathname) && !url.pathname.endsWith('/index.html') ? url.origin + url.pathname : scope.href;
    e.respondWith((async () => {
      const net = fetch(req);
      try {
        const res = await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000))]);
        if (res.ok) e.waitUntil(keep(page, res.clone()));
        return res;
      } catch {
        return (await caches.match(page)) ?? net;
      }
    })());
    return;
  }
  if (url.pathname.startsWith(`${scope.pathname}ocr/`) && url.pathname.slice(scope.pathname.length + 4).includes('/')) {
    e.respondWith((async () => {
      const kept = await caches.match(req, { cacheName: OCR });
      if (kept) return kept;
      const res = await fetch(req);
      if (res.ok) e.waitUntil(caches.open(OCR).then((c) => c.put(req, res.clone())).catch(() => undefined));
      return res;
    })());
    return;
  }
  e.respondWith((async () => {
    if (NAMED.test(url.pathname)) { const kept = await caches.match(req); if (kept) return kept; }
    try {
      const res = await fetch(req);
      if (res.ok) e.waitUntil(keep(req, res.clone()));
      return res;
    } catch {
      return (await caches.match(req)) ?? Response.error();
    }
  })());
});
