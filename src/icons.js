/** Monochrome stroke icons for header actions and drawing tools. */
export const ACTION_PATHS = {
  undo: 'M9 5.5 4 10.5l5 5 M4 10.5h10a4.75 4.75 0 0 1 0 9.5h-3',
  redo: 'M15 5.5 20 10.5l-5 5 M20 10.5H10a4.75 4.75 0 0 0 0 9.5h3',
  history: 'M12 3.5a8.5 8.5 0 1 0 8.5 8.5 M3.5 12A8.5 8.5 0 0 1 12 3.5 M12 7.5V12l3 2 M3.5 7.5V12H8',
  clear: 'M5 7h14 M10 7V4.5h4V7 M7 7l1 13h8l1-13',
  save: 'M12 4v11 M7.5 10.5 12 15l4.5-4.5 M5 19.5h14',
  sliders: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4',
  fill: 'M10 3.5 4.5 9l7 7 5.5-5.5Z M4.5 9c2 .5 4 .5 6-1 M10 3.5 7.5 1.5 M19 13c1.3 1.8 2 3 2 3.9a2 2 0 0 1-4 0c0-.9.7-2.1 2-3.9Z',
  pen: 'M14.5 4.5l5 5L9 20H4v-5L14.5 4.5Z M12.5 6.5l5 5 M4 20l5.5-5.5',
  pencil: 'M4 20.5 8.2 19.2 19.4 8a2.05 2.05 0 0 0 0-2.9L18 3.7a2.05 2.05 0 0 0-2.9 0L3.9 14.8 2.6 19.1 4 20.5Z M14.2 5.6l4.2 4.2',
  brush: 'M19 3c-3 1.5-7.5 6-9.5 9l2.5 2.5c3-2 7.5-6.5 9-9.5L19 3ZM9 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1.5 8 1 8.5-3.5L9 13.5Z',
  watercolor: 'M19 3c-3 1.5-7.5 6-9.5 9l2.5 2.5c3-2 7.5-6.5 9-9.5L19 3ZM9 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1.5 8 1 8.5-3.5L9 13.5Z',
  eraser: 'M7 21 3.7 17.7a2 2 0 0 1 0-2.8l9.6-9.6a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 21 M22 21H7 M5.2 11.2l8.6 8.6',
  paper: 'M6 3.5h8l4 4v13H6Z M14 3.5v4h4 M9 12.5c1-.8 2-.8 3 0s2 .8 3 0 M9 16c1-.8 2-.8 3 0s2 .8 3 0'
};

function strokeSvg(d, size) {
  var s = size || 22;
  return '<svg class="tool-icon" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
}

export function actionIcon(name, size) {
  var d = ACTION_PATHS[name] || '';
  var s = size || 20;
  return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
}

export function toolIcon(name) {
  return strokeSvg(ACTION_PATHS[name] || ACTION_PATHS.fill, 22);
}

export function historyIcon(kind) {
  if (kind === 'fill' || kind === 'pen' || kind === 'pencil' || kind === 'watercolor' || kind === 'eraser') {
    return actionIcon(kind, 16);
  }
  if (kind === 'clear') return actionIcon('clear', 16);
  return actionIcon('paper', 16);
}
