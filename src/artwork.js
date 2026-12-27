import paper from 'paper';
import { layers } from './canvas.js';

function cloneFill(item) {
  if (!item || !item.fillColor) return new paper.Color('white');
  if (typeof item.fillColor.clone === 'function') return item.fillColor.clone();
  try {
    return new paper.Color(item.fillColor);
  } catch (e) {
    return new paper.Color('white');
  }
}

function isArtworkExtra(item) {
  if (!item) return false;
  var data = item.data || {};
  if (data.fillable || data.outline) return false;
  // Stay-in-lines Pencil and Brush strokes live on the pattern layer as rasters
  // tagged mediaStroke/pencilStroke. Older pencil-fill overlays used mediaFill.
  return !!(
    data.mediaFill || data.pencilFill ||
    data.mediaStroke || data.pencilStroke || data.penStroke ||
    item.className === 'Raster'
  );
}

function eachChild(layer, fn) {
  if (!layer || !layer.children) return;
  var children = layer.children;
  for (var i = 0; i < children.length; i++) fn(children[i], i);
}

export function snapshotClear() {
  var fills = [];
  var extras = [];
  eachChild(layers.patLayer, function (item, index) {
    if (item.data && item.data.fillable) {
      fills.push({
        item: item,
        fill: cloneFill(item)
      });
    } else if (isArtworkExtra(item)) {
      extras.push({ item: item, layer: layers.patLayer, index: index });
    }
  });
  eachChild(layers.brushLayer, function (item, index) {
    extras.push({ item: item, layer: layers.brushLayer, index: index });
  });
  extras.sort(function (a, b) { return a.index - b.index; });
  return { fills: fills, extras: extras };
}

function isPaintedFill(fill) {
  if (!fill) return false;
  var c = fill;
  if (typeof c === 'string' || typeof c.red !== 'number') {
    try { c = new paper.Color(fill); } catch (e) { return true; }
  }
  if (!c) return false;
  if (c.gradient) return true;
  if (typeof c.red !== 'number' || typeof c.green !== 'number' || typeof c.blue !== 'number') return true;
  return !(c.red > 0.99 && c.green > 0.99 && c.blue > 0.99);
}

export function artworkIsBlank(snap) {
  var painted = snap.fills.some(function (entry) {
    return isPaintedFill(entry.fill);
  });
  return !painted && snap.extras.length === 0;
}

export function hasCanvasChanges() {
  return !artworkIsBlank(snapshotClear());
}
