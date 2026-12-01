import { h, iconButton } from './dom.js';
import { faviconEl, formatDate, plural } from './render.js';
import { isRestorableUrl } from '../core/urls.js';

export function workspaceCard({ workspace, matchCount = 0, selected, onSelect, onToggleFavorite }) {
  const meta = [plural(workspace.tabs.length, 'tab'), `Modified ${formatDate(workspace.updatedAt)}`];
  if (matchCount > 0) meta.push(`${plural(matchCount, 'matching tab')}`);
  return h('li', { class: 'ws-card', 'data-selected': String(selected) },
    h('button', {
      type: 'button',
      class: 'ws-card__main',
      'aria-current': selected ? 'true' : null,
      'data-fk': `card:${workspace.id}`,
      onClick: onSelect
    },
      h('span', { class: 'ws-card__name' }, workspace.name),
      h('span', { class: 'ws-card__meta' }, meta.join(' · ')),
      workspace.tags.length ? h('span', { class: 'chips' }, workspace.tags.map((t) => h('span', { class: 'chip' }, t))) : null
    ),
    iconButton({
      icon: 'star',
      label: workspace.isFavorite ? `Unpin ${workspace.name}` : `Pin ${workspace.name} as favourite`,
      pressed: workspace.isFavorite,
      onClick: onToggleFavorite,
      className: 'ws-card__fav'
    })
  );
}

export function tabRow({ tab, index, count, matched, onEdit, onMove, onRemove }) {
  const safe = isRestorableUrl(tab.url);
  const title = safe
    ? h('a', { class: 'tab-row__title', href: tab.url, target: '_blank', rel: 'noopener noreferrer', title: tab.url }, tab.title)
    : h('span', { class: 'tab-row__title' }, tab.title);
  return h('li', { class: 'tab-row', 'data-match': String(Boolean(matched)) },
    faviconEl(tab),
    h('div', { class: 'tab-row__text' }, title, h('span', { class: 'tab-row__host' }, tab.hostname || 'Unsupported address')),
    h('div', { class: 'tab-row__actions' },
      iconButton({ icon: 'pencil', label: `Edit label for ${tab.title}`, onClick: onEdit, focusKey: `edit:${tab.id}` }),
      iconButton({ icon: 'up', label: `Move ${tab.title} up`, onClick: () => onMove(-1), disabled: index === 0, focusKey: `up:${tab.id}` }),
      iconButton({ icon: 'down', label: `Move ${tab.title} down`, onClick: () => onMove(1), disabled: index === count - 1, focusKey: `down:${tab.id}` }),
      iconButton({ icon: 'x', label: `Remove ${tab.title} from workspace`, onClick: onRemove, focusKey: `remove:${tab.id}` })
    )
  );
}
