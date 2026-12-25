import paper from 'paper';
import { S, THEMES, PAT_NAMES } from './state.js';
import { layers, zoomToFit, rebuildOutlines } from './canvas.js';
import { undo, redo, updUndoUI } from './undo.js';
import { generators } from './patterns/index.js';
import { toggleHandpan, setHandpanVolume, unlockHandpan } from './handpan.js';
import { getGalleryItems, loadFromGallery, deleteFromGallery } from './export.js';
import { paperColorToHex } from './color-utils.js';
import {
  setupColorPicker, syncPickerUI, applyExternalColor, rememberColor, applyTheme
} from './color-picker.js';

var toastTimer = null;

export function toast(msg) {
  var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1500);
}

export function updateColorUI() {
  var css = paperColorToHex(S.color);
  document.querySelectorAll('.cs').forEach(function (el) {
    el.classList.toggle('active', (el.dataset.c || '').toLowerCase() === css);
  });
  var gc1 = document.getElementById('gc1');
  var gc2 = document.getElementById('gc2');
  if (gc1) gc1.style.background = paperColorToHex(S.gc1);
  if (gc2) gc2.style.background = paperColorToHex(S.gc2);
  updateGradPreview();
  applyExternalColor(S.tool === 'fill' && S.fillStyle === 'gradient' ? (S.gcSel === 1 ? S.gc1 : S.gc2) : S.color);
  syncPickerUI(true);
}

function updateGradPreview() {
  var preview = document.getElementById('grad-preview');
  if (!preview) return;
  var c1 = paperColorToHex(S.gc1);
  var c2 = paperColorToHex(S.gc2);
  if (S.gradType === 'radial') {
    preview.style.background = 'radial-gradient(circle,' + c1 + ',' + c2 + ')';
  } else {
    preview.style.background = 'linear-gradient(' + ((S.gradAngle || 0) + 90) + 'deg,' + c1 + ',' + c2 + ')';
  }
}

function applyPickedHex(hex) {
  var color = new paper.Color(hex);
  if (S.tool === 'fill' && S.fillStyle === 'gradient') {
    if (S.gcSel === 1) S.gc1 = color.clone();
    else S.gc2 = color.clone();
    S.color = color.clone();
  } else {
    S.color = color;
  }
  updateColorUI();
}

export function setTool(t) {
  S.tool = t;
  document.querySelectorAll('[data-tool]').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === t); });
  var drawing = t === 'sketch' || t === 'pencil' || t === 'crayon' || t === 'watercolor' || t === 'brush';
  document.getElementById('brush-cfg').style.display = t === 'brush' && !S.stayInLines ? 'block' : 'none';
  document.getElementById('draw-cfg').style.display = drawing ? 'block' : 'none';
  document.getElementById('sketch-size-row').style.display = t === 'sketch' ? 'flex' : 'none';
  document.getElementById('pencil-size-row').style.display = t === 'pencil' ? 'flex' : 'none';
  document.getElementById('crayon-size-row').style.display = t === 'crayon' ? 'flex' : 'none';
  document.getElementById('water-size-row').style.display = t === 'watercolor' ? 'flex' : 'none';
  document.getElementById('fill-cfg').style.display = t === 'fill' ? 'block' : 'none';
  document.getElementById('grad-cfg').style.display = t === 'fill' && S.fillStyle === 'gradient' ? 'block' : 'none';
  document.querySelectorAll('[data-fill]').forEach(function (x) { x.classList.toggle('active', x.dataset.fill === S.fillStyle); });
  var stay = document.getElementById('stay-lines');
  var free = document.getElementById('free-draw');
  if (stay && free) {
    stay.classList.toggle('active', S.stayInLines);
    free.classList.toggle('active', !S.stayInLines);
    stay.setAttribute('aria-pressed', S.stayInLines ? 'true' : 'false');
    free.setAttribute('aria-pressed', S.stayInLines ? 'false' : 'true');
  }
  var cvs = document.getElementById('canvas');
  cvs.style.cursor = 'crosshair';
  if (t === 'fill' && S.fillStyle === 'gradient') {
    S.color = (S.gcSel === 1 ? S.gc1 : S.gc2).clone();
  }
  updateColorUI();
}

export function loadPattern(idx) {
  paper.project.clear();
  layers.patLayer = paper.project.activeLayer;
  layers.brushLayer = new paper.Layer();
  layers.outlineLayer = new paper.Layer();
  layers.patLayer.activate();
  generators[idx]();
  rebuildOutlines();
  S.pat = idx;
  undo.length = 0; redo.length = 0; updUndoUI();
  zoomToFit();
  document.querySelectorAll('.pbtn').forEach(function (b, i) { b.classList.toggle('active', i === idx); });
}

function selectGradientStop(which) {
  S.gcSel = which;
  document.getElementById('gc1').classList.toggle('active', which === 1);
  document.getElementById('gc2').classList.toggle('active', which === 2);
  S.color = (which === 1 ? S.gc1 : S.gc2).clone();
  updateColorUI();
}

