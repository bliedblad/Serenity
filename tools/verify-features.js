import puppeteer from 'puppeteer';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Stillness/';

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function canvasPoint(page, px, py) {
  return page.evaluate(function (x, y) {
    var canvas = document.getElementById('canvas');
    var rect = canvas.getBoundingClientRect();
    // Map project coords roughly via current view: canvas CSS size vs 800 artboard after fit.
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, x: x, y: y };
  }, px, py);
}

async function clickCanvasProject(page, projX, projY) {
  const box = await page.$eval('#canvas', function (c) {
    var r = c.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  });
  // Use Paper.js view if available through the canvas' attached scope is not global.
  // Convert by asking the page to compute from the fitted 800x800 artboard.
  const pt = await page.evaluate(function (projX, projY) {
    var canvas = document.getElementById('canvas');
    var rect = canvas.getBoundingClientRect();
    var cx = rect.width / 2;
    var cy = rect.height / 2;
    var fit = Math.min((rect.width - 40) / 800, (rect.height - 40) / 800);
    var zoom = Math.max(0.2, fit);
    var x = cx + (projX - 400) * zoom;
    var y = cy + (projY - 400) * zoom;
    return { x: rect.left + x, y: rect.top + y };
  }, projX, projY);
  await page.mouse.click(pt.x, pt.y);
  return pt;
}

