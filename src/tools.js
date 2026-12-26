import paper from 'paper';
import { S } from './state.js';
import { layers, updZoomUI, zoomToFit, clientToProject, applyPinch } from './canvas.js';
import { pushUndo, doUndo, doRedo, BrushCmd, RegionPaintCmd, RemoveItemCmd } from './undo.js';
import { isIosUndoBridgeFocused, suppressIosUndoBridgeHistory } from './ios-undo-bridge.js';
import { toast, updateColorUI, setTool, closeChrome, chromeOpen, fillUsesGradient } from './ui.js';
import { rememberColor, isSamplingColor, finishColorSample, sampleCanvasColor, applySampledHex } from './color-picker.js';
import { saveSettings } from './settings.js';
import { paperColorToHex } from './color-utils.js';
import {
  findRegionOverlays,
  startMediaStroke, extendPencilStroke, finishPencilStroke, cancelPencilStroke
} from './pencil.js';

function hitFillable(point) {
  // Walk top-down and keep the first fillable region that actually contains the
  // point. Paper hitTest can land on stroke rasters or miss thin Mandala cells,
  // which previously clipped Stay in lines to the wrong zone and made tools look
  // mixed up or like they were flowing across neighboring regions.
  var layer = layers.patLayer;
  if (!layer) return null;
  for (var i = layer.children.length - 1; i >= 0; i--) {
    var item = layer.children[i];
    if (!item || !item.data || !item.data.fillable) continue;
    if (item.contains(point)) return item;
  }
  return null;
}

function isMediaStroke(item) {
  return !!(item && item.data && (item.data.mediaStroke || item.data.pencilStroke));
}

function rasterHasInk(raster, point, radius) {
  if (!raster || !raster.bounds || !raster.bounds.contains(point)) return false;
  var local = raster.globalToLocal(point);
  var cx = local.x + raster.size.width / 2;
  var cy = local.y + raster.size.height / 2;
  var r = radius == null ? 2 : radius;
  var x0 = Math.max(0, Math.floor(cx - r));
  var y0 = Math.max(0, Math.floor(cy - r));
  var x1 = Math.min(raster.size.width - 1, Math.ceil(cx + r));
  var y1 = Math.min(raster.size.height - 1, Math.ceil(cy + r));
  for (var y = y0; y <= y1; y++) {
    for (var x = x0; x <= x1; x++) {
      var pixel = raster.getPixel(x, y);
      if (pixel && pixel.alpha > 0.08) return true;
    }
  }
  return false;
}

function hitVisibleStroke(layer, point) {
  if (!layer) return null;
  for (var i = layer.children.length - 1; i >= 0; i--) {
    var item = layer.children[i];
    if (!item || item.visible === false) continue;
    if (item.data && (item.data.fillable || item.data.outline || item.data.mediaFill || item.data.pencilFill)) continue;
    if (item.className === 'Raster') {
      if (isMediaStroke(item) && rasterHasInk(item, point, 2.5)) return item;
      continue;
    }
    if (item.className === 'Group' && item.data && item.data.penStroke) {
      var penPath = item.children && item.children[1];
      if (penPath && penPath.hitTest && penPath.hitTest(point, { stroke: true, fill: false, tolerance: 5 })) return item;
      continue;
    }
    if (item.hitTest && item.hitTest(point, { stroke: true, fill: false, tolerance: 5 })) return item;
  }
  return null;
}

function removeEraserItem(item) {
  var layer = item.parent;
  var index = item.index;
  pushUndo(new RemoveItemCmd(item, layer, index));
  item.remove();
}

function cloneFill(item) {
  return item.fillColor ? item.fillColor.clone() : new paper.Color('white');
}

function paintRegion(item, newFill, makeOverlay) {
  var oldFill = cloneFill(item);
  var oldOverlays = findRegionOverlays(item);
  oldOverlays.forEach(function (ov) { ov.remove(); });
  item.fillColor = newFill;
  var overlay = makeOverlay ? makeOverlay() : null;
  if (overlay && overlay.parent !== item.parent) item.parent.insertChild(item.index + 1, overlay);
  var storedFill = newFill.clone ? newFill.clone() : newFill;
  var erased = !!(newFill && newFill.red > 0.99 && newFill.green > 0.99 && newFill.blue > 0.99 && !newFill.gradient);
  pushUndo(new RegionPaintCmd(item, oldFill, storedFill, oldOverlays, overlay, item.parent, erased ? 'Erase' : 'Fill', erased ? 'eraser' : 'fill'));
}

