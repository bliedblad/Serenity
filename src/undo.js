import { historyIcon } from './icons.js';
import { hasCanvasChanges } from './artwork.js';
import {
  recordBridgeUndoStep,
  syncBridgeAfterAppUndo,
  syncBridgeAfterAppRedo,
  resetIosUndoBridge
} from './ios-undo-bridge.js';

export const undo = [];
export const redo = [];
const MAX_UNDO = 50;

export function pushUndo(cmd) {
  undo.push(cmd);
  var shifted = false;
  if (undo.length > MAX_UNDO) {
    undo.shift();
    shifted = true;
  }
  redo.length = 0;
  updUndoUI();
  recordBridgeUndoStep(shifted);
}

export function doUndo() {
  if (!undo.length) return;
  const c = undo.pop();
  c.undo();
  redo.push(c);
  updUndoUI();
  syncBridgeAfterAppUndo();
}

export function doRedo() {
  if (!redo.length) return;
  const c = redo.pop();
  c.redo();
  undo.push(c);
  updUndoUI();
  syncBridgeAfterAppRedo();
}

export function resetUndoHistory() {
  undo.length = 0;
  redo.length = 0;
  resetIosUndoBridge();
  updUndoUI();
}

export function jumpToHistory(index) {
  var target = Math.max(0, Math.min(index, undo.length + redo.length));
  while (undo.length > target) doUndo();
  while (undo.length < target) doRedo();
}

function setActionEnabled(id, on) {
  var el = document.getElementById(id);
  if (!el) return;
  el.disabled = !on;
  el.style.opacity = '';
}

export function renderHistory() {
  var list = document.getElementById('history-list');
  var sub = document.getElementById('history-sub');
  if (!list) return;
  var applied = undo.length;
  var total = undo.length + redo.length;
  if (sub) {
    sub.textContent = total
      ? applied + ' of ' + total + ' steps applied. Click a step to go back or forward to it.'
      : 'Each fill, stroke, or clear becomes a step here.';
  }
  list.innerHTML = '';
  var rows = [];
  undo.forEach(function (cmd, i) { rows.push({ cmd: cmd, i: i + 1, undone: false }); });
  redo.slice().reverse().forEach(function (cmd, i) {
    rows.push({ cmd: cmd, i: applied + i + 1, undone: true });
  });
  rows.reverse().forEach(function (row) {
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', row.i === applied ? 'true' : 'false');
    b.className = row.i === applied ? 'on' : row.undone ? 'undone' : '';
    b.title = row.undone ? 'Redo up to here' : row.i === applied ? 'Current state' : 'Undo back to here';
    b.innerHTML = historyIcon(row.cmd.kind || 'fill') + '<span>' + (row.cmd.label || 'Step') + '</span>';
    b.onclick = function () { jumpToHistory(row.i); };
    list.appendChild(b);
  });
  var base = document.createElement('button');
  base.type = 'button';
  base.setAttribute('role', 'option');
  base.setAttribute('aria-selected', applied === 0 ? 'true' : 'false');
  base.className = applied === 0 ? 'on' : '';
  base.title = 'Before the first step';
  base.innerHTML = historyIcon('paper') + '<span>Blank pattern</span>';
  base.onclick = function () { jumpToHistory(0); };
  list.appendChild(base);
}

function closeHistoryIfEmpty() {
  var pop = document.getElementById('history-pop');
  var btn = document.getElementById('history-btn');
  if (pop && !pop.hidden) {
    pop.hidden = true;
    if (btn) {
      btn.classList.remove('on');
      btn.setAttribute('aria-expanded', 'false');
    }
  }
}

export function updUndoUI() {
  var hasHistory = undo.length + redo.length > 0;
  setActionEnabled('undo-btn', undo.length > 0);
  setActionEnabled('redo-btn', redo.length > 0);
  setActionEnabled('clear-btn', hasCanvasChanges());
  setActionEnabled('history-btn', hasHistory);
  if (!hasHistory) closeHistoryIfEmpty();
  renderHistory();
}

export class FillCmd {
  constructor(item, oldC, newC) {
    this.item = item; this.old = oldC; this.new_ = newC;
    this.label = 'Fill'; this.kind = 'fill';
  }
  undo() { this.item.fillColor = this.old; }
  redo() { this.item.fillColor = this.new_; }
}

export class BrushCmd {
  constructor(path, layer, label, kind) {
    this.p = path; this.layer = layer; this.removed = false;
    this.label = label || 'Stroke';
    this.kind = kind || 'pen';
  }
  undo() { this.p.remove(); this.removed = true; }
  redo() { this.layer.addChild(this.p); this.removed = false; }
}

export class RemoveItemCmd {
  constructor(item, layer, index) {
    this.item = item;
    this.layer = layer;
    this.index = index;
    this.label = 'Erase';
    this.kind = 'eraser';
  }
  undo() {
    if (!this.layer) return;
    var idx = Math.max(0, Math.min(this.index, this.layer.children.length));
    this.layer.insertChild(idx, this.item);
  }
  redo() { this.item.remove(); }
}

export class RegionPaintCmd {
  constructor(item, oldFill, newFill, oldOverlays, newOverlay, layer, label, kind) {
    this.item = item;
    this.oldFill = oldFill;
    this.newFill = newFill;
    this.oldOverlays = oldOverlays || [];
    this.newOverlay = newOverlay || null;
    this.layer = layer;
    this.label = label || 'Fill';
    this.kind = kind || 'fill';
  }
  undo() {
    this.item.fillColor = this.oldFill;
    if (this.newOverlay) this.newOverlay.remove();
    this.oldOverlays.forEach(function (ov) {
      this.layer.insertChild(this.item.index + 1, ov);
    }, this);
  }
  redo() {
    this.item.fillColor = this.newFill;
    this.oldOverlays.forEach(function (ov) { ov.remove(); });
    if (this.newOverlay) this.layer.insertChild(this.item.index + 1, this.newOverlay);
  }
}
