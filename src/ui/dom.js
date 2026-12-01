// Tiny DOM helpers. Text is always inserted as text nodes, never parsed as markup.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const clear = (el) => el.replaceChildren();

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  star: 'M12 3l2.7 5.6 6.2.9-4.5 4.4 1.1 6.1L12 17l-5.5 3 1.1-6.1L3 9.5l6.2-.9z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  up: 'M6 14l6-6 6 6',
  down: 'M6 10l6 6 6-6',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.5-4.5',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  pencil: 'M4 20l4-1 11-11-3-3L5 16z',
  moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  external: 'M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5',
  back: 'M15 6l-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-2-4-2 .8-1.6-1L15 4h-4l-.4 2.8-1.6 1L7 7l-2 4 2 1v2l-2 1 2 4 2-.8 1.6 1L11 20h4l.4-2.8 1.6-1 2 .8 2-4-2-1z'
};

export function svgIcon(name, { filled = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', filled ? 'icon icon--filled' : 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function iconButton({ icon, label, onClick, pressed, disabled, focusKey, className = '' }) {
  return h('button', {
    type: 'button',
    class: `btn btn--ghost btn--icon ${className}`.trim(),
    'aria-label': label,
    title: label,
    'aria-pressed': pressed === undefined ? null : String(pressed),
    disabled,
    'data-fk': focusKey,
    onClick
  }, svgIcon(icon, { filled: pressed === true && icon === 'star' }));
}
