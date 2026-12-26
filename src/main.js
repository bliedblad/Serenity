import paper from 'paper';
import './styles/main.css';
import './styles/toolbar.css';
import './styles/mobile.css';
import { S, PALETTE } from './state.js';
import { setupCanvas, resizeCanvas, zoomToFit, setupZoomPan, restoreLayers } from './canvas.js';
import './styles/color-picker.css';
import { setHandpanVolume } from './handpan.js';
import { updUndoUI, doUndo, doRedo } from './undo.js';
import { setupIosUndoBridge } from './ios-undo-bridge.js';
import { setupUI, loadPattern, renderGallery } from './ui.js';
import { setupTools } from './tools.js';
import { setupExport, shareAsImage, shareAsUrl, saveToGallery } from './export.js';
import { setupUpdateChecks, APP_VERSION } from './update.js';
import { restoreSettings } from './settings.js';
import LZString from 'lz-string';

function launch() {
  return window.stillnessLaunch || {
    assets: function () {},
    ready: function () {},
    fail: function () {}
  };
}

try {
  launch().assets();

  restoreSettings();

  // Paper.js setup
  const cvs = setupCanvas();
  resizeCanvas();
  window.addEventListener('resize', function () {
    resizeCanvas();
    zoomToFit();
  });

  // Initialize default colors
  S.color = new paper.Color(PALETTE[0]);
  S.gc1 = new paper.Color(PALETTE[0]);
  S.gc2 = new paper.Color(PALETTE[0]);

  // Wire up UI
  setupUI();
  const versionEl = document.getElementById('settings-version');
  if (versionEl && APP_VERSION) versionEl.textContent = 'Version ' + APP_VERSION;
  setupIosUndoBridge();
  setupTools(cvs);
  setupZoomPan(cvs, S);
  setupExport(cvs);

  // Undo/redo toolbar buttons
  document.getElementById('undo-btn').onclick = doUndo;
  document.getElementById('redo-btn').onclick = doRedo;
  document.getElementById('save-gallery').onclick = function () {
    saveToGallery(cvs);
    renderGallery();
  };

  // Share buttons
  document.getElementById('x-share-img').onclick = function () { shareAsImage(cvs); };
  document.getElementById('x-share-url').onclick = shareAsUrl;

  // Init
  cvs.style.cursor = 'crosshair';
  updUndoUI();

  // Load shared artwork from URL hash, or default pattern
  (function () {
    var hash = window.location.hash;
    if (hash && hash.indexOf('#art=') === 0) {
      try {
        var compressed = hash.slice(5);
        var json = LZString.decompressFromEncodedURIComponent(compressed);
        if (json) {
          paper.project.clear();
          paper.project.importJSON(json);
          restoreLayers();
          zoomToFit();
          updUndoUI();
          history.replaceState(null, '', window.location.pathname);
        } else {
          loadPattern(0);
        }
      } catch (e) {
        loadPattern(0);
      }
    } else {
      loadPattern(0);
    }
  })();

  setHandpanVolume(S.vol);

  if (paper.view) paper.view.update();
  launch().ready();
} catch (err) {
  launch().fail(err);
  throw err;
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
  });
}

setupUpdateChecks();
