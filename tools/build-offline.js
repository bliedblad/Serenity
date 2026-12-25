import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const SKIP = new Set(['sw.js']);

function walk(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (entry.isDirectory()) walk(abs, base, out);
    else if (!SKIP.has(rel) && !rel.endsWith('.map')) out.push(rel);
  }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function swSource(version, files) {
  return `/* Stillness service worker: atomic versioned offline cache. Generated at build time. */
const VERSION = ${JSON.stringify(version)};
const CACHE = 'stillness-app-' + VERSION;
const PRECACHE = ${JSON.stringify(files, null, 2)};

const scopeUrl = (file) => new URL(file, self.registration.scope).href;

function isAppNavigation(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath) && url.pathname + '/' !== scopePath) return false;
  return true;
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

async function cachedOrNetwork(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  return fetch(request);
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
    || url.pathname === new URL(self.registration.scope).pathname.replace(/\\/$/, '')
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

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }
  event.respondWith(cachedOrNetwork(request).catch(() => fetch(request)));
});
`;
}

export function buildOffline(outDir) {
  const files = [];
  walk(outDir, outDir, files);
  files.sort();

  const required = ['index.html', 'offline.html', 'manifest.webmanifest', 'apple-touch-icon.png'];
  for (const name of required) {
    if (!files.includes(name)) throw new Error('Build is missing ' + name);
  }

  const hashed = files.map((rel) => {
    const buf = fs.readFileSync(path.join(outDir, rel));
    return rel + ':' + sha256(buf);
  });
  const version = sha256(hashed.join('\n')).slice(0, 16);

  const precache = ['./', './index.html'];
  for (const rel of files) {
    const entry = './' + rel;
    if (!precache.includes(entry)) precache.push(entry);
  }

  const swPath = path.join(outDir, 'sw.js');
  fs.writeFileSync(swPath, swSource(version, precache));
  return { version, files: precache };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirect) {
  const outDir = path.resolve(process.argv[2] || 'docs');
  const result = buildOffline(outDir);
  console.log('Wrote ' + path.join(outDir, 'sw.js') + ' (' + result.version + ', ' + result.files.length + ' files)');
}
