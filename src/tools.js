import paper from 'paper';
import { S } from './state.js';
import { layers, updZoomUI, zoomToFit } from './canvas.js';
import { pushUndo, doUndo, doRedo, BrushCmd, RegionPaintCmd } from './undo.js';
import { playSound } from './audio.js';
import { toast, updateColorUI, setTool } from './ui.js';
import { rememberColor } from './color-picker.js';
import { paperColorToHex } from './color-utils.js';
import {
  findRegionOverlays, createPencilFill,
  startPencilStroke, extendPencilStroke, finishPencilStroke
} from './pencil.js';

/* ── Fill animation helpers ── */

var _reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function animateFillPulse(item) {
  var savedOp = item.opacity;
  item.opacity = 0.3;
  var start = null;
  var dur = 300;
  function step(ts) {
    if (!start) start = ts;
    var t = Math.min((ts - start) / dur, 1);
    item.opacity = 0.3 + 0.7 * (1 - (1 - t) * (1 - t));
    if (t < 1) requestAnimationFrame(step);
    else item.opacity = savedOp;
  }
  requestAnimationFrame(step);
}

function spawnParticles(point, color) {
  var count = 6 + Math.floor(Math.random() * 3);
  var particles = [];
  for (var i = 0; i < count; i++) {
    var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    var hueShift = (Math.random() - 0.5) * 20;
    var pc = color.clone();
    pc.hue += hueShift;
    var circle = new paper.Path.Circle({
      center: point,
      radius: 3,
      fillColor: pc,
      opacity: 1,
      insert: false
    });
    layers.brushLayer.addChild(circle);
    particles.push({ item: circle, angle: angle });
  }

  var start = null;
  var dur = 400;
  var speed = 25;
  function step(ts) {
    if (!start) start = ts;
    var t = Math.min((ts - start) / dur, 1);
    for (var j = 0; j < particles.length; j++) {
      var p = particles[j];
      var dist = speed * t;
      p.item.position = point.add(new paper.Point(
        Math.cos(p.angle) * dist,
        Math.sin(p.angle) * dist
      ));
      p.item.opacity = 1 - t;
      p.item.scaling = 1 - t * 0.6;
    }
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      for (var k = 0; k < particles.length; k++) particles[k].item.remove();
    }
  }
  requestAnimationFrame(step);
}

function hitFillable(point) {
  var hit = layers.patLayer.hitTest(point, {
    fill: true,
    tolerance: 0,
    match: function (result) { return result.item && result.item.data && result.item.data.fillable; }
  });
  if (hit && hit.item && hit.item.data.fillable) return hit.item;
  return null;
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
  pushUndo(new RegionPaintCmd(item, oldFill, storedFill, oldOverlays, overlay, item.parent));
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
    var dx = Math.cos(a) * r;
    var dy = Math.sin(a) * r;
    return {
      from: new paper.Point(c.x - dx, c.y - dy),
      to: new paper.Point(c.x + dx, c.y + dy)
    };
  }
  return { from: from, to: to };
}

