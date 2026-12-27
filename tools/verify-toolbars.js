import puppeteer from 'puppeteer';
import fs from 'fs';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Serenity/';
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function layout(page) {
  return page.evaluate(() => {
    const header = document.getElementById('toolbar');
    const dock = document.getElementById('color-dock');
    const toolBtn = document.getElementById('tool-btn');
    const swatches = [...document.querySelectorAll('#col-grid .swatch')];
    const picker = document.getElementById('color-native');
    const themes = document.getElementById('themes-toggle');
    const zoomBtn = document.getElementById('zoom-btn');
    const hr = header.getBoundingClientRect();
    const dr = dock.getBoundingClientRect();
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1
      || document.body.scrollWidth > window.innerWidth + 1;
    const clipped = [toolBtn, picker, themes, zoomBtn, ...swatches].some((el) => {
      if (!el) return true;
      const r = el.getBoundingClientRect();
      return r.left < -1 || r.right > window.innerWidth + 1 || r.width < 8 || r.height < 8;
    });
    return {
      headerTools: [...document.querySelectorAll('#toolbar [data-tool]')].map((b) => b.dataset.tool),
      headerWidth: hr.width,
      dockWidth: dr.width,
      dockLeft: dr.left,
      dockBottom: window.innerHeight - dr.bottom,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      swatchCount: swatches.length,
      hasPicker: !!picker,
      hasThemes: !!themes,
      toolBtnLeft: toolBtn.getBoundingClientRect().left,
      firstSwatchLeft: swatches[0] ? swatches[0].getBoundingClientRect().left : 0,
      overflowX,
      clipped,
      hamburger: !!document.getElementById('hamburger-btn'),
      sidebar: !!document.getElementById('sidebar'),
      actions: ['file-btn', 'undo-btn', 'redo-btn', 'history-btn', 'clear-btn', 'patterns-btn', 'settings-btn'].every((id) => !!document.getElementById(id)),
      headerOrder: [...document.querySelectorAll('#toolbar .header-actions .act')].map((b) => b.id).join(),
      fileLabel: (document.querySelector('#file-btn span') || {}).textContent,
      fileIcon: !!document.querySelector('#file-btn svg path'),
      patternsIcon: !!document.querySelector('#patterns-btn svg') && !document.querySelector('#patterns-btn img'),
      oldMenus: !!document.getElementById('export-btn') || !!document.getElementById('save-btn') || !!document.getElementById('export-pop') || !!document.getElementById('save-pop'),
      stayInSettings: !!document.querySelector('#settings-pop #stay-lines'),
      headerOverflow: (() => {
        const header = document.getElementById('toolbar');
        return header.scrollWidth > header.clientWidth + 1;
      })()
    };
  });
}

async function openFlyout(page) {
  const hidden = await page.$eval('#tool-flyout', (el) => el.hidden);
  if (hidden) await page.click('#tool-btn');
  await page.waitForSelector('#tool-flyout:not([hidden])');
}

async function pickTool(page, tool) {
  await openFlyout(page);
  await page.click('#tool-flyout [data-tool="' + tool + '"]');
  await sleep(80);
}

async function clickCanvasCenter(page) {
  const box = await page.$eval('#canvas', (c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
}

async function sampleCenter(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const x = Math.round(canvas.width / 2);
    const y = Math.round(canvas.height / 2);
    const p = ctx.getImageData(x, y, 1, 1).data;
    return { r: p[0], g: p[1], b: p[2] };
  });
}

