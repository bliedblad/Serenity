import puppeteer from 'puppeteer';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Stillness/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate(() => localStorage.setItem('stillness-onboarded', '1'));
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(700);
  return errors;
}

async function sample(page) {
  return page.evaluate(() => {
    const c = document.getElementById('canvas');
    const p = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return { r: p[0], g: p[1], b: p[2], lum: (p[0] + p[1] + p[2]) / 3 };
  });
}

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = await openApp(page);

const ui = await page.evaluate(() => ({
  gradientBtn: !!document.querySelector('[data-tool="gradient"]'),
  fillStyles: [...document.querySelectorAll('[data-fill]')].map((b) => b.dataset.fill),
  stylus: document.getElementById('stylus-only')?.textContent,
  pencilOnlyText: document.body.innerText.includes('Pencil only'),
  wheel: !!document.getElementById('color-wheel'),
  bar: document.getElementById('color-dock')?.classList.contains('palette-bar'),
  themeInMenu: !!document.getElementById('theme-grid'),
  themeInBar: !!document.querySelector('#color-dock #palette-tabs .sbtn'),
  crayonTool: !!document.querySelector('[data-tool="crayon"]'),
  washTool: !!document.querySelector('[data-tool="watercolor"]'),
  sketchTool: !!document.querySelector('[data-tool="sketch"]'),
  pencilTool: !!document.querySelector('[data-tool="pencil"]'),
  swatches: document.querySelectorAll('#col-grid .swatch').length
}));

if (ui.gradientBtn) throw new Error('Standalone Gradient button still present');
if (ui.fillStyles.join() !== 'solid,sketch,crayon,gradient') throw new Error('Fill styles: ' + ui.fillStyles);
if (ui.stylus !== 'Stylus only' || ui.pencilOnlyText) throw new Error('Stylus only label missing');
if (!ui.wheel || !ui.bar || ui.swatches < 20 || ui.themeInBar) throw new Error('Color bar mismatch: ' + JSON.stringify(ui));

await page.click('#wheel-toggle');
const popOpen = await page.$eval('#wheel-pop', (el) => !el.hidden);
if (!popOpen) throw new Error('Color wheel popover did not open');

await page.click('#hamburger-btn');
await sleep(150);
const beforeTheme = await page.$eval('#col-grid .swatch', (el) => el.dataset.c);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('#theme-grid .sbtn')].find((b) => b.textContent === 'Spring Bloom');
  btn.click();
});
await sleep(100);
const afterTheme = await page.$eval('#col-grid .swatch', (el) => el.dataset.c);
if (beforeTheme === afterTheme) throw new Error('Theme did not update bottom bar swatches');
await page.click('#hamburger-btn');

await page.click('[data-tool="sketch"]');
await page.click('#col-grid .swatch:nth-child(1)');
const canvas = await page.$eval('#canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.move(canvas.x, canvas.y);
await page.mouse.down();
await page.mouse.move(canvas.x + 8, canvas.y + 6, { steps: 6 });
await page.mouse.up();
await sleep(120);
const first = await page.evaluate(() => {
  const c = document.getElementById('canvas');
  const ctx = c.getContext('2d');
  const cx = Math.floor(c.width / 2), cy = Math.floor(c.height / 2);
  let minL = 255;
  for (let y = cy - 14; y <= cy + 14; y++) for (let x = cx - 14; x <= cx + 14; x++) {
    const p = ctx.getImageData(x, y, 1, 1).data;
    minL = Math.min(minL, (p[0] + p[1] + p[2]) / 3);
  }
  return { lum: minL };
});
await page.mouse.move(canvas.x, canvas.y);
await page.mouse.down();
await page.mouse.move(canvas.x + 8, canvas.y + 6, { steps: 6 });
await page.mouse.up();
await sleep(120);
const second = await page.evaluate(() => {
  const c = document.getElementById('canvas');
  const ctx = c.getContext('2d');
  const cx = Math.floor(c.width / 2), cy = Math.floor(c.height / 2);
  let minL = 255;
  for (let y = cy - 14; y <= cy + 14; y++) for (let x = cx - 14; x <= cx + 14; x++) {
    const p = ctx.getImageData(x, y, 1, 1).data;
    minL = Math.min(minL, (p[0] + p[1] + p[2]) / 3);
  }
  return { lum: minL };
});
if (first.lum > 250) throw new Error('Pencil stroke did not mark the canvas');
if (second.lum > first.lum + 2) throw new Error('Pencil pass lightened: ' + JSON.stringify({ first, second }));

await page.click('[data-tool="fill"]');
await page.click('[data-fill="gradient"]');
await page.click('#gc1');
await page.click('#col-grid .swatch:nth-child(2)');
await page.click('#gc2');
await page.click('#col-grid .swatch:nth-child(4)');
await page.mouse.click(canvas.x, canvas.y);
await sleep(150);

await page.click('#music-btn');
await sleep(250);
const music = await page.$eval('#music-btn', (el) => el.textContent);

await page.click('#undo-btn');
await page.click('#hamburger-btn');
await sleep(100);
await page.click('.pbtn:nth-child(2)');
await sleep(200);
await page.click('.pbtn:nth-child(1)');
await page.click('#save-gallery');
await sleep(200);
const gallery = await page.$$eval('.gallery-item', (els) => els.length);

await page.screenshot({ path: '/tmp/stillness-round3-desktop.png' });

await page.setViewport({ width: 1180, height: 820, isMobile: true, hasTouch: true });
await sleep(400);
await page.screenshot({ path: '/tmp/stillness-round3-ipad-land.png' });
await page.setViewport({ width: 820, height: 1180, isMobile: true, hasTouch: true });
await sleep(400);
await page.screenshot({ path: '/tmp/stillness-round3-ipad-port.png' });

if (errors.length) throw new Error(errors.join('\n'));
if (gallery < 1) throw new Error('Gallery failed');

console.log(JSON.stringify({ ok: true, ui, first, second, music, gallery, afterTheme }, null, 2));
await browser.close();
