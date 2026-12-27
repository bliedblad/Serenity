import paper from 'paper';
import { S, PAT_NAMES, colorNameForHex } from './state.js';
import { layers, zoomToFit, rebuildOutlines } from './canvas.js';
import { resetUndoHistory, updUndoUI } from './undo.js';
import { snapshotClear, artworkIsBlank, hasCanvasChanges } from './artwork.js';
import { generators } from './patterns/index.js';
import { setHandpanVolume, unlockHandpan, startHandpan, stopHandpan, isHandpanPlaying } from './handpan.js';
import { getAudioCtx } from './audio.js';
import { getGalleryItems, loadFromGallery, deleteFromGallery } from './export.js';
import { paperColorToHex } from './color-utils.js';
import {
  setupColorPicker, syncPickerUI, applyExternalColor, rememberColor
} from './color-picker.js';
import { toolIcon } from './icons.js';
import { saveSettings } from './settings.js';

var toastTimer = null;
var flyoutTimer = null;
var zoomFlyoutTimer = null;
var confirmAction = null;
var confirmReturnFocus = null;
var pendingMusicGesture = null;

function syncSwitch(el, on) {
  if (!el) return;
  el.classList.toggle('active', !!on);
  el.setAttribute('aria-checked', on ? 'true' : 'false');
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function audioContextBlocked() {
  try {
    var ctx = getAudioCtx();
    return !ctx || ctx.state !== 'running';
  } catch (e) {
    return true;
  }
}

function cancelPendingMusicStart() {
  if (!pendingMusicGesture) return;
  document.removeEventListener('pointerdown', pendingMusicGesture, true);
  document.removeEventListener('keydown', pendingMusicGesture, true);
  pendingMusicGesture = null;
}

function armMusicGestureStart() {
  if (pendingMusicGesture) return;
  pendingMusicGesture = function () {
    cancelPendingMusicStart();
    if (!S.musicOn) return;
    startHandpan().then(function () {
      if (!S.musicOn) {
        stopHandpan();
        return;
      }
      syncSwitch(document.getElementById('music-btn'), true);
    }).catch(function () {});
  };
  document.addEventListener('pointerdown', pendingMusicGesture, true);
  document.addEventListener('keydown', pendingMusicGesture, true);
}

function restoreMusicPlayback() {
  var musicBtn = document.getElementById('music-btn');
  syncSwitch(musicBtn, S.musicOn);
  if (!S.musicOn) return;
  startHandpan().then(function () {
    if (!S.musicOn) {
      stopHandpan();
      cancelPendingMusicStart();
      return;
    }
    if (audioContextBlocked() || !isHandpanPlaying()) armMusicGestureStart();
  }).catch(function () {
    if (S.musicOn) armMusicGestureStart();
  });
}

export function toast(msg, action, duration) {
  var t = document.getElementById('toast');
  t.innerHTML = '';
  var text = document.createElement('span');
  text.textContent = msg;
  t.appendChild(text);
  if (action && action.label) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.onclick = function (ev) {
      ev.stopPropagation();
      t.classList.remove('show');
      if (action.onClick) action.onClick();
    };
    t.appendChild(btn);
    t.classList.add('has-action');
  } else {
    t.classList.remove('has-action');
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); }, action ? 3200 : (duration || 1500));
}

export function fillFlyoutOpen() {
  var fly = document.getElementById('tool-flyout');
  return !!(fly && !fly.hidden);
}

export function fillUsesGradient() {
  return paperColorToHex(S.gc1) !== paperColorToHex(S.gc2);
}

function activePickerColor() {
  if (S.tool === 'fill' && S.gcSel === 1) return S.gc1;
  if (S.tool === 'fill' && S.gcSel === 2) return S.gc2;
  return S.color;
}

function updateGradHint() {
  var hint = document.getElementById('grad-hint');
  if (!hint) return;
  if (S.gcSel === 1) hint.textContent = 'Pick a color for Start';
  else if (S.gcSel === 2) hint.textContent = 'Pick a color for End';
  else hint.textContent = 'Tap Start or End, then pick a color.';
}

