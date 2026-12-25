import puppeteer from 'puppeteer';
import fs from 'fs';
import crypto from 'crypto';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hashFile(path) {
  return crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
}

async function mapPoint(page, x, y) {
  return page.evaluate((x, y) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    return { x: rect.left + cx + (x - 400) * zoom, y: rect.top + cy + (y - 400) * zoom };
  }, x, y);
}

async function samplePatch(page, x, y, radius) {
  return page.evaluate((x, y, radius) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    const ctx = canvas.getContext('2d');
    let colored = 0, total = 0, lumSum = 0, lumSq = 0, paper = 0, minLum = 255, maxLum = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const cssX = cx + (x + dx - 400) * zoom;
        const cssY = cy + (y + dy - 400) * zoom;
        const px = Math.round(cssX * (canvas.width / rect.width));
        const py = Math.round(cssY * (canvas.height / rect.height));
        if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
        const p = ctx.getImageData(px, py, 1, 1).data;
        const lum = (p[0] + p[1] + p[2]) / 3;
        total++; lumSum += lum; lumSq += lum * lum;
        minLum = Math.min(minLum, lum); maxLum = Math.max(maxLum, lum);
        const paperish = p[0] > 232 && p[1] > 226 && p[2] > 214;
        const ink = p[0] < 70 && p[1] < 70 && p[2] < 90;
        if (paperish) paper++;
        if (!paperish && !ink) colored++;
      }
    }
    const mean = total ? lumSum / total : 0;
    const variance = total ? lumSq / total - mean * mean : 0;
    return { colored, total, paper, mean, variance, minLum, maxLum, paperRatio: total ? paper / total : 0 };
  }, x, y, radius);
}

function paperish(p) {
  return p.paperRatio > 0.85 || (p.mean > 232 && p.paper > p.colored);
}

async function stroke(page, x1, y1, x2, y2) {
  const a = await mapPoint(page, x1, y1);
  const b = await mapPoint(page, x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 18 });
  await page.mouse.up();
  await sleep(80);
}

async function holdJitter(page, x, y, moves = 36) {
  const p = await mapPoint(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  const before = await samplePatch(page, x, y, 9);
  for (let i = 0; i < moves; i++) {
    await page.mouse.move(p.x + ((i % 2) ? 0.28 : -0.22), p.y + ((i % 3) ? 0.18 : -0.12));
  }
  const during = await samplePatch(page, x, y, 9);
  await page.mouse.up();
  await sleep(60);
  const after = await samplePatch(page, x, y, 12);
  return { before, during, after };
}

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(700);
  return errors;
}

function polar(r, deg) {
  const a = deg * Math.PI / 180;
  return [400 + r * Math.cos(a), 400 + r * Math.sin(a)];
}

const REGIONS = [
  ['center', 400, 400],
  ['center_ring', ...polar(43, 15)],
  ['inner_dot', ...polar(88, 15)],
  ['inner_petal', ...polar(88, 0)],
  ['inner_ring', ...polar(100, 45)],
  ['mid_petal', ...polar(159, 15)],
  ['mid_ring', ...polar(160, 45)],
  ['diamond', ...polar(234, 0)],
  ['diamond_ring', ...polar(235, 15)],
  ['outer_teardrop', ...polar(306, 15)],
  ['outer_ring', ...polar(320, 15)],
  ['border', ...polar(361, 7.5)],
  ['side_petal', ...polar(88, 180)],
  ['side_diamond', ...polar(234, 180)]
];

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  executablePath: '/usr/bin/google-chrome'
});

