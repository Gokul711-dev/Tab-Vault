import { h } from './dom.js';

let region;
function getRegion() {
  if (!region) {
    region = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(region);
  }
  return region;
}

/** kind: 'success' | 'info' | 'error'. Errors stay longer and can be dismissed. */
export function showToast(message, { kind = 'success', timeout } = {}) {
  const host = getRegion();
  const ms = timeout ?? (kind === 'error' ? 9000 : 4500);
  const toast = h('div', { class: `toast toast--${kind}` }, h('p', {}, message));
  const dismiss = () => toast.remove();
  if (kind === 'error') toast.append(h('button', { type: 'button', class: 'btn', onClick: dismiss, 'aria-label': 'Dismiss message' }, 'Dismiss'));
  host.append(toast);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(dismiss, ms);
}