export function disarmGradientStops() {
  S.gcSel = 0;
  var gc1 = document.getElementById('gc1');
  var gc2 = document.getElementById('gc2');
  if (gc1) {
    gc1.classList.remove('active');
    gc1.setAttribute('aria-pressed', 'false');
  }
  if (gc2) {
    gc2.classList.remove('active');
    gc2.setAttribute('aria-pressed', 'false');
  }
  updateGradHint();
}

export function updateColorUI() {
  var css = paperColorToHex(activePickerColor());
  document.querySelectorAll('.cs').forEach(function (el) {
    el.classList.toggle('active', (el.dataset.c || '').toLowerCase() === css);
  });
  var gc1 = document.getElementById('gc1');
  var gc2 = document.getElementById('gc2');
  if (gc1) {
    gc1.style.background = paperColorToHex(S.gc1);
    gc1.classList.toggle('active', S.gcSel === 1);
    gc1.setAttribute('aria-pressed', S.gcSel === 1 ? 'true' : 'false');
  }
  if (gc2) {
    gc2.style.background = paperColorToHex(S.gc2);
    gc2.classList.toggle('active', S.gcSel === 2);
    gc2.setAttribute('aria-pressed', S.gcSel === 2 ? 'true' : 'false');
  }
  updateGradPreview();
  updateGradHint();
  applyExternalColor(activePickerColor());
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

function showSelectedColor(hex) {
  var name = colorNameForHex(hex);
  toast(name === 'Custom' ? hex : name, null, 1800);
}

function applyPickedHex(hex) {
  var color = new paper.Color(hex);
  S.color = color.clone();
  var armed = S.tool === 'fill' && fillFlyoutOpen() && (S.gcSel === 1 || S.gcSel === 2);
  if (armed && S.gcSel === 1) {
    S.gc1 = color.clone();
  } else if (armed && S.gcSel === 2) {
    S.gc2 = color.clone();
  } else {
    S.gc1 = color.clone();
    S.gc2 = color.clone();
  }
  updateColorUI();
  showSelectedColor(hex);
}

var TOOL_LABELS = { fill: 'Fill', pen: 'Pen', pencil: 'Pencil', watercolor: 'Brush', eraser: 'Eraser' };

function paintToolIcons() {
  var btnIcon = document.getElementById('tool-btn-icon');
  var btnLabel = document.getElementById('tool-btn-label');
  if (btnIcon) btnIcon.innerHTML = toolIcon(S.tool);
  if (btnLabel) btnLabel.textContent = TOOL_LABELS[S.tool] || S.tool;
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
  disarmGradientStops();
}

function placeToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  var btn = document.getElementById('tool-btn');
  if (!fly || !btn) return;
  var br = btn.getBoundingClientRect();
  var width = fly.offsetWidth || 280;
  var left = br.left;
  left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
  fly.style.left = left + 'px';
  fly.style.right = 'auto';
}

export function openToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  var btn = document.getElementById('tool-btn');
  if (!fly) return;
  closeHeaderPops();
  closeZoomFlyout();
  closeThemePop();
  clearTimeout(flyoutTimer);
  fly.hidden = false;
  fly.classList.remove('closing');
  if (btn) btn.classList.add('on');
  setExpanded('tool-btn', true);
  disarmGradientStops();
  updateColorUI();
  placeToolFlyout();
}

export function toggleToolFlyout() {
  var fly = document.getElementById('tool-flyout');
  if (!fly || fly.hidden || fly.classList.contains('closing')) openToolFlyout();
  else closeToolFlyout();
}

function closeThemePop() {
  var pop = document.getElementById('themes-pop');
  var btn = document.getElementById('themes-toggle');
  if (pop) pop.hidden = true;
  if (btn) btn.classList.remove('on');
}

