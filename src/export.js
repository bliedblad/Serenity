import paper from 'paper';
import LZString from 'lz-string';
import { S, SZ } from './state.js';
import { layers, zoomToFit, restoreLayers } from './canvas.js';
import { toast, renderGallery } from './ui.js';
import { updUndoUI } from './undo.js';

var GALLERY_KEY = 'stillness-gallery';
var GALLERY_DB = 'serenity-gallery';
var GALLERY_STORE = 'items';
var MAX_GALLERY = 50;
var galleryReady = null;

function openGalleryDb() {
  return new Promise(function (resolve, reject) {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Gallery storage is unavailable'));
      return;
    }
    var req = indexedDB.open(GALLERY_DB, 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(GALLERY_STORE)) {
        db.createObjectStore(GALLERY_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('Could not open the gallery')); };
  });
}

function idbReq(req) {
  return new Promise(function (resolve, reject) {
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('Gallery request failed')); };
  });
}

function withGalleryStore(mode, fn) {
  return openGalleryDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(GALLERY_STORE, mode);
      var store = tx.objectStore(GALLERY_STORE);
      var result;
      try {
        result = fn(store);
      } catch (err) {
        try { tx.abort(); } catch (e) {}
        db.close();
        reject(err);
        return;
      }
      if (result && typeof result.then === 'function') {
        result.then(function (value) { result = value; }).catch(function (err) {
          try { tx.abort(); } catch (e) {}
          reject(err);
        });
      }
      tx.oncomplete = function () {
        db.close();
        resolve(result);
      };
      tx.onerror = function () {
        db.close();
        reject(tx.error || new Error('Gallery transaction failed'));
      };
      tx.onabort = function () {
        db.close();
        reject(tx.error || new Error('Gallery transaction aborted'));
      };
    });
  });
}

function normalizeGalleryItem(item) {
  if (!item || !item.id) return null;
  return {
    id: String(item.id),
    thumbnail: item.thumbnail || '',
    projectJSON: item.projectJSON || '',
    patternIndex: item.patternIndex || 0,
    date: item.date || new Date().toISOString()
  };
}

function migrateLegacyGallery() {
  var raw = null;
  try { raw = localStorage.getItem(GALLERY_KEY); } catch (e) { raw = null; }
  if (raw == null) return Promise.resolve();
  var items = [];
  try { items = JSON.parse(raw) || []; } catch (e) { items = []; }
  if (!Array.isArray(items) || !items.length) {
    try { localStorage.removeItem(GALLERY_KEY); } catch (e) {}
    return Promise.resolve();
  }
  return withGalleryStore('readwrite', function (store) {
    items.forEach(function (item) {
      var entry = normalizeGalleryItem(item);
      if (entry) store.put(entry);
    });
  }).then(function () {
    try { localStorage.removeItem(GALLERY_KEY); } catch (e) {}
  });
}

function ensureGallery() {
  if (!galleryReady) {
    galleryReady = migrateLegacyGallery().catch(function (err) {
      galleryReady = null;
      throw err;
    });
  }
  return galleryReady;
}

export function getGalleryItems() {
  return ensureGallery().then(function () {
    return withGalleryStore('readonly', function (store) {
      return idbReq(store.getAll());
    });
  }).then(function (items) {
    return (items || []).slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
  });
}

function captureGalleryThumb(cvs) {
  var tmp = document.createElement('canvas');
  tmp.width = 150; tmp.height = 150;
  var ctx = tmp.getContext('2d');
  var oldZoom = paper.view.zoom, oldCenter = paper.view.center.clone();
  var oldSize = paper.view.viewSize.clone();
  paper.view.viewSize = new paper.Size(SZ, SZ);
  paper.view.zoom = 1;
  paper.view.center = new paper.Point(SZ / 2, SZ / 2);
  paper.view.update();
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 150, 150);
  ctx.drawImage(cvs, 0, 0, 150, 150);
  paper.view.viewSize = oldSize;
  paper.view.zoom = oldZoom;
  paper.view.center = oldCenter;
  paper.view.update();
  return tmp.toDataURL('image/png');
}