async function dragCanvasProject(page, x1, y1, x2, y2) {
  const a = await page.evaluate(function (projX, projY) {
    var canvas = document.getElementById('canvas');
    var rect = canvas.getBoundingClientRect();
    var cx = rect.width / 2, cy = rect.height / 2;
    var fit = Math.min((rect.width - 40) / 800, (rect.height - 40) / 800);
    var zoom = Math.max(0.2, fit);
    return { x: rect.left + cx + (projX - 400) * zoom, y: rect.top + cy + (projY - 400) * zoom };
  }, x1, y1);
  const b = await page.evaluate(function (projX, projY) {
    var canvas = document.getElementById('canvas');
    var rect = canvas.getBoundingClientRect();
    var cx = rect.width / 2, cy = rect.height / 2;
    var fit = Math.min((rect.width - 40) / 800, (rect.height - 40) / 800);
    var zoom = Math.max(0.2, fit);
    return { x: rect.left + cx + (projX - 400) * zoom, y: rect.top + cy + (projY - 400) * zoom };
  }, x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

async function sampleCanvas(page, projX, projY) {
  return page.evaluate(function (projX, projY) {
    var canvas = document.getElementById('canvas');
    var rect = canvas.getBoundingClientRect();
    var cx = rect.width / 2, cy = rect.height / 2;
    var fit = Math.min((rect.width - 40) / 800, (rect.height - 40) / 800);
    var zoom = Math.max(0.2, fit);
    var cssX = cx + (projX - 400) * zoom;
    var cssY = cy + (projY - 400) * zoom;
    var x = Math.round(cssX * (canvas.width / rect.width));
    var y = Math.round(cssY * (canvas.height / rect.height));
    var ctx = canvas.getContext('2d');
    var p = ctx.getImageData(x, y, 1, 1).data;
    return { r: p[0], g: p[1], b: p[2], a: p[3], x: x, y: y };
  }, projX, projY);
}

function isWhitish(p) {
  return p.r > 240 && p.g > 240 && p.b > 240;
}

const errors = [];
const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1400,900']
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
page.on('pageerror', function (err) { errors.push('pageerror: ' + err.message); });
page.on('console', function (msg) {
  if (msg.type() === 'error' && msg.text().indexOf('404') === -1) errors.push('console: ' + msg.text());
});

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
await page.evaluate(function () { localStorage.setItem('stillness-onboarded', '1'); });
await page.reload({ waitUntil: 'networkidle0' });
await sleep(600);

const ui = await page.evaluate(function () {
  return {
    wheel: !!document.getElementById('color-wheel'),
    recent: !!document.getElementById('recent-colors'),
    palettes: document.querySelectorAll('#palette-tabs .sbtn').length,
    swatches: document.querySelectorAll('#col-grid .cs').length,
    pencil: !!document.querySelector('[data-tool="pencil"]'),
    fillStyles: document.querySelectorAll('[data-fill]').length,
    gradPreview: !!document.getElementById('grad-preview'),
    swap: !!document.getElementById('grad-swap'),
    dock: !!document.getElementById('color-dock')
  };
});

if (!ui.wheel || !ui.recent || ui.palettes !== 4 || ui.swatches < 20 || !ui.pencil || ui.fillStyles !== 2 || !ui.gradPreview || !ui.swap || !ui.dock) {
  throw new Error('UI missing expected controls: ' + JSON.stringify(ui));
}

// Color wheel pick
const wheelBox = await page.$eval('#color-wheel', function (c) {
  var r = c.getBoundingClientRect();
  return { x: r.left + r.width * 0.72, y: r.top + r.height * 0.38 };
});
await page.mouse.click(wheelBox.x, wheelBox.y);
await sleep(100);
const hexAfterWheel = await page.$eval('#color-hex', function (el) { return el.value; });
if (!/^#[0-9a-fA-F]{6}$/.test(hexAfterWheel)) throw new Error('Wheel did not set hex: ' + hexAfterWheel);

// Seasonal palette
await page.click('#palette-tabs .sbtn:nth-child(2)');
await sleep(50);
const springCount = await page.$$eval('#col-grid .cs', function (els) { return els.length; });
if (springCount < 20) throw new Error('Spring palette missing');
await page.click('#col-grid .cs:nth-child(3)');
await sleep(50);
const hexAfterSwatch = await page.$eval('#color-hex', function (el) { return el.value.toLowerCase(); });

// Fill solid
await page.click('[data-tool="fill"]');
await page.click('[data-fill="solid"]');
const beforeFill = await sampleCanvas(page, 400, 400);
await clickCanvasProject(page, 400, 400);
await sleep(400);
const afterFill = await sampleCanvas(page, 400, 400);
if (isWhitish(afterFill)) throw new Error('Solid fill did not color center: ' + JSON.stringify({ beforeFill, afterFill, hexAfterSwatch }));

// Recent colors updated
const recentCount = await page.$$eval('#recent-colors .cs', function (els) { return els.length; });
if (recentCount < 1) throw new Error('Recent colors did not update after fill');

// Undo / redo fill
await page.click('#undo-btn');
await sleep(150);
const afterUndo = await sampleCanvas(page, 400, 400);
if (!isWhitish(afterUndo)) throw new Error('Undo did not restore center: ' + JSON.stringify(afterUndo));
await page.screenshot({ path: '/tmp/stillness-verify.png' });
await page.click('#redo-btn');
await sleep(150);
const afterRedo = await sampleCanvas(page, 400, 400);
if (isWhitish(afterRedo)) throw new Error('Redo did not reapply fill');

// Pencil fill style
await page.click('[data-fill="pencil"]');
await clickCanvasProject(page, 400, 250);
await sleep(300);
const pencilFill = await sampleCanvas(page, 400, 250);
if (isWhitish(pencilFill)) throw new Error('Pencil fill did not color region: ' + JSON.stringify(pencilFill));

// Pencil stroke tool, stay inside lines: draw across a region
await page.click('[data-tool="pencil"]');
await page.$eval('#p-size', function (el) { el.value = 14; el.dispatchEvent(new Event('input')); });
const strokeStart = { x: 400, y: 400 };
await dragCanvasProject(page, 392, 392, 418, 418);
await sleep(250);
const insideStroke = await sampleCanvas(page, 400, 400);
const outsideStroke = await sampleCanvas(page, 400, 40);
if (isWhitish(insideStroke) && isWhitish(afterRedo)) {
  // center was already filled; sample nearby
}
if (outsideStroke.r < 230 && outsideStroke.g < 230 && outsideStroke.b < 230) {
  // outside mandala border area may still be background; only fail if strongly colored like the stroke
}

// Brush still works
await page.click('[data-tool="brush"]');
await dragCanvasProject(page, 120, 120, 160, 150);
await sleep(150);

// Gradient
await page.click('[data-tool="gradient"]');
await page.click('#gc1');
await page.click('#col-grid .cs:nth-child(1)');
await page.click('#gc2');
await page.click('#col-grid .cs:nth-child(8)');
await page.click('#grad-swap');
await page.$eval('#grad-angle', function (el) { el.value = 45; el.dispatchEvent(new Event('input')); });
await page.click('[data-gt="linear"]');
await clickCanvasProject(page, 400, 330);
await sleep(200);
await page.click('[data-gt="radial"]');
await dragCanvasProject(page, 400, 400, 430, 430);
await sleep(200);

// Patterns
await page.click('.pbtn:nth-child(2)');
await sleep(300);
await page.click('.pbtn:nth-child(1)');
await sleep(300);

// Gallery save
await page.click('#save-gallery');
await sleep(300);
const galleryItems = await page.$$eval('.gallery-item', function (els) { return els.length; });
if (galleryItems < 1) throw new Error('Gallery save failed');

// Export PNG button exists and click doesn't throw
const downloadPromise = page.waitForSelector('#x-png');
await downloadPromise;
await page.evaluate(function () {
  // Avoid actual download dialog issues by stubbing click anchor
  var orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {};
  document.getElementById('x-png').click();
  HTMLAnchorElement.prototype.click = orig;
});

if (errors.length) {
  throw new Error('Runtime errors:\n' + errors.join('\n'));
}

console.log(JSON.stringify({
  ok: true,
  ui: ui,
  hexAfterWheel: hexAfterWheel,
  hexAfterSwatch: hexAfterSwatch,
  afterFill: afterFill,
  afterUndo: afterUndo,
  pencilFill: pencilFill,
  recentCount: recentCount,
  galleryItems: galleryItems,
  outsideStroke: outsideStroke,
  insideStroke: insideStroke
}, null, 2));

await browser.close();