export function closeZoomFlyout() {
  var fly = document.getElementById('zoom-control');
  var btn = document.getElementById('zoom-btn');
  if (!fly || fly.hidden) return;
  fly.classList.add('closing');
  fly.hidden = true;
  clearTimeout(zoomFlyoutTimer);
  zoomFlyoutTimer = setTimeout(function () {
    fly.classList.remove('closing');
  }, 160);
  if (btn) btn.classList.remove('on');
  setExpanded('zoom-btn', false);
}

function visualViewportBox() {
  var vv = window.visualViewport;
  if (vv) {
    return {
      top: vv.offsetTop,
      left: vv.offsetLeft,
      width: vv.width,
      height: vv.height,
      bottom: vv.offsetTop + vv.height,
      right: vv.offsetLeft + vv.width
    };
  }
  return {
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
    bottom: window.innerHeight,
    right: window.innerWidth
  };
}

function placeZoomButton() {
  var btn = document.getElementById('zoom-btn');
  var dock = document.getElementById('color-dock');
  var wrap = document.getElementById('canvas-wrap');
  if (!btn || !dock || !wrap) return;
  var wr = wrap.getBoundingClientRect();
  var dr = dock.getBoundingClientRect();
  var vis = visualViewportBox();
  var gap = 14;
  var dockTop = Math.min(dr.top, vis.bottom);
  var visibleRight = Math.min(wr.right, vis.right);
  var visibleBottom = Math.min(wr.bottom, vis.bottom);
  var bottom = Math.max(gap, visibleBottom - dockTop + gap);
  var right = Math.max(gap, wr.right - visibleRight + gap);
  btn.style.right = right + 'px';
  btn.style.bottom = bottom + 'px';
  btn.style.left = 'auto';
  btn.style.top = 'auto';
}

function placeZoomFlyout() {
  var fly = document.getElementById('zoom-control');
  var btn = document.getElementById('zoom-btn');
  var wrap = document.getElementById('canvas-wrap');
  if (!fly || !btn || !wrap) return;
  placeZoomButton();
  var wr = wrap.getBoundingClientRect();
  var br = btn.getBoundingClientRect();
  var vis = visualViewportBox();
  var width = fly.offsetWidth || 180;
  var left = br.right - wr.left - width;
  var maxLeft = Math.min(wr.width, vis.right - wr.left) - width - 12;
  left = Math.max(12, Math.min(left, maxLeft));
  fly.style.left = left + 'px';
  fly.style.right = 'auto';
  fly.style.bottom = Math.max(12, wr.bottom - br.top + 8) + 'px';
}

function syncZoomChrome() {
  placeZoomButton();
  var zoom = document.getElementById('zoom-control');
  if (zoom && !zoom.hidden) placeZoomFlyout();
}

export function openZoomFlyout() {
  var fly = document.getElementById('zoom-control');
  var btn = document.getElementById('zoom-btn');
  if (!fly) return;
  closeToolFlyout();
  closeHeaderPops();
  closeThemePop();
  clearTimeout(zoomFlyoutTimer);
  fly.hidden = false;
  fly.classList.remove('closing');
  if (btn) btn.classList.add('on');
  setExpanded('zoom-btn', true);
  placeZoomButton();
  placeZoomFlyout();
}

export function toggleZoomFlyout() {
  var fly = document.getElementById('zoom-control');
  if (!fly || fly.hidden || fly.classList.contains('closing')) openZoomFlyout();
  else closeZoomFlyout();
}

var HEADER_POPS = [
  { pop: 'file-pop', btn: 'file-btn' },
  { pop: 'patterns-pop', btn: 'patterns-btn' },
  { pop: 'history-pop', btn: 'history-btn' },
  { pop: 'settings-pop', btn: 'settings-btn' }
];

function closeHeaderPops(except) {
  HEADER_POPS.forEach(function (entry) {
    if (entry.pop === except) return;
    var el = document.getElementById(entry.pop);
    if (el) el.hidden = true;
    var btn = document.getElementById(entry.btn);
    if (btn) btn.classList.remove('on');
    setExpanded(entry.btn, false);
  });
}

export function confirmOpen() {
  var backdrop = document.getElementById('confirm-backdrop');
  return !!(backdrop && !backdrop.hidden);
}

