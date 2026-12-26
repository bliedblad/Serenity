import { confirmOpen, openConfirm } from './ui.js';

const BUILD_VERSION = typeof __SERENITY_BUILD_VERSION__ === 'string' ? __SERENITY_BUILD_VERSION__ : 'dev';
const APP_VERSION = typeof __SERENITY_APP_VERSION__ === 'string' ? __SERENITY_APP_VERSION__ : '0.0.0';
const CHECK_GAP_MS = 30000;
const FETCH_TIMEOUT_MS = 4000;
const UPDATE_MIN_MS = 1000;
const UPDATE_FALLBACK_MS = 9000;
const RELOAD_KEY = 'serenity-update-reload';
const DISMISS_KEY = 'serenity-update-dismissed';

let lastCheckAt = 0;
let checking = false;
let updating = false;
let promptVersion = null;

function launchApi() {
  return window.stillnessLaunch || {};
}

function alreadyReloaded(version) {
  try {
    return sessionStorage.getItem(RELOAD_KEY) === version;
  } catch (err) {
    return false;
  }
}

function markReloaded(version) {
  try {
    sessionStorage.setItem(RELOAD_KEY, version);
  } catch (err) {}
}

function alreadyDismissed(version) {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === version;
  } catch (err) {
    return false;
  }
}

function markDismissed(version) {
  try {
    sessionStorage.setItem(DISMISS_KEY, version);
  } catch (err) {}
}

async function fetchRemoteVersion() {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(function () {
    if (controller) controller.abort();
  }, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch('./version.json?t=' + Date.now(), {
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data.version !== 'string' || !data.version) return null;
    return data;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitForControllerChange(timeoutMs) {
  if (!('serviceWorker' in navigator)) return;
  await new Promise(function (resolve) {
    let settled = false;
    const done = function () {
      if (settled) return;
      settled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', done);
      resolve();
    };
    navigator.serviceWorker.addEventListener('controllerchange', done);
    setTimeout(done, timeoutMs);
  });
}

async function activateWaitingWorker(registration) {
  if (!registration) return;
  const pending = registration.waiting || registration.installing;
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
  if (registration.installing) {
    registration.installing.addEventListener('statechange', function () {
      if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      if (registration.installing && registration.installing.state === 'installed' && registration.waiting) {
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    });
  }
  if (pending && pending.state === 'installed' && registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

function remoteAppVersion(remote) {
  return remote && typeof remote.appVersion === 'string' ? remote.appVersion : '';
}

function updateSplashLabel(remote) {
  const next = remoteAppVersion(remote);
  if (next && next !== APP_VERSION) return 'Updating from ' + APP_VERSION + ' to ' + next + '…';
  if (APP_VERSION) return 'Updating Serenity (v' + APP_VERSION + ')…';
  return 'Updating Serenity…';
}

function updateModalBody(remote) {
  const next = remoteAppVersion(remote);
  if (next && next !== APP_VERSION) {
    return 'Serenity ' + next + ' is ready (you\'re on ' + APP_VERSION + '). Updating will reload the app and clear any unsaved work on the canvas.';
  }
  return 'A newer version of Serenity is ready (' + APP_VERSION + '). Updating will reload the app and clear any unsaved work on the canvas.';
}

async function applyUpdate(remote) {
  if (updating) return;
  updating = true;
  const remoteVersion = remote && remote.version ? remote.version : remote;
  const label = updateSplashLabel(remote && remote.version ? remote : null);
  markReloaded(remoteVersion);
  const api = launchApi();
  if (api.updating) api.updating(label);
  const startedAt = Date.now();

  const finishReload = async function () {
    const remain = Math.max(0, UPDATE_MIN_MS - (Date.now() - startedAt));
    if (remain) await wait(remain);
    window.location.reload();
  };

  const fallback = setTimeout(function () {
    finishReload();
  }, UPDATE_FALLBACK_MS);

  try {
    if (api.updateProgress) api.updateProgress(34, label);
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('./')
        || await navigator.serviceWorker.getRegistration()
        || null;
      if (api.updateProgress) api.updateProgress(62, label);
      if (registration) {
        await registration.update();
        await activateWaitingWorker(registration);
        await waitForControllerChange(UPDATE_FALLBACK_MS - 400);
        await activateWaitingWorker(registration);
      }
    }
    if (api.updateProgress) api.updateProgress(100, label);
    clearTimeout(fallback);
    await finishReload();
  } catch (err) {
    clearTimeout(fallback);
    updating = false;
    if (!navigator.onLine) {
      if (api.updateFailed) api.updateFailed();
      return;
    }
    if (api.updateFailed) api.updateFailed();
  }
}

function promptUpdate(remote) {
  const remoteVersion = remote.version;
  if (promptVersion === remoteVersion && confirmOpen()) return;
  promptVersion = remoteVersion;
  openConfirm({
    hideKicker: true,
    title: 'Update available',
    body: updateModalBody(remote),
    cancelLabel: 'Later',
    confirmLabel: 'Update',
    onCancel: function () {
      markDismissed(remoteVersion);
      promptVersion = null;
    },
    onConfirm: function () {
      promptVersion = null;
      applyUpdate(remote);
    },
  });
}

export async function checkForUpdate(force, mode) {
  if (updating || checking) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if (!force && now - lastCheckAt < CHECK_GAP_MS) return;
  checking = true;
  lastCheckAt = now;
  try {
    const remote = await fetchRemoteVersion();
    if (!remote) return;
    if (remote.version === BUILD_VERSION) return;
    if (alreadyReloaded(remote.version)) return;
    if (mode === 'initial') {
      await applyUpdate(remote);
      return;
    }
    if (alreadyDismissed(remote.version)) return;
    if (confirmOpen()) return;
    promptUpdate(remote);
  } finally {
    checking = false;
  }
}

export function setupUpdateChecks() {
  checkForUpdate(true, 'initial');
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') checkForUpdate(false, 'resume');
  });
  window.addEventListener('online', function () {
    checkForUpdate(false, 'resume');
  });
}

export { BUILD_VERSION, APP_VERSION };
