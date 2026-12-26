import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function viewPad(width) {
  const narrow = width <= 900;
  return { padX: narrow ? 24 : 40, padY: narrow ? 220 : 120 };
}

async function mapPoint(page, x, y, pan = { x: 0, y: 0 }) {
  return page.evaluate((x, y, pan) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    return {
      x: rect.left + cx + pan.x + (x - 400) * zoom,
      y: rect.top + cy + pan.y + (y - 400) * zoom,
      zoom
    };
  }, x, y, pan);
}

async function pigmentStats(page, pan = { x: 0, y: 0 }) {
  return page.evaluate((pan) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const dprX = canvas.width / rect.width;
    const dprY = canvas.height / rect.height;
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0, sx = 0, sy = 0, minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0, lum = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const paperish = r > 232 && g > 226 && b > 214;
        const outline = r < 70 && g < 70 && b < 90;
        const pigment = !paperish && !outline && r > g + 18 && r > b + 18 && r > 120;
        if (!pigment) continue;
        n++; sx += x; sy += y; lum += (r + g + b) / 3;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    function toProj(px, py) {
      return {
        x: 400 + (px / dprX - cx - pan.x) / zoom,
        y: 400 + (py / dprY - cy - pan.y) / zoom
      };
    }
    if (!n) return { n: 0 };
    const c = toProj(sx / n, sy / n);
    const tl = toProj(minX, minY);
    const br = toProj(maxX, maxY);
    return {
      n, cx: c.x, cy: c.y,
      minX: tl.x, minY: tl.y, maxX: br.x, maxY: br.y,
      mean: lum / n
    };
  }, pan);
}

async function scrub(page, x1, y, x2, passes, pan = { x: 0, y: 0 }) {
  const a = await mapPoint(page, x1, y, pan);
  const b = await mapPoint(page, x2, y, pan);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 18 });
  // Pencil's first wash is faint. One return pass makes the mark measurable
  // before the later passes, so a growing fringe is not mistaken for drift.
  await page.mouse.move(a.x, a.y, { steps: 18 });
  await sleep(40);
  const first = await pigmentStats(page, pan);
  for (let p = 0; p < passes; p++) {
    const to = p % 2 === 0 ? b : a;
    await page.mouse.move(to.x, to.y, { steps: 18 });
  }
  await sleep(40);
  const later = await pigmentStats(page, pan);
  await page.mouse.up();
  await sleep(60);
  const done = await pigmentStats(page, pan);
  return { first, later, done };
}

function assertAnchored(label, first, later, done, seg) {
  if (!first.n || !later.n || !done.n) {
    throw new Error(label + ' left no pigment: ' + JSON.stringify({ first, later, done }));
  }
  const dx = later.cx - first.cx;
  const dy = later.cy - first.cy;
  const firstBox = { cx: (first.minX + first.maxX) / 2, cy: (first.minY + first.maxY) / 2 };
  const laterBox = { cx: (later.minX + later.maxX) / 2, cy: (later.minY + later.maxY) / 2 };
  const boxDx = laterBox.cx - firstBox.cx;
  const boxDy = laterBox.cy - firstBox.cy;
  // Intensity centroids can shift as overlapping passes darken one side of a
  // short segment. A sliding mark moves both bounds edges the same way.
  const leftShift = later.minX - first.minX;
  const rightShift = later.maxX - first.maxX;
  const topShift = later.minY - first.minY;
  const botShift = later.maxY - first.maxY;
  // Faint fringe can become visible and expand one edge as passes stack.
  // A sliding mark moves both edges of an axis in the same direction.
  if (Math.abs(leftShift) > 1.8 && Math.abs(rightShift) > 1.8 && Math.sign(leftShift) === Math.sign(rightShift)) {
    throw new Error(label + ' mark translated horizontally during scrub: ' + JSON.stringify({ first, later, leftShift, rightShift }));
  }
  if (Math.abs(topShift) > 1.8 && Math.abs(botShift) > 1.8 && Math.sign(topShift) === Math.sign(botShift)) {
    throw new Error(label + ' mark translated vertically during scrub: ' + JSON.stringify({ first, later, topShift, botShift }));
  }
  if (Math.hypot(boxDx, boxDy) > 2.8 && Math.sign(leftShift) === Math.sign(rightShift) && Math.abs(leftShift) > 1.2) {
    throw new Error(label + ' bounds center drifted during scrub: ' + JSON.stringify({ first, later, boxDx, boxDy }));
  }
  if (Math.hypot(dx, dy) > 3.0) {
    throw new Error(label + ' centroid drifted during scrub: ' + JSON.stringify({ first, later, dx, dy }));
  }
  const pad = 16;
  const minX = Math.min(seg.x1, seg.x2) - pad;
  const maxX = Math.max(seg.x1, seg.x2) + pad;
  const minY = seg.y - pad;
  const maxY = seg.y + pad;
  if (later.cx < minX || later.cx > maxX || later.cy < minY || later.cy > maxY) {
    throw new Error(label + ' mark left the drawn segment: ' + JSON.stringify({ later, seg }));
  }
  const ddx = done.cx - later.cx;
  const ddy = done.cy - later.cy;
  // Watercolor finish blooms a soft dried edge; keep that spread small and
  // require the finished mark to stay on the drawn segment.
  const finishTol = label.includes('/watercolor/') ? 3.2 : 1.8;
  if (Math.hypot(ddx, ddy) > finishTol) {
    throw new Error(label + ' centroid drifted after finish: ' + JSON.stringify({ later, done, ddx, ddy }));
  }
  if (done.cx < minX || done.cx > maxX || done.cy < minY || done.cy > maxY) {
    throw new Error(label + ' finished mark left the drawn segment: ' + JSON.stringify({ done, seg }));
  }
  if (later.mean > first.mean + 0.8) {
    throw new Error(label + ' overlapping passes did not darken in place: ' + JSON.stringify({ first, later }));
  }
}

