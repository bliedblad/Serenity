import puppeteer from 'puppeteer';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Serenity/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function polar(r, deg) {
  const a = deg * Math.PI / 180;
  return [400 + r * Math.cos(a), 400 + r * Math.sin(a)];
}

const FILL_TARGETS = [
  [400, 400],
  polar(43, 285),
  polar(90, 15),
  polar(90, 195),
  polar(160, 285),
  polar(160, 15),
  polar(220, 105),
  polar(310, 285),
  polar(310, 105),
  polar(310, 195)
];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function mapping(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const fit = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    return {
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      cx: rect.width / 2,
      cy: (header.bottom + footer.top) / 2 - rect.top,
      fit, dpr: canvas.width / rect.width
    };
  });
}

function clientFromProject(view, projX, projY, zoom, pan) {
  return {
    x: view.left + view.cx + pan.x + (projX - 400) * zoom,
    y: view.top + view.cy + pan.y + (projY - 400) * zoom
  };
}

async function clickClient(page, x, y) {
  await page.mouse.click(x, y);
}

async function clickProject(page, projX, projY, zoom, pan) {
  const view = await mapping(page);
  const pt = clientFromProject(view, projX, projY, zoom, pan);
  if (pt.x < 8 || pt.y < 64 || pt.x > view.width - 8 || pt.y > view.height - 80) return false;
  await clickClient(page, pt.x, pt.y);
  return true;
}

async function scanFilled(page, kind) {
  return page.evaluate((kind) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const pts = [];
    const step = Math.max(2, Math.round(3 * dpr));
    for (let y = Math.round(70 * dpr); y < canvas.height - Math.round(90 * dpr); y += step) {
      for (let x = Math.round(8 * dpr); x < canvas.width - Math.round(8 * dpr); x += step) {
        const i = (y * canvas.width + x) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2];
        let match = false;
        if (kind === 'yellow') match = r > 200 && g > 150 && b < 90;
        else if (kind === 'violet') {
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          match = chroma > 28 && r >= 55 && r <= 170 && b > r && b >= g && g < 140;
        }
        else match = r < 230 || g < 230 || b < 230;
        if (match) pts.push({ x: rect.left + x / dpr, y: rect.top + y / dpr, r, g, b });
      }
    }
    const clusters = [];
    const minDist = 36;
    for (const p of pts) {
      let found = null;
      for (const c of clusters) {
        const dx = c.x - p.x, dy = c.y - p.y;
        if (dx * dx + dy * dy < minDist * minDist) { found = c; break; }
      }
      if (found) {
        found.n += 1;
      } else {
        clusters.push({ x: p.x, y: p.y, n: 1, r: p.r, g: p.g, b: p.b });
      }
    }
    const minN = kind === 'violet' ? 1 : 3;
    return clusters.filter((c) => c.n >= minN).sort((a, b) => b.n - a.n);
  }, kind);
}

async function countYellowFarFrom(page, x, y, minDist) {
  return page.evaluate((x, y, minDist) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    const step = Math.max(2, Math.round(3 * dpr));
    for (let py = 0; py < canvas.height; py += step) {
      for (let px = 0; px < canvas.width; px += step) {
        const i = (py * canvas.width + px) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2];
        if (!(r > 200 && g > 150 && b < 90)) continue;
        const cx = rect.left + px / dpr;
        const cy = rect.top + py / dpr;
        const dx = cx - x, dy = cy - y;
        if (dx * dx + dy * dy >= minDist * minDist) n++;
      }
    }
    return n;
  }, x, y, minDist);
}

async function sampleClient(page, x, y) {
  return page.evaluate((x, y) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const px = Math.round((x - rect.left) * dpr);
    const py = Math.round((y - rect.top) * dpr);
    const p = canvas.getContext('2d').getImageData(px, py, 1, 1).data;
    return { r: p[0], g: p[1], b: p[2] };
  }, x, y);
}

function isCleared(p) {
  return p.r > 200 && p.g > 200 && p.b > 200;
}

function isYellow(p) {
  return p.r > 200 && p.g > 150 && p.b < 90;
}

