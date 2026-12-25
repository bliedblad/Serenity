/** Colored drawing-tool marks, plus stroke icons for header actions. */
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

function coloredSvg(inner) {
  return '<svg class="tool-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true">' + inner + '</svg>';
}

export const TOOL_MARKUP = {
  fill: coloredSvg(
    '<g transform="rotate(-22 10.5 13)">' +
      '<path fill="#7f9098" d="M4.1 6.1h10.3c.85 0 1.5.65 1.5 1.45V9H2.6V7.55c0-.8.65-1.45 1.5-1.45Z"/>' +
      '<path fill="#d5dee3" d="M3.05 8.85h12.4l-1.2 10.05c-.12 1.05-1 1.85-2.05 1.85H6.3c-1.05 0-1.93-.8-2.05-1.85L3.05 8.85Z"/>' +
      '<path fill="#f4f7f8" d="M4.35 9.7h2.15l-.7 9.15H4.95L4.35 9.7Z"/>' +
      '<path fill="#128ea3" d="M4.55 12.05h9.4l-.55 4.55H5.1L4.55 12.05Z"/>' +
      '<path fill="#3ec6d6" d="M5.35 12.05h2.35l-.28 4.55H5.7L5.35 12.05Z"/>' +
      '<path fill="none" stroke="#667780" stroke-width="1.45" stroke-linecap="round" d="M14.55 6.55c2.05.25 3.45 1.75 3.25 3.55"/>' +
    '</g>' +
    '<path fill="#1496aa" d="M17.15 12.55c.2 1.85.28 3.15.28 3.85"/>' +
    '<path fill="#0d7d8e" d="M19.35 15.85c1.15 1.5 1.75 2.55 1.75 3.35a1.85 1.85 0 1 1-3.7 0c0-.8.6-1.85 1.95-3.35Z"/>' +
    '<ellipse cx="18.85" cy="18.55" rx=".7" ry=".85" fill="#8ee0ea"/>'
  ),
  pen: coloredSvg(
    '<g transform="rotate(-38 12 12)">' +
      '<rect x="8.55" y="1.35" width="6.9" height="3.35" rx="1.25" fill="#2c2c31"/>' +
      '<rect x="8.15" y="4.35" width="7.7" height="11.15" rx="1.2" fill="#17171b"/>' +
      '<rect x="9.15" y="5.05" width="1.45" height="9.7" rx=".7" fill="#3d3d44"/>' +
      '<rect x="8.15" y="10.35" width="7.7" height="2.05" fill="#c8ced4"/>' +
      '<rect x="8.15" y="10.35" width="7.7" height=".55" fill="#f2f4f6"/>' +
      '<path fill="#242429" d="M8.85 15.5h6.3l-.7 2.45H9.55L8.85 15.5Z"/>' +
      '<path fill="#0d0d10" d="M10.15 17.95h3.7L12 22.35 10.15 17.95Z"/>' +
      '<path fill="#e4e8ec" d="M11.62 20.55h.76L12 22.35Z"/>' +
    '</g>'
  ),
  pencil: coloredSvg(
    '<g transform="rotate(-40 12 12)">' +
      '<path fill="#efb7c0" d="M8.55 1.55h6.9c.4 0 .7.3.7.7v1.55H7.85V2.25c0-.4.3-.7.7-.7Z"/>' +
      '<rect x="7.85" y="3.7" width="8.3" height="1.35" fill="#d7b15a"/>' +
      '<path fill="#ef6a2e" d="M7.85 5.05h8.3v10.55H7.85Z"/>' +
      '<path fill="#f4b03a" d="M7.85 5.05h2.45v10.55H7.85Z"/>' +
      '<path fill="#d4531c" d="M13.7 5.05h2.45v10.55H13.7Z"/>' +
      '<path fill="#f3d2a0" d="M7.85 15.6h8.3L12 22.15 7.85 15.6Z"/>' +
      '<path fill="#e4b56e" d="M7.85 15.6h2.55L12 22.15 7.85 15.6Z"/>' +
      '<path fill="#3a2a22" d="M10.55 19.35 12 22.15l1.45-2.8Z"/>' +
      '<path fill="#f0a12a" d="M11.2 20.05 12 21.55l.8-1.5Z"/>' +
    '</g>'
  ),
  watercolor: coloredSvg(
    '<g transform="rotate(-36 12 13)">' +
      '<path fill="#c9843d" d="M9.55 1.25h4.9c.7 0 1.25.55 1.25 1.25v8.35H8.3V2.5c0-.7.55-1.25 1.25-1.25Z"/>' +
      '<path fill="#e8b56a" d="M10.05 1.85h1.35v8.45h-1.35Z"/>' +
      '<path fill="#8a5424" d="M13.85 1.9h1.05v8.4h-1.05Z"/>' +
      '<rect x="7.95" y="10.7" width="8.1" height="2.85" rx=".4" fill="#c9ced3"/>' +
      '<rect x="7.95" y="10.7" width="8.1" height=".75" fill="#f3f5f7"/>' +
      '<path fill="#178f86" d="M8.15 13.55h7.7c.28 2.05-.15 4.25-1.7 6.15-.7.85-1.7 1.35-2.55 1.35s-1.8-.55-2.4-1.4C7.3 17.7 7.9 15.5 8.15 13.55Z"/>' +
      '<path fill="#c43748" d="M12.55 13.55h3.3c.2 1.85-.25 3.9-1.5 5.65-.5.7-1.15 1.15-1.85 1.3.7-1.85.7-4.25.05-6.95Z"/>' +
      '<path fill="#4fd0c2" d="M8.75 13.85h1.7c-.08 2.05.22 4.05 1.05 5.7-.9-.2-1.7-.85-2.2-1.75-.55-1.05-.7-2.6-.55-3.95Z"/>' +
    '</g>'
  ),
  eraser: coloredSvg(
    '<g transform="rotate(-26 12 12)">' +
      '<path fill="#ef8b8c" d="M3.35 7.35h17.3c.85 0 1.5.65 1.5 1.5v3.55H1.85V8.85c0-.85.65-1.5 1.5-1.5Z"/>' +
      '<path fill="#f6c0bc" d="M3.35 7.35h4.7v5.05H1.85V8.85c0-.85.65-1.5 1.5-1.5Z"/>' +
      '<path fill="#7d9aaf" d="M1.85 12.4h20.3v4.05c0 .85-.65 1.5-1.5 1.5H3.35c-.85 0-1.5-.65-1.5-1.5V12.4Z"/>' +
      '<path fill="#f3eadc" d="M1.85 12.4h6.15v5.55H3.35c-.85 0-1.5-.65-1.5-1.5V12.4Z"/>' +
      '<path fill="#d8ccba" d="M8 12.4h1.25v5.55H8Z"/>' +
      '<path fill="#f8d6d2" d="M4.55 8.05h10.4v1.25H4.55Z"/>' +
    '</g>'
  )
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
  if (kind === 'fill') return toolIcon('fill').replace('width="24"', 'width="16"').replace('height="24"', 'height="16"');
  if (kind === 'pen') return toolIcon('pen').replace('width="24"', 'width="16"').replace('height="24"', 'height="16"');
  if (kind === 'pencil') return toolIcon('pencil').replace('width="24"', 'width="16"').replace('height="24"', 'height="16"');
  if (kind === 'watercolor') return toolIcon('watercolor').replace('width="24"', 'width="16"').replace('height="24"', 'height="16"');
  if (kind === 'eraser' || kind === 'clear') return kind === 'clear' ? actionIcon('clear', 16) : toolIcon('eraser').replace('width="24"', 'width="16"').replace('height="24"', 'height="16"');
  return actionIcon('paper', 16);
}