export function saveToGallery(cvs) {
  var thumbnail;
  try {
    thumbnail = captureGalleryThumb(cvs);
  } catch (e) {
    toast('Could not save to gallery');
    return Promise.resolve();
  }
  var entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    thumbnail: thumbnail,
    projectJSON: paper.project.exportJSON(),
    patternIndex: S.pat,
    date: new Date().toISOString()
  };
  return getGalleryItems().then(function (items) {
    return withGalleryStore('readwrite', function (store) {
      store.put(entry);
      if (items.length >= MAX_GALLERY) {
        items.slice(MAX_GALLERY - 1).forEach(function (old) {
          if (old && old.id) store.delete(old.id);
        });
      }
    });
  }).then(function () {
    return renderGallery();
  }).then(function () {
    toast('Saved to gallery', {
      label: 'View Gallery',
      onClick: function () {
        document.dispatchEvent(new CustomEvent('stillness-open-gallery'));
      }
    });
  }).catch(function () {
    toast('Could not save to gallery');
  });
}

function restoreProject(projectJSON, patternIndex) {
  paper.project.clear();
  paper.project.importJSON(projectJSON);
  restoreLayers();
  S.pat = patternIndex || 0;
  document.querySelectorAll('.pbtn').forEach(function (b, i) { b.classList.toggle('active', i === S.pat); });
  zoomToFit();
  updUndoUI();
}

export function loadFromGallery(id) {
  return getGalleryItems().then(function (items) {
    var item = items.find(function (x) { return x.id === id; });
    if (!item) {
      toast('Gallery item not found');
      return;
    }
    try {
      restoreProject(item.projectJSON, item.patternIndex);
      toast('Loaded from gallery!');
    } catch (e) {
      toast('Could not load that gallery artwork');
    }
  }).catch(function () {
    toast('Could not load that gallery artwork');
  });
}

export function deleteFromGallery(id) {
  return ensureGallery().then(function () {
    return withGalleryStore('readwrite', function (store) {
      store.delete(id);
    });
  }).catch(function () {
    toast('Could not delete that gallery artwork');
    throw new Error('Could not delete that gallery artwork');
  });
}

export function savePng(cvs) {
  var exp = document.createElement('canvas');
  exp.width = SZ; exp.height = SZ;
  var expCtx = exp.getContext('2d');
  expCtx.fillStyle = 'white'; expCtx.fillRect(0, 0, SZ, SZ);
  var oldZoom = paper.view.zoom, oldCenter = paper.view.center.clone();
  var oldSize = paper.view.viewSize.clone();
  paper.view.viewSize = new paper.Size(SZ, SZ);
  paper.view.zoom = 1;
  paper.view.center = new paper.Point(SZ / 2, SZ / 2);
  paper.view.update();
  expCtx.drawImage(cvs, 0, 0, SZ, SZ);
  paper.view.viewSize = oldSize;
  paper.view.zoom = oldZoom;
  paper.view.center = oldCenter;
  paper.view.update();
  var a = document.createElement('a');
  a.download = 'serenity-coloring.png';
  a.href = exp.toDataURL('image/png');
  a.click();
  toast('PNG saved!');
}

