import paper from 'paper';
import { S, PAT_NAMES } from './state.js';
import { layers, zoomToFit, rebuildOutlines } from './canvas.js';
import { undo, redo, updUndoUI, ClearCmd, pushUndo } from './undo.js';
import { generators } from './patterns/index.js';
import { toggleHandpan, setHandpanVolume, unlockHandpan } from './handpan.js';
import { getGalleryItems, loadFromGallery, deleteFromGallery } from './export.js';
import { paperColorToHex } from './color-utils.js';
import {
  setupColorPicker, syncPickerUI, applyExternalColor, rememberColor
} from './color-picker.js';
import { toolIcon } from './icons.js';

var toastTimer = null;
var flyoutTimer = null;
var clearTimer = null;
var confirmClear = false;

function syncSwitch(el, on) {
  if (!el) return;
  el.classList.toggle('active', !!on);
  el.setAttribute('aria-checked', on ? 'true' : 'false');
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
}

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

function paintToolIcons() {
  var btnIcon = document.getElementById('tool-btn-icon');
  if (btnIcon) btnIcon.innerHTML = toolIcon(S.tool);
  document.querySelectorAll('.tool-pick-icon').forEach(function (el) {
    el.innerHTML = toolIcon(el.dataset.icon);
  });
}

function setExpanded(id, on) {
  var el = document.getElementById(id);
  if (el) el.setAttribute('aria-expanded', on ? 'true' : 'false');
}

export function closeToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  var btn = document.getElementById('tool-btn');
  if (!fly || fly.hidden) return;
  fly.classList.add('closing');
  fly.hidden = true;
  clearTimeout(flyoutTimer);
  flyoutTimer = setTimeout(function () {
    fly.classList.remove('closing');
  }, 160);
  if (btn) btn.classList.remove('on');
  setExpanded('tool-btn', false);
}

export function openToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  var btn = document.getElementById('tool-btn');
  if (!fly) return;
  closeHeaderPops();
  clearTimeout(flyoutTimer);
  fly.hidden = false;
  fly.classList.remove('closing');
  if (btn) btn.classList.add('on');
  setExpanded('tool-btn', true);
}

export function toggleToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  if (!fly || fly.hidden || fly.classList.contains('closing')) openToolFlyout();
  else closeToolFlyout();
}

function closeHeaderPops(except) {
  ['history-pop', 'settings-pop'].forEach(function (id) {
    if (id === except) return;
    var el = document.getElementById(id);
    if (el) el.hidden = true;
  });
  if (except !== 'history-pop') {
    var historyBtn = document.getElementById('history-btn');
    if (historyBtn) historyBtn.classList.remove('on');
    setExpanded('history-btn', false);
  }
  if (except !== 'settings-pop') {
    var settingsBtn = document.getElementById('settings-btn');
    if (settingsBtn) settingsBtn.classList.remove('on');
    setExpanded('settings-btn', false);
  }
}

export function chromeOpen() {
  var fly = document.getElementById('tool-flyout');
  var historyPop = document.getElementById('history-pop');
  var settingsPop = document.getElementById('settings-pop');
  return !!((fly && !fly.hidden) || (historyPop && !historyPop.hidden) || (settingsPop && !settingsPop.hidden));
}

export function closeChrome() {
  closeToolFlyout();
  closeHeaderPops();
}

function toggleHeaderPop(popId, btnId) {
  var pop = document.getElementById(popId);
  var btn = document.getElementById(btnId);
  if (!pop) return;
  var open = pop.hidden;
  closeToolFlyout();
  closeHeaderPops(open ? popId : null);
  pop.hidden = !open;
  if (btn) btn.classList.toggle('on', open);
  setExpanded(btnId, open);
  if (open && popId === 'history-pop') updUndoUI();
}

function resetClearConfirm() {
  confirmClear = false;
  clearTimeout(clearTimer);
  var btn = document.getElementById('clear-btn');
  if (!btn) return;
  btn.classList.remove('danger');
  var label = btn.querySelector('span');
  if (label) label.textContent = 'Clear';
  btn.setAttribute('aria-label', 'Clear');
}

function snapshotClear() {
  var fills = [];
  var extras = [];
  if (layers.patLayer) {
    layers.patLayer.children.forEach(function (item, index) {
      if (item.data && item.data.fillable) {
        fills.push({
          item: item,
          fill: item.fillColor ? item.fillColor.clone() : new paper.Color('white')
        });
      } else if (!(item.data && item.data.outline)) {
        extras.push({ item: item, layer: layers.patLayer, index: index });
      }
    });
  }
  if (layers.brushLayer) {
    layers.brushLayer.children.forEach(function (item, index) {
      extras.push({ item: item, layer: layers.brushLayer, index: index });
    });
  }
  extras.sort(function (a, b) { return a.index - b.index; });
  return { fills: fills, extras: extras };
}

function artworkIsBlank(snap) {
  var painted = snap.fills.some(function (entry) {
    var c = entry.fill;
    if (!c) return false;
    if (c.gradient) return true;
    return !(c.red > 0.99 && c.green > 0.99 && c.blue > 0.99);
  });
  return !painted && snap.extras.length === 0;
}

