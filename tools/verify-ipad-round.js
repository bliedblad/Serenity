import puppeteer from 'puppeteer';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Stillness/';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function map(page, projX, projY) {
  return page.evaluate((projX, projY) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const zoom = Math.max(0.2, Math.min((rect.width - 40) / 800, (rect.height - 40) / 800));
    return { x: rect.left + cx + (projX - 400) * zoom, y: rect.top + cy + (projY - 400) * zoom };
  }, projX, projY);
}

async function sample(page, projX, projY) {
  return page.evaluate((projX, projY) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const zoom = Math.max(0.2, Math.min((rect.width - 40) / 800, (rect.height - 40) / 800));
    const x = Math.round(cx + (projX - 400) * zoom);
    const y = Math.round(cy + (projY - 400) * zoom);
    const p = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
    return { r: p[0], g: p[1], b: p[2], a: p[3], lum: (p[0] + p[1] + p[2]) / 3 };
  }, projX, projY);
}

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text()); });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate(() => localStorage.setItem('stillness-onboarded', '1'));
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(700);
  return errors;
}

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });

// Desktop
const desktop = await browser.newPage();
await desktop.setViewport({ width: 1400, height: 900 });
const desktopErrors = await openApp(desktop);
const ui = await desktop.evaluate(() => ({
  wheel: !!document.getElementById('color-wheel'),
  stay: !!document.getElementById('stay-lines'),
  free: !!document.getElementById('free-draw'),
  music: !!document.getElementById('music-btn'),
  pencilOnly: !!document.getElementById('pencil-only'),
  patterns: document.querySelectorAll('.pbtn').length,
  crayon: !!document.querySelector('[data-fill="sketch"]')
}));
if (!ui.wheel || !ui.stay || !ui.free || !ui.music || ui.patterns < 13) {
  throw new Error('Missing UI: ' + JSON.stringify(ui));
}

await desktop.click('[data-tool="sketch"]');
await desktop.click('#col-grid .cs:nth-child(1)');
let a = await map(desktop, 400, 400);
await desktop.mouse.move(a.x, a.y);
await desktop.mouse.down();
await desktop.mouse.move(a.x + 8, a.y + 8, { steps: 6 });
await desktop.mouse.up();
await sleep(150);
const first = await sample(desktop, 400, 400);
await desktop.mouse.move(a.x, a.y);
await desktop.mouse.down();
await desktop.mouse.move(a.x + 8, a.y + 8, { steps: 6 });
await desktop.mouse.up();
await sleep(150);
const second = await sample(desktop, 400, 400);
if (second.lum > first.lum + 8) {
  throw new Error('Pencil stroke lightened on overlap: ' + JSON.stringify({ first, second }));
}

await desktop.click('#free-draw');
const freeActive = await desktop.$eval('#free-draw', (el) => el.classList.contains('active'));
if (!freeActive) throw new Error('Free-draw did not activate');
await desktop.click('#stay-lines');
const stayActive = await desktop.$eval('#stay-lines', (el) => el.classList.contains('active'));
if (!stayActive) throw new Error('Stay in lines did not activate');

await desktop.click('[data-tool="fill"]');
await desktop.click('[data-fill="sketch"]');
const fillPt = await map(desktop, 400, 235);
await desktop.mouse.click(fillPt.x, fillPt.y);
await sleep(200);

await desktop.click('#music-btn');
await sleep(300);
const musicLabel = await desktop.$eval('#music-btn', (el) => el.textContent);
if (musicLabel !== 'Mute' && musicLabel !== 'Music') throw new Error('Music button missing');

await desktop.click('#undo-btn');
await desktop.click('#hamburger-btn');
await sleep(150);
await desktop.click('.pbtn:nth-child(2)');
await sleep(250);
await desktop.click('.pbtn:nth-child(1)');
await desktop.click('#save-gallery');
await sleep(200);
const gallery = await desktop.$$eval('.gallery-item', (els) => els.length);
if (gallery < 1) throw new Error('Gallery save failed');
await desktop.screenshot({ path: '/tmp/stillness-round2-desktop.png' });

// iPad landscape
const ipad = await browser.newPage();
await ipad.setViewport({ width: 1180, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const ipadErrors = await openApp(ipad);
await ipad.screenshot({ path: '/tmp/stillness-round2-ipad-land.png' });

// Simulate two touch pointers: should not throw
await ipad.evaluate(() => {
  const wrap = document.getElementById('canvas-wrap');
  const rect = wrap.getBoundingClientRect();
  function fire(type, id, x, y) {
    wrap.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: y, isPrimary: id === 1
    }));
  }
  fire('pointerdown', 1, rect.left + 200, rect.top + 200);
  fire('pointerdown', 2, rect.left + 280, rect.top + 240);
  fire('pointermove', 1, rect.left + 210, rect.top + 210);
  fire('pointermove', 2, rect.left + 300, rect.top + 250);
  fire('pointerup', 1, rect.left + 210, rect.top + 210);
  fire('pointerup', 2, rect.left + 300, rect.top + 250);
});
await sleep(150);

// Pen pointer should be accepted
await ipad.evaluate(() => {
  const wrap = document.getElementById('canvas-wrap');
  const rect = wrap.getBoundingClientRect();
  wrap.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true, pointerId: 9, pointerType: 'pen', clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2
  }));
  wrap.dispatchEvent(new PointerEvent('pointerup', {
    bubbles: true, pointerId: 9, pointerType: 'pen', clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2
  }));
});
const pencilOnlyOn = await ipad.$eval('#pencil-only', (el) => el.classList.contains('active'));

// iPad portrait
await ipad.setViewport({ width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await sleep(400);
await ipad.screenshot({ path: '/tmp/stillness-round2-ipad-port.png' });

const errors = desktopErrors.concat(ipadErrors);
if (errors.length) throw new Error('Runtime errors:\n' + errors.join('\n'));

console.log(JSON.stringify({
  ok: true, ui, first, second, musicLabel, gallery, pencilOnlyOn, errors
}, null, 2));
await browser.close();
