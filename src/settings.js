import { S, THEMES, setPalette } from './state.js';

export var SETTINGS_KEY = 'serenity_settings_v1';

var DEFAULTS = {
  stayInLines: true,
  stylusOnly: true,
  vol: 0.5,
  theme: 'Default'
};

function clampVol(v) {
  var n = Number(v);
  if (!isFinite(n)) return DEFAULTS.vol;
  return Math.max(0, Math.min(1, n));
}

function readStored() {
  try {
    var raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    return null;
  }
}

export function restoreSettings() {
  var stored = readStored();
  if (stored) {
    if (typeof stored.stayInLines === 'boolean') S.stayInLines = stored.stayInLines;
    if (typeof stored.stylusOnly === 'boolean') S.stylusOnly = stored.stylusOnly;
    if (stored.vol != null) S.vol = clampVol(stored.vol);
    if (typeof stored.theme === 'string' && THEMES[stored.theme]) S.theme = stored.theme;
  }
  S.pencilOnly = !!S.stylusOnly;
  S.musicOn = false;
  if (!THEMES[S.theme]) S.theme = DEFAULTS.theme;
  setPalette(THEMES[S.theme]);
}

export function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      stayInLines: !!S.stayInLines,
      stylusOnly: !!S.stylusOnly,
      vol: clampVol(S.vol),
      theme: THEMES[S.theme] ? S.theme : DEFAULTS.theme
    }));
  } catch (e) {}
}