export function setupUI() {
  var hamburger = document.getElementById('hamburger-btn');
  var sidebar = document.getElementById('sidebar');
  var overlay = document.getElementById('sidebar-overlay');
  function toggleSidebar() {
    var open = sidebar.classList.toggle('open');
    overlay.classList.toggle('show', open);
  }
  hamburger.addEventListener('click', toggleSidebar);
  overlay.addEventListener('click', toggleSidebar);

  var tgrid = document.getElementById('theme-grid');
  Object.keys(THEMES).forEach(function (name) {
    var b = document.createElement('button');
    b.className = 'sbtn' + (name === S.theme ? ' active' : '');
    b.dataset.theme = name;
    b.textContent = name;
    b.onclick = function () {
      applyTheme(name);
      updateColorUI();
      tgrid.querySelectorAll('.sbtn').forEach(function (x) { x.classList.toggle('active', x.dataset.theme === name); });
      toast('Theme: ' + name);
    };
    tgrid.appendChild(b);
  });

  setupColorPicker(function (hex) {
    applyPickedHex(hex);
  });

  document.querySelectorAll('[data-tool]').forEach(function (b) {
    b.onclick = function () { setTool(b.dataset.tool); };
  });

  document.getElementById('b-size').oninput = function () { S.brushSz = +this.value; document.getElementById('bs-v').textContent = this.value; };
  document.getElementById('b-opa').oninput = function () { S.brushOp = this.value / 100; document.getElementById('bo-v').textContent = this.value; };
  document.getElementById('s-size').oninput = function () { S.sketchSz = +this.value; document.getElementById('ss-v').textContent = this.value; };
  document.getElementById('p-size').oninput = function () { S.pencilSz = +this.value; document.getElementById('ps-v').textContent = this.value; };
  document.getElementById('c-size').oninput = function () { S.crayonSz = +this.value; document.getElementById('cs-v').textContent = this.value; };
  document.getElementById('w-size').oninput = function () { S.waterSz = +this.value; document.getElementById('ws-v').textContent = this.value; };

  document.querySelectorAll('[data-fill]').forEach(function (b) {
    b.onclick = function () {
      S.fillStyle = b.dataset.fill;
      setTool('fill');
    };
  });

  function setStay(on) {
    S.stayInLines = on;
    setTool(S.tool);
  }
  document.getElementById('stay-lines').onclick = function () { setStay(true); };
  document.getElementById('free-draw').onclick = function () { setStay(false); };
  document.getElementById('stylus-only').onclick = function () {
    S.stylusOnly = !S.stylusOnly;
    S.pencilOnly = S.stylusOnly;
    this.classList.toggle('active', S.stylusOnly);
    this.setAttribute('aria-pressed', S.stylusOnly ? 'true' : 'false');
  };

  var musicBtn = document.getElementById('music-btn');
  musicBtn.onclick = function () {
    unlockHandpan().then(function () { return toggleHandpan(); }).then(function (on) {
      S.musicOn = !!on;
      musicBtn.classList.toggle('active', S.musicOn);
      musicBtn.textContent = S.musicOn ? 'Mute' : 'Music';
    }).catch(function () { toast('Tap again to start music'); });
  };

  document.querySelectorAll('[data-gt]').forEach(function (b) {
    b.onclick = function () {
      S.gradType = b.dataset.gt;
      document.querySelectorAll('[data-gt]').forEach(function (x) { x.classList.toggle('active', x.dataset.gt === S.gradType); });
      updateGradPreview();
    };
  });
  document.getElementById('gc1').onclick = function () { selectGradientStop(1); };
  document.getElementById('gc2').onclick = function () { selectGradientStop(2); };
  document.getElementById('grad-swap').onclick = function () {
    var tmp = S.gc1; S.gc1 = S.gc2; S.gc2 = tmp;
    S.color = (S.gcSel === 1 ? S.gc1 : S.gc2).clone();
    updateColorUI();
  };
  document.getElementById('grad-angle').oninput = function () {
    S.gradAngle = +this.value;
    document.getElementById('ga-v').textContent = this.value;
    updateGradPreview();
  };

  var pgrid = document.getElementById('pat-grid');
  PAT_NAMES.forEach(function (name, i) {
    var b = document.createElement('button'); b.className = 'pbtn' + (i === 0 ? ' active' : ''); b.textContent = name;
    b.onclick = function () { loadPattern(i); };
    pgrid.appendChild(b);
  });

  document.getElementById('vol').oninput = function () {
    S.vol = this.value / 100;
    document.getElementById('vol-v').textContent = this.value;
    setHandpanVolume(S.vol);
  };
  setHandpanVolume(S.vol);

  setTool('fill');
  updateColorUI();
  renderGallery();
}

export function renderGallery() {
  var grid = document.getElementById('gallery-grid');
  grid.innerHTML = '';
  getGalleryItems().forEach(function (item) {
    var wrap = document.createElement('div'); wrap.className = 'gallery-item';
    var img = document.createElement('img'); img.className = 'gallery-thumb';
    img.src = item.thumbnail; img.title = new Date(item.date).toLocaleDateString();
    img.onclick = function () { loadFromGallery(item.id); };
    var del = document.createElement('button'); del.className = 'gallery-del';
    del.textContent = '\u00d7';
    del.onclick = function (e) { e.stopPropagation(); deleteFromGallery(item.id); renderGallery(); };
    wrap.appendChild(img); wrap.appendChild(del);
    grid.appendChild(wrap);
  });
}

export { rememberColor };