export function chromeOpen() {
  if (confirmOpen()) return true;
  var fly = document.getElementById('tool-flyout');
  if (fly && !fly.hidden) return true;
  var zoom = document.getElementById('zoom-control');
  if (zoom && !zoom.hidden) return true;
  return HEADER_POPS.some(function (entry) {
    var el = document.getElementById(entry.pop);
    return el && !el.hidden;
  });
}

export function closeChrome() {
  closeConfirm(false);
  closeToolFlyout();
  closeZoomFlyout();
  closeHeaderPops();
}

function closeConfirm(runCancel) {
  var backdrop = document.getElementById('confirm-backdrop');
  if (!backdrop || backdrop.hidden) {
    confirmAction = null;
    return;
  }
  backdrop.hidden = true;
  var action = confirmAction;
  confirmAction = null;
  var restore = confirmReturnFocus;
  confirmReturnFocus = null;
  if (restore && typeof restore.focus === 'function') restore.focus();
  if (runCancel && action && action.onCancel) action.onCancel();
}

export function openConfirm(opts) {
  var backdrop = document.getElementById('confirm-backdrop');
  var kicker = document.getElementById('confirm-kicker');
  var title = document.getElementById('confirm-title');
  var body = document.getElementById('confirm-body');
  var ok = document.getElementById('confirm-ok');
  var cancel = document.getElementById('confirm-cancel');
  if (!backdrop || !title || !body || !ok || !cancel) return;
  closeToolFlyout();
  closeZoomFlyout();
  closeThemePop();
  closeHeaderPops();
  confirmAction = opts || {};
  confirmReturnFocus = document.activeElement;
  if (kicker) {
    kicker.hidden = !!opts.hideKicker;
    kicker.textContent = opts.kicker || 'Are you sure?';
  }
  title.textContent = opts.title || 'Are you sure?';
  body.textContent = opts.body || '';
  ok.textContent = opts.confirmLabel || 'Confirm';
  cancel.textContent = opts.cancelLabel || 'Cancel';
  backdrop.hidden = false;
  cancel.focus();
}

function placeHeaderPop(pop, btn) {
  if (!pop || !btn) return;
  var vis = visualViewportBox();
  var header = document.getElementById('toolbar');
  var dock = document.getElementById('color-dock');
  var br = btn.getBoundingClientRect();
  var width = pop.offsetWidth || 260;
  var top = (header ? header.getBoundingClientRect().bottom : 68) + 8;
  var dockTop = dock ? dock.getBoundingClientRect().top : vis.bottom;
  var maxBottom = Math.min(vis.bottom, dockTop) - 12;
  var maxHeight = Math.max(160, maxBottom - top);
  pop.style.top = top + 'px';
  pop.style.maxHeight = maxHeight + 'px';
  var align = pop.getAttribute('data-align') || 'center';
  var left;
  if (align === 'left') left = br.left;
  else if (align === 'right') {
    var settingsBtn = document.getElementById('settings-btn');
    var rightEdge = settingsBtn ? settingsBtn.getBoundingClientRect().right : br.right;
    left = Math.max(br.right, rightEdge) - width;
  } else left = br.left + br.width / 2 - width / 2;
  left = Math.max(vis.left + 12, Math.min(left, vis.right - width - 12));
  pop.style.left = left + 'px';
  pop.style.right = 'auto';
}

function toggleHeaderPop(popId, btnId) {
  var pop = document.getElementById(popId);
  var btn = document.getElementById(btnId);
  if (!pop) return;
  if (btn && btn.disabled) return;
  var open = pop.hidden;
  closeToolFlyout();
  closeZoomFlyout();
  closeThemePop();
  closeHeaderPops(open ? popId : null);
  pop.hidden = !open;
  if (btn) btn.classList.toggle('on', open);
  setExpanded(btnId, open);
  if (open) placeHeaderPop(pop, btn);
  if (open && popId === 'history-pop') updUndoUI();
  if (open && popId === 'file-pop') renderGallery();
}

