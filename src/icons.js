/** Stroke icons copied from watercolor-playground, plus Stillness drawing-tool marks. */
export const ACTION_PATHS = {
  undo: 'M9 5.5 4 10.5l5 5 M4 10.5h10a4.75 4.75 0 0 1 0 9.5h-3',
  redo: 'M15 5.5 20 10.5l-5 5 M20 10.5H10a4.75 4.75 0 0 0 0 9.5h3',
  history: 'M12 3.5a8.5 8.5 0 1 0 8.5 8.5 M3.5 12A8.5 8.5 0 0 1 12 3.5 M12 7.5V12l3 2 M3.5 7.5V12H8',
  clear: 'M5 7h14 M10 7V4.5h4V7 M7 7l1 13h8l1-13',
  save: 'M12 4v11 M7.5 10.5 12 15l4.5-4.5 M5 19.5h14',
  sliders: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4',
  fill: 'M10 3.5 4.5 9l7 7 5.5-5.5Z M4.5 9c2 .5 4 .5 6-1 M10 3.5 7.5 1.5 M19 13c1.3 1.8 2 3 2 3.9a2 2 0 0 1-4 0c0-.9.7-2.1 2-3.9Z',
  pen: 'M14.5 4.5l5 5L9 20H4v-5L14.5 4.5Z M12.5 6.5l5 5 M4 20l5.5-5.5',
  brush: 'M19 3c-3 1.5-7.5 6-9.5 9l2.5 2.5c3-2 7.5-6.5 9-9.5L19 3ZM9 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 3 3 1.5 8 1 8.5-3.5L9 13.5Z',
  paper: 'M6 3.5h8l4 4v13H6Z M14 3.5v4h4 M9 12.5c1-.8 2-.8 3 0s2 .8 3 0 M9 16c1-.8 2-.8 3 0s2 .8 3 0'
};

export const TOOL_MARKUP = {
  fill: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.2 8.2 4.6 10.6c-.5.5-.5 1.3 0 1.8l6.4 6.4c.5.5 1.3.5 1.8 0l5.2-5.2c.5-.5.5-1.3 0-1.8L12.2 6"/><path d="M8.4 7.1 11.6 4c.7-.7 1.8-.7 2.5 0l.7.7"/><path d="M6.2 12.2c1.8.6 3.8.5 5.6-.6"/><path d="M18.6 14.2c1.1 1.6 1.7 2.7 1.7 3.5a1.7 1.7 0 1 1-3.4 0c0-.8.6-1.9 1.7-3.5Z"/></svg>',
  pen: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.2 3.8h3.4c.7 0 1.2.5 1.2 1.2v2.2H13V5c0-.7.5-1.2 1.2-1.2Z"/><path d="M13 7.2h5.8v8.1c0 .5-.2 1-.6 1.3L15.4 19H12l-2.8-2.4c-.4-.3-.6-.8-.6-1.3V7.2H13Z"/><path d="M12 19h3.4L14.2 21.4c-.2.4-.8.4-1 0L12 19Z"/><path d="M13.4 10.2h4"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.8 3.6 20.4 9.2 9.2 20.4H3.6v-5.6L14.8 3.6Z"/><path d="M12.6 5.8 18.2 11.4"/><path d="M3.6 14.8 9.2 20.4"/><path d="M5.4 18.6 7.2 16.8"/><path d="M16.6 4.8c.8-.8 2.1-.8 2.9 0l.1.1c.8.8.8 2.1 0 2.9"/></svg>',
  watercolor: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.8 3.4c1.6.4 3.2 2.2 3.4 4.1.2 1.6-1 2.6-2.2 3.4L9.6 16.8"/><path d="M9.6 16.8c-1.8.2-3.4 1.2-4.2 2.8-.3.6.2 1.3.9 1.2 2.2-.3 4.2-1.6 5.3-3.4L9.6 16.8Z"/><path d="M14.4 6.2c.8.8 1.8 2.2 1.8 3.4"/><path d="M7.2 20.4c1.6.8 4.4.6 6.2-.6"/></svg>',
  eraser: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 14.6 12.8 6.2c.7-.7 1.8-.7 2.5 0l4.5 4.5c.7.7.7 1.8 0 2.5L13.6 19.4H8.2L4.4 15.6c-.5-.5-.5-1.3 0-1.8Z"/><path d="M8.8 19.4h11"/><path d="M10.6 10.2 16.8 16.4"/></svg>'
};

export function actionIcon(name, size) {
  var d = ACTION_PATHS[name] || '';
  var s = size || 20;
  return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
}

export function toolIcon(name) {
  return TOOL_MARKUP[name] || TOOL_MARKUP.fill;
}

export function historyIcon(kind) {
  if (kind === 'fill') return actionIcon('fill', 16);
  if (kind === 'pen') return toolIcon('pen').replace('width="22"', 'width="16"').replace('height="22"', 'height="16"');
  if (kind === 'pencil') return toolIcon('pencil').replace('width="22"', 'width="16"').replace('height="22"', 'height="16"');
  if (kind === 'watercolor') return toolIcon('watercolor').replace('width="22"', 'width="16"').replace('height="22"', 'height="16"');
  if (kind === 'eraser' || kind === 'clear') return kind === 'clear' ? actionIcon('clear', 16) : toolIcon('eraser').replace('width="22"', 'width="16"').replace('height="22"', 'height="16"');
  return actionIcon('paper', 16);
}
