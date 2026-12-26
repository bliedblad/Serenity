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

async function stroke(page, x1, y1, x2, y2) {
  const a = await mapPoint(page, x1, y1);
  const b = await mapPoint(page, x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 16 });
  await page.mouse.up();
  await sleep(120);
}

async function sample(page, x, y) {
  return page.evaluate((x, y) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    const cssX = cx + (x - 400) * zoom;
    const cssY = cy + (y - 400) * zoom;
    const px = Math.round(cssX * (canvas.width / rect.width));
    const py = Math.round(cssY * (canvas.height / rect.height));
    const p = canvas.getContext('2d').getImageData(px, py, 1, 1).data;
    return { r: p[0], g: p[1], b: p[2], a: p[3], lum: (p[0] + p[1] + p[2]) / 3 };
  }, x, y);
}

function paperish(p) {
  return p.r > 232 && p.g > 226 && p.b > 214;
}

async function strokeStats(page, x, y, radius) {
  return page.evaluate((x, y, radius) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    const ctx = canvas.getContext('2d');
    let colored = 0, total = 0, lumSum = 0, lumSq = 0, paper = 0;
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const cssX = cx + (x + dx - 400) * zoom;
        const cssY = cy + (y + dy - 400) * zoom;
        const px = Math.round(cssX * (canvas.width / rect.width));
        const py = Math.round(cssY * (canvas.height / rect.height));
        if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
        const p = ctx.getImageData(px, py, 1, 1).data;
        const lum = (p[0] + p[1] + p[2]) / 3;
        total++;
        lumSum += lum;
        lumSq += lum * lum;
        const paperish = p[0] > 232 && p[1] > 226 && p[2] > 214;
        const ink = p[0] < 70 && p[1] < 70 && p[2] < 90;
        if (paperish) paper++;
        if (!paperish && !ink) colored++;
      }
    }
    const mean = total ? lumSum / total : 0;
    const variance = total ? lumSq / total - mean * mean : 0;
    return { colored, total, paper, ratio: total ? colored / total : 0, mean, variance };
  }, x, y, radius);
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

async function inspectUI(page) {
  return page.evaluate(() => {
    const tools = [...document.querySelectorAll('#toolbar [data-tool]')].map((b) => ({
      id: b.dataset.tool,
      text: b.textContent.trim()
    }));
    const stay = document.getElementById('stay-toggle');
    const stylus = document.getElementById('stylus-toggle');
    const stayBox = stay.getBoundingClientRect();
    const stylusBox = stylus.getBoundingClientRect();
    const trayStay = !!document.querySelector('#mode-tray #stay-lines, #mode-tray #free-draw, #mode-tray #stylus-only');
    return {
      tools: tools.map((t) => t.text),
      toolIds: tools.map((t) => t.id),
      fillStyles: [...document.querySelectorAll('[data-fill]')].map((b) => b.textContent.trim()),
      stayLeft: stayBox.left,
      stayTop: stayBox.top,
      stylusRight: window.innerWidth - stylusBox.right,
      stylusTop: stylusBox.top,
      stayText: stay.textContent.replace(/\s+/g, ' ').trim(),
      stylusText: stylus.textContent.trim(),
      trayHasToggles: trayStay,
      swatches: document.querySelectorAll('#col-grid .swatch').length,
      themes: !!document.getElementById('themes-toggle'),
      wheel: !!document.getElementById('wheel-toggle'),
      music: !!document.getElementById('music-btn')
    };
  });
}

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  executablePath: '/usr/bin/google-chrome'
});