export function openGallery() {
  var pop = document.getElementById('file-pop');
  if (!pop) return;
  if (pop.hidden) toggleHeaderPop('file-pop', 'file-btn');
  else renderGallery();
  var grid = document.getElementById('gallery-grid');
  if (grid) grid.scrollIntoView({ block: 'nearest' });
}

function performClear() {
  var snap = snapshotClear();
  if (!artworkIsBlank(snap)) {
    snap.fills.forEach(function (entry) { entry.item.fillColor = 'white'; });
    snap.extras.forEach(function (entry) { entry.item.remove(); });
  }
  resetUndoHistory();
  toast('Cleared');
}

export function clearArtwork() {
  if (!hasCanvasChanges()) return;
  openConfirm({
    title: 'Clear canvas?',
    body: 'This will clear your artwork and undo history. Are you sure?',
    confirmLabel: 'Clear',
    onConfirm: performClear
  });
}

export { hasCanvasChanges };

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
  document.getElementById('grad-cfg').style.display = t === 'fill' ? 'block' : 'none';
  syncSwitch(document.getElementById('stay-lines'), S.stayInLines);
  var btnIcon = document.getElementById('tool-btn-icon');
  var btnLabel = document.getElementById('tool-btn-label');
  if (btnIcon) btnIcon.innerHTML = toolIcon(t);
  if (btnLabel) btnLabel.textContent = TOOL_LABELS[t] || t;
  var toolBtn = document.getElementById('tool-btn');
  if (toolBtn) toolBtn.setAttribute('aria-label', (TOOL_LABELS[t] || t) + ' tool');
  var cvs = document.getElementById('canvas');
  cvs.style.cursor = 'crosshair';
  if (t === 'fill') {
    if (S.gcSel === 1) S.color = S.gc1.clone();
    else if (S.gcSel === 2) S.color = S.gc2.clone();
    else if (!fillUsesGradient()) S.color = S.gc1.clone();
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
  resetUndoHistory();
  zoomToFit();
  document.querySelectorAll('.pbtn').forEach(function (b, i) { b.classList.toggle('active', i === idx); });
}

function selectGradientStop(which) {
  S.gcSel = which;
  document.getElementById('gc1').classList.toggle('active', which === 1);
  document.getElementById('gc2').classList.toggle('active', which === 2);
  document.getElementById('gc1').setAttribute('aria-pressed', which === 1 ? 'true' : 'false');
  document.getElementById('gc2').setAttribute('aria-pressed', which === 2 ? 'true' : 'false');
  S.color = (which === 1 ? S.gc1 : S.gc2).clone();
  updateColorUI();
}

