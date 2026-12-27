import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function walk(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (entry.isDirectory()) walk(abs, base, out);
    else out.push(rel);
  }
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith('/Serenity')) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    let rel = decodeURIComponent(url.pathname.slice('/Serenity'.length));
    if (!rel || rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(DOCS, rel));
    if (!file.startsWith(DOCS) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, origin: 'http://127.0.0.1:' + port });
    });
  });
}

function inspectBuild() {
  const sw = fs.readFileSync(path.join(DOCS, 'sw.js'), 'utf8');
  const index = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'manifest.webmanifest'), 'utf8'));
  const offline = fs.readFileSync(path.join(DOCS, 'offline.html'), 'utf8');
  const files = [];
  walk(DOCS, DOCS, files);

  assert(index.includes('id="stillness_loading"'), 'built index missing launch overlay');
  assert(index.includes('./manifest.webmanifest'), 'built index missing manifest link');
  assert(index.includes('./fonts/fonts.css'), 'built index missing local fonts');
  assert(index.includes('apple-mobile-web-app-capable'), 'built index missing apple-mobile-web-app-capable');
  assert(index.includes('apple-mobile-web-app-status-bar-style'), 'built index missing apple status bar style');
  assert(index.includes('./apple-touch-icon.png'), 'built index missing apple-touch-icon');
  assert(!index.includes('fonts.googleapis.com'), 'built index still loads Google Fonts');
  assert(manifest.name === 'Serenity' && manifest.short_name === 'Serenity', 'manifest name');
  assert(manifest.display === 'standalone', 'manifest display');
  assert(manifest.id === '/Serenity/' && manifest.start_url === '/Serenity/' && manifest.scope === '/Serenity/', 'manifest id/start_url/scope');
  assert(manifest.background_color === '#efe8dc' && manifest.theme_color === '#efe8dc', 'manifest colors');
  assert(offline.includes('Please connect to the internet'), 'offline page missing message');
  assert(offline.includes('Try Again'), 'offline page missing Try Again');
  assert(sw.includes('stillness-app-'), 'sw.js missing versioned cache name');
  assert(sw.includes('skipWaiting'), 'sw.js missing skipWaiting');
  assert(sw.includes('clients.claim'), 'sw.js missing clients.claim');
  assert(sw.includes('SKIP_WAITING'), 'sw.js missing SKIP_WAITING message handler');
  assert(sw.includes('version.json'), 'sw.js missing version.json network-only handling');
  const versionManifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'version.json'), 'utf8'));
  assert(versionManifest.version && versionManifest.builtAt, 'version.json missing version or builtAt');
  assert(versionManifest.appVersion, 'version.json missing appVersion');
  assert(sw.includes('const VERSION = "' + versionManifest.version + '"'), 'sw.js version does not match version.json');
  assert(!sw.includes('./version.json'), 'sw.js should not precache version.json');

  const assets = files.filter((f) => f.startsWith('assets/'));
  assert(assets.length >= 2, 'expected hashed assets');
  for (const asset of assets) {
    assert(sw.includes('./' + asset), 'sw.js missing hashed asset ' + asset);
  }
  for (const needed of ['./', './index.html', './offline.html', './manifest.webmanifest', './apple-touch-icon.png', './fonts/nunito-sans-latin.woff2', './fonts/fraunces-latin.woff2']) {
    assert(sw.includes(needed), 'sw.js missing ' + needed);
  }
  console.log('build inspect ok:', assets.join(', '));
}

async function waitForApp(page) {
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await page.waitForSelector('#canvas', { timeout: 10000 });
  await page.waitForFunction(() => {
    const canvas = document.getElementById('canvas');
    if (!canvas) return false;
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < img.length; i += 16) {
      if (img[i + 3] > 8 && !(img[i] > 230 && img[i + 1] > 220 && img[i + 2] > 205)) return true;
    }
    return false;
  }, { timeout: 10000 });
}

async function canvasHasInk(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    for (let i = 0; i < img.length; i += 16) {
      if (img[i + 3] > 8 && !(img[i] > 230 && img[i + 1] > 220 && img[i + 2] > 205)) ink++;
    }
    return ink;
  });
}

async function clickCanvasCenter(page) {
  const box = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
}

async function exerciseApp(page) {
  const before = await canvasHasInk(page);
  await clickCanvasCenter(page);
  await new Promise((r) => setTimeout(r, 250));
  const afterFill = await canvasHasInk(page);
  assert(afterFill !== before, 'fill did not change the canvas');

  await page.$eval('#tool-btn', (el) => el.click());
  await page.waitForSelector('#tool-flyout:not([hidden])');
  await page.$eval('[data-tool="pen"]', (el) => el.click());
  await page.$eval('[data-tool="fill"]', (el) => el.click());

  await page.$eval('#patterns-btn', (el) => el.click());
  await page.waitForSelector('#patterns-pop:not([hidden])');
  const patternCount = await page.$$eval('#pat-grid .pbtn', (els) => els.length);
  assert(patternCount >= 10, 'patterns missing offline');
  await page.$eval('#patterns-btn', (el) => el.click());

  await page.$eval('#zoom-btn', (el) => el.click());
  await page.waitForSelector('#zoom-control:not([hidden])');
  const zoomBefore = await page.$eval('#zoom-pct', (el) => el.textContent);
  await page.$eval('#zoom-in', (el) => el.click());
  const zoomAfter = await page.$eval('#zoom-pct', (el) => el.textContent);
  assert(zoomAfter !== zoomBefore, 'zoom did not change');
  await page.$eval('#zoom-fit', (el) => el.click());
  return { before, afterFill, patternCount, zoomBefore, zoomAfter };
}

