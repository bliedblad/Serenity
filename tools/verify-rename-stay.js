import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Serenity/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate(() => localStorage.setItem('stillness-onboarded', '1'));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(700);
  return errors;
}

function viewPad(width) {
  const narrow = width <= 900;
  return { padX: narrow ? 24 : 40, padY: narrow ? 180 : 120 };
}

async function stroke(page, x1, y1, x2, y2) {
  const map = async (x, y) => page.evaluate((x, y) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    return { x: rect.left + cx + (x - 400) * zoom, y: rect.top + cy + (y - 400) * zoom };
  }, x, y);
  const a = await map(x1, y1);
  const b = await map(x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.mouse.up();
  await sleep(80);
}

async function regionCoverage(page, x, y, radius) {
  return page.evaluate((x, y, radius) => {
    const canvas = document.getElementById('canvas');
    const rect = canvas.getBoundingClientRect();
    const header = document.getElementById('toolbar').getBoundingClientRect();
    const footer = document.getElementById('color-dock').getBoundingClientRect();
    const cx = rect.width / 2, cy = (header.bottom + footer.top) / 2 - rect.top;
    const zoom = (parseFloat(document.getElementById('zoom-pct').textContent) || 100) / 100;
    const ctx = canvas.getContext('2d');
    let colored = 0, total = 0;
    for (let dy = -radius; dy <= radius; dy += 2) {
      for (let dx = -radius; dx <= radius; dx += 2) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const cssX = cx + (x + dx - 400) * zoom;
        const cssY = cy + (y + dy - 400) * zoom;
        const px = Math.round(cssX * (canvas.width / rect.width));
        const py = Math.round(cssY * (canvas.height / rect.height));
        if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
        const p = ctx.getImageData(px, py, 1, 1).data;
        total++;
        const paperish = p[0] > 235 && p[1] > 230 && p[2] > 220;
        const ink = p[0] < 70 && p[1] < 70 && p[2] < 90;
        if (!paperish && !ink) colored++;
      }
    }
    return { colored, total, ratio: total ? colored / total : 0 };
  }, x, y, radius);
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
  const ui = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('#toolbar [data-tool]')].map((b) => ({
      tool: b.dataset.tool,
      text: b.textContent.trim(),
      title: b.title,
      aria: b.getAttribute('aria-label')
    }));
    return {
      labels,
      texts: labels.map((l) => l.text),
      wash: [...document.querySelectorAll('#toolbar .tb')].some((b) => b.textContent.trim() === 'Wash'),
      fillStyles: [...document.querySelectorAll('[data-fill]')].map((b) => b.textContent.trim())
    };
  });
  const needed = ['Sketch', 'Pencil', 'Crayon', 'Watercolor', 'Brush'];
  for (const label of needed) {
    if (!ui.texts.includes(label)) throw new Error(name + ' missing tool label ' + label + ': ' + ui.texts.join(','));
  }
  if (ui.wash) throw new Error(name + ' still shows Wash');
  if (ui.fillStyles.join() !== 'Solid,Sketch,Crayon,Gradient') {
    throw new Error(name + ' fill styles: ' + ui.fillStyles.join());
  }

  await page.click('[data-tool="sketch"]');
  await page.click('#stay-lines');
  await page.click('#col-grid .swatch:nth-child(3)');

  const regions = [
    { name: 'inner-ring', x: 400, y: 355, r: 10 },
    { name: 'petal', x: 400, y: 312, r: 8 },
    { name: 'diamond', x: 400, y: 166, r: 12 },
    { name: 'outer-seg', x: 455, y: 78, r: 10 },
    { name: 'center', x: 400, y: 400, r: 8 }
  ];
  const coverage = [];
  for (const region of regions) {
    await stroke(page, region.x, region.y, region.x + 6, region.y + 3);
    const cov = await regionCoverage(page, region.x, region.y, region.r);
    coverage.push({ region: region.name, ...cov });
    if (cov.colored < 1) throw new Error(name + ' ' + region.name + ' stroke left no mark');
    if (cov.ratio > 0.72) {
      throw new Error(name + ' ' + region.name + ' looks filled rather than stroked: ' + JSON.stringify(cov));
    }
  }

  await page.click('[data-tool="pencil"]');
  await stroke(page, 430, 318, 436, 322);
  await page.click('[data-tool="crayon"]');
  await stroke(page, 370, 318, 376, 322);
  await page.click('[data-tool="watercolor"]');
  await stroke(page, 400, 250, 406, 254);
  await page.click('[data-tool="brush"]');
  await page.click('#stay-lines');
  await stroke(page, 400, 232, 406, 236);

  const shot = `${ART}/stay_${name}.png`;
  await page.screenshot({ path: shot });
  if (errors.length) throw new Error(name + ' console errors:\n' + errors.join('\n'));
  await page.close();
  return { name, ui, coverage, shot };
}

void viewPad;
const desktop = await checkViewport('desktop', { width: 1400, height: 900 });
const ipad = await checkViewport('ipad', { width: 1180, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

console.log(JSON.stringify({ ok: true, desktop, ipad }, null, 2));
await browser.close();
