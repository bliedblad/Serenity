import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function openFlyout(page) {
  const hidden = await page.$eval('#tool-flyout', (el) => el.hidden);
  if (hidden) await page.click('#tool-btn');
  await page.waitForSelector('#tool-flyout:not([hidden])');
}

async function closeFlyout(page) {
  const hidden = await page.$eval('#tool-flyout', (el) => el.hidden);
  if (!hidden) await page.click('#tool-btn');
  await sleep(80);
}

async function clickCanvasCenter(page) {
  const box = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
}

async function sampleAroundCenter(page, spread) {
  return page.evaluate((spread) => {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const cx = Math.round(canvas.width / 2);
    const cy = Math.round(canvas.height / 2);
    const d = spread || 3;
    const pts = [[cx, cy], [cx - d, cy], [cx + d, cy], [cx, cy - d], [cx, cy + d]];
    return pts.map(([x, y]) => {
      const p = ctx.getImageData(x, y, 1, 1).data;
      return { r: p[0], g: p[1], b: p[2] };
    });
  }, spread);
}

function hexOf(elBg) {
  return String(elBg || '').replace(/\s/g, '').toLowerCase();
}

async function stopColors(page) {
  return page.evaluate(() => ({
    start: document.getElementById('gc1').style.background,
    end: document.getElementById('gc2').style.background,
    startArmed: document.getElementById('gc1').classList.contains('active'),
    endArmed: document.getElementById('gc2').classList.contains('active'),
    flyOpen: !document.getElementById('tool-flyout').hidden,
    hint: document.getElementById('grad-hint').textContent
  }));
}

function colorsClose(a, b, tol = 28) {
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) <= tol;
}

function isSolid(samples) {
  return samples.every((p) => colorsClose(p, samples[0], 18));
}

function isGradient(samples) {
  return samples.some((p) => !colorsClose(p, samples[0], 24));
}