export function setupExport(cvs) {
  var exportFormat = 'png';
  function setExportFormat(next) {
    exportFormat = next === 'svg' ? 'svg' : 'png';
    document.querySelectorAll('#file-pop .seg [data-format]').forEach(function (btn) {
      var on = btn.getAttribute('data-format') === exportFormat;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  document.querySelectorAll('#file-pop .seg [data-format]').forEach(function (btn) {
    btn.onclick = function () { setExportFormat(btn.getAttribute('data-format')); };
  });

  document.getElementById('x-png').onclick = function () { savePng(cvs); };

  document.getElementById('x-svg').onclick = function () {
    var svg = paper.project.exportSVG({ asString: true });
    var blob = new Blob([svg], { type: 'image/svg+xml' });
    var a = document.createElement('a');
    a.download = 'serenity-coloring.svg';
    a.href = URL.createObjectURL(blob);
    a.click();
    toast('SVG saved!');
  };

  var downloadBtn = document.getElementById('x-download');
  if (downloadBtn) {
    downloadBtn.onclick = function () {
      var target = document.getElementById(exportFormat === 'svg' ? 'x-svg' : 'x-png');
      if (target) target.click();
    };
  }

  document.getElementById('x-save').onclick = function () {
    try {
      saveProjectFile();
    } catch (e) { toast('Could not save the project'); }
  };

  var fileInput = document.getElementById('project-file');
  document.getElementById('x-load').onclick = function () {
    if (fileInput) fileInput.click();
    else toast('Could not open the project picker');
  };
  if (fileInput) {
    fileInput.onchange = function () {
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (file) openProjectFile(file);
    };
  }

}

function stampName() {
  var d = new Date();
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  return 'serenity-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.ser';
}

function saveProjectFile() {
  var payload = {
    format: 'serenity-project',
    version: 1,
    patternIndex: S.pat,
    savedAt: new Date().toISOString(),
    projectJSON: paper.project.exportJSON()
  };
  var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  var a = document.createElement('a');
  a.download = stampName();
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  toast('Project saved!');
}

function parseProjectPayload(text) {
  var data = JSON.parse(text);
  if (data && data.format === 'serenity-project') {
    if (data.version && data.version !== 1) throw new Error('Unsupported project version');
    if (!data.projectJSON) throw new Error('Project file is missing artwork');
    return {
      projectJSON: typeof data.projectJSON === 'string' ? data.projectJSON : JSON.stringify(data.projectJSON),
      patternIndex: data.patternIndex || 0
    };
  }
  if (Array.isArray(data) || (data && typeof data === 'object')) {
    return { projectJSON: text, patternIndex: S.pat };
  }
  throw new Error('Not a Serenity project');
}

function openProjectFile(file) {
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var parsed = parseProjectPayload(String(reader.result || ''));
      restoreProject(parsed.projectJSON, parsed.patternIndex);
      toast('Project loaded!');
    } catch (e) {
      toast('Could not open that project file');
    }
  };
  reader.onerror = function () {
    toast('Could not read that project file');
  };
  reader.readAsText(file);
}

function renderToBlob(cvs) {
  return new Promise(function (resolve) {
    var exp = document.createElement('canvas');
    exp.width = SZ; exp.height = SZ;
    var expCtx = exp.getContext('2d');
    expCtx.fillStyle = 'white'; expCtx.fillRect(0, 0, SZ, SZ);
    var oldZoom = paper.view.zoom, oldCenter = paper.view.center.clone();
    var oldSize = paper.view.viewSize.clone();
    paper.view.viewSize = new paper.Size(SZ, SZ);
    paper.view.zoom = 1;
    paper.view.center = new paper.Point(SZ / 2, SZ / 2);
    paper.view.update();
    expCtx.drawImage(cvs, 0, 0, SZ, SZ);
    paper.view.viewSize = oldSize;
    paper.view.zoom = oldZoom;
    paper.view.center = oldCenter;
    paper.view.update();
    exp.toBlob(function (blob) { resolve(blob); }, 'image/png');
  });
}

export function shareAsImage(cvs) {
  renderToBlob(cvs).then(function (blob) {
    var file = new File([blob], 'serenity-coloring.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'My Serenity Coloring' }).then(function () {
        toast('Shared!');
      }).catch(function () {
        toast('Share cancelled');
      });
    } else if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () {
        toast('Image copied to clipboard!');
      }).catch(function () {
        downloadBlob(blob);
      });
    } else {
      downloadBlob(blob);
    }
  });
}

function downloadBlob(blob) {
  var a = document.createElement('a');
  a.download = 'serenity-coloring.png';
  a.href = URL.createObjectURL(blob);
  a.click();
  toast('PNG saved!');
}

export function shareAsUrl() {
  try {
    var json = paper.project.exportJSON();
    var compressed = LZString.compressToEncodedURIComponent(json);
    var url = window.location.origin + window.location.pathname + '#art=' + compressed;
    if (url.length > 8000) {
      toast('Artwork too complex for URL sharing, try image instead');
      return;
    }
    navigator.clipboard.writeText(url).then(function () {
      toast('Link copied to clipboard!');
    }).catch(function () {
      toast('Could not copy link');
    });
  } catch (e) { toast('Share failed'); }
}