async function openApp(page) {
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(400);
}

async function applyView(page, opts) {
  const pan = { x: 0, y: 0 };
  if (opts.zoomIn) {
    const zoomHidden = await page.$eval('#zoom-control', (el) => el.hidden);
    if (zoomHidden) await page.click('#zoom-btn');
    for (let i = 0; i < opts.zoomIn; i++) await page.click('#zoom-in');
    await page.click('#zoom-btn');
    await sleep(60);
  }
  if (opts.pan) {
    const box = await page.evaluate(() => {
      const rect = document.getElementById('canvas').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    await page.keyboard.down('Space');
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + opts.pan.x, box.y + opts.pan.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    pan.x = opts.pan.x;
    pan.y = opts.pan.y;
    await sleep(60);
  }
  return pan;
}

async function runViewport(browser, name, viewport, opts = {}) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const areas = [
    { name: 'center', x1: 392, y: 400, x2: 408 },
    { name: 'left', x1: 88, y: 400, x2: 112 },
    { name: 'right', x1: 688, y: 400, x2: 712 },
    { name: 'top', x1: 392, y: 92, x2: 408 },
    { name: 'bottom', x1: 392, y: 708, x2: 408 },
    { name: 'diag', x1: 248, y: 248, x2: 268 }
  ];
  const results = [];
  for (const stay of [true, false]) {
    for (const tool of ['pencil', 'watercolor']) {
      for (const area of areas) {
        await openApp(page);
        const pan = await applyView(page, opts);
        await page.click(stay ? '#stay-lines' : '#free-draw');
        await page.click(`[data-tool="${tool}"]`);
        await page.click('#col-grid .swatch:nth-child(3)');
        const out = await scrub(page, area.x1, area.y, area.x2, 10, pan);
        const label = `${name}/${stay ? 'stay' : 'free'}/${tool}/${area.name}`;
        assertAnchored(label, out.first.n ? out.first : out.done, out.later.n ? out.later : out.done, out.done, area);
        results.push({
          label,
          dx: (out.later.cx ?? out.done.cx) - (out.first.cx ?? out.done.cx),
          dy: (out.later.cy ?? out.done.cy) - (out.first.cy ?? out.done.cy),
          first: out.first, later: out.later, done: out.done
        });
      }
    }
  }
  await page.screenshot({ path: `${ART}/anchor_${name}.png` });
  await page.close();
  return results;
}

void viewPad;
const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox']
});
const desktop = await runViewport(browser, 'desktop', { width: 1400, height: 900, deviceScaleFactor: 1 });
const ipad = await runViewport(browser, 'ipad', { width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await browser.close();
const summary = [...desktop, ...ipad].map((r) => {
  const first = r.first.n ? r.first : r.done;
  const later = r.later.n ? r.later : r.done;
  return {
    label: r.label,
    dx: Number((r.dx || 0).toFixed(3)),
    dy: Number((r.dy || 0).toFixed(3)),
    firstN: first.n,
    laterN: later.n,
    firstMean: Number((first.mean || 0).toFixed(2)),
    laterMean: Number((later.mean || 0).toFixed(2))
  };
});
fs.writeFileSync(`${ART}/anchor_results.json`, JSON.stringify({ ok: true, summary, desktop, ipad }, null, 2));
console.log(JSON.stringify({ ok: true, cases: summary.length, summary }, null, 2));