async function main() {
  inspectBuild();
  const { server, origin } = await startServer();
  const appUrl = origin + '/Serenity/';
  const errors = [];
  const fontRequests = [];
  const failed = [];

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,800'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push('console: ' + msg.text());
    });
    page.on('request', (req) => {
      const url = req.url();
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(url)) fontRequests.push(url);
    });
    page.on('requestfailed', (req) => {
      failed.push(req.url() + ' ' + (req.failure() && req.failure().errorText));
    });

    const client = await page.createCDPSession();
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 250,
      downloadThroughput: 80 * 1024,
      uploadThroughput: 80 * 1024,
    });

    const firstNav = page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#stillness_loading', { timeout: 10000 });
    await page.waitForFunction(() => {
      const img = document.querySelector('#stillness_loading img');
      return img && img.complete && img.naturalWidth > 0;
    }, { timeout: 10000 });
    const loadingVisible = await page.$eval('#stillness_loading', (el) => {
      const style = getComputedStyle(el);
      return {
        display: style.display,
        title: el.querySelector('h1') && el.querySelector('h1').textContent,
        status: document.getElementById('stillness_progress_text').textContent,
        barHeight: getComputedStyle(document.getElementById('stillness_progress')).height,
      };
    });
    assert(loadingVisible.title === 'Serenity', 'loading title missing');
    assert(loadingVisible.barHeight === '6px', 'progress bar is not 6px');
    await page.screenshot({ path: path.join(ART, 'stillness-launch-loading.png') });
    await firstNav;
    await waitForApp(page);

    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    const manifestResp = await page.evaluate(async () => {
      const res = await fetch('./manifest.webmanifest');
      return { ok: res.ok, json: await res.json() };
    });
    assert(manifestResp.ok && manifestResp.json.name === 'Serenity', 'manifest did not load');

    const swState = await page.evaluate(async () => {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('service worker ready timeout')), 15000)),
      ]);
      return {
        scope: reg.scope,
        active: !!(reg.active && reg.active.state === 'activated'),
        script: reg.active && reg.active.scriptURL,
      };
    });
    assert(swState.active, 'service worker did not activate');
    assert(swState.scope.endsWith('/Serenity/'), 'service worker scope is ' + swState.scope);
    assert(swState.script.endsWith('/Serenity/sw.js'), 'service worker script is ' + swState.script);

    await page.reload({ waitUntil: 'networkidle0', timeout: 30000 });
    await waitForApp(page);

    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const name = names.find((n) => n.startsWith('stillness-app-'));
      const cache = name ? await caches.open(name) : null;
      const keys = cache ? (await cache.keys()).map((r) => r.url) : [];
      return { names, keys };
    });
    assert(cached.names.some((n) => n.startsWith('stillness-app-')), 'versioned cache missing');
    const assetFiles = fs.readdirSync(path.join(DOCS, 'assets'));
    for (const asset of assetFiles) {
      assert(cached.keys.some((url) => url.endsWith('/Serenity/assets/' + asset)), 'cache missing asset ' + asset);
    }

    assert(fontRequests.length === 0, 'external font requests: ' + fontRequests.join(', '));
    assert(errors.length === 0, 'online console errors: ' + errors.join(' | '));

    await page.setOfflineMode(true);
    errors.length = 0;
    failed.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#stillness_loading', { timeout: 10000 });
    await waitForApp(page);
    const offlineUi = await exerciseApp(page);
    assert(offlineUi.patternCount >= 10, 'offline patterns failed');
    assert(errors.length === 0, 'offline console errors: ' + errors.join(' | '));
    const offlineFails = failed.filter((u) => !u.includes('favicon'));
    assert(offlineFails.length === 0, 'offline failed requests: ' + offlineFails.join(' | '));

    await page.goto(origin + '/Serenity/offline.html', { waitUntil: 'domcontentloaded', timeout: 15000 });
    const offlineText = await page.$eval('body', (el) => el.innerText);
    assert(offlineText.includes('Please connect to the internet'), 'offline.html missing message');
    await page.screenshot({ path: path.join(ART, 'stillness-offline-fallback.png') });

    await page.goto(origin + '/Serenity/this-page-is-not-cached', { waitUntil: 'domcontentloaded', timeout: 15000 });
    const fallbackText = await page.$eval('body', (el) => el.innerText);
    assert(fallbackText.includes('Please connect to the internet'), 'uncached offline navigation did not show fallback');

    console.log(JSON.stringify({
      ok: true,
      swState,
      cacheEntries: cached.keys.length,
      offlineUi,
    }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
