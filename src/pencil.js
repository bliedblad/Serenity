import paper from 'paper';
import { layers } from './canvas.js';
import { hexToRgb, paperColorToHex } from './color-utils.js';

function hash2(x, y) {
  var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, y) {
  var x0 = Math.floor(x), y0 = Math.floor(y);
  var fx = x - x0, fy = y - y0;
  var sx = fx * fx * (3 - 2 * fx);
  var sy = fy * fy * (3 - 2 * fy);
  var n00 = hash2(x0, y0);
  var n10 = hash2(x0 + 1, y0);
  var n01 = hash2(x0, y0 + 1);
  var n11 = hash2(x0 + 1, y0 + 1);
  var nx0 = n00 + (n10 - n00) * sx;
  var nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

export function paperGrain(x, y) {
  var n = smoothNoise(x * 0.085, y * 0.085) * 0.55
    + smoothNoise(x * 0.27, y * 0.27) * 0.3
    + hash2(x * 1.7, y * 1.9) * 0.15;
  var fiber = 0.5 + 0.5 * Math.sin(x * 0.37 + y * 0.11);
  return n * 0.82 + fiber * 0.18;
}

export function regionKey(item) {
  if (!item) return '';
  var b = item.bounds;
  return (item.pathData || '') + '|' + b.x.toFixed(1) + ',' + b.y.toFixed(1) + ',' + b.width.toFixed(1);
}

function path2DFromItem(item) {
  try {
    return new Path2D(item.pathData);
  } catch (e) {
    return null;
  }
}

function makeCanvas(w, h) {
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function rasterFromCanvas(canvas, bounds) {
  var raster = new paper.Raster(canvas);
  raster.position = bounds.center;
  return raster;
}

export function findRegionOverlays(item) {
  var key = regionKey(item);
  var found = [];
  var layer = item && item.parent ? item.parent : layers.patLayer;
  if (!layer) return found;
  layer.children.forEach(function (child) {
    if (child.data && child.data.pencilFill && child.data.regionKey === key) found.push(child);
  });
  return found;
}

function insertAboveRegion(item, node) {
  var parent = item.parent || layers.patLayer;
  parent.insertChild(item.index + 1, node);
}

export function removeRegionOverlays(item) {
  findRegionOverlays(item).forEach(function (child) { child.remove(); });
}

export function createPencilFill(item, color) {
  var bounds = item.bounds.expand(2);
  var canvas = makeCanvas(bounds.width, bounds.height);
  var ctx = canvas.getContext('2d');
  var hex = paperColorToHex(color);
  var rgb = hexToRgb(hex);
  var img = ctx.createImageData(canvas.width, canvas.height);
  var data = img.data;
  var ox = bounds.x, oy = bounds.y;

  for (var y = 0; y < canvas.height; y++) {
    for (var x = 0; x < canvas.width; x++) {
      var gx = ox + x, gy = oy + y;
      var grain = paperGrain(gx, gy);
      var hatch = 0.5 + 0.5 * Math.sin((gx * 0.9 + gy * 0.35) * 0.85);
      var cross = 0.5 + 0.5 * Math.sin((gx * -0.4 + gy * 1.1) * 0.7);
      var tooth = grain * 0.5 + hatch * 0.32 + cross * 0.18;
      var cover = tooth < 0.38 ? 0.22 + tooth * 0.55 : 0.62 + tooth * 0.34;
      var shade = 0.7 + grain * 0.38;
      var paperShow = (1 - cover) * 0.55;
      var i = (y * canvas.width + x) * 4;
      data[i] = Math.min(255, rgb.r * shade * cover + 255 * paperShow + 18);
      data[i + 1] = Math.min(255, rgb.g * shade * cover + 252 * paperShow + 16);
      data[i + 2] = Math.min(255, rgb.b * shade * cover + 245 * paperShow + 12);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  var clipped = makeCanvas(canvas.width, canvas.height);
  var cctx = clipped.getContext('2d');
  var p2d = path2DFromItem(item);
  cctx.save();
  cctx.translate(-bounds.x, -bounds.y);
  if (p2d) cctx.clip(p2d);
  cctx.drawImage(canvas, bounds.x, bounds.y);
  cctx.restore();

  layers.patLayer.activate();
  var raster = rasterFromCanvas(clipped, bounds);
  raster.data.pencilFill = true;
  raster.data.regionKey = regionKey(item);
  raster.data.color = hex;
  insertAboveRegion(item, raster);
  return raster;
}

export function startPencilStroke(item, point, color, size) {
  var bounds = item.bounds.expand(size + 4);
  var canvas = makeCanvas(bounds.width, bounds.height);
  var ctx = canvas.getContext('2d');
  var stroke = {
    item: item,
    bounds: bounds,
    canvas: canvas,
    ctx: ctx,
    color: color.clone ? color.clone() : color,
    hex: paperColorToHex(color),
    size: size,
    last: point.clone(),
    raster: null,
    seed: Math.random() * 1000
  };
  stampPencil(stroke, point.x, point.y);
  clipStrokeCanvas(stroke);
  stroke.raster = placeStrokeRaster(stroke);
  return stroke;
}

function placeStrokeRaster(stroke) {
  layers.patLayer.activate();
  if (stroke.raster) stroke.raster.remove();
  var raster = rasterFromCanvas(stroke.canvas, stroke.bounds);
  raster.data.pencilStroke = true;
  raster.data.regionKey = regionKey(stroke.item);
  insertAboveRegion(stroke.item, raster);
  stroke.raster = raster;
  return raster;
}

function stampPencil(stroke, x, y) {
  var ctx = stroke.ctx;
  var rgb = hexToRgb(stroke.hex);
  var r = Math.max(1.2, stroke.size / 2);
  var ox = stroke.bounds.x, oy = stroke.bounds.y;
  var count = Math.max(14, Math.round(stroke.size * 3.2));
  for (var i = 0; i < count; i++) {
    var a = hash2(x + i * 0.17, y + stroke.seed) * Math.PI * 2;
    var d = hash2(y + i * 0.31, x + stroke.seed) * r;
    var px = x + Math.cos(a) * d;
    var py = y + Math.sin(a) * d;
    var grain = paperGrain(px, py);
    if (grain < 0.18) continue;
    var alpha = 0.22 + grain * 0.62;
    var shade = 0.72 + grain * 0.34;
    ctx.fillStyle = 'rgba(' + Math.round(rgb.r * shade) + ',' + Math.round(rgb.g * shade) + ',' + Math.round(rgb.b * shade) + ',' + alpha.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(px - ox, py - oy, 0.7 + grain * 1.45, 0, Math.PI * 2);
    ctx.fill();
  }
  // Soft core so the stroke reads as layered pigment, not a flat marker.
  var coreGrain = paperGrain(x, y);
  ctx.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + (0.08 + coreGrain * 0.16).toFixed(3) + ')';
  ctx.beginPath();
  ctx.arc(x - ox, y - oy, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
}

export function extendPencilStroke(stroke, point) {
  if (!stroke) return;
  var from = stroke.last;
  var dist = from.getDistance(point);
  var step = Math.max(0.8, stroke.size * 0.18);
  var n = Math.max(1, Math.ceil(dist / step));
  for (var i = 1; i <= n; i++) {
    var t = i / n;
    stampPencil(stroke, from.x + (point.x - from.x) * t, from.y + (point.y - from.y) * t);
  }
  stroke.last = point.clone();
  clipStrokeCanvas(stroke);
  placeStrokeRaster(stroke);
}

function clipStrokeCanvas(stroke) {
  var p2d = path2DFromItem(stroke.item);
  if (!p2d) return;
  var src = stroke.canvas;
  var clipped = makeCanvas(src.width, src.height);
  var ctx = clipped.getContext('2d');
  ctx.save();
  ctx.translate(-stroke.bounds.x, -stroke.bounds.y);
  ctx.clip(p2d);
  ctx.drawImage(src, stroke.bounds.x, stroke.bounds.y);
  ctx.restore();
  stroke.canvas = clipped;
  stroke.ctx = clipped.getContext('2d');
}

export function finishPencilStroke(stroke) {
  if (!stroke) return null;
  clipStrokeCanvas(stroke);
  var raster = placeStrokeRaster(stroke);
  raster.data.pencilStroke = true;
  raster.data.regionKey = regionKey(stroke.item);
  return raster;
}
