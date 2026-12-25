import puppeteer from 'puppeteer';
import fs from 'fs';
import crypto from 'crypto';

const URL = process.env.STILLNESS_URL || 'http://127.0.0.1:4173/Stillness/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WATERCOLOR = [
  ['Hansa Yellow', '#f6d409'],
  ['New Gamboge', '#f0a202'],
  ['Pyrrol Scarlet', '#e0301e'],
  ['Quinacridone Rose', '#d0306a'],
  ['Dioxazine Violet', '#4b2c7a'],
  ['French Ultramarine', '#2338a8'],
  ['Phthalo Blue', '#0e5a9c'],
  ['Phthalo Green', '#0b6e5a'],
  ['Sap Green', '#4f7d2a'],
  ['Yellow Ochre', '#c8902e'],
  ['Burnt Sienna', '#a0522d'],
  ['Burnt Umber', '#5c3a21'],
  ["Payne's Grey", '#3b4552'],
  ['Lamp Black', '#1b1b1f'],
  ['White Gouache', '#f7f5ef']
];

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate(() => localStorage.setItem('stillness-onboarded', '1'));
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(700);
  return errors;
}

function hashFile(path) {
  return crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
}

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = await openApp(page);

const ui = await page.evaluate(() => {
  const swatches = [...document.querySelectorAll('#col-grid .swatch')];
  const wheel = document.getElementById('wheel-toggle');
  const themes = document.getElementById('themes-toggle');
  const row = document.getElementById('swatch-row');
  const wheelBox = wheel.getBoundingClientRect();
  const themesBox = themes.getBoundingClientRect();
  return {
    count: swatches.length,
    names: swatches.map((el) => el.dataset.name),
    hexes: swatches.map((el) => el.dataset.c),
    titles: swatches.map((el) => el.title),
    backgrounds: swatches.map((el) => el.style.background),
    selectedName: document.getElementById('color-name')?.textContent,
    recent: !!document.getElementById('recent-colors'),
    wheelNextToLast: wheel.previousElementSibling?.id === 'col-grid' || wheel.parentElement.id === 'swatch-row',
    themesBesideWheel: Math.abs(themesBox.left - wheelBox.right) < 16,
    overflow: row.scrollWidth > row.clientWidth + 2,
    customBg: getComputedStyle(wheel).backgroundImage,
    radius: getComputedStyle(swatches[0]).borderRadius,
    tools: [...document.querySelectorAll('[data-tool]')].map((b) => b.dataset.tool),
    fillStyles: [...document.querySelectorAll('[data-fill]')].map((b) => b.dataset.fill)
  };
});

if (ui.count !== 15) throw new Error('Expected 15 swatches, got ' + ui.count);
if (ui.recent) throw new Error('Recent colors strip still present');
WATERCOLOR.forEach(([name, hex], i) => {
  if (ui.names[i] !== name) throw new Error('Name mismatch ' + i + ': ' + ui.names[i]);
  if (ui.hexes[i] !== hex) throw new Error('Hex mismatch ' + i + ': ' + ui.hexes[i]);
  if (!ui.titles[i].startsWith(name)) throw new Error('Title missing name: ' + ui.titles[i]);
  if (!/radial-gradient/.test(ui.backgrounds[i])) throw new Error('Swatch not 3D dab: ' + ui.backgrounds[i]);
});
if (ui.selectedName !== 'Hansa Yellow') throw new Error('Selected name: ' + ui.selectedName);
if (!ui.themesBesideWheel) throw new Error('Themes button is not beside the color wheel');
if (ui.overflow) throw new Error('Desktop color bar overflowed');
if (!/conic-gradient/.test(ui.customBg)) throw new Error('Custom wheel button missing rainbow: ' + ui.customBg);
if (ui.tools.join() !== 'fill,sketch,crayon,pencil,watercolor,brush,eraser,eyedropper') throw new Error('Tools changed: ' + ui.tools);
if (ui.fillStyles.join() !== 'solid,sketch,crayon,gradient') throw new Error('Fill styles changed');

await page.hover('#col-grid .swatch:nth-child(7)');
await page.click('#col-grid .swatch:nth-child(7)');
const afterPick = await page.$eval('#color-name', (el) => el.textContent);
if (afterPick !== 'Phthalo Blue') throw new Error('Name did not update: ' + afterPick);