function dist(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

async function openPage(browser, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon') && !m.text().includes('404')) {
      errors.push('console: ' + m.text());
    }
  });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(700);
  return { page, errors };
}

async function runCase(browser, label, viewport, opts = {}) {
  const { page, errors } = await openPage(browser, viewport);
  const view = await mapping(page);
  let zoom = view.fit;
  const pan = { x: 0, y: 0 };

  if (opts.zoomIn) {
    const zoomHidden = await page.$eval('#zoom-control', (el) => el.hidden);
    if (zoomHidden) await page.click('#zoom-btn');
    for (let i = 0; i < opts.zoomIn; i++) {
      await page.click('#zoom-in');
      zoom *= 1.3;
    }
    await page.click('#zoom-btn');
    await sleep(80);
  }
  if (opts.pan) {
    await page.keyboard.down('Space');
    const sx = view.left + view.width / 2;
    const sy = view.top + view.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + opts.pan.x, sy + opts.pan.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    pan.x = opts.pan.x;
    pan.y = opts.pan.y;
    await sleep(80);
  }

  await page.click('[data-tool="fill"]');
  await page.click('[data-fill="solid"]');
  await page.click('#col-grid .swatch:nth-child(1)');
  for (const [x, y] of FILL_TARGETS) {
    await clickProject(page, x, y, zoom, pan);
    await sleep(40);
  }
  await sleep(150);

  let clusters = await scanFilled(page, 'yellow');
  assert(clusters.length >= 4, label + ' expected at least 4 filled regions, got ' + clusters.length);

  const target = clusters[Math.min(2, clusters.length - 1)];
  const distant = clusters.filter((c) => dist(c, target) > 90);
  assert(distant.length >= 2, label + ' need distant filled regions to compare');
  const farBefore = await countYellowFarFrom(page, target.x, target.y, 150);

  await page.click('[data-tool="eraser"]');
  await clickClient(page, target.x, target.y);
  await sleep(150);
  const targetAfter = await sampleClient(page, target.x, target.y);
  assert(!isYellow(targetAfter), label + ' eraser did not clear targeted region: ' + JSON.stringify(targetAfter));
  const farAfter = await countYellowFarFrom(page, target.x, target.y, 150);
  assert(farAfter >= farBefore * 0.9, label + ' eraser removed distant fill pixels: ' + JSON.stringify({ farBefore, farAfter }));
  assert(farAfter >= 8, label + ' too few distant fill pixels remained: ' + farAfter);

  await page.click('#undo-btn');
  await sleep(120);
  const restored = await sampleClient(page, target.x, target.y);
  assert(isYellow(restored) || !isCleared(restored), label + ' undo did not restore erased fill: ' + JSON.stringify(restored));

  // Sketch fill a remaining region, erase only that region
  const pencilTarget = distant[0];
  await page.click('[data-tool="fill"]');
  await page.click('[data-fill="sketch"]');
  await page.click('#col-grid .swatch:nth-child(3)');
  await clickClient(page, pencilTarget.x, pencilTarget.y);
  await sleep(180);
  const farYellowBeforePencilErase = await countYellowFarFrom(page, pencilTarget.x, pencilTarget.y, 150);
  await page.click('[data-tool="eraser"]');
  await clickClient(page, pencilTarget.x, pencilTarget.y);
  await sleep(150);
  const pencilAfter = await sampleClient(page, pencilTarget.x, pencilTarget.y);
  assert(!(pencilAfter.r > 160 && pencilAfter.g < 90 && pencilAfter.b < 80), label + ' eraser did not clear sketch fill: ' + JSON.stringify(pencilAfter));
  const farYellowAfterPencilErase = await countYellowFarFrom(page, pencilTarget.x, pencilTarget.y, 150);
  assert(farYellowAfterPencilErase >= farYellowBeforePencilErase * 0.9, label + ' sketch erase cleared distant yellow fills: ' + JSON.stringify({ farYellowBeforePencilErase, farYellowAfterPencilErase }));

  // Free-draw stroke, then erase a distant filled region: stroke must remain
  await page.click('[data-tool="pencil"]');
  await page.click('#free-draw');
  await page.click('#col-grid .swatch:nth-child(5)');
  const strokeOrigin = clientFromProject(await mapping(page), 400, 400, zoom, pan);
  await page.mouse.move(strokeOrigin.x, strokeOrigin.y);
  await page.mouse.down();
  await page.mouse.move(strokeOrigin.x + 18, strokeOrigin.y + 10, { steps: 10 });
  await page.mouse.up();
  await sleep(180);
  const violetBefore = await scanFilled(page, 'violet');
  assert(violetBefore.length >= 1, label + ' free-draw stroke not found, clusters=' + violetBefore.length);
  const stroke = violetBefore[0];

  const yellowNow = await scanFilled(page, 'yellow');
  const farFill = yellowNow.find((c) => dist(c, stroke) > 80);
  assert(farFill, label + ' no distant fill left for free-draw erase check');
  await page.click('[data-tool="eraser"]');
  await clickClient(page, farFill.x, farFill.y);
  await sleep(150);
  const farFillAfter = await sampleClient(page, farFill.x, farFill.y);
  assert(!isYellow(farFillAfter), label + ' distant erase did not clear fill: ' + JSON.stringify(farFillAfter));
  const strokeAfterDistant = await sampleClient(page, stroke.x, stroke.y);
  const violetAfterDistant = await scanFilled(page, 'violet');
  assert(violetAfterDistant.length >= 1, label + ' distant erase removed free-draw stroke: ' + JSON.stringify(strokeAfterDistant));

  await clickClient(page, stroke.x, stroke.y);
  await sleep(120);
  const violetAfterDirect = await scanFilled(page, 'violet');
  assert(violetAfterDirect.length === 0, label + ' direct stroke erase failed, remaining violet clusters: ' + violetAfterDirect.length);

  // Other tools still operate without throwing
  await page.click('[data-tool="fill"]');
  await page.click('[data-fill="solid"]');
  await clickClient(page, farFill.x, farFill.y);
  await page.click('[data-tool="pen"]');
  await page.mouse.move(strokeOrigin.x - 30, strokeOrigin.y - 20);
  await page.mouse.down();
  await page.mouse.move(strokeOrigin.x - 10, strokeOrigin.y - 8, { steps: 5 });
  await page.mouse.up();
  await page.click('[data-tool="watercolor"]');
  await page.click('#stay-lines');
  await page.mouse.move(farFill.x, farFill.y);
  await page.mouse.down();
  await page.mouse.move(farFill.x + 6, farFill.y + 4, { steps: 4 });
  await page.mouse.up();
  await page.click('[data-tool="pencil"]');
  await page.mouse.move(farFill.x + 2, farFill.y + 2);
  await page.mouse.down();
  await page.mouse.move(farFill.x + 8, farFill.y + 5, { steps: 4 });
  await page.mouse.up();
  await page.click('[data-tool="watercolor"]');
  await page.mouse.move(farFill.x + 3, farFill.y + 1);
  await page.mouse.down();
  await page.mouse.move(farFill.x + 7, farFill.y + 6, { steps: 4 });
  await page.mouse.up();
  await sleep(80);

  await page.screenshot({ path: '/opt/cursor/artifacts/eraser-' + label + '.png' });
  assert(errors.length === 0, label + ' runtime errors: ' + errors.join(' | '));
  await page.close();
  return { label, clusters: clusters.length, distant: distant.length };
}

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox']
});

const results = [];
results.push(await runCase(browser, 'desktop', { width: 1400, height: 900 }));
results.push(await runCase(browser, 'desktop-zoom-pan', { width: 1400, height: 900 }, { zoomIn: 1, pan: { x: 48, y: -28 } }));
results.push(await runCase(browser, 'ipad-landscape', { width: 1024, height: 768, deviceScaleFactor: 2, isMobile: true, hasTouch: true }));
results.push(await runCase(browser, 'ipad-portrait', { width: 768, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true }));
results.push(await runCase(browser, 'ipad-zoom-pan', { width: 1024, height: 768, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, { zoomIn: 1, pan: { x: 28, y: 18 } }));

await browser.close();
console.log(JSON.stringify({ ok: true, results }, null, 2));
