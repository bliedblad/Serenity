import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function measure(page) {
  return page.evaluate(() => {
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const canvas = document.getElementById('canvas');
    const box = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const dprX = canvas.width / box.width;
    const dprY = canvas.height / box.height;
    let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2], a = img[i + 3];
        if (a < 8) continue;
        if (r > 230 && g > 220 && b > 205 && Math.abs(r - g) < 18) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const pattern = maxX >= 0 ? {
      top: box.top + minY / dprY,
      bottom: box.top + (maxY + 1) / dprY,
      left: box.left + minX / dprX,
      right: box.left + (maxX + 1) / dprX
    } : null;
    const pct = document.getElementById('zoom-pct').textContent.trim();
    const vis = {
      top: header.bottom,
      bottom: footer.top,
      left: 0,
      right: window.innerWidth
    };
    const gaps = pattern && {
      top: pattern.top - vis.top,
      bottom: vis.bottom - pattern.bottom,
      left: pattern.left - vis.left,
      right: vis.right - pattern.right
    };
    const center = pattern && {
      x: (pattern.left + pattern.right) / 2,
      y: (pattern.top + pattern.bottom) / 2
    };
    const visCenter = {
      x: (vis.left + vis.right) / 2,
      y: (vis.top + vis.bottom) / 2
    };
    return {
      pct,
      zoom: (parseFloat(pct) || 0) / 100,
      pattern,
      vis,
      gaps,
      clipped: !!(pattern && (
        pattern.top < vis.top - 0.5 ||
        pattern.bottom > vis.bottom + 0.5 ||
        pattern.left < vis.left - 0.5 ||
        pattern.right > vis.right + 0.5
      )),
      centerDelta: center && {
        x: center.x - visCenter.x,
        y: center.y - visCenter.y
      },
      flyHidden: document.getElementById('zoom-control').hidden
    };
  });
}

function checkFit(name, step, m) {
  assert(m.pattern, name + ' ' + step + ' missing pattern pixels');
  assert(!m.clipped, name + ' ' + step + ' Mandala clipped: ' + JSON.stringify(m.gaps));
  assert(m.gaps.top >= 10, name + ' ' + step + ' top breathing room too small: ' + m.gaps.top);
  assert(m.gaps.bottom >= 10, name + ' ' + step + ' bottom breathing room too small: ' + m.gaps.bottom);
  assert(m.gaps.left >= 10, name + ' ' + step + ' left breathing room too small: ' + m.gaps.left);
  assert(m.gaps.right >= 10, name + ' ' + step + ' right breathing room too small: ' + m.gaps.right);
  assert(Math.abs(m.centerDelta.x) < 8, name + ' ' + step + ' not horizontally centered: ' + m.centerDelta.x);
  assert(Math.abs(m.centerDelta.y) < 8, name + ' ' + step + ' not vertically centered in visible area: ' + m.centerDelta.y);
  assert(/%$/.test(m.pct), name + ' ' + step + ' zoom percentage missing: ' + m.pct);
}

async function openZoom(page) {
  if (await page.$eval('#zoom-control', (el) => el.hidden)) {
    await page.click('#zoom-btn');
    await page.waitForSelector('#zoom-control:not([hidden])');
  }
}

async function clickFit(page) {
  await openZoom(page);
  const hit = await page.evaluate(() => {
    const fit = document.getElementById('zoom-fit').getBoundingClientRect();
    const el = document.elementFromPoint(fit.left + fit.width / 2, fit.top + fit.height / 2);
    return el && (el.id || el.closest('#zoom-fit') && 'zoom-fit');
  });
  assert(hit === 'zoom-fit', 'Fit button click target blocked: ' + hit);
  await page.click('#zoom-fit');
  await sleep(80);
}

async function panOffCenter(page) {
  const canvas = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.keyboard.down('Space');
  await page.mouse.move(canvas.x, canvas.y);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 110, canvas.y + 70, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await sleep(60);
}

async function runViewport(browser, name, viewport, opts = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.setViewport(viewport);
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(650);

  const initial = await measure(page);
  checkFit(name, 'initial', initial);
  if (opts.shot) await page.screenshot({ path: ART + '/' + opts.shot });

  await openZoom(page);
  await page.click('#zoom-in');
  await page.click('#zoom-in');
  await sleep(50);
  const zoomedIn = await measure(page);
  assert(zoomedIn.zoom > initial.zoom + 0.05, name + ' zoom in did not increase zoom');
  await clickFit(page);
  const afterIn = await measure(page);
  checkFit(name, 'zoom-in Fit', afterIn);
  assert(afterIn.pct === initial.pct, name + ' Fit after zoom in pct ' + afterIn.pct + ' vs ' + initial.pct);
  assert(!afterIn.flyHidden, name + ' Zoom fly-out closed while clicking Fit');

  await page.click('#zoom-out');
  await page.click('#zoom-out');
  await sleep(50);
  await clickFit(page);
  const afterOut = await measure(page);
  checkFit(name, 'zoom-out Fit', afterOut);
  assert(afterOut.pct === initial.pct, name + ' Fit after zoom out pct ' + afterOut.pct + ' vs ' + initial.pct);

  await page.keyboard.press('Escape');
  await sleep(40);
  await panOffCenter(page);
  const panned = await measure(page);
  assert(
    Math.abs(panned.centerDelta.x) > 20 || Math.abs(panned.centerDelta.y) > 20,
    name + ' pan did not move the Mandala'
  );
  await clickFit(page);
  const afterPan = await measure(page);
  checkFit(name, 'pan Fit', afterPan);

  if (opts.rotateFrom) {
    await page.setViewport(opts.rotateFrom);
    await sleep(280);
    await page.setViewport(viewport);
    await sleep(320);
    const rotated = await measure(page);
    checkFit(name, 'rotate', rotated);
    await openZoom(page);
    await page.click('#zoom-in');
    await sleep(40);
    await clickFit(page);
    const afterRotateFit = await measure(page);
    checkFit(name, 'rotate Fit', afterRotateFit);
    if (opts.rotateShot) await page.screenshot({ path: ART + '/' + opts.rotateShot });
  }

  assert(errors.length === 0, name + ' console errors: ' + errors.join(' | '));
  await page.close();
  return { name, pct: initial.pct, gaps: initial.gaps };
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  const results = [];
  results.push(await runViewport(browser, 'ipad-landscape-1024', {
    width: 1024, height: 768, deviceScaleFactor: 2, isMobile: true, hasTouch: true
  }, {
    rotateFrom: { width: 768, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    shot: 'fit_ipad_landscape_1024.png',
    rotateShot: 'fit_ipad_landscape_1024_after_rotate.png'
  }));
  results.push(await runViewport(browser, 'ipad-landscape-1180', {
    width: 1180, height: 820, deviceScaleFactor: 2, isMobile: true, hasTouch: true
  }, {
    rotateFrom: { width: 820, height: 1180, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    shot: 'fit_ipad_landscape_1180.png',
    rotateShot: 'fit_ipad_landscape_1180_after_rotate.png'
  }));
  results.push(await runViewport(browser, 'ipad-portrait', {
    width: 768, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true
  }, { shot: 'fit_ipad_portrait.png' }));
  results.push(await runViewport(browser, 'desktop', {
    width: 1280, height: 800, deviceScaleFactor: 1
  }, { shot: 'fit_desktop.png' }));
  console.log(JSON.stringify(results, null, 2));
  console.log('fit verification passed');
} finally {
  await browser.close();
}
