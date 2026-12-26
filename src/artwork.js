import paper from 'paper';
import { layers } from './canvas.js';

export function snapshotClear() {
  var fills = [];
  var extras = [];
  if (layers.patLayer) {
    layers.patLayer.children.forEach(function (item, index) {
      if (item.data && item.data.fillable) {
        fills.push({
          item: item,
          fill: item.fillColor ? item.fillColor.clone() : new paper.Color('white')
        });
      } else if (item.data && (item.data.mediaFill || item.data.pencilFill)) {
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

export function artworkIsBlank(snap) {
  var painted = snap.fills.some(function (entry) {
    var c = entry.fill;
    if (!c) return false;
    if (c.gradient) return true;
    return !(c.red > 0.99 && c.green > 0.99 && c.blue > 0.99);
  });
  return !painted && snap.extras.length === 0;
}

export function hasCanvasChanges() {
  return !artworkIsBlank(snapshotClear());
}