await page.click('#wheel-toggle');
const popOpen = await page.$eval('#wheel-pop', (el) => !el.hidden);
if (!popOpen) throw new Error('Color wheel popover did not open');
await page.click('#wheel-toggle');

await page.click('#themes-toggle');
const themesOpen = await page.$eval('#themes-pop', (el) => !el.hidden);
if (!themesOpen) throw new Error('Themes popover did not open');
const themeLabels = await page.$$eval('#themes-pop .sbtn', (els) => els.map((e) => e.textContent));
if (themeLabels.join() !== 'Watercolor,Spring,Autumn,Winter') throw new Error('Theme labels: ' + themeLabels);

await page.evaluate(() => {
  [...document.querySelectorAll('#themes-pop .sbtn')].find((b) => b.textContent === 'Spring').click();
});
await sleep(120);
const spring = await page.evaluate(() => ({
  count: document.querySelectorAll('#col-grid .swatch').length,
  names: [...document.querySelectorAll('#col-grid .swatch')].map((el) => el.dataset.name),
  selected: document.getElementById('color-name')?.textContent,
  overflow: document.getElementById('swatch-row').scrollWidth > document.getElementById('swatch-row').clientWidth + 2
}));
if (spring.count !== 15) throw new Error('Spring count ' + spring.count);
if (spring.names[0] !== 'Cherry Blossom' || spring.names[6] !== 'Moss Green') throw new Error('Spring names: ' + spring.names);
if (spring.overflow) throw new Error('Spring bar overflowed');

await page.click('[data-tool="fill"]');
await page.click('[data-fill="gradient"]');
await page.click('#gc1');
await page.click('#col-grid .swatch:nth-child(1)');
await page.click('#gc2');
await page.click('#wheel-toggle');
await page.$eval('#color-hex', (el) => { el.value = '#336699'; el.dispatchEvent(new Event('change', { bubbles: true })); });
await sleep(80);
const grad = await page.evaluate(() => ({
  start: document.getElementById('gc1').style.background,
  end: document.getElementById('gc2').style.background,
  name: document.getElementById('color-name').textContent
}));
if (!grad.name.startsWith('End')) throw new Error('Gradient name hint missing: ' + grad.name);

await page.screenshot({ path: '/tmp/stillness-palette-desktop.png' });

await page.setViewport({ width: 1180, height: 820, isMobile: true, hasTouch: true });
await sleep(300);
const land = await page.evaluate(() => ({
  count: document.querySelectorAll('#col-grid .swatch').length,
  overflow: document.getElementById('swatch-row').scrollWidth > document.getElementById('swatch-row').clientWidth + 4,
  themes: !!document.getElementById('themes-toggle')
}));
if (land.count !== 15 || land.overflow) throw new Error('iPad landscape bar issue: ' + JSON.stringify(land));
await page.screenshot({ path: '/tmp/stillness-palette-ipad-land.png' });

await page.setViewport({ width: 820, height: 1180, isMobile: true, hasTouch: true });
await sleep(300);
const port = await page.evaluate(() => ({
  count: document.querySelectorAll('#col-grid .swatch').length,
  overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
  name: document.getElementById('color-name')?.textContent
}));
if (port.count !== 15 || port.overflowX) throw new Error('iPad portrait bar issue: ' + JSON.stringify(port));
await page.screenshot({ path: '/tmp/stillness-palette-ipad-port.png' });

if (errors.length) throw new Error(errors.join('\n'));

const srcIcon = hashFile('/workspace/public/apple-touch-icon.png');
const docsIcon = hashFile('/workspace/docs/apple-touch-icon.png');
if (srcIcon !== docsIcon) throw new Error('docs/apple-touch-icon.png does not match public icon');

const docsHtml = fs.readFileSync('/workspace/docs/index.html', 'utf8');
if (!docsHtml.includes('apple-touch-icon')) throw new Error('Built index missing apple-touch-icon');
if (!fs.existsSync('/workspace/docs/apple-touch-icon.png')) throw new Error('docs icon missing');

console.log(JSON.stringify({ ok: true, ui, afterPick, spring, grad, land, port, icon: srcIcon }, null, 2));
await browser.close();
