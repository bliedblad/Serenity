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

function maskCanvasToRegion(src, bounds, item, opts) {
  opts = opts || {};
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
  // Path2D clip can miss degenerate or unmatched paths. Punch out pixels
  // whose project point is outside the Paper.js region so Stay in lines never
  // leaves a wash/bleed disk filling or spilling across the shape.
  // Live strokes punch only the dirty stamp box so large Mandala regions do not
  // stall the main thread and restamp while the stylus is held still.
  var punch = opts.punch !== false || !p2d || !!opts.dirty;
  if (!punch) return masked;
  var xStart = 0, yStart = 0, xEnd = masked.width, yEnd = masked.height;
  if (opts.dirty) {
    xStart = Math.max(0, Math.floor(opts.dirty.x0));
    yStart = Math.max(0, Math.floor(opts.dirty.y0));
    xEnd = Math.min(masked.width, Math.ceil(opts.dirty.x1));
    yEnd = Math.min(masked.height, Math.ceil(opts.dirty.y1));
  }
  var dw = xEnd - xStart, dh = yEnd - yStart;
  if (dw <= 0 || dh <= 0) return masked;
  var img = ctx.getImageData(xStart, yStart, dw, dh);
  var data = img.data;
  var punched = false;
  for (var y = 0; y < dh; y++) {
    for (var x = 0; x < dw; x++) {
      var i = (y * dw + x) * 4;
      if (data[i + 3] < 1) continue;
      if (!item.contains(new paper.Point(bounds.x + xStart + x + 0.5, bounds.y + yStart + y + 0.5))) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        punched = true;
      }
    }
  }
  if (punched) ctx.putImageData(img, xStart, yStart);
  return masked;
}