function gradientEndpoints(item, from, to) {
  var isRadial = S.gradType === 'radial';
  if (from.getDistance(to) < 5) {
    if (isRadial) {
      return { from: item.bounds.center.clone(), to: item.bounds.rightCenter.clone() };
    }
    var c = item.bounds.center;
    var r = Math.max(item.bounds.width, item.bounds.height) / 2 || 20;
    var a = (S.gradAngle || 0) * Math.PI / 180;
    return {
      from: new paper.Point(c.x - Math.cos(a) * r, c.y - Math.sin(a) * r),
      to: new paper.Point(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r)
    };
  }
  return { from: from, to: to };
}

function cancelTentative() {
  if (S.pencilStroke) {
    cancelPencilStroke(S.pencilStroke);
    S.pencilStroke = null;
  }
  S.drawLast = null;
  if (S.brushPath) {
    S.brushPath.remove();
    S.brushPath = null;
  }
  if (S.penClip) {
    S.penClip.group.remove();
    S.penClip = null;
  }
  S.gradItem = null;
  S.gradPt = null;
}

function isDrawPointer(ev) {
  if (ev.pointerType === 'pen') return true;
  if (ev.pointerType === 'mouse') return true;
  if (ev.pointerType === 'touch') return !S.stylusOnly;
  return true;
}

