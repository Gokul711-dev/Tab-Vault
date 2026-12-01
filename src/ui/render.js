import { h } from './dom.js';

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export const loadingState = (label = 'Loading…') =>
  h('div', { class: 'state', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, label));

export function errorState(message, onRetry) {
  return h('div', { class: 'state', role: 'alert' },
    h('h3', {}, 'Something went wrong'),
    h('p', {}, message),
    onRetry ? h('button', { type: 'button', class: 'btn', onClick: onRetry }, 'Try again') : null);
}

export function emptyState({ title, text, actionLabel, onAction }) {
  return h('div', { class: 'state' },
    h('h3', {}, title),
    text ? h('p', {}, text) : null,
    actionLabel ? h('button', { type: 'button', class: 'btn btn--primary', onClick: onAction }, actionLabel) : null);
}

/** Letter avatar by default. Only embedded data: favicons are drawn, so no network request is made. */
export function faviconEl(tab) {
  if (typeof tab.faviconUrl === 'string' && tab.faviconUrl.startsWith('data:image/')) {
    return h('img', { class: 'avatar', src: tab.faviconUrl, alt: '', width: 22, height: 22 });
  }
  const letter = (tab.hostname || tab.title || '?').replace(/^www\./, '').charAt(0).toUpperCase();
  return h('span', { class: 'avatar', 'aria-hidden': 'true' }, letter);
}
