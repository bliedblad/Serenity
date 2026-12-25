import paper from 'paper';
import { S, PALETTE, PALETTE_NAMES, THEMES, THEME_SHORT, setPalette, colorNameForHex } from './state.js';
import { normalizeHex, paperColorToHex, rgbToHex } from './color-utils.js';
import { swatchBackground } from './pigment-swatch.js';

var CUSTOM_DEFAULT = '#7a3b8f';
var onChange = null;
var sampling = false;
var sampleReturnTool = 'fill';

function activeHex() {
  if (S.tool === 'fill' && S.fillStyle === 'gradient') {
    return paperColorToHex(S.gcSel === 1 ? S.gc1 : S.gc2);
  }
  return paperColorToHex(S.color);
}

function emitColor(hex) {
  if (onChange) onChange(hex, true);
}

export function rememberColor() {}

function shortcut(i) {
  if (i < 9) return ' (' + (i + 1) + ')';
  if (i === PALETTE.length - 1) return ' (0)';
  return '';
}

export function buildPaletteGrid() {
  var cgrid = document.getElementById('col-grid');
  if (!cgrid) return;
  cgrid.innerHTML = '';
  var active = paperColorToHex(S.color);
  PALETTE.forEach(function (c, i) {
    var hex = normalizeHex(c) || c;
    var name = PALETTE_NAMES[i] || hex;
    var d = document.createElement('button');
    d.type = 'button';
    d.className = 'cs swatch' + (hex === active ? ' active on' : '');
    d.dataset.c = hex;
    d.dataset.name = name;
    d.style.background = swatchBackground(hex, name);
    d.title = name + shortcut(i);
    d.setAttribute('aria-label', name);
    d.setAttribute('role', 'option');
    d.onclick = function () { emitColor(hex); };
    cgrid.appendChild(d);
  });
}

function closePops(except) {
  var pop = document.getElementById('themes-pop');
  if (pop && except !== 'themes-pop') pop.hidden = true;
  var themes = document.getElementById('themes-toggle');
  if (themes) themes.classList.toggle('on', except === 'themes-pop');
}

export function applyTheme(name) {
  if (!THEMES[name]) return;
  S.theme = name;
  setPalette(THEMES[name]);
  S.color = new paper.Color(PALETTE[0]);
  S.gc1 = S.color.clone();
  S.gc2 = new paper.Color(PALETTE[4] || PALETTE[1] || PALETTE[0]);
  buildPaletteGrid();
  document.querySelectorAll('#theme-grid .sbtn, #themes-pop .sbtn').forEach(function (x) {
    x.classList.toggle('active', x.dataset.theme === name || x.textContent === name);
  });
  closePops();
  if (onChange) onChange(PALETTE[0], true);
}

function buildThemePop() {
  var pop = document.getElementById('themes-pop');
  if (!pop) return;
  pop.innerHTML = '';
  Object.keys(THEMES).forEach(function (name) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'sbtn' + (name === S.theme ? ' active' : '');
    b.dataset.theme = name;
    b.textContent = THEME_SHORT[name] || name;
    b.onclick = function () { applyTheme(name); };
    pop.appendChild(b);
  });
}

export function syncPickerUI(fromState) {
  var hex = fromState ? activeHex() : (normalizeHex(activeHex()) || activeHex());
  var name = colorNameForHex(hex);
  var swatch = document.getElementById('color-swatch');
  var nameEl = document.getElementById('color-name');
  var custom = name === 'Custom';
  if (swatch) swatch.style.background = hex;
  if (nameEl) {
    if (S.tool === 'fill' && S.fillStyle === 'gradient') {
      nameEl.textContent = (S.gcSel === 1 ? 'Start · ' : 'End · ') + name;
    } else {
      nameEl.textContent = name;
    }
  }
  document.querySelectorAll('#col-grid .cs').forEach(function (el) {
    var on = (el.dataset.c || '').toLowerCase() === hex;
    el.classList.toggle('active', on);
    el.classList.toggle('on', on);
  });
  var toggle = document.getElementById('wheel-toggle');
  var input = document.getElementById('color-native');
  if (toggle) {
    toggle.classList.toggle('on', custom);
    toggle.style.background = custom ? swatchBackground(hex, 'Custom') : '';
  }
  if (input && document.activeElement !== input) {
    input.value = custom ? hex : CUSTOM_DEFAULT;
  }
  var hint = document.getElementById('picker-target');
  if (hint) {
    if (S.tool === 'fill' && S.fillStyle === 'gradient') hint.textContent = S.gcSel === 1 ? 'Start color' : 'End color';
    else hint.textContent = name;
  }
}

function applyNativeColor(value) {
  var hex = normalizeHex(value);
  if (hex) emitColor(hex);
}

export function isSamplingColor() {
  return sampling;
}

export function applySampledHex(hex) {
  var n = normalizeHex(hex);
  if (n) emitColor(n);
}

export function beginEyedropperSample() {
  sampling = true;
  sampleReturnTool = S.tool || 'fill';
  closePops();
  var input = document.getElementById('color-native');
  if (input && typeof input.blur === 'function') input.blur();
  var cvs = document.getElementById('canvas');
  if (cvs) cvs.style.cursor = 'crosshair';
}

export function finishColorSample() {
  sampling = false;
  return sampleReturnTool || 'fill';
}

export function sampleCanvasColor(canvas, clientX, clientY) {
  if (!canvas) return null;
  var rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  var cx = Math.round((clientX - rect.left) * (canvas.width / rect.width));
  var cy = Math.round((clientY - rect.top) * (canvas.height / rect.height));
  var ctx = canvas.getContext('2d');
  if (!ctx) return null;
  var r = 0, g = 0, b = 0, n = 0;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      var x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
      var p = ctx.getImageData(x, y, 1, 1).data;
      if (p[3] < 8) continue;
      r += p[0]; g += p[1]; b += p[2]; n++;
    }
  }
  if (!n) return null;
  return rgbToHex(r / n, g / n, b / n);
}

function startEyedropperFromPicker() {
  // Native <input type="color"> already includes an eyedropper on desktop
  // Chromium and iPad Safari. Canvas sampling is the fallback when the
  // page cannot rely on that screen sampler, matching Stillness strokes.
  beginEyedropperSample();
}

export function setupColorPicker(changeHandler) {
  onChange = changeHandler;
  buildPaletteGrid();
  buildThemePop();

  var input = document.getElementById('color-native');
  var toggle = document.getElementById('wheel-toggle');
  if (input) {
    input.addEventListener('input', function () { applyNativeColor(this.value); });
    input.addEventListener('change', function () { applyNativeColor(this.value); });
  }
  if (toggle) {
    toggle.addEventListener('click', function () { closePops(); });
  }
  document.addEventListener('stillness-sample-color', startEyedropperFromPicker);

  var themesToggle = document.getElementById('themes-toggle');
  var themesPop = document.getElementById('themes-pop');
  if (themesToggle && themesPop) {
    themesToggle.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var open = themesPop.hidden;
      closePops(open ? 'themes-pop' : null);
      themesPop.hidden = !open;
      themesToggle.classList.toggle('on', open);
    });
  }

  document.addEventListener('click', function (ev) {
    var dock = document.getElementById('color-dock');
    if (dock && !dock.contains(ev.target)) closePops();
  });

  syncPickerUI(true);
}

export function applyExternalColor(color) {
  syncPickerUI(true);
}
