import { doUndo, doRedo, undo, redo } from './undo.js';

var BRIDGE_ID = 'ios-undo-bridge';
var BASELINE_TOKEN = '0';
var NATIVE_HISTORY_BURST_MS = 50;
var bridge = null;
var syncingBridge = false;
var applyingNativeHistory = false;
var suppressNativeHistory = 0;
var pendingRecord = false;
var reclaimTimer = 0;
var realignTimer = 0;
var bridgeReady = false;
var stepSeq = 0;
var tokenStack = [BASELINE_TOKEN];
var tokenRedo = [];
var nativeHistoryLockUntil = 0;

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

function expectedToken() {
  return tokenStack.length ? tokenStack[tokenStack.length - 1] : BASELINE_TOKEN;
}

function bridgeText() {
  return bridge ? String(bridge.textContent || '') : '';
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

function selectAllContents(el) {
  if (!el) return;
  var sel = window.getSelection && window.getSelection();
  if (!sel) return;
  var range = document.createRange();
  range.selectNodeContents(el);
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

function resetTokenState() {
  stepSeq = 0;
  tokenStack = [BASELINE_TOKEN];
  tokenRedo = [];
}

function popTokenForUndo() {
  if (tokenStack.length > 1) tokenRedo.push(tokenStack.pop());
}

function pushTokenForRedo() {
  if (tokenRedo.length) tokenStack.push(tokenRedo.pop());
}

function bridgeOutOfSync() {
  if (!bridge) return false;
  var text = bridgeText();
  if (text === BASELINE_TOKEN && undo.length > 0) return true;
  if (text !== expectedToken()) return true;
  return false;
}

function scheduleRealign() {
  if (realignTimer) clearTimeout(realignTimer);
  realignTimer = setTimeout(function () {
    realignTimer = 0;
    realignBridgeIfNeeded();
  }, NATIVE_HISTORY_BURST_MS);
}

function isBridgeEvent(ev) {
  if (!bridge || !ev) return false;
  return ev.target === bridge || isBridge(ev.target) || document.activeElement === bridge;
}

function applyNativeHistoryEvent(ev) {
  if (nativeHistorySuppressed()) return;
  var now = Date.now();
  if (now < nativeHistoryLockUntil) {
    if (ev.cancelable) ev.preventDefault();
    return;
  }
  nativeHistoryLockUntil = now + NATIVE_HISTORY_BURST_MS;
  applyingNativeHistory = true;
  try {
    if (ev.inputType === 'historyUndo') {
      doUndo();
      popTokenForUndo();
    } else {
      doRedo();
      pushTokenForRedo();
    }
  } finally {
    applyingNativeHistory = false;
  }
  scheduleRealign();
}

function onBridgeBeforeInput(ev) {
  if (!isBridgeEvent(ev)) return;
  if (syncingBridge) return;

  var type = ev.inputType;
  if (type === 'historyUndo' || type === 'historyRedo') {
    applyNativeHistoryEvent(ev);
    return;
  }

  ev.preventDefault();
}

function onBridgeInput(ev) {
  if (syncingBridge || nativeHistorySuppressed()) return;
  if (!bridge) return;
  if (!isBridgeEvent(ev)) return;
  if (ev && (ev.inputType === 'historyUndo' || ev.inputType === 'historyRedo')) {
    applyNativeHistoryEvent(ev);
    return;
  }
  if (applyingNativeHistory) {
    scheduleRealign();
    return;
  }
  if (bridgeOutOfSync()) realignBridgeIfNeeded();
}

function createBridge() {
  var existing = document.getElementById(BRIDGE_ID);
  if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  var el = document.createElement('div');
  applyBridgeAttrs(el);
  el.textContent = BASELINE_TOKEN;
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

function breakOpenTypingCommand(el) {
  try { el.blur(); } catch (err) {}
  if (!canFocusBridge() && document.activeElement !== el) return false;
  try {
    el.focus({ preventScroll: true });
  } catch (err) {
    el.focus();
  }
  return document.activeElement === el;
}

function replaceBridgeToken(token) {
  var el = ensureBridge();
  if (!focusBridge()) {
    pendingRecord = true;
    return false;
  }
  if (!breakOpenTypingCommand(el)) {
    pendingRecord = true;
    return false;
  }
  pendingRecord = false;
  syncingBridge = true;
  try {
    selectAllContents(el);
    var ok = false;
    try {
      ok = document.execCommand('insertText', false, token);
    } catch (err) {
      ok = false;
    }
    if (!ok) el.textContent = token;
    placeCaretAtEnd(el);
  } finally {
    syncingBridge = false;
  }
  return true;
}

function insertSyntheticStep(reuseToken) {
  var token = expectedToken();
  if (!reuseToken) {
    stepSeq += 1;
    token = String(stepSeq);
    tokenStack.push(token);
    tokenRedo = [];
  }
  return replaceBridgeToken(token);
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

function rebuildBridge() {
  createBridge();
  resetTokenState();
  pendingRecord = false;
  var applied = undo.length;
  var undone = redo.length;
  var total = applied + undone;
  for (var i = 0; i < total; i++) insertSyntheticStep();
  for (var r = 0; r < undone; r++) {
    runNativeHistory('undo');
    popTokenForUndo();
  }
}

function realignBridgeIfNeeded() {
  if (syncingBridge || applyingNativeHistory) {
    scheduleRealign();
    return;
  }
  if (!bridgeOutOfSync()) return;
  rebuildBridge();
}

function scheduleReclaim() {
  if (reclaimTimer) clearTimeout(reclaimTimer);
  reclaimTimer = setTimeout(function () {
    reclaimTimer = 0;
    if (!canFocusBridge()) return;
    if (pendingRecord) insertSyntheticStep(true);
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
    rebuildBridge();
    return;
  }
  insertSyntheticStep();
}

export function syncBridgeAfterAppUndo() {
  if (applyingNativeHistory) return;
  popTokenForUndo();
  runNativeHistory('undo');
  scheduleRealign();
}

export function syncBridgeAfterAppRedo() {
  if (applyingNativeHistory) return;
  pushTokenForRedo();
  runNativeHistory('redo');
  scheduleRealign();
}

export function resetIosUndoBridge() {
  pendingRecord = false;
  resetTokenState();
  createBridge();
}

export function suppressIosUndoBridgeHistory(on) {
  if (on) pushSuppressNativeHistory();
  else popSuppressNativeHistory();
}
