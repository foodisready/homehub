// HomeHub service worker: opens with no signal (Shop mode in a store), and push notifications.
//
// The app's page is kept as one shell ('/'), fetched fresh each time but given up on after a few seconds, so a
// weak signal in a store opens the last one kept instead of a blank screen. Files named by their contents
// (main-ABC123.js) never change, so a kept one is used straight away. Other files are fetched fresh, with the
// kept one when that fails. HomeHub's API and live updates are never kept here: the Shopping page keeps its own.
const SHELL = 'homehub-shell-v1';
const FILES = 'homehub-files-v1';
/** The receipt reader's files (ocr/<name-and-version>/, about 9 MB): their folder is named by version, so kept for good once fetched. */
const OCR = 'homehub-ocr-v1';
/** Kept app files: each release adds its own, so the oldest are dropped past this. */
const MAX_FILES = 250;
/** How long a page load waits for HomeHub before opening the kept one. */
const WAIT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add('/')).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL && k !== FILES && k !== OCR).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { title, body, data } = event.data.json();
  // A call for help or a missed check-in stays on screen until it's dealt with, and buzzes longer.
  const urgent = !!(data && data.urgent);
  const tag = data && typeof data.tag === 'string' ? data.tag : 'homehub-sos';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon:  '/icons/icon.svg',
      badge: '/icons/icon.svg',
      data,
      vibrate: urgent ? [500, 200, 500, 200, 500] : [200, 100, 200],
      requireInteraction: urgent,
      ...(urgent ? { tag, renotify: true } : {}),
    })
  );
});

// Opens the page the notification is about (a check-in opens Family), in a HomeHub window
// that's already open if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const wanted = event.notification.data && typeof event.notification.data.url === 'string' && event.notification.data.url.startsWith('/')
    ? event.notification.data.url : '/dashboard';
  event.waitUntil((async () => {
    const open = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const here = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (here) {
      await here.focus();
      return here.navigate(wanted).catch(() => clients.openWindow(wanted));
    }
    return clients.openWindow(wanted);
  })());
});

/** Contents-named build files: main-ABC123.js, chunk-ABC123.js, styles-ABC123.css. */
const NAMED = /-[A-Z0-9]{8,}\.(?:js|css)$/;
const STATIC = /\.(?:js|css|svg|png|jpe?g|webp|ico|woff2?|ttf|webmanifest|glb|gz)$/;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function keep(cacheName, key, response) {
  const cache = await caches.open(cacheName);
  await cache.put(key, response);
  if (cacheName !== FILES) return;
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_FILES))) await cache.delete(old);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/') ||
      url.pathname.startsWith('/relay/') ||   // relay firmware: fetched once to install, not worth keeping
      url.pathname === '/sw.js') {
    return;
  }

  // A page of the app (/shopping, /dashboard): fresh, or the kept shell after a few seconds without HomeHub.
  if (req.mode === 'navigate' && !STATIC.test(url.pathname)) {
    event.respondWith((async () => {
      const net = fetch(req);
      try {
        const res = await withTimeout(net, WAIT_MS);
        if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) event.waitUntil(keep(SHELL, '/', res.clone()));
        return res;
      } catch {
        const shell = await caches.match('/', { cacheName: SHELL });
        if (shell) return shell;
        return net;   // nothing kept yet: wait for HomeHub after all
      }
    })());
    return;
  }

  // The readers' models and runtime: the kept ones at once, so they work with no signal.
  if (/^\/ocr\/[^/]+\//.test(url.pathname)) {
    event.respondWith((async () => {
      const kept = await caches.match(req, { cacheName: OCR });
      if (kept) return kept;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(caches.open(OCR).then((c) => c.put(req, res.clone())).catch(() => undefined));
      return res;
    })());
    return;
  }

  if (!STATIC.test(url.pathname)) return;

  // Never changes: the kept one at once.
  if (NAMED.test(url.pathname)) {
    event.respondWith((async () => {
      const kept = await caches.match(req, { cacheName: FILES });
      if (kept) return kept;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(keep(FILES, req, res.clone()));
      return res;
    })());
    return;
  }

  // Icons, the manifest, the 3D figure: fresh, or the kept one with no signal.
  event.respondWith((async () => {
    try {
      const res = await withTimeout(fetch(req), WAIT_MS);
      if (res.ok) event.waitUntil(keep(FILES, req, res.clone()));
      return res;
    } catch {
      const kept = await caches.match(req, { cacheName: FILES });
      if (kept) return kept;
      return fetch(req);
    }
  })());
});
