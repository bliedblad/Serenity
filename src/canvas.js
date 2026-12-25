import paper from 'paper';
import { SZ } from './state.js';

export const layers = {
  patLayer: null,
  brushLayer: null,
  outlineLayer: null,
};

export function setupCanvas() {
  const cvs = document.getElementById('canvas');
  paper.setup(cvs);
  layers.patLayer = paper.project.activeLayer;
  layers.brushLayer = new paper.Layer();
  layers.outlineLayer = new paper.Layer();
  layers.patLayer.activate();
  return cvs;
}

export function rebuildOutlines() {
  if (layers.outlineLayer) layers.outlineLayer.remove();
  layers.outlineLayer = new paper.Layer();
  if (layers.patLayer) {
    layers.patLayer.children.forEach(function (item) {
      if (item.data && item.data.fillable && item.strokeColor) {
        var outline = item.clone();
        outline.fillColor = null;
        outline.data.fillable = false;
        outline.data.outline = true;
        layers.outlineLayer.addChild(outline);
      }
    });
  }
  if (layers.patLayer) layers.patLayer.activate();
}

export function restoreLayers() {
  layers.patLayer = paper.project.layers[0] || paper.project.activeLayer;
  layers.brushLayer = paper.project.layers[1] || new paper.Layer();
  layers.outlineLayer = paper.project.layers[2] || null;
  if (!layers.outlineLayer || !layers.outlineLayer.children.length) rebuildOutlines();
  layers.patLayer.activate();
}

export function resizeCanvas() {
  const w = document.getElementById('canvas-wrap');
  const vw = w.clientWidth, vh = w.clientHeight;
  paper.view.viewSize = new paper.Size(vw, vh);
}

function visibleCanvasRect() {
  var viewW = paper.view.viewSize.width;
  var viewH = paper.view.viewSize.height;
  var header = document.getElementById('toolbar');
  var footer = document.getElementById('color-dock');
  var top = header ? header.getBoundingClientRect().bottom : 0;
  var bottom = footer ? footer.getBoundingClientRect().top : viewH;
  if (!(bottom > top)) {
    top = 0;
    bottom = viewH;
  }
  return {
    left: 0,
    top: top,
    right: viewW,
    bottom: Math.min(viewH, bottom),
    width: viewW,
    height: Math.max(1, Math.min(viewH, bottom) - top)
  };
}

export function zoomToFit() {
  resizeCanvas();
  var viewW = paper.view.viewSize.width;
  var viewH = paper.view.viewSize.height;
  var vis = visibleCanvasRect();
  var breath = Math.max(16, Math.round(Math.min(vis.width, vis.height) * 0.03));
  var availW = Math.max(1, vis.width - breath * 2);
  var availH = Math.max(1, vis.height - breath * 2);
  var fit = Math.min(availW / SZ, availH / SZ);
  var zoom = Math.max(0.1, fit);
  paper.view.zoom = zoom;
  var visCx = (vis.left + vis.right) / 2;
  var visCy = (vis.top + vis.bottom) / 2;
  paper.view.center = new paper.Point(
    SZ / 2 - (visCx - viewW / 2) / zoom,
    SZ / 2 - (visCy - viewH / 2) / zoom
  );
  updZoomUI();
}

export function updZoomUI() {
  var el = document.getElementById('zoom-pct');
  if (el) el.textContent = Math.round(paper.view.zoom * 100) + '%';
}

export function clientToProject(cvs, clientX, clientY) {
  var rect = cvs.getBoundingClientRect();
  var view = new paper.Point(clientX - rect.left, clientY - rect.top);
  return paper.view.viewToProject(view);
}

export function setupZoomPan(cvs, S) {
  var wrap = document.getElementById('canvas-wrap');

  wrap.addEventListener('wheel', function (e) {
    e.preventDefault();
    var rect = cvs.getBoundingClientRect();
    var vp = new paper.Point(e.clientX - rect.left, e.clientY - rect.top);
    var projBefore = paper.view.viewToProject(vp);
    var factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    paper.view.zoom = Math.max(0.2, Math.min(12, paper.view.zoom * factor));
    var projAfter = paper.view.viewToProject(vp);
    paper.view.center = paper.view.center.add(projBefore.subtract(projAfter));
    updZoomUI();
  }, { passive: false });

  document.getElementById('zoom-in').onclick = function () {
    paper.view.zoom = Math.min(12, paper.view.zoom * 1.3);
    updZoomUI();
  };
  document.getElementById('zoom-out').onclick = function () {
    paper.view.zoom = Math.max(0.2, paper.view.zoom / 1.3);
    updZoomUI();
  };
  document.getElementById('zoom-fit').onclick = zoomToFit;
  var pct = document.getElementById('zoom-pct');
  if (pct) pct.onclick = function () {
    paper.view.zoom = 1;
    updZoomUI();
  };
}

export function applyPinch(cvs, start, t1, t2) {
  var dx = t1.clientX - t2.clientX, dy = t1.clientY - t2.clientY;
  var dist = Math.sqrt(dx * dx + dy * dy) || 1;
  paper.view.zoom = Math.max(0.2, Math.min(12, start.zoom * (dist / start.dist)));
  var mid = { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
  var rect = cvs.getBoundingClientRect();
  var before = paper.view.viewToProject(new paper.Point(start.mid.x - rect.left, start.mid.y - rect.top));
  var after = paper.view.viewToProject(new paper.Point(mid.x - rect.left, mid.y - rect.top));
  paper.view.center = paper.view.center.add(before.subtract(after));
  start.mid = mid;
  updZoomUI();
}