export function setupTools(cvs) {
  var paperTool = new paper.Tool();
  paperTool.minDistance = 2;

  paperTool.onMouseDown = function (ev) {
    if (S.panning) { S.panPt = ev.point; return; }

    if (S.tool === 'fill') {
      var item = hitFillable(ev.point);
      if (item) {
        if (S.fillStyle === 'pencil') {
          paintRegion(item, S.color.clone(), function () { return createPencilFill(item, S.color); });
        } else {
          paintRegion(item, S.color.clone(), null);
        }
        rememberColor(paperColorToHex(S.color));
        playSound();
        if (!_reducedMotion.matches) {
          animateFillPulse(item);
          spawnParticles(ev.point, S.color.clone());
        }
      }
    }
    else if (S.tool === 'brush') {
      layers.brushLayer.activate();
      S.brushPath = new paper.Path({
        strokeColor: S.color.clone(),
        strokeWidth: S.brushSz,
        strokeCap: 'round', strokeJoin: 'round',
        opacity: S.brushOp
      });
      S.brushPath.add(ev.point);
      layers.patLayer.activate();
    }
    else if (S.tool === 'pencil') {
      var region = hitFillable(ev.point);
      if (!region) {
        toast('Start inside a region');
        return;
      }
      S.pencilStroke = startPencilStroke(region, ev.point, S.color, S.pencilSz);
    }
    else if (S.tool === 'gradient') {
      var gItem = hitFillable(ev.point);
      if (gItem) {
        S.gradItem = gItem; S.gradPt = ev.point;
      }
    }
    else if (S.tool === 'eraser') {
      var pencilHit = layers.patLayer.hitTest(ev.point, { fill: true, tolerance: 2 });
      if (pencilHit && pencilHit.item && pencilHit.item.data && (pencilHit.item.data.pencilFill || pencilHit.item.data.pencilStroke)) {
        pushUndo(new BrushCmd(pencilHit.item, pencilHit.item.parent));
        pencilHit.item.remove(); playSound(); return;
      }
      var bh = layers.brushLayer.hitTest(ev.point, { fill: true, stroke: true, tolerance: 5 });
      if (bh && bh.item) {
        pushUndo(new BrushCmd(bh.item, layers.brushLayer));
        bh.item.remove(); playSound(); return;
      }
      var eItem = hitFillable(ev.point);
      if (eItem) {
        paintRegion(eItem, new paper.Color('white'), null);
        playSound();
      }
    }
    else if (S.tool === 'eyedropper') {
      var hit = paper.project.hitTest(ev.point, { fill: true, stroke: true, tolerance: 2 });
      if (hit && hit.item) {
        var c = hit.item.fillColor || hit.item.strokeColor;
        if (c && c.toCSS && c.type !== 'gradient') {
          S.color = c.clone();
          if (S.gcSel === 1) S.gc1 = S.color.clone(); else S.gc2 = S.color.clone();
          updateColorUI();
          rememberColor(paperColorToHex(S.color));
          toast('Color picked!');
        }
      }
    }
  };

  paperTool.onMouseDrag = function (ev) {
    if (S.panning && S.panPt) {
      paper.view.center = paper.view.center.add(S.panPt.subtract(ev.point));
      S.panPt = ev.point;
      updZoomUI(); return;
    }
    if (S.tool === 'brush' && S.brushPath) {
      S.brushPath.add(ev.point);
    }
    if (S.tool === 'pencil' && S.pencilStroke) {
      extendPencilStroke(S.pencilStroke, ev.point);
    }
  };

  paperTool.onMouseUp = function (ev) {
    if (S.panning) { S.panPt = null; return; }

    if (S.tool === 'brush' && S.brushPath) {
      S.brushPath.simplify(2.5);
      pushUndo(new BrushCmd(S.brushPath, layers.brushLayer));
      rememberColor(paperColorToHex(S.color));
      S.brushPath = null;
      playSound();
    }
    else if (S.tool === 'pencil' && S.pencilStroke) {
      var raster = finishPencilStroke(S.pencilStroke);
      if (raster) pushUndo(new BrushCmd(raster, raster.parent || layers.patLayer));
      rememberColor(paperColorToHex(S.color));
      S.pencilStroke = null;
      playSound();
    }
    else if (S.tool === 'gradient' && S.gradItem) {
      var item = S.gradItem, from = S.gradPt, to = ev.point;
      var ends = gradientEndpoints(item, from, to);
      var isRadial = S.gradType === 'radial';
      var newC = new paper.Color({
        gradient: { stops: [S.gc1.clone(), S.gc2.clone()], radial: isRadial },
        origin: ends.from, destination: ends.to
      });
      paintRegion(item, newC, null);
      rememberColor(paperColorToHex(S.gc1));
      rememberColor(paperColorToHex(S.gc2));
      playSound();
      S.gradItem = null; S.gradPt = null;
    }
  };

  document.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space' && !e.repeat) { S.panning = true; cvs.style.cursor = 'grab'; e.preventDefault(); }
    if (e.key === 'f' || e.key === 'F') setTool('fill');
    if (e.key === 'b' || e.key === 'B') setTool('brush');
    if (e.key === 'p' || e.key === 'P') setTool('pencil');
    if (e.key === 'g' || e.key === 'G') setTool('gradient');
    if (e.key === 'e' || e.key === 'E') setTool('eraser');
    if (e.key === 'i' || e.key === 'I') setTool('eyedropper');
    if (e.key === '0') zoomToFit();
    if (e.key === '=' || e.key === '+') { paper.view.zoom = Math.min(12, paper.view.zoom * 1.2); updZoomUI(); }
    if (e.key === '-') { paper.view.zoom = Math.max(0.2, paper.view.zoom / 1.2); updZoomUI(); }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'z') { e.preventDefault(); doRedo(); }
    else if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); doUndo(); }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space') { S.panning = false; cvs.style.cursor = 'crosshair'; }
  });
}
