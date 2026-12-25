import paper from 'paper';
import { S, PALETTE, THEMES, THEME_SHORT, setPalette } from './state.js';
import { hsvToHex, hexToHsv, normalizeHex, paperColorToHex } from './color-utils.js';

var RECENT_KEY = 'stillness-recent-colors';
var MAX_RECENT = 12;
var hsv = { h: 10, s: 60, v: 78 };
var dragging = false;
var onChange = null;

function recentList() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; }
  catch (e) { return []; }
}

function saveRecent(list) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
}

export function rememberColor(hex) {
  var n = normalizeHex(hex);
  if (!n) return;
  var list = recentList().filter(function (c) { return c !== n; });
  list.unshift(n);
  saveRecent(list);
  renderRecent();
}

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

function renderRecent() {
  var wrap = document.getElementById('recent-colors');
  if (!wrap) return;
  wrap.innerHTML = '';
  var list = recentList();
  if (!list.length) {
    var empty = document.createElement('div');
    empty.className = 'recent-empty';
    empty.textContent = 'Used colors appear here';
    wrap.appendChild(empty);
    return;
  }
  var active = paperColorToHex(S.color);
  list.forEach(function (c) {
    var d = document.createElement('button');
    d.type = 'button';
    d.className = 'cs swatch recent-cs' + (c === active ? ' active on' : '');
    d.style.background = c;
    d.dataset.c = c;
    d.setAttribute('aria-label', 'Recent color ' + c);
    d.onclick = function () { setHsvFromHex(c, true); };
    wrap.appendChild(d);
  });
}

export function buildPaletteGrid() {
  var cgrid = document.getElementById('col-grid');
  if (!cgrid) return;
  cgrid.innerHTML = '';
  var active = paperColorToHex(S.color);
  PALETTE.forEach(function (c) {
    var hex = normalizeHex(c) || c;
    var d = document.createElement('button');
    d.type = 'button';
    d.className = 'cs swatch' + (hex === active ? ' active on' : '');
    d.dataset.c = hex;
    d.style.background = c;
    d.setAttribute('aria-label', 'Color ' + c);
    d.onclick = function () { setHsvFromHex(hex, true); };
    cgrid.appendChild(d);
  });
}

function buildPaletteTabs() {
  var tabs = document.getElementById('palette-tabs');
  if (!tabs) return;
  tabs.innerHTML = '';
  Object.keys(THEMES).forEach(function (name) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'sbtn palette-tab' + (name === S.theme ? ' active' : '');
    b.textContent = THEME_SHORT[name] || name;
    b.title = name;
    b.onclick = function () {
      S.theme = name;
      setPalette(THEMES[name]);
      tabs.querySelectorAll('.sbtn').forEach(function (x) {
        x.classList.toggle('active', x.title === name);
      });
      var themeGrid = document.getElementById('theme-grid');
      if (themeGrid) {
        themeGrid.querySelectorAll('.sbtn').forEach(function (x) {
          x.classList.toggle('active', x.textContent === name);
        });
      }
      buildPaletteGrid();
    };
    tabs.appendChild(b);
  });
}

export function syncPickerUI(fromState) {
  if (fromState && S.color) {
    hsv = hexToHsv(paperColorToHex(S.color));
  }
  var hex = currentHex();
  var swatch = document.getElementById('color-swatch');
  var hexInput = document.getElementById('color-hex');
  var value = document.getElementById('color-value');
  if (swatch) swatch.style.background = hex;
  if (hexInput && document.activeElement !== hexInput) hexInput.value = hex;
  if (value) value.value = Math.round(hsv.v);
  drawWheel();
  drawValueSlider();
  document.querySelectorAll('#col-grid .cs, #recent-colors .cs').forEach(function (el) {
    el.classList.toggle('active', (el.dataset.c || '').toLowerCase() === hex);
  });
  var hint = document.getElementById('picker-target');
  if (hint) {
    if (S.tool === 'fill' && S.fillStyle === 'gradient') hint.textContent = S.gcSel === 1 ? 'Start color' : 'End color';
    else hint.textContent = 'Current color';
  }
}

export function setupColorPicker(changeHandler) {
  onChange = changeHandler;
  buildPaletteTabs();
  buildPaletteGrid();
  renderRecent();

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
    if (!dragging) return;
    dragging = false;
    rememberColor(currentHex());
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
  document.getElementById('color-value').addEventListener('change', function () {
    rememberColor(currentHex());
  });

  document.getElementById('color-hex').addEventListener('change', function () {
    var hex = normalizeHex(this.value);
    if (hex) {
      setHsvFromHex(hex, true);
      rememberColor(hex);
    } else {
      this.value = currentHex();
    }
  });

  var toggle = document.getElementById('wheel-toggle');
  var pop = document.getElementById('wheel-pop');
  if (toggle && pop) {
    toggle.addEventListener('click', function () {
      pop.hidden = !pop.hidden;
      toggle.classList.toggle('on', !pop.hidden);
    });
  }

  if (S.color) setHsvFromHex(paperColorToHex(S.color), false);
  else syncPickerUI(false);
}

export function applyExternalColor(color) {
  setHsvFromHex(paperColorToHex(color), false);
}