async function runViewport(browser, name, viewport, shots) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(500);

  const layout = await page.evaluate(() => {
    const dock = document.getElementById('color-dock').getBoundingClientRect();
    const cluster = document.querySelector('.palette-cluster').getBoundingClientRect();
    const tool = document.getElementById('tool-btn').getBoundingClientRect();
    const picker = document.getElementById('wheel-toggle').getBoundingClientRect();
    const themes = document.getElementById('themes-toggle').getBoundingClientRect();
    const swatch = document.querySelector('#col-grid .swatch').getBoundingClientRect();
    const icon = document.getElementById('tool-btn-icon').getBoundingClientRect();
    const label = document.getElementById('tool-btn-label').getBoundingClientRect();
    return {
      dockH: dock.height,
      leftGap: cluster.left - dock.left,
      rightGap: dock.right - cluster.right,
      toolH: tool.height,
      swatchH: swatch.height,
      toolHorizontal: getComputedStyle(document.getElementById('tool-btn-label')).display === 'none' || label.left >= icon.right - 1,
      themesGap: themes.left - picker.right,
      toolMid: tool.top + tool.height / 2,
      themeMid: themes.top + themes.height / 2,
      dockMid: dock.top + dock.height / 2,
      themesLabel: (() => {
        const label = document.getElementById('themes-btn-label');
        if (!label || getComputedStyle(label).display === 'none') return '';
        return label.textContent.trim();
      })(),
      themesIcon: !!document.querySelector('#themes-toggle svg'),
      themesAria: document.getElementById('themes-toggle').getAttribute('aria-label'),
      zoomOnCanvas: (() => {
        const zoom = document.getElementById('zoom-btn').getBoundingClientRect();
        return zoom.top < dock.top - 4 && zoom.left > window.innerWidth / 2;
      })(),
      zoomHidden: document.getElementById('zoom-control').hidden,
      nameRow: !!document.getElementById('color-name'),
      fillModes: document.querySelectorAll('[data-fill]').length
    };
  });
  const landscapeLabels = viewport.width >= 900 && viewport.width > viewport.height;
  assert(layout.toolHorizontal, name + ' tool label is not beside the icon');
  assert(layout.toolH <= 42 && layout.toolH >= 38, name + ' tool button height is wrong: ' + JSON.stringify(layout));
  assert(layout.themesGap >= 0, name + ' THEME gap from wheel: ' + layout.themesGap);
  if (landscapeLabels) {
    assert(/color theme/i.test(layout.themesLabel) && layout.themesIcon && layout.themesAria === 'Color Theme', name + ' landscape theme button is missing Color Theme: ' + JSON.stringify(layout));
  } else {
    assert(!layout.themesLabel && layout.themesIcon && layout.themesAria === 'Color Theme', name + ' theme button is not the palette icon: ' + JSON.stringify(layout));
  }
  assert(layout.zoomOnCanvas, name + ' Zoom button is not on the canvas');
  assert(layout.zoomHidden, name + ' zoom fly-out is visible before the Zoom button is tapped');
  assert(Math.abs(layout.toolMid - layout.dockMid) < 6, name + ' tool button not vertically centered');
  assert(Math.abs(layout.themeMid - layout.dockMid) < 6, name + ' theme button not vertically centered');
  assert(!layout.nameRow, name + ' static color name still present');
  assert(layout.fillModes === 0, name + ' fill mode buttons still present');

  await page.click('#col-grid .swatch:nth-child(2)');
  await sleep(60);
  const balloon = await page.evaluate(() => ({
    show: document.getElementById('toast').classList.contains('show'),
    text: document.getElementById('toast').textContent.trim()
  }));
  assert(balloon.show && /gamboge/i.test(balloon.text), name + ' color balloon: ' + JSON.stringify(balloon));
  if (shots) await page.screenshot({ path: ART + '/' + shots.bar });

  await openFlyout(page);
  const fillOpen = await page.evaluate(() => ({
    sketch: !!document.querySelector('[data-fill="sketch"]'),
    crayon: !!document.querySelector('[data-fill="crayon"]'),
    solid: !!document.querySelector('[data-fill="solid"]'),
    gradientBtn: !!document.querySelector('[data-fill="gradient"]'),
    start: !!document.getElementById('gc1'),
    end: !!document.getElementById('gc2'),
    preview: getComputedStyle(document.getElementById('grad-preview')).display !== 'none',
    startArmed: document.getElementById('gc1').classList.contains('active'),
    endArmed: document.getElementById('gc2').classList.contains('active')
  }));
  assert(!fillOpen.sketch && !fillOpen.crayon && !fillOpen.solid && !fillOpen.gradientBtn, name + ' Fill fly-out still has mode buttons');
  assert(fillOpen.start && fillOpen.end && fillOpen.preview, name + ' Fill fly-out missing gradient options');
  assert(!fillOpen.startArmed && !fillOpen.endArmed, name + ' a gradient stop was armed on open');

  await page.click('#gc1');
  const armed = await stopColors(page);
  assert(armed.startArmed && !armed.endArmed, name + ' Start stop did not arm');
  assert(/start/i.test(armed.hint), name + ' Start hint missing: ' + armed.hint);
  if (shots) await page.screenshot({ path: ART + '/' + shots.flyout });

  await page.click('#col-grid .swatch:nth-child(3)');
  await sleep(60);
  const afterStart = await stopColors(page);
  assert(afterStart.flyOpen, name + ' picking a color closed the Fill fly-out');
  assert(hexOf(afterStart.start) !== hexOf(afterStart.end), name + ' Start color pick also changed End');

  await page.click('#gc2');
  await page.click('#col-grid .swatch:nth-child(6)');
  await sleep(60);
  const afterEnd = await stopColors(page);
  assert(afterEnd.flyOpen, name + ' picking End color closed the Fill fly-out');
  assert(afterEnd.endArmed && !afterEnd.startArmed, name + ' End stop did not stay armed');
  assert(hexOf(afterEnd.start) !== hexOf(afterEnd.end), name + ' End color pick collapsed the gradient');

  await clickCanvasCenter(page);
  await sleep(120);
  const closedAfterCanvas = await page.$eval('#tool-flyout', (el) => el.hidden);
  assert(closedAfterCanvas, name + ' canvas tap did not close fly-out');
  await clickCanvasCenter(page);
  await sleep(180);
  const gradientSamples = await sampleAroundCenter(page, 10);
  assert(isGradient(gradientSamples), name + ' two-color fill was not a gradient: ' + JSON.stringify(gradientSamples));

  await page.click('#col-grid .swatch:nth-child(8)');
  await sleep(80);
  await openFlyout(page);
  const afterClosedPick = await stopColors(page);
  assert(hexOf(afterClosedPick.start) === hexOf(afterClosedPick.end), name + ' closed-bar color pick did not make a solid fill: ' + JSON.stringify(afterClosedPick));
  await closeFlyout(page);
  await clickCanvasCenter(page);
  await sleep(180);
  const solidSamples = await sampleAroundCenter(page, 3);
  assert(isSolid(solidSamples), name + ' closed-bar fill was not solid: ' + JSON.stringify(solidSamples));
  assert(solidSamples[0].r + solidSamples[0].g + solidSamples[0].b < 720, name + ' closed-bar fill left the region unpainted: ' + JSON.stringify(solidSamples[0]));

  await page.close();
  return layout;
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  await runViewport(browser, 'desktop', { width: 1280, height: 800, deviceScaleFactor: 1 }, {
    bar: 'desktop_short_bar_color_balloon.png',
    flyout: 'desktop_fill_gradient_flyout_start_selected.png'
  });
  await runViewport(browser, 'ipad-landscape', { width: 1024, height: 768, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-portrait', { width: 768, height: 1024, deviceScaleFactor: 1 }, {
    bar: 'ipad_portrait_short_bar_color_balloon.png',
    flyout: 'ipad_portrait_fill_gradient_flyout_start_selected.png'
  });
  console.log('fill and toolbar verification passed');
} finally {
  await browser.close();
}
