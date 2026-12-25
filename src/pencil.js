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
  var n00 = hash2(x0, y0), n10 = hash2(x0 + 1, y0);
  var n01 = hash2(x0, y0 + 1), n11 = hash2(x0 + 1, y0 + 1);
  var nx0 = n00 + (n10 - n00) * sx;
  var nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

export function paperGrain(x, y) {
  var tooth = hash2(Math.floor(x * 2.4), Math.floor(y * 2.4));
  var fiber = 0.5 + 0.5 * Math.sin(x * 1.35 + y * 0.22);
  return tooth * 0.62 + fiber * 0.38;
}

export function crayonGrain(x, y) {
  var clump = smoothNoise(x * 0.11, y * 0.11);
  var wax = hash2(Math.floor(x * 0.55), Math.floor(y * 0.55));
  var chip = hash2(Math.floor(x * 1.1 + 3), Math.floor(y * 1.1));
  return clump * 0.5 + wax * 0.32 + chip * 0.18;
}

export function regionKey(item) {
  if (!item) return 'free';
  var b = item.bounds;
  return (item.pathData || '') + '|' + b.x.toFixed(1) + ',' + b.y.toFixed(1) + ',' + b.width.toFixed(1);
}

function path2DFromItem(item) {
  if (!item) return null;
  var data = item.pathData;
  if (!data && typeof item.toPath === 'function') {
    try {
      var converted = item.toPath(false);
      data = converted && converted.pathData;
      if (converted) converted.remove();
    } catch (e) { data = null; }
  }
  if (!data) return null;
  try { return new Path2D(data); }
  catch (e) { return null; }
}

function clipRule(item) {
  return item && item.fillRule === 'evenodd' ? 'evenodd' : 'nonzero';
}

function maskCanvasToRegion(src, bounds, item) {
  var masked = makeCanvas(src.width, src.height);
  var ctx = masked.getContext('2d', { willReadFrequently: true });
  var p2d = path2DFromItem(item);
  if (p2d) {
    ctx.save();
    ctx.translate(-bounds.x, -bounds.y);
    ctx.clip(p2d, clipRule(item));
    ctx.drawImage(src, bounds.x, bounds.y);
    ctx.restore();
  } else {
    ctx.drawImage(src, 0, 0);
  }
  // Path2D clip can miss degenerate or unmatched paths. Punch out every pixel
  // whose project point is outside the Paper.js region so Stay in lines never
  // leaves a wash/bleed disk filling or spilling across the shape.
  var img = ctx.getImageData(0, 0, masked.width, masked.height);
  var data = img.data;
  var punched = false;
  for (var y = 0; y < masked.height; y++) {
    for (var x = 0; x < masked.width; x++) {
      var i = (y * masked.width + x) * 4;
      if (data[i + 3] < 1) continue;
      if (!item.contains(new paper.Point(bounds.x + x + 0.5, bounds.y + y + 0.5))) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        punched = true;
      }
    }
  }
  if (punched) ctx.putImageData(img, 0, 0);
  return masked;
}