export function clearArtwork() {
  var btn = document.getElementById('clear-btn');
  if (!confirmClear) {
    confirmClear = true;
    if (btn) {
      btn.classList.add('danger');
      var label = btn.querySelector('span');
      if (label) label.textContent = 'Sure?';
      btn.setAttribute('aria-label', 'Confirm clear');
    }
    clearTimeout(clearTimer);
    clearTimer = setTimeout(resetClearConfirm, 2500);
    return;
  }
  resetClearConfirm();
  var snap = snapshotClear();
  if (artworkIsBlank(snap)) {
    toast('Already clear');
    return;
  }
  snap.fills.forEach(function (entry) { entry.item.fillColor = 'white'; });
  snap.extras.forEach(function (entry) { entry.item.remove(); });
  pushUndo(new ClearCmd(snap.fills, snap.extras));
  toast('Cleared');
}

export function setTool(t) {
  S.tool = t;
  document.querySelectorAll('[data-tool]').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === t); });
  var drawing = t === 'pencil' || t === 'watercolor';
  document.getElementById('brush-cfg').style.display = t === 'pen' ? 'block' : 'none';
  document.getElementById('draw-cfg').style.display = drawing ? 'block' : 'none';
  document.getElementById('pencil-size-row').style.display = t === 'pencil' ? 'flex' : 'none';
  document.getElementById('water-size-row').style.display = t === 'watercolor' ? 'flex' : 'none';
  document.getElementById('fill-cfg').style.display = t === 'fill' ? 'block' : 'none';
  document.getElementById('eraser-cfg').style.display = t === 'eraser' ? 'block' : 'none';
  document.getElementById('grad-cfg').style.display = t === 'fill' && S.fillStyle === 'gradient' ? 'block' : 'none';
  document.querySelectorAll('[data-fill]').forEach(function (x) { x.classList.toggle('active', x.dataset.fill === S.fillStyle); });
  syncSwitch(document.getElementById('stay-lines'), S.stayInLines);
  var btnIcon = document.getElementById('tool-btn-icon');
  if (btnIcon) btnIcon.innerHTML = toolIcon(t);
  var toolBtn = document.getElementById('tool-btn');
  if (toolBtn) toolBtn.setAttribute('aria-label', t.charAt(0).toUpperCase() + t.slice(1) + ' tool');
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
  S.brushPath = null;
  S.penClip = null;
  S.pencilStroke = null;
  S.drawLast = null;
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
    hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) closeChrome();
  }
  hamburger.addEventListener('click', toggleSidebar);
  overlay.addEventListener('click', toggleSidebar);
  document.querySelectorAll('.opt-row').forEach(function (row) {
    row.addEventListener('click', function (ev) {
      if (ev.target.closest('.toggle')) return;
      var tog = row.querySelector('.toggle');
      if (tog) tog.click();
    });
  });

  paintToolIcons();

  setupColorPicker(function (hex) {
    applyPickedHex(hex);
  });

  document.getElementById('tool-btn').addEventListener('click', function (ev) {
    ev.stopPropagation();
    toggleToolFlyout();
  });

  document.querySelectorAll('[data-tool]').forEach(function (b) {
    b.onclick = function () { setTool(b.dataset.tool); };
  });

  document.getElementById('history-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('history-pop', 'history-btn');
  };
  document.getElementById('settings-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('settings-pop', 'settings-btn');
  };
  document.getElementById('clear-btn').onclick = function () {
    closeChrome();
    clearArtwork();
  };

  document.getElementById('b-size').oninput = function () { S.brushSz = +this.value; document.getElementById('bs-v').textContent = this.value; };
  document.getElementById('b-opa').oninput = function () { S.brushOp = this.value / 100; document.getElementById('bo-v').textContent = this.value; };
  document.getElementById('p-size').oninput = function () { S.pencilSz = +this.value; document.getElementById('ps-v').textContent = this.value; };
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
  document.getElementById('stay-lines').onclick = function () { setStay(!S.stayInLines); };
  document.getElementById('stylus-only').onclick = function () {
    S.stylusOnly = !S.stylusOnly;
    S.pencilOnly = S.stylusOnly;
    syncSwitch(this, S.stylusOnly);
  };

  var musicBtn = document.getElementById('music-btn');
  musicBtn.onclick = function () {
    unlockHandpan().then(function () { return toggleHandpan(); }).then(function (on) {
      S.musicOn = !!on;
      syncSwitch(musicBtn, S.musicOn);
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

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeChrome();
  });

  document.addEventListener('pointerdown', function (ev) {
    var fly = document.getElementById('tool-flyout');
    var toolBtn = document.getElementById('tool-btn');
    var historyPop = document.getElementById('history-pop');
    var settingsPop = document.getElementById('settings-pop');
    var historyBtn = document.getElementById('history-btn');
    var settingsBtn = document.getElementById('settings-btn');
    if (fly && !fly.hidden && !fly.contains(ev.target) && !(toolBtn && toolBtn.contains(ev.target))) {
      closeToolFlyout();
    }
    if (historyPop && !historyPop.hidden && !historyPop.contains(ev.target) && !(historyBtn && historyBtn.contains(ev.target))) {
      closeHeaderPops();
    }
    if (settingsPop && !settingsPop.hidden && !settingsPop.contains(ev.target) && !(settingsBtn && settingsBtn.contains(ev.target))) {
      closeHeaderPops();
    }
  });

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
