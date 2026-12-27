import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:5173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runViewport(browser, name, viewport, shots) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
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
    const zoomBtn = document.getElementById('zoom-btn');
    const zoom = zoomBtn.getBoundingClientRect();
    const fly = document.getElementById('zoom-control');
    const flyStyle = getComputedStyle(fly);
    const header = document.getElementById('toolbar');
    return {
      themeLabel: (() => {
        const label = document.getElementById('themes-btn-label');
        if (!label || getComputedStyle(label).display === 'none') return '';
        return label.textContent.trim();
      })(),
      themeAria: document.getElementById('themes-toggle').getAttribute('aria-label'),
      themeIcon: !!document.querySelector('#themes-toggle svg'),
      zoomHidden: fly.hidden,
      zoomDisplay: flyStyle.display,
      zoomOverCanvas: !fly.hidden && fly.getBoundingClientRect().height > 0,
      hasZoomIcon: !!zoomBtn.querySelector('svg circle'),
      order: tool.right <= picker.left + 1 && picker.right <= themes.left + 1,
      zoomOnCanvas: zoom.top < dock.top - 4 && zoom.left > window.innerWidth / 2 && zoom.right <= window.innerWidth - 8,
      leftGap: cluster.left - dock.left,
      rightGap: dock.right - cluster.right,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1
        || document.body.scrollWidth > window.innerWidth + 1,
      clipped: [tool, picker, themes, zoom].some((r) => r.left < -1 || r.right > window.innerWidth + 1 || r.width < 8 || r.height < 8),
      toolMid: tool.top + tool.height / 2,
      themeMid: themes.top + themes.height / 2,
      dockMid: dock.top + dock.height / 2,
      headerLabels: [...header.querySelectorAll('.act span')].every((el) => getComputedStyle(el).display !== 'none' && el.textContent.trim()),
      headerOrder: [...header.querySelectorAll('.act')].map((b) => b.id).join(),
      swatchCount: document.querySelectorAll('#col-grid .swatch').length
    };
  });

  const landscapeLabels = viewport.width >= 900 && viewport.width > viewport.height;
  if (landscapeLabels) {
    assert(/color theme/i.test(layout.themeLabel) && layout.themeIcon && layout.themeAria === 'Color Theme', name + ' landscape theme button is missing Color Theme: ' + JSON.stringify(layout));
  } else {
    assert(!layout.themeLabel && layout.themeIcon && layout.themeAria === 'Color Theme', name + ' theme button is not the palette icon: ' + JSON.stringify(layout));
  }
  assert(layout.zoomHidden && layout.zoomDisplay === 'none', name + ' zoom fly-out is visible over the canvas');
  assert(!layout.zoomOverCanvas, name + ' floating zoom pill still sits over the canvas');
  assert(layout.hasZoomIcon, name + ' Zoom button missing magnifying-glass icon');
  assert(layout.order && layout.zoomOnCanvas, name + ' footer/zoom layout is wrong: ' + JSON.stringify(layout));
  assert(layout.leftGap >= 8 && layout.rightGap >= 8, name + ' footer too close to edges: ' + JSON.stringify(layout));
  assert(!layout.overflowX, name + ' horizontal overflow');
  assert(!layout.clipped, name + ' footer controls clipped');
  assert(Math.abs(layout.toolMid - layout.dockMid) < 6, name + ' tool button not vertically centered');
  assert(Math.abs(layout.themeMid - layout.dockMid) < 6, name + ' theme button not vertically centered');
  assert(layout.headerLabels, name + ' header labels missing');
  assert(layout.headerOrder === 'file-btn,undo-btn,redo-btn,history-btn,clear-btn,patterns-btn,settings-btn', name + ' header order: ' + layout.headerOrder);
  assert(layout.swatchCount === 15, name + ' expected 15 swatches');

  if (shots && shots.bar) await page.screenshot({ path: ART + '/' + shots.bar });

  await page.click('#themes-toggle');
  await page.waitForSelector('#themes-pop:not([hidden])');
  const themeOpen = await page.evaluate(() => {
    const pop = document.getElementById('themes-pop').getBoundingClientRect();
    const zoom = document.getElementById('zoom-control');
    const zoomBox = zoom.hidden ? null : zoom.getBoundingClientRect();
    const canvas = document.getElementById('canvas').getBoundingClientRect();
    return {
      hidden: document.getElementById('themes-pop').hidden,
      zoomHidden: zoom.hidden,
      overlapZoom: zoomBox ? !(zoomBox.right <= pop.left || zoomBox.left >= pop.right || zoomBox.bottom <= pop.top || zoomBox.top >= pop.bottom) : false,
      onCanvas: pop.bottom > canvas.top && pop.top < canvas.bottom,
      radius: getComputedStyle(document.getElementById('themes-pop')).borderRadius
    };
  });
  assert(!themeOpen.hidden, name + ' Theme fly-out did not open');
  assert(themeOpen.zoomHidden, name + ' zoom fly-out stayed open over the Theme fly-out');
  assert(!themeOpen.overlapZoom, name + ' zoom overlay overlaps the Theme fly-out');
  if (shots && shots.theme) await page.screenshot({ path: ART + '/' + shots.theme });
  await page.click('#themes-toggle');
  await sleep(80);

  await page.click('#tool-btn');
  await page.waitForSelector('#tool-flyout:not([hidden])');
  await page.click('#zoom-btn');
  await page.waitForSelector('#zoom-control:not([hidden])');
  const afterZoom = await page.evaluate(() => ({
    toolHidden: document.getElementById('tool-flyout').hidden,
    themeHidden: document.getElementById('themes-pop').hidden,
    zoomHidden: document.getElementById('zoom-control').hidden,
    pct: document.getElementById('zoom-pct').textContent.trim(),
    fit: document.getElementById('zoom-fit').textContent.trim(),
    minus: !!document.querySelector('#zoom-out svg'),
    plus: !!document.querySelector('#zoom-in svg'),
    radius: getComputedStyle(document.getElementById('zoom-control')).borderRadius,
    shadow: getComputedStyle(document.getElementById('zoom-control')).boxShadow,
    above: (() => {
      const fly = document.getElementById('zoom-control').getBoundingClientRect();
      const btn = document.getElementById('zoom-btn').getBoundingClientRect();
      return fly.bottom <= btn.top + 2;
    })()
  }));
  assert(afterZoom.toolHidden, name + ' opening Zoom did not close the Tool fly-out');
  assert(afterZoom.themeHidden, name + ' opening Zoom did not close the Theme fly-out');
  assert(!afterZoom.zoomHidden, name + ' Zoom fly-out did not open');
  assert(afterZoom.above, name + ' Zoom fly-out is not anchored above the Zoom button');
  assert(/%$/.test(afterZoom.pct), name + ' live zoom percentage missing: ' + afterZoom.pct);
  assert(afterZoom.fit === 'Fit', name + ' Fit button missing: ' + afterZoom.fit);
  assert(afterZoom.minus && afterZoom.plus, name + ' zoom in/out controls missing');
  assert(afterZoom.radius === '14px', name + ' Zoom fly-out radius: ' + afterZoom.radius);

  const startPct = afterZoom.pct;
  await page.click('#zoom-in');
  await sleep(60);
  const zoomedIn = await page.$eval('#zoom-pct', (el) => el.textContent.trim());
  assert(zoomedIn !== startPct, name + ' zoom in did not change percentage: ' + zoomedIn);
  await page.click('#zoom-out');
  await sleep(60);
  const zoomedOut = await page.$eval('#zoom-pct', (el) => el.textContent.trim());
  assert(zoomedOut === startPct, name + ' zoom out did not restore percentage: ' + zoomedOut + ' vs ' + startPct);
  await page.click('#zoom-in');
  await sleep(40);
  await page.click('#zoom-fit');
  await sleep(60);
  const fitted = await page.$eval('#zoom-pct', (el) => el.textContent.trim());
  assert(fitted === startPct, name + ' Fit did not restore the fitted zoom: ' + fitted + ' vs ' + startPct);
  const stillOpen = await page.$eval('#zoom-control', (el) => !el.hidden);
  assert(stillOpen, name + ' Zoom fly-out closed while using zoom controls');
  if (shots && shots.zoom) await page.screenshot({ path: ART + '/' + shots.zoom });

  await page.click('#settings-btn');
  await page.waitForSelector('#settings-pop:not([hidden])');
  const settingsClosedZoom = await page.$eval('#zoom-control', (el) => el.hidden);
  assert(settingsClosedZoom, name + ' opening Settings did not close Zoom');
  await page.keyboard.press('Escape');
  await sleep(60);

  await page.click('#zoom-btn');
  await page.waitForSelector('#zoom-control:not([hidden])');
  const canvas = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(canvas.x, canvas.y);
  await sleep(120);
  const dismissed = await page.$eval('#zoom-control', (el) => el.hidden);
  assert(dismissed, name + ' drawing/tapping the canvas did not dismiss Zoom');

  await page.click('#zoom-btn');
  await page.waitForSelector('#zoom-control:not([hidden])');
  await page.mouse.click(24, 120);
  await sleep(120);
  const outside = await page.$eval('#zoom-control', (el) => el.hidden);
  assert(outside, name + ' tapping outside did not dismiss Zoom');

  assert(errors.length === 0, name + ' console errors: ' + errors.join(' | '));
  await page.close();
  return layout;
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  await runViewport(browser, 'desktop', { width: 1280, height: 800, deviceScaleFactor: 1 }, {
    bar: 'desktop_footer_theme_zoom.png',
    theme: 'desktop_theme_flyout_unobstructed.png',
    zoom: 'desktop_zoom_flyout_open.png'
  });
  await runViewport(browser, 'ipad-landscape', { width: 1024, height: 768, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-portrait', { width: 768, height: 1024, deviceScaleFactor: 1 }, {
    bar: 'ipad_portrait_footer_theme_zoom.png',
    theme: 'ipad_portrait_theme_flyout_unobstructed.png',
    zoom: 'ipad_portrait_zoom_flyout_open.png'
  });
  console.log('zoom fly-out verification passed');
} finally {
  await browser.close();
}