function makeCanvas(w, h) {
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// Stroke canvases deposit pigment at bounds.x + pixel. Paper.js positions a
// Raster by its center, so a fractional region rect plus a ceil()'d canvas
// shifts the displayed mark by up to half a pixel. That offset depends on
// which Mandala cell is being painted. Snap Stay-in-lines stroke bounds to
// the integer pixel grid so the raster stays locked to the deposited mark.
function snapStrokeBounds(rect) {
  var x0 = Math.floor(rect.x);
  var y0 = Math.floor(rect.y);
  var x1 = Math.ceil(rect.x + rect.width);
  var y1 = Math.ceil(rect.y + rect.height);
  return new paper.Rectangle(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
}

function rasterFromCanvas(canvas, bounds, media, multiply) {
  var raster = new paper.Raster(canvas);
  raster.position = bounds.center;
  raster.blendMode = multiply ? 'multiply' : 'normal';
  return raster;
}

function placeCanvasRaster(canvas, bounds, multiply) {
  var raster = new paper.Raster(canvas);
  // Canvas pixel (0,0) maps to bounds origin. Size comes from the canvas, which
  // matches the snapped stroke bounds exactly.
  raster.position = new paper.Point(
    bounds.x + canvas.width / 2,
    bounds.y + canvas.height / 2
  );
  raster.blendMode = multiply ? 'multiply' : 'normal';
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

function depositWatercolor(ctx, bounds, cx, cy, radius, rgb, strength) {
  var pad = radius * 1.22;
  var x0 = Math.max(0, Math.floor(cx - bounds.x - pad - 1));
  var y0 = Math.max(0, Math.floor(cy - bounds.y - pad - 1));
  var x1 = Math.min(ctx.canvas.width, Math.ceil(cx - bounds.x + pad + 1));
  var y1 = Math.min(ctx.canvas.height, Math.ceil(cy - bounds.y + pad + 1));
  var w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  var img = ctx.getImageData(x0, y0, w, h);
  var data = img.data;
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var gx = bounds.x + x0 + x;
      var gy = bounds.y + y0 + y;
      var dx = gx - cx, dy = gy - cy;
      var ang = Math.atan2(dy, dx);
      var wobble = 1
        + 0.18 * (smoothNoise(Math.cos(ang) * 2.4 + cx * 0.035, Math.sin(ang) * 2.4 + cy * 0.035) * 2 - 1)
        + 0.1 * (smoothNoise(gx * 0.09, gy * 0.09) * 2 - 1);
      var localR = Math.max(1.1, radius * wobble);
      var dist = Math.sqrt(dx * dx + dy * dy) / localR;
      if (dist > 1.12) continue;
      var body = dist < 0.38 ? 1 : Math.pow(Math.max(0, 1 - (dist - 0.38) / 0.74), 1.7);
      var gran = 0.78 + 0.22 * paperGrain(gx, gy);
      var bloom = 0.86 + 0.14 * smoothNoise(gx * 0.06 + 4, gy * 0.06);
      var add = strength * body * gran * bloom;
      if (add <= 0.008) continue;
      var rim = Math.exp(-Math.pow((dist - 0.82) / 0.2, 2));
      var pool = 1 - rim * 0.06;
      var i = (y * w + x) * 4;
      var oa = data[i + 3] / 255;
      var na = 1 - (1 - oa) * (1 - Math.min(0.48, add * 0.95));
      var pr = rgb.r * pool, pg = rgb.g * pool, pb = rgb.b * pool;
      if (oa < 0.012) {
        data[i] = pr; data[i + 1] = pg; data[i + 2] = pb;
      } else {
        var mix = Math.min(0.55, add * 1.15);
        data[i] = data[i] * (1 - mix) + pr * mix;
        data[i + 1] = data[i + 1] * (1 - mix) + pg * mix;
        data[i + 2] = data[i + 2] * (1 - mix) + pb * mix;
        data[i] *= 1 - add * 0.03;
        data[i + 1] *= 1 - add * 0.03;
        data[i + 2] *= 1 - add * 0.03;
      }
      data[i + 3] = Math.round(Math.max(oa, na) * 255);
    }
  }
  ctx.putImageData(img, x0, y0);
}

function depositDisk(ctx, bounds, cx, cy, radius, rgb, strength, media, opacity) {
  if (media === 'watercolor') {
    depositWatercolor(ctx, bounds, cx, cy, radius, rgb, strength);
    return;
  }
  var x0 = Math.max(0, Math.floor(cx - bounds.x - radius - 1));
  var y0 = Math.max(0, Math.floor(cy - bounds.y - radius - 1));
  var x1 = Math.min(ctx.canvas.width, Math.ceil(cx - bounds.x + radius + 1));
  var y1 = Math.min(ctx.canvas.height, Math.ceil(cy - bounds.y + radius + 1));
  var w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  var img = ctx.getImageData(x0, y0, w, h);
  var data = img.data;
  var r2 = radius * radius;
  var op = opacity == null ? 1 : opacity;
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
        // Pre-PR #8 Pencil (formerly Wash): smooth wash that darkens as it layers.
        var wgPencil = paperGrain(gx, gy);
        add = strength * Math.pow(1 - dist, 1.6) * (0.12 + wgPencil * 0.18);
        shade = 0.78 + wgPencil * 0.18;
      } else if (media === 'crayon') {
        var cg = crayonGrain(gx, gy);
        var edge = dist > 0.72 ? hash2(gx * 0.8, gy * 0.8) : 1;
        if (cg < 0.28 || edge < 0.35) continue;
        add = strength * (1 - dist * 0.7) * (0.28 + cg * 0.7);
        shade = 0.62 + cg * 0.35;
      } else if (media === 'sketch') {
        var grain = paperGrain(gx, gy);
        var hatch = ((Math.floor(gx * 1.7 + gy * 0.4) % 2) === 0) ? 1 : 0.72;
        if (grain < 0.38) continue;
        add = strength * (1 - dist) * (0.18 + grain * 0.55) * hatch;
        shade = 0.55 + grain * 0.4;
      } else {
        add = strength * (1 - dist * 0.15) * op;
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
        var dark = media === 'pencil' ? 0.55 : 0.28;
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

function bloomWatercolor(canvas) {
  var copy = makeCanvas(canvas.width, canvas.height);
  var cctx = copy.getContext('2d');
  cctx.drawImage(canvas, 0, 0);
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.filter = 'blur(1.15px)';
  ctx.globalAlpha = 0.9;
  ctx.drawImage(copy, 0, 0);
  ctx.restore();
  ctx.globalAlpha = 0.62;
  ctx.drawImage(copy, 0, 0);
  ctx.globalAlpha = 1;

  var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  var data = img.data;
  var w = canvas.width, h = canvas.height;
  var src = new Uint8ClampedArray(data);
  for (var y = 1; y < h - 1; y++) {
    for (var x = 1; x < w - 1; x++) {
      var i = (y * w + x) * 4;
      var a = src[i + 3];
      if (a < 10) continue;
      var minN = 255;
      minN = Math.min(minN, src[i - 4 + 3], src[i + 4 + 3], src[i - w * 4 + 3], src[i + w * 4 + 3]);
      // Gentle dried edge: keep a faint pigment rim without the muddy dark outline.
      if (minN + 28 < a && a > 36) {
        data[i] = Math.max(0, data[i] * 0.965);
        data[i + 1] = Math.max(0, data[i + 1] * 0.965);
        data[i + 2] = Math.max(0, data[i + 2] * 0.965);
        data[i + 3] = Math.min(255, a + 4);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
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
        var hatch = ((Math.floor(gx * 1.7 + gy * 0.4) % 2) === 0) ? 1 : 0.72;
        if (grain < 0.34) { data[i + 3] = 0; continue; }
        var cover = Math.min(1, (0.28 + grain * 0.78) * hatch);
        var shade = 0.5 + grain * 0.42;
        data[i] = Math.round(rgb.r * shade);
        data[i + 1] = Math.round(rgb.g * shade);
        data[i + 2] = Math.round(rgb.b * shade);
        data[i + 3] = Math.round(255 * cover);
      } else {
        var cg = crayonGrain(gx, gy);
        var broken = hash2(Math.floor(gx * 0.8), Math.floor(gy * 0.8));
        var ridge = ((Math.floor(gx * 0.18 + gy * 0.07) % 5) === 0) ? 0.42 : 1;
        if (cg < 0.24 || broken < 0.28) { data[i + 3] = 0; continue; }
        var ccover = Math.min(1, (0.34 + cg * 0.72) * ridge);
        var cshade = 0.58 + cg * 0.36;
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
  var raster = rasterFromCanvas(clipped, bounds, media, false);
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

function strokeStrength(media, start) {
  if (media === 'watercolor') return start ? 0.22 : 0.17;
  if (media === 'pencil') return start ? 0.28 : 0.22;
  if (media === 'crayon') return 0.72;
  return start ? 0.7 : 0.64;
}

export function startMediaStroke(item, point, color, size, stayInLines, media, opacity) {
  var pad = media === 'watercolor' ? size * 1.4 + 8 : size + 4;
  var bounds = stayInLines && item
    ? snapStrokeBounds(item.bounds.expand(pad))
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
    media: media || 'pencil',
    opacity: opacity == null ? 1 : opacity
  };
  var radius = Math.max(1.2, size / 2);
  depositDisk(ctx, bounds, point.x, point.y, radius, stroke.rgb, strokeStrength(stroke.media, true), stroke.media, stroke.opacity);
  if (stroke.stayInLines) clipStrokeCanvas(stroke, true);
  stroke.raster = placeStrokeRaster(stroke);
  return stroke;
}

export function startPencilStroke(item, point, color, size, stayInLines) {
  return startMediaStroke(item, point, color, size, stayInLines, 'pencil');
}

function placeStrokeRaster(stroke) {
  if (stroke.raster) stroke.raster.remove();
  var raster = placeCanvasRaster(
    stroke.canvas, stroke.bounds,
    stroke.media === 'watercolor' || stroke.media === 'pencil'
  );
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
  // Apple Pencil emits continuous sub-pixel pointermove events while held still.
  // Ignore those micro-moves so Pencil/Watercolor cannot keep stamping, pooling,
  // or "flowing" in place. Do not advance stroke.last, so a slow real drag still
  // accumulates past the threshold.
  var minMove = Math.max(0.5, stroke.size * 0.035);
  if (dist < minMove) return;
  var step = Math.max(0.6, stroke.size * (stroke.media === 'crayon' ? 0.2 : stroke.media === 'watercolor' ? 0.18 : 0.14));
  var n = Math.max(1, Math.ceil(dist / step));
  var radius = Math.max(1.2, stroke.size / 2);
  var strength = strokeStrength(stroke.media, false);
  for (var i = 1; i <= n; i++) {
    var t = i / n;
    depositDisk(
      stroke.ctx, stroke.bounds,
      from.x + (point.x - from.x) * t,
      from.y + (point.y - from.y) * t,
      radius, stroke.rgb, strength, stroke.media, stroke.opacity
    );
  }
  stroke.last = point.clone();
  if (stroke.stayInLines) {
    var pad = radius * (stroke.media === 'watercolor' ? 1.3 : 1) + 2;
    clipStrokeCanvas(stroke, false, {
      x0: Math.min(from.x, point.x) - stroke.bounds.x - pad,
      y0: Math.min(from.y, point.y) - stroke.bounds.y - pad,
      x1: Math.max(from.x, point.x) - stroke.bounds.x + pad,
      y1: Math.max(from.y, point.y) - stroke.bounds.y + pad
    });
  }
  placeStrokeRaster(stroke);
}

function clipStrokeCanvas(stroke, fullPunch, dirty) {
  if (!stroke.clipItem) return;
  var clipped = maskCanvasToRegion(stroke.canvas, stroke.bounds, stroke.clipItem, {
    punch: !!fullPunch,
    dirty: fullPunch ? null : dirty
  });
  stroke.canvas = clipped;
  stroke.ctx = clipped.getContext('2d', { willReadFrequently: true });
}

export function finishPencilStroke(stroke) {
  if (!stroke) return null;
  if (stroke.media === 'watercolor') {
    bloomWatercolor(stroke.canvas);
    stroke.ctx = stroke.canvas.getContext('2d', { willReadFrequently: true });
  }
  if (stroke.stayInLines) clipStrokeCanvas(stroke, true);
  return placeStrokeRaster(stroke);
}

export function cancelPencilStroke(stroke) {
  if (stroke && stroke.raster) stroke.raster.remove();
}