async function checkViewport(name, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const errors = await openApp(page);

  await page.click('[data-tool="fill"]');
  await page.click('[data-fill="sketch"]');
  await page.click('#col-grid .swatch:nth-child(6)');
  const sketchPt = await mapPoint(page, 400, 250);
  await page.mouse.click(sketchPt.x, sketchPt.y);
  await sleep(180);
  const sketchFill = await samplePatch(page, 400, 250, 10);
  if (sketchFill.colored < 20) throw new Error(name + ' sketch fill left too little texture: ' + JSON.stringify(sketchFill));
  if (sketchFill.paperRatio < 0.12) throw new Error(name + ' sketch fill lost dry paper gaps: ' + JSON.stringify(sketchFill));
  if (sketchFill.variance < 80) throw new Error(name + ' sketch fill is not dry grain: ' + JSON.stringify(sketchFill));

  await page.click('#stay-lines');
  await page.click('[data-tool="pencil"]');
  await page.click('#col-grid .swatch:nth-child(3)');
  await stroke(page, 424, 316, 438, 324);
  const pencil1 = await samplePatch(page, 430, 318, 7);
  await stroke(page, 424, 316, 438, 324);
  const pencil2 = await samplePatch(page, 430, 318, 7);
  await stroke(page, 424, 316, 438, 324);
  const pencil3 = await samplePatch(page, 430, 318, 7);
  if (pencil1.colored < 4) throw new Error(name + ' pencil left no mark: ' + JSON.stringify(pencil1));
  if (!(pencil2.mean < pencil1.mean - 1.5 && pencil3.mean < pencil2.mean - 0.8)) {
    throw new Error(name + ' pencil did not darken smoothly across layers: ' + JSON.stringify({ pencil1, pencil2, pencil3 }));
  }
  if (pencil1.variance > sketchFill.variance * 1.35 && pencil1.paperRatio > 0.5) {
    throw new Error(name + ' pencil still looks like dry sketch grain: ' + JSON.stringify({ pencil1, sketchFill }));
  }

  await page.click('[data-tool="watercolor"]');
  await stroke(page, 362, 316, 384, 326);
  const waterCenter = await samplePatch(page, 373, 321, 3);
  const waterEdge = await samplePatch(page, 373, 314, 2);
  if (waterCenter.colored < 3) throw new Error(name + ' watercolor left no wash: ' + JSON.stringify(waterCenter));
  if (waterEdge.mean < waterCenter.mean - 28) {
    throw new Error(name + ' watercolor dried edge still too dark: ' + JSON.stringify({ waterCenter, waterEdge }));
  }

  const stayResults = [];
  const tools = ['pen', 'pencil', 'watercolor'];
  for (const tool of tools) {
    await page.click('[data-tool="' + tool + '"]');
    for (const [label, x, y] of REGIONS) {
      const hold = await holdJitter(page, x, y, 30);
      if (hold.after.colored < 1 && hold.before.colored < 1 && hold.after.mean > 230) {
        throw new Error(name + ' ' + tool + ' missed stay-in-lines region ' + label + ' at ' + x + ',' + y + ' ' + JSON.stringify(hold.after));
      }
      const darkened = hold.during.mean < hold.before.mean - 10 && hold.during.colored > hold.before.colored + 12;
      if (tool !== 'watercolor' && darkened) {
        throw new Error(name + ' ' + tool + ' flowed while held still in ' + label + ': ' + JSON.stringify(hold));
      }
      if (tool === 'watercolor' && hold.during.mean < hold.before.mean - 18 && hold.during.colored > hold.before.colored + 20) {
        throw new Error(name + ' watercolor pooled while held still in ' + label + ': ' + JSON.stringify(hold));
      }
      if (tool === 'pen' && hold.during.colored > hold.before.colored + 18) {
        throw new Error(name + ' pen spread while held still in ' + label + ': ' + JSON.stringify(hold));
      }
      stayResults.push({
        tool, label,
        beforeMean: hold.before.mean,
        duringMean: hold.during.mean,
        afterColored: hold.after.colored,
        beforeColored: hold.before.colored,
        darkened
      });
    }
  }

  // Real strokes should still mark and stay inside neighboring zones.
  await page.click('[data-tool="pen"]');
  await stroke(page, 396, 396, 404, 404);
  const penMark = await samplePatch(page, 400, 400, 6);
  if (penMark.colored < 3) throw new Error(name + ' pen stay-in-lines left no mark');

  await page.click('[data-tool="watercolor"]');
  await stroke(page, 396, 164, 404, 168);
  const waterInside = await samplePatch(page, 400, 166, 4);
  const waterOutside = await samplePatch(page, 400, 8, 3);
  if (waterInside.colored < 2) throw new Error(name + ' stay watercolor missed diamond: ' + JSON.stringify(waterInside));
  if (waterOutside.paperRatio < 0.5 && waterOutside.colored > 4) {
    throw new Error(name + ' watercolor bled outside stay-in-lines: ' + JSON.stringify(waterOutside));
  }

  const shot = `${ART}/verify_${name}.png`;
  await page.screenshot({ path: shot, fullPage: false });
  if (errors.length) throw new Error(name + ' console errors:\n' + errors.join('\n'));
  await page.close();
  return { name, sketchFill, pencil1, pencil2, pencil3, waterCenter, waterEdge, stayCount: stayResults.length, penMark, waterInside, waterOutside, shot };
}

const srcIcon = hashFile('/agent/repos/Stillness/public/apple-touch-icon.png');
const docsIcon = hashFile('/agent/repos/Stillness/docs/apple-touch-icon.png');
if (srcIcon !== docsIcon) throw new Error('docs/apple-touch-icon.png does not match public icon');

const desktop = await checkViewport('desktop', { width: 1400, height: 900 });
const ipad = await checkViewport('ipad', { width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

console.log(JSON.stringify({ ok: true, desktop, ipad, icon: srcIcon }, null, 2));
await browser.close();