export function setupTools(cvs) {
  var pointers = {};
  var drawingId = null;
  var pinch = null;
  var fingerPan = null;

  function touchPointers() {
    return Object.keys(pointers).map(function (id) { return pointers[id]; }).filter(function (p) {
      return p.pointerType === 'touch';
    });
  }

  function beginPinch() {
    var touches = touchPointers();
    if (touches.length < 2) return;
    cancelTentative();
    drawingId = null;
    fingerPan = null;
    var a = touches[0], b = touches[1];
    var dx = a.clientX - b.clientX, dy = a.clientY - b.clientY;
    pinch = {
      dist: Math.sqrt(dx * dx + dy * dy) || 1,
      zoom: paper.view.zoom,
      mid: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
    };
  }

  function onDown(ev) {
    pointers[ev.pointerId] = ev;
    if (ev.pointerType === 'pen') {
      S.penSeen = true;
      if (!S.stylusOnly) {
        S.stylusOnly = true;
        S.pencilOnly = true;
        var tog = document.getElementById('stylus-only');
        if (tog) {
          tog.classList.add('active');
          tog.setAttribute('aria-pressed', 'true');
          tog.setAttribute('aria-checked', 'true');
        }
        saveSettings();
      }
    }

    var touches = touchPointers();
    if (touches.length >= 2) {
      beginPinch();
      ev.preventDefault();
      return;
    }

    if (isSamplingColor()) {
      drawingId = ev.pointerId;
      sampleAtClient(cvs, ev.clientX, ev.clientY);
      ev.preventDefault();
      return;
    }

    if (ev.pointerType === 'touch' && S.stylusOnly) {
      cancelTentative();
      fingerPan = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
      ev.preventDefault();
      return;
    }

    if (!isDrawPointer(ev)) return;
    if (chromeOpen()) {
      closeChrome();
      ev.preventDefault();
      return;
    }
    drawingId = ev.pointerId;
    var pt = clientToProject(cvs, ev.clientX, ev.clientY);
    handleDown(pt);
    ev.preventDefault();
  }

  function onMove(ev) {
    if (pointers[ev.pointerId]) pointers[ev.pointerId] = ev;
    if (pinch) {
      var touches = touchPointers();
      if (touches.length >= 2) applyPinch(cvs, pinch, touches[0], touches[1]);
      ev.preventDefault();
      return;
    }
    if (fingerPan && fingerPan.id === ev.pointerId) {
      var rect = cvs.getBoundingClientRect();
      var prev = paper.view.viewToProject(new paper.Point(fingerPan.x - rect.left, fingerPan.y - rect.top));
      var curr = paper.view.viewToProject(new paper.Point(ev.clientX - rect.left, ev.clientY - rect.top));
      paper.view.center = paper.view.center.add(prev.subtract(curr));
      fingerPan.x = ev.clientX;
      fingerPan.y = ev.clientY;
      updZoomUI();
      ev.preventDefault();
      return;
    }
    if (drawingId !== ev.pointerId) return;
    if (isSamplingColor()) {
      sampleAtClient(cvs, ev.clientX, ev.clientY);
      ev.preventDefault();
      return;
    }
    handleDrag(clientToProject(cvs, ev.clientX, ev.clientY));
    ev.preventDefault();
  }

  function onUp(ev) {
    delete pointers[ev.pointerId];
    if (pinch && touchPointers().length < 2) pinch = null;
    if (fingerPan && fingerPan.id === ev.pointerId) fingerPan = null;
    if (drawingId === ev.pointerId) {
      if (isSamplingColor()) {
        sampleAtClient(cvs, ev.clientX, ev.clientY);
        var returnTool = finishColorSample();
        if (returnTool) setTool(returnTool);
      } else {
        handleUp(clientToProject(cvs, ev.clientX, ev.clientY));
      }
      drawingId = null;
    }
  }

  function sampleAtClient(canvas, clientX, clientY) {
    var hex = sampleCanvasColor(canvas, clientX, clientY);
    if (hex) applySampledHex(hex);
  }

  function handleDown(pt) {
    if (S.panning) { S.panPt = pt; return; }

    if (S.tool === 'fill') {
      var item = hitFillable(pt);
      if (item) {
        if (fillUsesGradient()) {
          S.gradItem = item; S.gradPt = pt;
          return;
        }
        paintRegion(item, S.gc1.clone(), null);
        rememberColor(paperColorToHex(S.gc1));
      }
    } else if (S.tool === 'pen') {
      layers.brushLayer.activate();
      var penPath = new paper.Path({
        strokeColor: S.color.clone(),
        strokeWidth: S.brushSz,
        strokeCap: 'round', strokeJoin: 'round',
        opacity: S.brushOp
      });
      penPath.add(pt);
      if (S.stayInLines) {
        var bRegion = hitFillable(pt);
        if (!bRegion) {
          penPath.remove();
          layers.patLayer.activate();
          toast('Start inside a region');
          return;
        }
        var mask = bRegion.clone({ insert: false });
        mask.data = {};
        mask.fillColor = new paper.Color(0, 0, 0);
        mask.strokeColor = null;
        var group = new paper.Group([mask, penPath]);
        group.clipped = true;
        group.data.mediaStroke = true;
        group.data.penStroke = true;
        S.penClip = { group: group, path: penPath };
      } else {
        S.brushPath = penPath;
      }
      S.drawLast = pt.clone();
      layers.patLayer.activate();
    } else if (S.tool === 'pencil' || S.tool === 'watercolor') {
      var region = hitFillable(pt);
      if (S.stayInLines && !region) {
        toast('Start inside a region');
        return;
      }
      var size = S.tool === 'watercolor' ? S.waterSz : S.pencilSz;
      S.pencilStroke = startMediaStroke(region, pt, S.color, size, S.stayInLines, S.tool);
      S.drawLast = pt.clone();
    } else if (S.tool === 'eraser') {
      var strokeHit = hitVisibleStroke(layers.brushLayer, pt) || hitVisibleStroke(layers.patLayer, pt);
      if (strokeHit) {
        removeEraserItem(strokeHit);
        return;
      }
      var eItem = hitFillable(pt);
      if (eItem) paintRegion(eItem, new paper.Color('white'), null);
    }
  }

  function handleDrag(pt) {
    if (S.panning && S.panPt) {
      paper.view.center = paper.view.center.add(S.panPt.subtract(pt));
      S.panPt = pt;
      updZoomUI();
      return;
    }
    // Stationary stylus jitter must not keep growing Pen/Pencil/Watercolor marks.
    if (S.drawLast && pt.getDistance(S.drawLast) < 0.55) return;
    if (S.tool === 'pen' && S.brushPath) S.brushPath.add(pt);
    if (S.tool === 'pen' && S.penClip) S.penClip.path.add(pt);
    if (S.pencilStroke) extendPencilStroke(S.pencilStroke, pt);
    S.drawLast = pt.clone();
  }

  function handleUp(pt) {
    S.drawLast = null;
    if (S.panning) { S.panPt = null; return; }
    if (S.tool === 'pen' && S.brushPath) {
      if (S.brushPath.segments.length < 2) {
        S.brushPath.add(S.brushPath.firstSegment.point.add(new paper.Point(0.01, 0)));
      }
      S.brushPath.simplify(2.5);
      pushUndo(new BrushCmd(S.brushPath, layers.brushLayer, 'Pen', 'pen'));
      rememberColor(paperColorToHex(S.color));
      S.brushPath = null;
    } else if (S.tool === 'pen' && S.penClip) {
      if (S.penClip.path.segments.length < 2) {
        S.penClip.path.add(S.penClip.path.firstSegment.point.add(new paper.Point(0.01, 0)));
      }
      S.penClip.path.simplify(2.5);
      pushUndo(new BrushCmd(S.penClip.group, layers.brushLayer, 'Pen', 'pen'));
      rememberColor(paperColorToHex(S.color));
      S.penClip = null;
    } else if (S.pencilStroke) {
      var raster = finishPencilStroke(S.pencilStroke);
      if (raster) pushUndo(new BrushCmd(raster, raster.parent || layers.brushLayer, S.tool === 'watercolor' ? 'Watercolor' : 'Pencil', S.tool === 'watercolor' ? 'watercolor' : 'pencil'));
      rememberColor(paperColorToHex(S.color));
      S.pencilStroke = null;
    } else if (S.tool === 'fill' && fillUsesGradient() && S.gradItem) {
      var item = S.gradItem, from = S.gradPt, to = pt;
      var ends = gradientEndpoints(item, from, to);
      var newC = new paper.Color({
        gradient: { stops: [S.gc1.clone(), S.gc2.clone()], radial: S.gradType === 'radial' },
        origin: ends.from, destination: ends.to
      });
      paintRegion(item, newC, null);
      rememberColor(paperColorToHex(S.gc1));
      rememberColor(paperColorToHex(S.gc2));
      S.gradItem = null; S.gradPt = null;
    }
  }

  var wrap = document.getElementById('canvas-wrap');
  wrap.addEventListener('pointerdown', onDown);
  wrap.addEventListener('pointermove', onMove);
  wrap.addEventListener('pointerup', onUp);
  wrap.addEventListener('pointercancel', onUp);
  wrap.addEventListener('pointerleave', function (ev) {
    if (drawingId === ev.pointerId) onUp(ev);
  });

  document.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space' && !e.repeat) { S.panning = true; cvs.style.cursor = 'grab'; e.preventDefault(); }
    if (e.key === 'f' || e.key === 'F') setTool('fill');
    if (e.key === 'b' || e.key === 'B') setTool('pen');
    if (e.key === 'p' || e.key === 'P') setTool('pencil');
    if (e.key === 'w' || e.key === 'W') setTool('watercolor');
    if (e.key === 'g' || e.key === 'G') setTool('fill');
    if (e.key === 'e' || e.key === 'E') setTool('eraser');
    if (e.key === '0') zoomToFit();
    if (e.key === '=' || e.key === '+') { paper.view.zoom = Math.min(12, paper.view.zoom * 1.2); updZoomUI(); }
    if (e.key === '-') { paper.view.zoom = Math.max(0.2, paper.view.zoom / 1.2); updZoomUI(); }
    var undoMod = e.metaKey || e.ctrlKey;
    var key = e.key;
    var redoShortcut = undoMod && ((e.shiftKey && (key === 'z' || key === 'Z')) || key === 'y' || key === 'Y');
    var undoShortcut = undoMod && !e.shiftKey && (key === 'z' || key === 'Z');
    if (redoShortcut || undoShortcut) {
      e.preventDefault();
      // Keep WebKit from also applying historyUndo/historyRedo on the hidden
      // iPad bridge, which would otherwise undo or redo a second time.
      var bridgeFocused = isIosUndoBridgeFocused();
      if (bridgeFocused) suppressIosUndoBridgeHistory(true);
      if (redoShortcut) doRedo();
      else doUndo();
      if (bridgeFocused) {
        setTimeout(function () { suppressIosUndoBridgeHistory(false); }, 0);
      }
    }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space') { S.panning = false; cvs.style.cursor = 'crosshair'; }
  });
}

export { cancelTentative };
