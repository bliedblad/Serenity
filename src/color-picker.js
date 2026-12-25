import paper from 'paper';
import { S, PALETTE, PALETTE_NAMES, THEMES, THEME_SHORT, setPalette, colorNameForHex } from './state.js';
import { hsvToHex, hexToHsv, normalizeHex, paperColorToHex } from './color-utils.js';
import { swatchBackground } from './pigment-swatch.js';

var hsv = { h: 10, s: 60, v: 78 };
var dragging = false;
var onChange = null;

function currentHex() {
  return hsvToHex(hsv.h, hsv.s, hsv.v);
}

function setHsvFromHex(hex, emit) {
  var n = normalizeHex(hex);
  if (!n) return;
  hsv = hexToHsv(n);
  syncPickerUI(false);
  if (emit) emitColor(n, false);
}

function emitColor(hex, used) {
  if (onChange) onChange(hex, used);
}

export function rememberColor() {}

function drawWheel() {
  var canvas = document.getElementById('color-wheel');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var w = canvas.width, h = canvas.height;
  var cx = w / 2, cy = h / 2, radius = Math.min(cx, cy) - 3;
  var img = ctx.createImageData(w, h);
  var data = img.data;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var dx = x - cx, dy = y - cy;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var i = (y * w + x) * 4;
      if (dist <= radius) {
        var hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
        var sat = (dist / radius) * 100;
        var hex = hsvToHex(hue, sat, hsv.v);
        var rgb = [
          parseInt(hex.slice(1, 3), 16),
          parseInt(hex.slice(3, 5), 16),
          parseInt(hex.slice(5, 7), 16)
        ];
        data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
      } else {
        data[i + 3] = 0;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  var ang = hsv.h * Math.PI / 180;
  var rr = (hsv.s / 100) * radius;
  var px = cx + Math.cos(ang) * rr;
  var py = cy + Math.sin(ang) * rr;
  ctx.beginPath();
  ctx.arc(px, py, 7, 0, Math.PI * 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.strokeStyle = '#1a1a2e';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawValueSlider() {
  var canvas = document.getElementById('color-value-track');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var g = ctx.createLinearGradient(0, 0, canvas.width, 0);
  g.addColorStop(0, hsvToHex(hsv.h, hsv.s, 0));
  g.addColorStop(1, hsvToHex(hsv.h, hsv.s, 100));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function pickWheel(ev) {
  var canvas = document.getElementById('color-wheel');
  var rect = canvas.getBoundingClientRect();
  var x = (ev.clientX - rect.left) * (canvas.width / rect.width);
  var y = (ev.clientY - rect.top) * (canvas.height / rect.height);
  var cx = canvas.width / 2, cy = canvas.height / 2;
  var radius = Math.min(cx, cy) - 3;
  var dx = x - cx, dy = y - cy;
  var dist = Math.sqrt(dx * dx + dy * dy);
  hsv.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
  hsv.s = Math.max(0, Math.min(100, (dist / radius) * 100));
  syncPickerUI(false);
  emitColor(currentHex(), false);
}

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
    d.onclick = function () { setHsvFromHex(hex, true); };
    cgrid.appendChild(d);
  });
}

function closePops(except) {
  ['wheel-pop', 'themes-pop'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el && id !== except) el.hidden = true;
  });
  var wheel = document.getElementById('wheel-toggle');
  var themes = document.getElementById('themes-toggle');
  if (wheel) wheel.classList.toggle('on', except === 'wheel-pop');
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
  if (fromState && S.color) {
    hsv = hexToHsv(paperColorToHex(S.color));
  }
  var hex = currentHex();
  var name = colorNameForHex(hex);
  var swatch = document.getElementById('color-swatch');
  var hexInput = document.getElementById('color-hex');
  var value = document.getElementById('color-value');
  var nameEl = document.getElementById('color-name');
  if (swatch) swatch.style.background = hex;
  if (hexInput && document.activeElement !== hexInput) hexInput.value = hex;
  if (value) value.value = Math.round(hsv.v);
  if (nameEl) {
    if (S.tool === 'fill' && S.fillStyle === 'gradient') {
      nameEl.textContent = (S.gcSel === 1 ? 'Start · ' : 'End · ') + name;
    } else {
      nameEl.textContent = name;
    }
  }
  drawWheel();
  drawValueSlider();
  document.querySelectorAll('#col-grid .cs').forEach(function (el) {
    var on = (el.dataset.c || '').toLowerCase() === hex;
    el.classList.toggle('active', on);
    el.classList.toggle('on', on);
  });
  var custom = document.getElementById('wheel-toggle');
  if (custom) {
    var isCustom = name === 'Custom';
    custom.classList.toggle('on', isCustom || !document.getElementById('wheel-pop').hidden);
    custom.style.background = isCustom ? swatchBackground(hex, 'Custom') : '';
  }
  var hint = document.getElementById('picker-target');
  if (hint) {
    if (S.tool === 'fill' && S.fillStyle === 'gradient') hint.textContent = S.gcSel === 1 ? 'Start color' : 'End color';
    else hint.textContent = name;
  }
}

export function setupColorPicker(changeHandler) {
  onChange = changeHandler;
  buildPaletteGrid();
  buildThemePop();

  var wheel = document.getElementById('color-wheel');
  function start(ev) {
    dragging = true;
    pickWheel(ev.touches ? ev.touches[0] : ev);
    ev.preventDefault();
  }
  function move(ev) {
    if (!dragging) return;
    pickWheel(ev.touches ? ev.touches[0] : ev);
    ev.preventDefault();
  }
  function end() {
    dragging = false;
  }
  wheel.addEventListener('mousedown', start);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  wheel.addEventListener('touchstart', start, { passive: false });
  window.addEventListener('touchmove', move, { passive: false });
  window.addEventListener('touchend', end);

  document.getElementById('color-value').addEventListener('input', function () {
    hsv.v = +this.value;
    syncPickerUI(false);
    emitColor(currentHex(), false);
  });

  document.getElementById('color-hex').addEventListener('change', function () {
    var hex = normalizeHex(this.value);
    if (hex) setHsvFromHex(hex, true);
    else this.value = currentHex();
  });

  var toggle = document.getElementById('wheel-toggle');
  var pop = document.getElementById('wheel-pop');
  if (toggle && pop) {
    toggle.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var open = pop.hidden;
      closePops(open ? 'wheel-pop' : null);
      pop.hidden = !open;
      toggle.classList.toggle('on', open);
    });
  }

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

  if (S.color) setHsvFromHex(paperColorToHex(S.color), false);
  else syncPickerUI(false);
}

export function applyExternalColor(color) {
  setHsvFromHex(paperColorToHex(color), false);
}
