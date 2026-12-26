/* Serenity service worker: atomic versioned offline cache. Generated at build time. */
const VERSION = "78854d458a7c444f";
const CACHE = 'stillness-app-' + VERSION;
const PRECACHE = [
  "./",
  "./index.html",
  "./.nojekyll",
  "./apple-touch-icon.png",
  "./assets/index-CEmIzlGd.js",
  "./assets/index-z0ZDHorM.css",
  "./favicon.svg",
  "./fonts/OFL-Fraunces.txt",
  "./fonts/OFL-NunitoSans.txt",
  "./fonts/fonts.css",
  "./fonts/fraunces-latin.woff2",
  "./fonts/nunito-sans-latin.woff2",
  "./icon-512.png",
  "./manifest.webmanifest",
  "./offline.html"
];

const scopeUrl = (file) => new URL(file, self.registration.scope).href;

function isAppNavigation(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath) && url.pathname + '/' !== scopePath) return false;
  return true;
}

function isVersionManifest(url) {
  return url.pathname.endsWith('/version.json');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async (file) => {
      const request = new Request(scopeUrl(file), { cache: 'reload' });
      const response = await fetch(request);
      if (!response.ok) throw new Error('Precache failed: ' + file + ' (' + response.status + ')');
      await cache.put(scopeUrl(file), response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map((name) => {
      if (name.startsWith('stillness-app-') && name !== CACHE) return caches.delete(name);
      return Promise.resolve();
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function cachedOrNetwork(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  return fetch(request);
}

async function networkOnly(request) {
  return fetch(request, { cache: 'no-store' });
}

async function navigationResponse(request) {
  const cache = await caches.open(CACHE);
  const url = new URL(request.url);
  const offlineUrl = scopeUrl('./offline.html');
  const indexUrl = scopeUrl('./index.html');
  const rootUrl = scopeUrl('./');

  if (url.pathname.endsWith('/offline.html')) {
    const offline = await cache.match(offlineUrl, { ignoreSearch: true });
    if (offline) return offline;
  }

  const direct = await cache.match(request, { ignoreSearch: true });
  if (direct) return direct;

  const isRoot = url.href === rootUrl || url.pathname === new URL(self.registration.scope).pathname
    || url.pathname === new URL(self.registration.scope).pathname.replace(/\/$/, '')
    || url.pathname.endsWith('/index.html');
  if (isRoot) {
    const index = await cache.match(indexUrl, { ignoreSearch: true })
      || await cache.match(rootUrl, { ignoreSearch: true });
    if (index) return index;
  }

  try {
    const networked = await fetch(request);
    if (networked && networked.ok) return networked;
  } catch (err) {}

  const offline = await cache.match(offlineUrl, { ignoreSearch: true });
  if (offline) return offline;
  return new Response('Please connect to the internet', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!isAppNavigation(url)) return;
  if (url.pathname.endsWith('/sw.js')) return;
  if (isVersionManifest(url)) {
    event.respondWith(networkOnly(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }
  event.respondWith(cachedOrNetwork(request).catch(() => fetch(request)));
});