export function setupUI() {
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

  syncZoomChrome();
  document.getElementById('zoom-btn').addEventListener('click', function (ev) {
    ev.stopPropagation();
    toggleZoomFlyout();
  });
  document.getElementById('zoom-btn').addEventListener('pointerdown', function (ev) {
    ev.stopPropagation();
  });
  document.getElementById('zoom-control').addEventListener('pointerdown', function (ev) {
    ev.stopPropagation();
  });
  document.addEventListener('stillness-close-zoom', function () {
    closeZoomFlyout();
  });

  document.querySelectorAll('[data-tool]').forEach(function (b) {
    b.onclick = function () { setTool(b.dataset.tool); };
  });

  document.getElementById('file-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('file-pop', 'file-btn');
  };
  document.getElementById('patterns-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('patterns-pop', 'patterns-btn');
  };
  document.getElementById('history-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('history-pop', 'history-btn');
  };
  document.getElementById('settings-btn').onclick = function (ev) {
    ev.stopPropagation();
    toggleHeaderPop('settings-pop', 'settings-btn');
  };
  document.addEventListener('stillness-open-gallery', function () {
    openGallery();
  });
  document.getElementById('clear-btn').onclick = function () {
    clearArtwork();
  };

  var confirmBackdrop = document.getElementById('confirm-backdrop');
  var confirmCancel = document.getElementById('confirm-cancel');
  var confirmOk = document.getElementById('confirm-ok');
  if (confirmCancel) {
    confirmCancel.onclick = function () { closeConfirm(true); };
  }
  if (confirmOk) {
    confirmOk.onclick = function () {
      var action = confirmAction;
      closeConfirm(false);
      if (action && action.onConfirm) action.onConfirm();
    };
  }
  if (confirmBackdrop) {
    confirmBackdrop.addEventListener('pointerdown', function (ev) {
      if (ev.target === confirmBackdrop) closeConfirm(true);
    });
  }

  document.getElementById('b-size').oninput = function () { S.brushSz = +this.value; document.getElementById('bs-v').textContent = this.value; };
  document.getElementById('b-opa').oninput = function () { S.brushOp = this.value / 100; document.getElementById('bo-v').textContent = this.value; };
  document.getElementById('p-size').oninput = function () { S.pencilSz = +this.value; document.getElementById('ps-v').textContent = this.value; };
  document.getElementById('w-size').oninput = function () { S.waterSz = +this.value; document.getElementById('ws-v').textContent = this.value; };

  function setStay(on) {
    S.stayInLines = on;
    setTool(S.tool);
    saveSettings();
  }
  document.getElementById('stay-lines').onclick = function () { setStay(!S.stayInLines); };
  document.getElementById('stylus-only').onclick = function () {
    S.stylusOnly = !S.stylusOnly;
    S.pencilOnly = S.stylusOnly;
    syncSwitch(this, S.stylusOnly);
    saveSettings();
  };
  syncSwitch(document.getElementById('stylus-only'), S.stylusOnly);

  var musicBtn = document.getElementById('music-btn');
  syncSwitch(musicBtn, S.musicOn);
  musicBtn.onclick = function () {
    if (S.musicOn) {
      cancelPendingMusicStart();
      stopHandpan();
      S.musicOn = false;
      syncSwitch(musicBtn, false);
      saveSettings();
      return;
    }
    cancelPendingMusicStart();
    unlockHandpan().then(function () { return startHandpan(); }).then(function () {
      S.musicOn = true;
      syncSwitch(musicBtn, true);
      saveSettings();
    }).catch(function () { toast('Tap again to start music'); });
  };
  restoreMusicPlayback();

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
    if (S.gcSel === 1) S.color = S.gc1.clone();
    else if (S.gcSel === 2) S.color = S.gc2.clone();
    updateColorUI();
  };
  document.getElementById('grad-angle').oninput = function () {
    S.gradAngle = +this.value;
    document.getElementById('ga-v').textContent = this.value;
    updateGradPreview();
  };

  var pgrid = document.getElementById('pat-grid');
  var spiroIndex = PAT_NAMES.indexOf('Spirograph');
  PAT_NAMES.forEach(function (name, i) {
    var b = document.createElement('button'); b.className = 'pbtn' + (i === 0 ? ' active' : ''); b.textContent = name;
    b.onclick = function () {
      var regenerating = i === spiroIndex;
      if (i === S.pat && !regenerating) {
        closeChrome();
        return;
      }
      function applyPattern() {
        loadPattern(i);
        closeChrome();
      }
      if (!hasCanvasChanges()) {
        applyPattern();
        return;
      }
      openConfirm({
        title: regenerating && i === S.pat ? 'New Spirograph?' : 'Switch to ' + name + '?',
        body: regenerating && i === S.pat
          ? 'Generating a new Spirograph will clear your current artwork. Are you sure?'
          : 'Changing patterns will clear your current artwork. Are you sure?',
        confirmLabel: regenerating && i === S.pat ? 'New Pattern' : 'Switch Pattern',
        onConfirm: applyPattern
      });
    };
    pgrid.appendChild(b);
  });

  var volEl = document.getElementById('vol');
  var volPct = Math.round(Math.max(0, Math.min(1, S.vol)) * 100);
  if (volEl) volEl.value = String(volPct);
  var volLabel = document.getElementById('vol-v');
  if (volLabel) volLabel.textContent = String(volPct);
  if (volEl) {
    volEl.oninput = function () {
      S.vol = this.value / 100;
      document.getElementById('vol-v').textContent = this.value;
      setHandpanVolume(S.vol);
      saveSettings();
    };
  }
  setHandpanVolume(S.vol);

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if (confirmOpen()) {
        ev.preventDefault();
        closeConfirm(true);
        return;
      }
      closeChrome();
    }
  });
  function syncChromeLayout() {
    var fly = document.getElementById('tool-flyout');
    if (fly && !fly.hidden) placeToolFlyout();
    syncZoomChrome();
    HEADER_POPS.forEach(function (entry) {
      var pop = document.getElementById(entry.pop);
      var btn = document.getElementById(entry.btn);
      if (pop && !pop.hidden) placeHeaderPop(pop, btn);
    });
  }
  window.addEventListener('resize', syncChromeLayout);
  window.addEventListener('orientationchange', function () {
    syncChromeLayout();
    setTimeout(syncChromeLayout, 80);
    setTimeout(syncChromeLayout, 240);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncChromeLayout);
    window.visualViewport.addEventListener('scroll', syncChromeLayout);
  }
  if (typeof ResizeObserver === 'function') {
    var dock = document.getElementById('color-dock');
    var header = document.getElementById('toolbar');
    var wrap = document.getElementById('canvas-wrap');
    var ro = new ResizeObserver(syncChromeLayout);
    if (dock) ro.observe(dock);
    if (header) ro.observe(header);
    if (wrap) ro.observe(wrap);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncChromeLayout).catch(function () {});
  }
  requestAnimationFrame(function () {
    syncChromeLayout();
    requestAnimationFrame(syncChromeLayout);
  });

  document.addEventListener('pointerdown', function (ev) {
    if (confirmOpen()) return;
    var fly = document.getElementById('tool-flyout');
    var toolBtn = document.getElementById('tool-btn');
    var dock = document.getElementById('color-dock');
    if (fly && !fly.hidden && !fly.contains(ev.target) && !(toolBtn && toolBtn.contains(ev.target)) && !(dock && dock.contains(ev.target))) {
      closeToolFlyout();
    }
    var zoom = document.getElementById('zoom-control');
    var zoomBtn = document.getElementById('zoom-btn');
    if (zoom && !zoom.hidden && !zoom.contains(ev.target) && !(zoomBtn && zoomBtn.contains(ev.target))) {
      closeZoomFlyout();
    }
    HEADER_POPS.forEach(function (entry) {
      var pop = document.getElementById(entry.pop);
      var btn = document.getElementById(entry.btn);
      if (pop && !pop.hidden && !pop.contains(ev.target) && !(btn && btn.contains(ev.target))) {
        closeHeaderPops();
      }
    });
  });

  setTool('fill');
  updateColorUI();
  renderGallery();
}

