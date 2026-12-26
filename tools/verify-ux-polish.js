import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function waitReady(page) {
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 20000 });
  await sleep(400);
}

async function zoomLayout(page) {
  return page.evaluate(() => {
    const zoom = document.getElementById('zoom-btn').getBoundingClientRect();
    const dock = document.getElementById('color-dock').getBoundingClientRect();
    const vis = window.visualViewport;
    const vw = vis ? vis.width : window.innerWidth;
    const vh = vis ? vis.height : window.innerHeight;
    const vLeft = vis ? vis.offsetLeft : 0;
    const vTop = vis ? vis.offsetTop : 0;
    return {
      zoom: { top: zoom.top, left: zoom.left, right: zoom.right, bottom: zoom.bottom, width: zoom.width, height: zoom.height },
      dockTop: dock.top,
      aboveDock: zoom.bottom <= dock.top - 8,
      inViewport: zoom.left >= vLeft - 1 && zoom.top >= vTop - 1 && zoom.right <= vLeft + vw + 1 && zoom.bottom <= vTop + vh + 1,
      clearDisabled: document.getElementById('clear-btn').disabled
    };
  });
}

async function clickCanvasCenter(page) {
  const canvas = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(canvas.x, canvas.y);
}

async function openPatterns(page) {
  const hidden = await page.$eval('#patterns-pop', (el) => el.hidden);
  if (hidden) await page.click('#patterns-btn');
  await page.waitForSelector('#patterns-pop:not([hidden])');
}

async function confirmVisible(page) {
  return page.$eval('#confirm-backdrop', (el) => !el.hidden);
}

async function runViewport(browser, name, viewport) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.setViewport(viewport);
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await waitReady(page);

  const fresh = await zoomLayout(page);
  assert(fresh.clearDisabled, name + ' Clear should start disabled');
  assert(fresh.aboveDock, name + ' Zoom button is not above the color dock on load: ' + JSON.stringify(fresh));
  assert(fresh.inViewport, name + ' Zoom button is clipped on load: ' + JSON.stringify(fresh));
  await page.screenshot({ path: ART + '/ux-' + name + '-fresh.png' });

  await openPatterns(page);
  const patternCount = await page.$$eval('#pat-grid .pbtn', (els) => els.length);
  assert(patternCount === 14, name + ' expected 14 patterns, got ' + patternCount);
  await page.$$eval('#pat-grid .pbtn', (els) => els[1].click());
  await sleep(250);
  assert(!(await confirmVisible(page)), name + ' blank canvas still asked to confirm a pattern switch');
  const floralActive = await page.$eval('#pat-grid .pbtn:nth-child(2)', (el) => el.classList.contains('active'));
  assert(floralActive, name + ' blank canvas did not switch to Floral immediately');
  const patternsClosed = await page.$eval('#patterns-pop', (el) => el.hidden);
  assert(patternsClosed, name + ' Patterns panel stayed open after a blank switch');
  const floralBlankClear = await page.$eval('#clear-btn', (el) => el.disabled);
  assert(floralBlankClear, name + ' Clear enabled on a blank Floral page');

  await clickCanvasCenter(page);
  await sleep(180);
  const afterFill = await page.$eval('#clear-btn', (el) => el.disabled);
  assert(!afterFill, name + ' Clear stayed disabled after coloring');

  await openPatterns(page);
  await page.$$eval('#pat-grid .pbtn', (els) => els[2].click());
  await page.waitForSelector('#confirm-backdrop:not([hidden])');
  assert(await confirmVisible(page), name + ' dirty canvas did not confirm a pattern switch');
  await page.click('#confirm-cancel');
  await sleep(80);

  await page.click('#undo-btn');
  await sleep(150);
  const afterUndo = await page.$eval('#clear-btn', (el) => el.disabled);
  assert(afterUndo, name + ' Clear stayed enabled after undoing back to blank');

  await clickCanvasCenter(page);
  await sleep(150);
  await page.click('#clear-btn');
  await page.waitForSelector('#confirm-backdrop:not([hidden])');
  await page.click('#confirm-ok');
  await sleep(150);
  const afterClear = await page.$eval('#clear-btn', (el) => el.disabled);
  assert(afterClear, name + ' Clear stayed enabled after clearing');

  await page.setViewport({ width: viewport.height, height: viewport.width, deviceScaleFactor: viewport.deviceScaleFactor || 1 });
  await sleep(350);
  const rotated = await zoomLayout(page);
  assert(rotated.aboveDock, name + ' Zoom button is not above the color dock after orientation switch: ' + JSON.stringify(rotated));
  assert(rotated.inViewport, name + ' Zoom button is clipped after orientation switch: ' + JSON.stringify(rotated));

  await page.setViewport(viewport);
  await sleep(350);
  const restored = await zoomLayout(page);
  assert(restored.aboveDock, name + ' Zoom button is not above the color dock after resize: ' + JSON.stringify(restored));
  assert(restored.inViewport, name + ' Zoom button is clipped after resize: ' + JSON.stringify(restored));
  await page.screenshot({ path: ART + '/ux-' + name + '-zoom.png' });

  await openPatterns(page);
  const beforeSpiro = await page.evaluate(() => document.querySelector('#pat-grid .pbtn:last-child').textContent);
  assert(beforeSpiro === 'Spirograph', name + ' Spirograph button missing');
  await page.$$eval('#pat-grid .pbtn', (els) => els[els.length - 1].click());
  await sleep(300);
  assert(!(await confirmVisible(page)), name + ' blank Spirograph asked for confirmation');
  const spiroActive = await page.$eval('#pat-grid .pbtn:last-child', (el) => el.classList.contains('active'));
  assert(spiroActive, name + ' Spirograph did not become active');
  await page.screenshot({ path: ART + '/ux-' + name + '-spirograph.png' });

  assert(errors.length === 0, name + ' console errors: ' + errors.join(' | '));
  await page.close();
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  await runViewport(browser, 'desktop', { width: 1280, height: 800, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-portrait', { width: 768, height: 1024, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-landscape', { width: 1024, height: 768, deviceScaleFactor: 1 });
  console.log('ux polish verification passed');
} finally {
  await browser.close();
}