async function checkViewport(name, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const errors = await openApp(page);
  const ui = await inspectUI(page);
  const expected = ['Fill', 'Pen', 'Pencil', 'Watercolor', 'Eraser', 'Pick'];
  if (ui.tools.join() !== expected.join()) throw new Error(name + ' tools: ' + ui.tools.join());
  if (ui.toolIds.join() !== 'fill,pen,pencil,watercolor,eraser,eyedropper') {
    throw new Error(name + ' tool ids: ' + ui.toolIds.join());
  }
  if (ui.fillStyles.join() !== 'Solid,Sketch,Crayon,Gradient') {
    throw new Error(name + ' fill styles: ' + ui.fillStyles.join());
  }
  if (ui.stayLeft > 40 || ui.stayTop > 40) throw new Error(name + ' stay toggle not top-left: ' + JSON.stringify(ui));
  if (ui.stylusRight > 40 || ui.stylusTop > 40) throw new Error(name + ' stylus toggle not top-right: ' + JSON.stringify(ui));
  if (ui.trayHasToggles) throw new Error(name + ' stay/stylus still in mode tray');
  if (ui.swatches !== 15 || !ui.themes || !ui.wheel || !ui.music) {
    throw new Error(name + ' missing palette/music: ' + JSON.stringify(ui));
  }

  await page.click('[data-tool="fill"]');
  await page.click('[data-fill="sketch"]');
  await page.click('#col-grid .swatch:nth-child(6)');
  const sketchPt = await mapPoint(page, 400, 250);
  await page.mouse.click(sketchPt.x, sketchPt.y);
  await sleep(200);
  const sketchFill = await sample(page, 400, 250);
  if (paperish(sketchFill)) throw new Error(name + ' sketch fill left paper: ' + JSON.stringify(sketchFill));

  await page.click('[data-fill="crayon"]');
  const crayonPt = await mapPoint(page, 400, 312);
  await page.mouse.click(crayonPt.x, crayonPt.y);
  await sleep(200);
  const crayonFill = await sample(page, 400, 312);
  if (paperish(crayonFill)) throw new Error(name + ' crayon fill left paper: ' + JSON.stringify(crayonFill));

  await page.click('#stay-lines');
  await page.click('#col-grid .swatch:nth-child(6)');
  await page.click('[data-tool="pen"]');
  await stroke(page, 394, 396, 410, 404);
  const penStay = await strokeStats(page, 400, 400, 8);
  if (penStay.colored < 4) throw new Error(name + ' pen stay-in-lines left no mark: ' + JSON.stringify(penStay));

  await page.click('[data-tool="pencil"]');
  await stroke(page, 424, 316, 438, 324);
  const pencil1 = await strokeStats(page, 430, 318, 7);
  await stroke(page, 424, 316, 438, 324);
  const pencil2 = await strokeStats(page, 430, 318, 7);
  if (pencil1.colored < 2) throw new Error(name + ' pencil stay-in-lines left no mark: ' + JSON.stringify(pencil1));
  if (pencil2.mean > pencil1.mean + 4) {
    throw new Error(name + ' pencil did not darken on layer: ' + JSON.stringify({ pencil1, pencil2 }));
  }
  if (pencil1.colored < 2) {
    throw new Error(name + ' pencil stay-in-lines looks empty: ' + JSON.stringify(pencil1));
  }

  await page.click('[data-tool="watercolor"]');
  await stroke(page, 362, 316, 384, 326);
  const water = await strokeStats(page, 372, 320, 8);
  if (water.colored < 4) throw new Error(name + ' watercolor left no wash: ' + JSON.stringify(water));
  if (water.variance > pencil1.variance && water.paper < 2) {
    throw new Error(name + ' watercolor is not distinct from dry pencil: ' + JSON.stringify({ water, pencil1 }));
  }

  const stayShot = `${ART}/stay_media_${name}.png`;
  await page.screenshot({ path: stayShot, fullPage: false });

  await page.click('#free-draw');
  await page.click('[data-tool="pen"]');
  await stroke(page, 80, 80, 120, 110);
  const freePen = await sample(page, 100, 95);
  if (paperish(freePen)) throw new Error(name + ' free-draw pen left no mark: ' + JSON.stringify(freePen));

  await page.click('#stay-lines');
  await page.click('[data-tool="watercolor"]');
  await stroke(page, 400, 166, 408, 170);
  const waterInside = await sample(page, 400, 166);
  const waterOutside = await sample(page, 400, 8);
  if (paperish(waterInside)) throw new Error(name + ' stay watercolor missed region');
  if (!(paperish(waterOutside) || waterOutside.a < 8)) {
    throw new Error(name + ' watercolor bled outside stay-in-lines: ' + JSON.stringify(waterOutside));
  }

  const shot = `${ART}/stillness_${name}.png`;
  await page.screenshot({ path: shot, fullPage: false });
  if (errors.length) throw new Error(name + ' console errors:\n' + errors.join('\n'));
  await page.close();
  return { name, ui, sketchFill, crayonFill, penStay, pencil1, pencil2, water, freePen, waterInside, waterOutside, shot, stayShot };
}

void viewPad;
const desktop = await checkViewport('desktop', { width: 1400, height: 900 });
const ipadLand = await checkViewport('ipad_landscape', { width: 1180, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const ipadPort = await checkViewport('ipad_portrait', { width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

console.log(JSON.stringify({ ok: true, desktop, ipadLand, ipadPort }, null, 2));
await browser.close();