var galleryRenderSeq = 0;

export function renderGallery() {
  var grid = document.getElementById('gallery-grid');
  if (!grid) return Promise.resolve();
  var seq = ++galleryRenderSeq;
  return getGalleryItems().then(function (items) {
    if (seq !== galleryRenderSeq) return;
    grid.innerHTML = '';
    items.forEach(function (item) {
      var wrap = document.createElement('div'); wrap.className = 'gallery-item';
      var img = document.createElement('img'); img.className = 'gallery-thumb';
      img.src = item.thumbnail; img.title = new Date(item.date).toLocaleDateString();
      img.onclick = function () {
        loadFromGallery(item.id).then(function () { closeChrome(); });
      };
      var del = document.createElement('button'); del.className = 'gallery-del';
      del.textContent = '\u00d7';
      del.onclick = function (e) {
        e.stopPropagation();
        deleteFromGallery(item.id).then(function () { return renderGallery(); }).catch(function () {});
      };
      wrap.appendChild(img); wrap.appendChild(del);
      grid.appendChild(wrap);
    });
    var empty = document.getElementById('gallery-empty');
    if (empty) empty.hidden = grid.children.length > 0;
  }).catch(function () {
    if (seq !== galleryRenderSeq) return;
    toast('Could not load the gallery');
  });
}

export { rememberColor };
