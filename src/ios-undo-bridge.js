import { doUndo, doRedo, undo, redo } from './undo.js';

var BRIDGE_ID = 'ios-undo-bridge';
var STEP_MARK = '\u200b';
var bridge = null;
var syncingBridge = false;
var applyingNativeHistory = false;
var suppressNativeHistory = 0;
var pendingRecord = false;
var reclaimTimer = 0;
var bridgeReady = false;

function nativeHistorySuppressed() {
  return suppressNativeHistory > 0;
}

function pushSuppressNativeHistory() {
  suppressNativeHistory += 1;
}

function popSuppressNativeHistory() {
  suppressNativeHistory = Math.max(0, suppressNativeHistory - 1);
}

function confirmModalOpen() {
  var backdrop = document.getElementById('confirm-backdrop');
  return !!(backdrop && !backdrop.hidden);
}

function isBridge(el) {
  return !!(el && (el.id === BRIDGE_ID || (el.closest && el.closest('#' + BRIDGE_ID))));
}

function realControlBusy() {
  if (confirmModalOpen()) return true;
  var el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return false;
  if (isBridge(el)) return false;
  var tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

function canFocusBridge() {
  return !realControlBusy();
}

function placeCaretAtEnd(el) {
  if (!el) return;
  var sel = window.getSelection && window.getSelection();
  if (!sel) return;
  var range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function applyBridgeAttrs(el) {
  el.id = BRIDGE_ID;
  el.setAttribute('contenteditable', 'true');
  el.setAttribute('inputmode', 'none');
  el.setAttribute('autocapitalize', 'off');
  el.setAttribute('autocomplete', 'off');
  el.setAttribute('autocorrect', 'off');
  el.setAttribute('spellcheck', 'false');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('tabindex', '-1');
  el.style.cssText = [
    'position:fixed',
    'left:-9999px',
    'top:0',
    'width:1px',
    'height:1px',
    'opacity:0',
    'pointer-events:none',
    'overflow:hidden',
    'user-select:text',
    '-webkit-user-select:text'
  ].join(';');
}

function onBridgeBeforeInput(ev) {
  if (!bridge) return;
  if (ev.target !== bridge && !isBridge(ev.target) && document.activeElement !== bridge) return;
  if (syncingBridge) return;

  var type = ev.inputType;
  if (type === 'historyUndo' || type === 'historyRedo') {
    if (nativeHistorySuppressed()) return;
    applyingNativeHistory = true;
    try {
      if (type === 'historyUndo') doUndo();
      else doRedo();
    } finally {
      applyingNativeHistory = false;
    }
    return;
  }

  ev.preventDefault();
}

function onBridgeInput(ev) {
  if (syncingBridge || applyingNativeHistory || nativeHistorySuppressed()) return;
  if (!bridge) return;
  if (ev && ev.inputType && (ev.inputType === 'historyUndo' || ev.inputType === 'historyRedo')) return;
  // Accidental text that slipped past beforeinput is stripped so the
  // synthetic undo marks stay aligned with Serenity's stack.
  var expected = undo.length;
  var actual = (bridge.textContent || '').length;
  if (actual !== expected) {
    syncingBridge = true;
    try {
      bridge.textContent = new Array(expected + 1).join(STEP_MARK);
      placeCaretAtEnd(bridge);
    } finally {
      syncingBridge = false;
    }
  }
}

function createBridge() {
  var existing = document.getElementById(BRIDGE_ID);
  if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  var el = document.createElement('div');
  applyBridgeAttrs(el);
  document.body.appendChild(el);
  bridge = el;
  return el;
}

function ensureBridge() {
  if (bridge && bridge.isConnected) return bridge;
  return createBridge();
}

function focusBridge() {
  var el = ensureBridge();
  if (!canFocusBridge()) return false;
  try {
    el.focus({ preventScroll: true });
  } catch (err) {
    el.focus();
  }
  placeCaretAtEnd(el);
  return document.activeElement === el;
}

function insertSyntheticStep() {
  var el = ensureBridge();
  if (!focusBridge()) {
    pendingRecord = true;
    return false;
  }
  pendingRecord = false;
  syncingBridge = true;
  try {
    placeCaretAtEnd(el);
    var ok = false;
    try {
      ok = document.execCommand('insertText', false, STEP_MARK);
    } catch (err) {
      ok = false;
    }
    if (!ok) el.textContent = (el.textContent || '') + STEP_MARK;
    placeCaretAtEnd(el);
  } finally {
    syncingBridge = false;
  }
  return true;
}

function runNativeHistory(command) {
  var el = ensureBridge();
  if (!focusBridge() && document.activeElement !== el) return false;
  syncingBridge = true;
  pushSuppressNativeHistory();
  try {
    placeCaretAtEnd(el);
    try {
      document.execCommand(command);
    } catch (err) {}
  } finally {
    syncingBridge = false;
    popSuppressNativeHistory();
  }
  return true;
}

function rebuildBridge(stepCount) {
  createBridge();
  pendingRecord = false;
  var n = Math.max(0, stepCount | 0);
  for (var i = 0; i < n; i++) insertSyntheticStep();
  if (redo.length) {
    for (var r = 0; r < redo.length; r++) runNativeHistory('undo');
  }
}

function scheduleReclaim() {
  if (reclaimTimer) clearTimeout(reclaimTimer);
  reclaimTimer = setTimeout(function () {
    reclaimTimer = 0;
    if (!canFocusBridge()) return;
    if (pendingRecord) insertSyntheticStep();
    else if (undo.length || redo.length) focusBridge();
  }, 0);
}

export function isIosUndoBridgeFocused() {
  return !!(bridge && document.activeElement === bridge);
}

export function setupIosUndoBridge() {
  ensureBridge();
  if (bridgeReady) return;
  bridgeReady = true;
  document.addEventListener('beforeinput', onBridgeBeforeInput, true);
  document.addEventListener('input', onBridgeInput, true);
  document.addEventListener('focusout', scheduleReclaim, true);
  document.addEventListener('pointerup', scheduleReclaim, true);
}

export function recordBridgeUndoStep(shifted) {
  ensureBridge();
  if (shifted) {
    rebuildBridge(undo.length);
    return;
  }
  insertSyntheticStep();
}

export function syncBridgeAfterAppUndo() {
  if (applyingNativeHistory) return;
  runNativeHistory('undo');
}

export function syncBridgeAfterAppRedo() {
  if (applyingNativeHistory) return;
  runNativeHistory('redo');
}

export function resetIosUndoBridge() {
  pendingRecord = false;
  createBridge();
}

export function suppressIosUndoBridgeHistory(on) {
  if (on) pushSuppressNativeHistory();
  else popSuppressNativeHistory();
}