async function runViewport(browser, name, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !document.getElementById('stillness_loading'), { timeout: 15000 });
  await sleep(400);

  const ui = await layout(page);
  assert(ui.headerTools.length === 0, name + ' drawing tools still in header: ' + ui.headerTools.join());
  assert(Math.abs(ui.dockWidth - ui.viewport.w) < 2, name + ' bottom bar is not full width: ' + JSON.stringify(ui));
  assert(ui.dockLeft <= 1, name + ' bottom bar is not flush left');
  assert(ui.swatchCount === 15, name + ' expected 15 swatches, got ' + ui.swatchCount);
  assert(ui.hasPicker && ui.hasThemes, name + ' missing picker or Themes');
  assert(ui.toolBtnLeft < ui.firstSwatchLeft, name + ' tool button is not left of colors');
  const footer = await page.evaluate(() => {
    const dock = document.getElementById('color-dock').getBoundingClientRect();
    const tool = document.getElementById('tool-btn').getBoundingClientRect();
    const picker = document.getElementById('wheel-toggle').getBoundingClientRect();
    const themes = document.getElementById('themes-toggle').getBoundingClientRect();
    const zoomBtn = document.getElementById('zoom-btn').getBoundingClientRect();
    const cluster = document.querySelector('.palette-cluster').getBoundingClientRect();
    const swatch = document.querySelector('#col-grid .swatch').getBoundingClientRect();
    const label = document.getElementById('tool-btn-label');
    const icon = document.getElementById('tool-btn-icon').getBoundingClientRect();
    const nameRow = document.getElementById('color-name');
    const well = document.querySelector('.well');
    const leftGap = cluster.left - dock.left;
    const rightGap = dock.right - cluster.right;
    return {
      swatchFit: [...document.querySelectorAll('#col-grid .swatch')].every((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= tool.right - 1 && r.right <= picker.left + 1 && r.width >= 20;
      }),
      themesBesideWheel: themes.left >= picker.right - 1,
      zoomOnCanvas: zoomBtn.top < dock.top - 4 && zoomBtn.right <= window.innerWidth - 8 && zoomBtn.left > window.innerWidth / 2,
      themesLabel: (() => {
        const label = document.getElementById('themes-btn-label');
        if (!label || getComputedStyle(label).display === 'none') return '';
        return label.textContent.trim();
      })(),
      themesIcon: !!document.querySelector('#themes-toggle svg'),
      themesAria: document.getElementById('themes-toggle').getAttribute('aria-label'),
      toolHorizontal: getComputedStyle(label).display === 'none' || label.getBoundingClientRect().left >= icon.right - 1,
      toolSlightlyTaller: tool.height <= 42 && tool.height >= 38,
      noStaticName: !nameRow && !well,
      centered: Math.abs((document.querySelector('.palette-row').getBoundingClientRect().left + document.querySelector('.palette-row').getBoundingClientRect().right) / 2 - (dock.left + dock.right) / 2) < 8,
      leftGap,
      rightGap,
      toolCenterY: tool.top + tool.height / 2,
      themeCenterY: themes.top + themes.height / 2,
      zoomCenterY: zoomBtn.top + zoomBtn.height / 2,
      dockCenterY: dock.top + dock.height / 2,
      dockHeight: dock.height
    };
  });
  assert(footer.swatchFit, name + ' pigment swatches overlap the tool button or picker');
  assert(footer.themesBesideWheel, name + ' Theme icon is not beside the rainbow wheel');
  assert(footer.zoomOnCanvas, name + ' Zoom button is not in the lower-right of the canvas');
  assert(footer.themesIcon && footer.themesAria === 'Color Theme', name + ' theme button is not the palette icon: ' + JSON.stringify(footer));
  const landscapeLabels = viewport.width >= 900 && viewport.width > viewport.height;
  if (landscapeLabels) {
    assert(/color theme/i.test(footer.themesLabel), name + ' landscape theme button is missing Color Theme: ' + footer.themesLabel);
  } else {
    assert(!footer.themesLabel, name + ' theme button still shows text: ' + footer.themesLabel);
  }
  assert(footer.toolHorizontal, name + ' tool button text is not to the right of the icon');
  assert(footer.toolSlightlyTaller, name + ' tool button height is wrong: ' + JSON.stringify(footer));
  assert(footer.noStaticName, name + ' static color-name row is still present');
  assert(footer.centered, name + ' footer swatches are not centered: ' + JSON.stringify(footer));
  assert(footer.leftGap >= 8 && footer.rightGap >= 8, name + ' footer controls sit too close to the screen edges: ' + JSON.stringify(footer));
  assert(Math.abs(footer.toolCenterY - footer.dockCenterY) < 6, name + ' tool button is not vertically centered');
  assert(Math.abs(footer.themeCenterY - footer.dockCenterY) < 6, name + ' Theme icon is not vertically centered');
  assert(Math.abs(footer.dockHeight - 71) < 1.5, name + ' footer height is not 71px: ' + footer.dockHeight);
  const zoomHidden = await page.$eval('#zoom-control', (el) => el.hidden);
  assert(zoomHidden, name + ' floating zoom pill is still visible over the canvas');
  assert(!ui.overflowX, name + ' horizontal overflow');
  assert(!ui.clipped, name + ' bottom bar controls clipped');
  assert(!ui.hamburger && !ui.sidebar, name + ' old hamburger drawer still present');
  assert(ui.actions, name + ' missing header actions');
  assert(ui.headerOrder === 'file-btn,undo-btn,redo-btn,history-btn,clear-btn,patterns-btn,settings-btn', name + ' header order: ' + ui.headerOrder);
  assert(ui.fileLabel === 'File' && ui.fileIcon, name + ' File hamburger button missing');
  assert(ui.patternsIcon, name + ' Patterns button missing simple line icon');
  assert(!ui.oldMenus, name + ' Export or Save menus still present');
  assert(!ui.headerOverflow, name + ' header overflowed');
  assert(ui.stayInSettings, name + ' Stay in lines missing from Settings');

  await page.click('#col-grid .swatch:nth-child(3)');
  await sleep(80);
  const balloon = await page.evaluate(() => {
    const toast = document.getElementById('toast');
    return { show: toast.classList.contains('show'), text: toast.textContent.trim() };
  });
  assert(balloon.show && balloon.text, name + ' color balloon did not appear: ' + JSON.stringify(balloon));
  await page.screenshot({ path: ART + '/toolbar-' + name + '.png' });
  await sleep(2000);
  const balloonGone = await page.$eval('#toast', (el) => !el.classList.contains('show'));
  assert(balloonGone, name + ' color balloon did not hide');

  await openFlyout(page);
  const fly = await page.evaluate(() => {
    const flyout = document.getElementById('tool-flyout');
    const btn = document.getElementById('tool-btn').getBoundingClientRect();
    const fr = flyout.getBoundingClientRect();
    return {
      hidden: flyout.hidden,
      above: fr.bottom <= btn.top + 2,
      tools: [...flyout.querySelectorAll('[data-tool]')].map((b) => b.dataset.tool),
      fillVisible: getComputedStyle(document.getElementById('fill-cfg')).display !== 'none'
    };
  });
  assert(!fly.hidden, name + ' fly-out did not open');
  assert(fly.above, name + ' fly-out is not anchored above the tool button');
  assert(fly.tools.join() === 'fill,pen,pencil,watercolor,eraser', name + ' fly-out tools: ' + fly.tools.join());
  assert(fly.fillVisible, name + ' Fill options missing in fly-out');
  await page.screenshot({ path: ART + '/toolbar-' + name + '-flyout.png' });

  for (const tool of ['fill', 'pen', 'pencil', 'watercolor', 'eraser']) {
    await pickTool(page, tool);
    const state = await page.evaluate((tool) => {
      const icon = document.getElementById('tool-btn-icon').innerHTML;
      const fill = getComputedStyle(document.getElementById('fill-cfg')).display !== 'none';
      const pen = getComputedStyle(document.getElementById('brush-cfg')).display !== 'none';
      const draw = getComputedStyle(document.getElementById('draw-cfg')).display !== 'none';
      const eraser = getComputedStyle(document.getElementById('eraser-cfg')).display !== 'none';
      return { icon, fill, pen, draw, eraser, active: document.querySelector('#tool-flyout [data-tool="' + tool + '"]').classList.contains('active') };
    }, tool);
    assert(state.icon.includes('<svg'), name + ' tool button missing icon for ' + tool);
    assert(state.active, name + ' fly-out did not highlight ' + tool);
    if (tool === 'fill') assert(state.fill, name + ' Fill options missing');
    if (tool === 'pen') assert(state.pen, name + ' Pen options missing');
    if (tool === 'pencil' || tool === 'watercolor') assert(state.draw, name + ' ' + tool + ' size missing');
    if (tool === 'eraser') assert(state.eraser, name + ' Eraser options missing');
  }

  await pickTool(page, 'fill');
  const fillUi = await page.evaluate(() => ({
    modes: document.querySelectorAll('[data-fill]').length,
    sketch: !!document.querySelector('[data-fill="sketch"]'),
    crayon: !!document.querySelector('[data-fill="crayon"]'),
    grad: getComputedStyle(document.getElementById('grad-cfg')).display !== 'none',
    start: !!document.getElementById('gc1'),
    end: !!document.getElementById('gc2'),
    preview: !!document.getElementById('grad-preview')
  }));
  assert(fillUi.modes === 0 && !fillUi.sketch && !fillUi.crayon, name + ' Fill still has mode buttons');
  assert(fillUi.grad && fillUi.start && fillUi.end && fillUi.preview, name + ' Gradient options missing');

  await clickCanvasCenter(page);
  await sleep(200);
  const flyHidden = await page.$eval('#tool-flyout', (el) => el.hidden);
  assert(flyHidden, name + ' fly-out stayed open after drawing');
  await clickCanvasCenter(page);
  await sleep(200);

  const afterFill = await sampleCenter(page);
  await page.click('#undo-btn');
  await sleep(120);
  const afterUndo = await sampleCenter(page);
  await page.click('#redo-btn');
  await sleep(120);
  const afterRedo = await sampleCenter(page);
  const changed = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) > 20;
  assert(changed(afterFill, afterUndo), name + ' Undo did not restore the fill');
  assert(changed(afterUndo, afterRedo), name + ' Redo did not reapply the fill');

  await page.click('#history-btn');
  await page.waitForSelector('#history-pop:not([hidden])');
  const histCount = await page.$$eval('#history-list button', (els) => els.length);
  assert(histCount >= 2, name + ' History list too short: ' + histCount);
  await page.screenshot({ path: ART + '/toolbar-' + name + '-history.png' });
  await page.$$eval('#history-list button', (els) => els[els.length - 1].click());
  await sleep(120);
  const afterJump = await sampleCenter(page);
  assert(changed(afterRedo, afterJump), name + ' History jump did not restore blank pattern');
  await page.keyboard.press('Escape');
  await sleep(80);

  await clickCanvasCenter(page);
  await sleep(150);
  await page.click('#clear-btn');
  await page.waitForSelector('#confirm-backdrop:not([hidden])');
  const sure = await page.$eval('#confirm-title', (el) => el.textContent);
  assert(/clear canvas/i.test(sure), name + ' Clear did not open confirmation: ' + sure);
  await page.click('#confirm-ok');
  await sleep(150);
  const afterClear = await sampleCenter(page);
  assert(changed(afterFill, afterClear) || (afterClear.r > 230 && afterClear.g > 230 && afterClear.b > 220), name + ' Clear did not reset the fill');
  const undoDisabled = await page.$eval('#undo-btn', (el) => el.disabled);
  assert(undoDisabled, name + ' Clear did not reset undo history');

  await page.click('#settings-btn');
  await page.waitForSelector('#settings-pop:not([hidden])');
  await page.screenshot({ path: ART + '/toolbar-' + name + '-settings.png' });
  const stayBefore = await page.$eval('#stay-lines', (el) => el.getAttribute('aria-checked'));
  await page.click('#stay-lines');
  const stayAfter = await page.$eval('#stay-lines', (el) => el.getAttribute('aria-checked'));
  assert(stayBefore !== stayAfter, name + ' Stay in lines did not toggle');
  await page.click('#stay-lines');
  const stylusBefore = await page.$eval('#stylus-only', (el) => el.getAttribute('aria-checked'));
  await page.click('#stylus-only');
  const stylusAfter = await page.$eval('#stylus-only', (el) => el.getAttribute('aria-checked'));
  assert(stylusBefore !== stylusAfter, name + ' Stylus only did not toggle');
  await page.click('#stylus-only');
  await page.$eval('#vol', (el) => { el.value = '70'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const vol = await page.$eval('#vol-v', (el) => el.textContent);
  assert(vol === '70', name + ' Volume did not update');
  const musicLabel = await page.$eval('#music-label', (el) => el.textContent.trim());
  assert(musicLabel === 'Music', name + ' Music label is ' + musicLabel);

  await page.keyboard.press('Escape');
  await page.click('#patterns-btn');
  await page.waitForSelector('#patterns-pop:not([hidden])');
  const patternCount = await page.$$eval('#pat-grid .pbtn', (els) => els.length);
  assert(patternCount === 14, name + ' expected 14 patterns, got ' + patternCount);
  const patternsUi = await page.evaluate(() => {
    const pop = document.getElementById('patterns-pop').getBoundingClientRect();
    const dock = document.getElementById('color-dock').getBoundingClientRect();
    return {
      left: pop.left,
      right: pop.right,
      top: pop.top,
      bottom: pop.bottom,
      fromRight: window.innerWidth - pop.right,
      inViewport: pop.left >= 8 && pop.right <= window.innerWidth - 8 && pop.top >= 8 && pop.bottom <= dock.top - 4
    };
  });
  assert(patternsUi.fromRight < 24, name + ' Patterns popover is not right-anchored: ' + JSON.stringify(patternsUi));
  assert(patternsUi.inViewport, name + ' Patterns popover clips the viewport or footer: ' + JSON.stringify(patternsUi));
  await page.screenshot({ path: ART + '/toolbar-' + name + '-patterns.png' });
  await page.$$eval('#pat-grid .pbtn', (els) => els[1].click());
  await sleep(200);
  const floralActive = await page.$eval('#pat-grid .pbtn:nth-child(2)', (el) => el.classList.contains('active'));
  assert(floralActive, name + ' Patterns did not switch to Floral');

  await page.evaluate(async () => {
    localStorage.removeItem('stillness-gallery');
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase('serenity-gallery');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  });
  await page.click('#file-btn');
  await page.waitForSelector('#file-pop:not([hidden])');
  const fileUi = await page.evaluate(() => {
    const pop = document.getElementById('file-pop');
    const dock = document.getElementById('color-dock').getBoundingClientRect();
    const box = pop.getBoundingClientRect();
    return {
      labels: [...pop.querySelectorAll('.file-primary, .file-import')].map((el) => el.textContent.trim()).join('|'),
      sections: [...pop.querySelectorAll('.file-field > span:not(.sub)')].map((el) => el.textContent.trim()).join('|'),
      formats: [...pop.querySelectorAll('.seg [data-format]')].map((el) => el.textContent.trim()).join('|'),
      action: document.getElementById('save-gallery') && document.getElementById('save-gallery').textContent.trim(),
      gallery: !!document.querySelector('#file-pop #gallery-grid'),
      empty: document.getElementById('gallery-empty') && !document.getElementById('gallery-empty').hidden,
      png: !!document.getElementById('x-png'),
      svg: !!document.getElementById('x-svg'),
      left: box.left,
      right: box.right,
      top: box.top,
      bottom: box.bottom,
      dockTop: dock.top,
      inViewport: box.left >= 8 && box.right <= window.innerWidth - 8 && box.top >= 8 && box.bottom <= dock.top - 4
    };
  });
  assert(fileUi.labels === 'Download|Share Image|Share Link|Save project (.ser)|Open project…|Save to Gallery', name + ' File options: ' + fileUi.labels);
  assert(fileUi.sections === 'Export image|Format|Project|My Gallery', name + ' File sections: ' + fileUi.sections);
  assert(fileUi.formats === 'PNG|SVG', name + ' File format toggle: ' + fileUi.formats);
  assert(fileUi.png && fileUi.svg, name + ' File popover missing PNG/SVG download handlers');
  assert(fileUi.action === 'Save to Gallery', name + ' File popover missing Save to Gallery');
  assert(fileUi.gallery, name + ' File popover missing My Gallery');
  assert(fileUi.left < 40, name + ' File popover is not left-anchored: ' + JSON.stringify(fileUi));
  assert(fileUi.inViewport, name + ' File popover clips the viewport or footer: ' + JSON.stringify(fileUi));
  await page.screenshot({ path: ART + '/toolbar-' + name + '-file.png' });
  await page.click('#save-gallery');
  await page.waitForSelector('#file-pop #gallery-grid .gallery-item', { timeout: 5000 });
  const galleryCount = await page.evaluate(async () => {
    return await new Promise((resolve, reject) => {
      const req = indexedDB.open('serenity-gallery', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('items', 'readonly');
        const getAll = tx.objectStore('items').getAll();
        getAll.onsuccess = () => { db.close(); resolve((getAll.result || []).length); };
        getAll.onerror = () => { db.close(); reject(getAll.error); };
      };
    });
  });
  assert(galleryCount >= 1, name + ' Save to Gallery did not store a gallery item');
  const thumbs = await page.$$eval('#file-pop #gallery-grid .gallery-item', (els) => els.length);
  assert(thumbs >= 1, name + ' saved gallery item is not visible');
  await page.$eval('#file-pop .gallery-thumb', (el) => el.click());
  await sleep(250);
  await page.click('#file-btn');
  await page.waitForSelector('#file-pop:not([hidden])');
  await page.waitForSelector('#file-pop .gallery-del', { timeout: 5000 });
  await sleep(120);
  await page.$eval('#file-pop .gallery-del', (el) => el.click());
  await page.waitForFunction(() => document.querySelectorAll('#file-pop #gallery-grid .gallery-item').length === 0, { timeout: 5000 });
  const afterDelete = await page.evaluate(async () => {
    return await new Promise((resolve, reject) => {
      const req = indexedDB.open('serenity-gallery', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('items', 'readonly');
        const getAll = tx.objectStore('items').getAll();
        getAll.onsuccess = () => { db.close(); resolve((getAll.result || []).length); };
        getAll.onerror = () => { db.close(); reject(getAll.error); };
      };
    });
  });
  assert(afterDelete === 0, name + ' gallery delete failed');

  await page.close();
  return ui;
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

try {
  await runViewport(browser, 'desktop', { width: 1280, height: 800, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-landscape', { width: 1024, height: 768, deviceScaleFactor: 1 });
  await runViewport(browser, 'ipad-portrait', { width: 768, height: 1024, deviceScaleFactor: 1, isPortrait: true });
  console.log('toolbar verification passed');
} finally {
  await browser.close();
}