function makeCanvas(w, h) {
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function rasterFromCanvas(canvas, bounds, media) {
  var raster = new paper.Raster(canvas);
  raster.position = bounds.center;
  raster.blendMode = media === 'watercolor' ? 'multiply' : 'normal';
  return raster;
}

export function findRegionOverlays(item) {
  var key = regionKey(item);
  var found = [];
  var layer = item && item.parent ? item.parent : layers.patLayer;
  if (!layer) return found;
  layer.children.forEach(function (child) {
    if (child.data && child.data.mediaFill && child.data.regionKey === key) found.push(child);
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

function depositDisk(ctx, bounds, cx, cy, radius, rgb, strength, media) {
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
      var dist = Math.sqrt(d2) / radius;
      var add = 0, shade = 1;
      if (media === 'pencil') {
        var grain = paperGrain(gx, gy);
        var hatch = ((Math.floor(gx * 1.7 + gy * 0.4) % 2) === 0) ? 1 : 0.72;
        if (grain < 0.38) continue;
        add = strength * (1 - dist) * (0.18 + grain * 0.55) * hatch;
        shade = 0.55 + grain * 0.4;
      } else if (media === 'crayon') {
        var cg = crayonGrain(gx, gy);
        var edge = dist > 0.72 ? hash2(gx * 0.8, gy * 0.8) : 1;
        if (cg < 0.28 || edge < 0.35) continue;
        add = strength * (1 - dist * 0.7) * (0.28 + cg * 0.7);
        shade = 0.62 + cg * 0.35;
      } else if (media === 'watercolor') {
        var wg = paperGrain(gx, gy);
        add = strength * Math.pow(1 - dist, 1.6) * (0.12 + wg * 0.18);
        shade = 0.78 + wg * 0.18;
      } else {
        add = strength * (1 - dist * 0.15);
        shade = 1;
      }
      if (add <= 0.01) continue;
      var i = (y * w + x) * 4;
      var oa = data[i + 3] / 255;
      var na = 1 - (1 - oa) * (1 - Math.min(0.95, add));
      var pr = rgb.r * shade, pg = rgb.g * shade, pb = rgb.b * shade;
      if (oa < 0.01) {
        data[i] = pr; data[i + 1] = pg; data[i + 2] = pb;
      } else {
        var dark = media === 'watercolor' ? 0.55 : 0.28;
        data[i] = Math.min(data[i], data[i] * (1 - add) + pr * add);
        data[i + 1] = Math.min(data[i + 1], data[i + 1] * (1 - add) + pg * add);
        data[i + 2] = Math.min(data[i + 2], data[i + 2] * (1 - add) + pb * add);
        data[i] = Math.min(data[i], pr + (data[i] - pr) * dark);
        data[i + 1] = Math.min(data[i + 1], pg + (data[i + 1] - pg) * dark);
        data[i + 2] = Math.min(data[i + 2], pb + (data[i + 2] - pb) * dark);
      }
      data[i + 3] = Math.round(Math.max(oa, na) * 255);
    }
  }
  ctx.putImageData(img, x0, y0);
}

function paintFillTexture(item, color, media) {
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
      var i = (y * canvas.width + x) * 4;
      if (media === 'pencil') {
        var grain = paperGrain(gx, gy);
        var hatch = ((Math.floor(gx + gy * 0.28) % 2) === 0) ? 1 : 0.7;
        var tooth = grain * hatch;
        if (tooth < 0.42) { data[i + 3] = 0; continue; }
        var cover = Math.min(1, 0.38 + (tooth - 0.42) * 1.35);
        var shade = 0.52 + grain * 0.42;
        data[i] = Math.round(rgb.r * shade);
        data[i + 1] = Math.round(rgb.g * shade);
        data[i + 2] = Math.round(rgb.b * shade);
        data[i + 3] = Math.round(255 * cover);
      } else {
        var cg = crayonGrain(gx, gy);
        var broken = hash2(Math.floor(gx * 0.22), Math.floor(gy * 0.22));
        var ridge = ((Math.floor(gx * 0.18 + gy * 0.07) % 5) === 0) ? 0.35 : 1;
        if (cg < 0.26 || broken < 0.22) { data[i + 3] = 0; continue; }
        var ccover = Math.min(1, (0.42 + (cg - 0.26) * 1.2) * ridge);
        var cshade = 0.5 + cg * 0.28;
        data[i] = Math.round(rgb.r * cshade);
        data[i + 1] = Math.round(rgb.g * cshade);
        data[i + 2] = Math.round(rgb.b * cshade);
        data[i + 3] = Math.round(255 * ccover);
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  var clipped = maskCanvasToRegion(canvas, bounds, item);

  layers.patLayer.activate();
  var raster = rasterFromCanvas(clipped, bounds, media);
  raster.data.mediaFill = true;
  raster.data.pencilFill = true;
  raster.data.regionKey = regionKey(item);
  raster.data.color = hex;
  raster.data.media = media;
  insertAboveRegion(item, raster);
  return raster;
}

export function createPencilFill(item, color) {
  return paintFillTexture(item, color, 'pencil');
}

export function createCrayonFill(item, color) {
  return paintFillTexture(item, color, 'crayon');
}

export function startMediaStroke(item, point, color, size, stayInLines, media) {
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
    hex: paperColorToHex(color),
    rgb: hexToRgb(paperColorToHex(color)),
    size: size,
    last: point.clone(),
    raster: null,
    stayInLines: !!stayInLines,
    media: media || 'pencil'
  };
  var radius = Math.max(1.2, size / 2);
  depositDisk(ctx, bounds, point.x, point.y, radius, stroke.rgb, media === 'watercolor' ? 0.28 : 0.7, stroke.media);
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  stroke.raster = placeStrokeRaster(stroke);
  return stroke;
}

export function startPencilStroke(item, point, color, size, stayInLines) {
  return startMediaStroke(item, point, color, size, stayInLines, 'pencil');
}

function placeStrokeRaster(stroke) {
  if (stroke.raster) stroke.raster.remove();
  var raster = rasterFromCanvas(stroke.canvas, stroke.bounds, stroke.media);
  raster.data.mediaStroke = true;
  raster.data.pencilStroke = true;
  raster.data.regionKey = regionKey(stroke.item);
  raster.data.media = stroke.media;
  insertAboveRegion(stroke.item, raster);
  stroke.raster = raster;
  return raster;
}

export function extendPencilStroke(stroke, point) {
  if (!stroke) return;
  var from = stroke.last;
  var dist = from.getDistance(point);
  var step = Math.max(0.6, stroke.size * (stroke.media === 'crayon' ? 0.2 : 0.14));
  var n = Math.max(1, Math.ceil(dist / step));
  var radius = Math.max(1.2, stroke.size / 2);
  var strength = stroke.media === 'watercolor' ? 0.22 : stroke.media === 'crayon' ? 0.72 : 0.64;
  for (var i = 1; i <= n; i++) {
    var t = i / n;
    depositDisk(
      stroke.ctx, stroke.bounds,
      from.x + (point.x - from.x) * t,
      from.y + (point.y - from.y) * t,
      radius, stroke.rgb, strength, stroke.media
    );
  }
  stroke.last = point.clone();
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  placeStrokeRaster(stroke);
}

function clipStrokeCanvas(stroke) {
  if (!stroke.clipItem) return;
  var clipped = maskCanvasToRegion(stroke.canvas, stroke.bounds, stroke.clipItem);
  stroke.canvas = clipped;
  stroke.ctx = clipped.getContext('2d', { willReadFrequently: true });
}

export function finishPencilStroke(stroke) {
  if (!stroke) return null;
  if (stroke.stayInLines) clipStrokeCanvas(stroke);
  return placeStrokeRaster(stroke);
}

export function cancelPencilStroke(stroke) {
  if (stroke && stroke.raster) stroke.raster.remove();
}
