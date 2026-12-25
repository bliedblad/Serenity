import paper from 'paper';
import { SZ } from './state.js';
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
  var tooth = hash2(Math.floor(x * 1.85), Math.floor(y * 1.85));
  var fiber = 0.5 + 0.5 * Math.sin(x * 0.91 + y * 0.17);
  var coarse = smoothNoise(x * 0.19, y * 0.19);
  return tooth * 0.5 + fiber * 0.22 + coarse * 0.28;
}

export function regionKey(item) {
  if (!item) return 'free';
  var b = item.bounds;
  return (item.pathData || '') + '|' + b.x.toFixed(1) + ',' + b.y.toFixed(1) + ',' + b.width.toFixed(1);
}

function path2DFromItem(item) {
  if (!item || !item.pathData) return null;
  try { return new Path2D(item.pathData); }
  catch (e) { return null; }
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
  raster.blendMode = 'multiply';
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
  if (!item) {
    layers.brushLayer.addChild(node);
    return;
  }
  var parent = item.parent || layers.patLayer;
  parent.insertChild(item.index + 1, node);
}

function depositDisk(ctx, bounds, cx, cy, radius, rgb, strength) {
  var x0 = Math.max(0, Math.floor(cx - bounds.x - radius - 1));
  var y0 = Math.max(0, Math.floor(cy - bounds.y - radius - 1));
  var x1 = Math.min(ctx.canvas.width, Math.ceil(cx - bounds.x + radius + 1));
  var y1 = Math.min(ctx.canvas.height, Math.ceil(cy - bounds.y + radius + 1));
  var w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  var img = ctx.getImageData(x0, y0, w, h);
  var data = img.data;
  var r2 = radius * radius;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var gx = bounds.x + x0 + x;
      var gy = bounds.y + y0 + y;
      var dx = gx - cx, dy = gy - cy;
      var d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      var grain = paperGrain(gx, gy);
      if (grain < 0.34) continue;
      var falloff = 1 - Math.sqrt(d2) / radius;
      var add = strength * falloff * (0.22 + grain * 0.7);
      if (add <= 0.01) continue;
      var i = (y * w + x) * 4;
      var oa = data[i + 3] / 255;
      var na = 1 - (1 - oa) * (1 - Math.min(0.92, add));
      var shade = 0.62 + grain * 0.38;
      var pr = rgb.r * shade, pg = rgb.g * shade, pb = rgb.b * shade;
      if (oa < 0.01) {
        data[i] = pr; data[i + 1] = pg; data[i + 2] = pb;
      } else {
        data[i] = Math.min(data[i], data[i] * (1 - add) + pr * add);
        data[i + 1] = Math.min(data[i + 1], data[i + 1] * (1 - add) + pg * add);
        data[i + 2] = Math.min(data[i + 2], data[i + 2] * (1 - add) + pb * add);
        data[i] = Math.min(data[i], pr + (data[i] - pr) * 0.35);
        data[i + 1] = Math.min(data[i + 1], pg + (data[i + 1] - pg) * 0.35);
        data[i + 2] = Math.min(data[i + 2], pb + (data[i + 2] - pb) * 0.35);
      }
      data[i + 3] = Math.round(Math.max(oa, na) * 255);
    }
  }
  ctx.putImageData(img, x0, y0);
}

export function createPencilFill(item, color) {
  var bounds = item.bounds.expand(2);
  var canvas = makeCanvas(bounds.width, bounds.height);
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var hex = paperColorToHex(color);
  var rgb = hexToRgb(hex);
  var img = ctx.createImageData(canvas.width, canvas.height);
  var data = img.data;
  var ox = bounds.x, oy = bounds.y;

  for (var y = 0; y < canvas.height; y++) {
    for (var x = 0; x < canvas.width; x++) {
      var gx = ox + x, gy = oy + y;
      var grain = paperGrain(gx, gy);
      var hatch = ((Math.floor(gx + gy * 0.35) % 3) === 0) ? 1 : 0;
      var cross = ((Math.floor(gx * 0.4 - gy) % 4) === 0) ? 0.55 : 0;
      var tooth = grain * 0.72 + hatch * 0.2 + cross * 0.08;
      var i = (y * canvas.width + x) * 4;
      if (tooth < 0.4) {
        data[i + 3] = 0;
        continue;
      }
      var cover = Math.min(1, 0.42 + (tooth - 0.4) * 1.15);
      var shade = 0.58 + grain * 0.42;
      data[i] = Math.round(rgb.r * shade);
      data[i + 1] = Math.round(rgb.g * shade);
      data[i + 2] = Math.round(rgb.b * shade);
      data[i + 3] = Math.round(255 * cover);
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

export function startPencilStroke(item, point, color, size, stayInLines) {
  var bounds = stayInLines && item
    ? item.bounds.expand(size + 4)
    : new paper.Rectangle(0, 0, SZ, SZ);
  var canvas = makeCanvas(bounds.width, bounds.height);
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var stroke = {
    item: stayInLines ? item : null,
    clipItem: stayInLines ? item : null,
    bounds: bounds,
    canvas: canvas,
    ctx: ctx,
    color: color.clone ? color.clone() : color,
    hex: paperColorToHex(color),
    rgb: hexToRgb(paperColorToHex(color)),
    size: size,
    last: point.clone(),
    raster: null,
    stayInLines: !!stayInLines
  };
  depositDisk(ctx, bounds, point.x, point.y, Math.max(1.4, size / 2), stroke.rgb, 0.55);
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  stroke.raster = placeStrokeRaster(stroke);
  return stroke;
}

function placeStrokeRaster(stroke) {
  if (stroke.raster) stroke.raster.remove();
  var raster = rasterFromCanvas(stroke.canvas, stroke.bounds);
  raster.data.pencilStroke = true;
  raster.data.regionKey = regionKey(stroke.item);
  insertAboveRegion(stroke.item, raster);
  stroke.raster = raster;
  return raster;
}

export function extendPencilStroke(stroke, point) {
  if (!stroke) return;
  var from = stroke.last;
  var dist = from.getDistance(point);
  var step = Math.max(0.7, stroke.size * 0.16);
  var n = Math.max(1, Math.ceil(dist / step));
  var radius = Math.max(1.4, stroke.size / 2);
  for (var i = 1; i <= n; i++) {
    var t = i / n;
    depositDisk(
      stroke.ctx, stroke.bounds,
      from.x + (point.x - from.x) * t,
      from.y + (point.y - from.y) * t,
      radius, stroke.rgb, 0.5
    );
  }
  stroke.last = point.clone();
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  placeStrokeRaster(stroke);
}

function clipStrokeCanvas(stroke) {
  var p2d = path2DFromItem(stroke.clipItem);
  if (!p2d) return;
  var src = stroke.canvas;
  var clipped = makeCanvas(src.width, src.height);
  var ctx = clipped.getContext('2d', { willReadFrequently: true });
  ctx.save();
  ctx.translate(-stroke.bounds.x, -stroke.bounds.y);
  ctx.clip(p2d);
  ctx.drawImage(src, stroke.bounds.x, stroke.bounds.y);
  ctx.restore();
  stroke.canvas = clipped;
  stroke.ctx = clipped.getContext('2d', { willReadFrequently: true });
}

export function finishPencilStroke(stroke) {
  if (!stroke) return null;
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  var raster = placeStrokeRaster(stroke);
  raster.data.pencilStroke = true;
  raster.data.regionKey = regionKey(stroke.item);
  return raster;
}

export function cancelPencilStroke(stroke) {
  if (stroke && stroke.raster) stroke.raster.remove();
}
