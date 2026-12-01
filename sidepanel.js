import * as actions from './src/core/actions.js';
import { MESSAGE_TYPES, send } from './src/core/messages.js';
import { collectTags, searchWorkspaces } from './src/core/search.js';
import { getState } from './src/core/storage.js';
import {
  moveTab, removeTab, setTabTitle, sortWorkspaces, suggestWorkspaceName, toggleFavorite, updateDetails
} from './src/core/workspaces.js';
import { getWindowTabs } from './src/chrome/tabs.js';
import { $, clear, h, iconButton, svgIcon } from './src/ui/dom.js';
import { workspaceCard, tabRow } from './src/ui/components.js';
import { confirmDialog, formDialog, openDialog } from './src/ui/dialog.js';
import { reportRestore, runRestoreFlow, runSaveFlow } from './src/ui/flows.js';
import { emptyState, errorState, formatDate, loadingState, plural } from './src/ui/render.js';
import { showToast } from './src/ui/toast.js';
import { applyTheme, toggledTheme } from './src/ui/theme.js';

const state = {
  workspaces: [], settings: null, snapshots: [],
  query: '', sort: 'updated', tag: '', favoritesOnly: false,
  selectedId: null, loading: true, error: null, windowId: undefined, focusKey: null
};
const els = {
  layout: $('#layout'), list: $('#list'), detail: $('#detail'), search: $('#search'), clear: $('#search-clear'),
  sort: $('#sort'), tag: $('#tag-filter'), fav: $('#fav-filter'), count: $('#result-count'), recovery: $('#recovery'),
  save: $('#save-btn'), headerActions: $('#header-actions')
};

const isKnown = (e) => e?.name === 'ValidationError' || e?.name === 'StorageError' || e?.name === 'ServiceError';

async function load() {
  try {
    const next = await getState();
    state.workspaces = next.workspaces;
    state.settings = next.settings;
    state.snapshots = next.snapshots;
    state.error = null;
    if (state.selectedId && !state.workspaces.some((w) => w.id === state.selectedId)) state.selectedId = null;
  } catch (e) {
    state.error = isKnown(e) ? e.message : 'TabVault could not read your saved workspaces.';
  }
  state.loading = false;
}

async function refresh() {
  await load();
  render();
}

/** Runs a data change, refreshes, and reports failures without losing the user's place. */
async function run(task, successMessage) {
  try {
    const result = await task();
    await refresh();
    if (successMessage) showToast(successMessage);
    return result;
  } catch (e) {
    showToast(isKnown(e) ? e.message : 'Something went wrong. Please try again.', { kind: 'error' });
    await refresh();
    return undefined;
  }
}

const selected = () => state.workspaces.find((w) => w.id === state.selectedId) ?? null;

// ---------- rendering ----------
function render() {
  // Keep keyboard focus on the same control across re-renders triggered by storage changes.
  state.focusKey = state.focusKey ?? document.activeElement?.getAttribute?.('data-fk') ?? null;
  if (state.settings) applyTheme(state.settings.theme);
  els.layout.dataset.view = state.selectedId ? 'detail' : 'list';
  renderFilters();
  renderList();
  renderDetail();
  renderRecovery();
  restoreFocus();
}

function restoreFocus() {
  if (!state.focusKey) return;
  const key = state.focusKey;
  state.focusKey = null;
  let target = document.querySelector(`[data-fk="${CSS.escape(key)}"]:not(:disabled)`);
  if (!target && key.startsWith('down:')) target = document.querySelector('[data-fk^="up:"]:not(:disabled)');
  if (!target && key.startsWith('up:')) target = document.querySelector('[data-fk^="down:"]:not(:disabled)');
  (target ?? document.getElementById('detail-heading'))?.focus();
}

function renderFilters() {
  const tags = collectTags(state.workspaces);
  if (state.tag && !tags.some((t) => t.toLowerCase() === state.tag.toLowerCase())) state.tag = '';
  clear(els.tag);
  els.tag.append(h('option', { value: '' }, 'All tags'), ...tags.map((t) => h('option', { value: t, selected: t === state.tag }, t)));
  els.fav.setAttribute('aria-pressed', String(state.favoritesOnly));
  els.clear.hidden = state.query === '';
}

function visibleEntries() {
  const entries = searchWorkspaces(state.workspaces, state.query, { tag: state.tag, favoritesOnly: state.favoritesOnly });
  const byId = new Map(entries.map((e) => [e.workspace.id, e]));
  return sortWorkspaces(entries.map((e) => e.workspace), state.sort).map((w) => byId.get(w.id));
}

function renderList() {
  clear(els.list);
  els.count.textContent = '';
  if (state.loading) return els.list.append(loadingState('Loading workspaces…'));
  if (state.error) return els.list.append(errorState(state.error, refresh));
  if (state.workspaces.length === 0) {
    return els.list.append(emptyState({
      title: 'No workspaces yet',
      text: 'Save the tabs in this window as a workspace, then restore them any time.',
      actionLabel: 'Save this window', onAction: () => openSaveDialog()
    }));
  }
  const entries = visibleEntries();
  els.count.textContent = `${plural(entries.length, 'workspace')} shown`;
  if (entries.length === 0) {
    return els.list.append(emptyState({
      title: 'No matches', text: 'Nothing matches your search or filters.',
      actionLabel: 'Clear search and filters',
      onAction: () => { state.query = ''; state.tag = ''; state.favoritesOnly = false; els.search.value = ''; render(); }
    }));
  }
  return els.list.append(h('ul', { class: 'ws-list' }, entries.map(({ workspace, matchedTabIds }) => workspaceCard({
    workspace,
    matchCount: matchedTabIds.length,
    selected: workspace.id === state.selectedId,
    onSelect: () => select(workspace.id),
    onToggleFavorite: () => { state.focusKey = `card:${workspace.id}`; run(() => actions.editWorkspace(workspace.id, toggleFavorite)); }
  }))));
}

function select(id) {
  state.selectedId = id;
  state.focusKey = null;
  render();
  document.getElementById('detail-heading')?.focus();
}

function backToList() {
  const id = state.selectedId;
  state.selectedId = null;
  state.focusKey = id ? `card:${id}` : null;
  render();
}

function renderDetail() {
  clear(els.detail);
  const ws = selected();
  if (!ws) {
    els.detail.append(h('div', { class: 'state detail-empty' }, h('h3', {}, 'Select a workspace'), h('p', {}, 'Choose a workspace to see and edit its tabs.')));
    return;
  }
  const matched = new Set(searchWorkspaces([ws], state.query)[0]?.matchedTabIds ?? []);
  const targetSelect = h('select', { id: 'restore-target' },
    h('option', { value: 'current', selected: state.settings.restoreTarget === 'current' }, 'This window'),
    h('option', { value: 'new-window', selected: state.settings.restoreTarget === 'new-window' }, 'New window'));
  els.detail.append(h('div', { class: 'detail' },
    h('div', { class: 'detail__head' },
      h('button', { type: 'button', class: 'btn btn--ghost btn--icon back-btn', 'aria-label': 'Back to workspaces', onClick: backToList }, svgIcon('back')),
      h('h2', { id: 'detail-heading', tabindex: '-1' }, ws.name),
      iconButton({ icon: 'pencil', label: 'Edit name, description and tags', onClick: () => editDetails(ws), focusKey: 'edit-details' })),
    ws.description ? h('p', { class: 'muted' }, ws.description) : null,
    ws.tags.length ? h('div', { class: 'chips' }, ws.tags.map((t) => h('span', { class: 'chip' }, t))) : null,
    h('p', { class: 'hint' }, `${plural(ws.tabs.length, 'tab')} · created ${formatDate(ws.createdAt)} · updated ${formatDate(ws.updatedAt)}`),
    h('div', { class: 'detail__restore' },
      h('label', { for: 'restore-target' }, 'Open in'), targetSelect,
      h('button', {
        type: 'button', class: 'btn btn--primary', 'data-fk': 'restore',
        onClick: () => runRestoreFlow({ workspace: ws, target: targetSelect.value, windowId: state.windowId, settings: state.settings })
      }, 'Restore workspace')),
    h('div', { class: 'detail__actions' },
      h('button', { type: 'button', class: 'btn', onClick: () => addActiveTab(ws) }, 'Add active tab'),
      h('button', { type: 'button', class: 'btn', onClick: () => duplicate(ws) }, 'Duplicate'),
      h('button', { type: 'button', class: 'btn btn--danger', onClick: () => remove(ws) }, 'Delete')),
    ws.tabs.length === 0
      ? emptyState({ title: 'No tabs in this workspace', text: 'Open a page and use “Add active tab” to start collecting.' })
      : h('ul', { class: 'tab-list', 'aria-label': `Tabs in ${ws.name}` }, ws.tabs.map((tab, index) => tabRow({
        tab, index, count: ws.tabs.length, matched: matched.has(tab.id),
        onEdit: () => editTabLabel(ws, tab),
        onMove: (delta) => { state.focusKey = `${delta < 0 ? 'up' : 'down'}:${tab.id}`; run(() => actions.editWorkspace(ws.id, (w) => moveTab(w, tab.id, delta))); },
        onRemove: () => { state.focusKey = 'restore'; run(() => actions.editWorkspace(ws.id, (w) => removeTab(w, tab.id)), 'Tab removed from workspace.'); }
      })))
  ));
}

function renderRecovery() {
  clear(els.recovery);
  if (state.error) return;
  const snaps = [...state.snapshots].reverse();
  els.recovery.append(h('summary', {}, `Recovery snapshots (${snaps.length})`),
    h('div', { class: 'recovery__body' },
      h('p', { class: 'hint' }, 'A snapshot records every open window so you can bring it back after a crash or restart.'),
      h('button', { type: 'button', class: 'btn', onClick: createSnapshot }, 'Create snapshot now'),
      snaps.map((s) => h('div', { class: 'snapshot' },
        h('span', { class: 'snapshot__meta' }, `${formatDate(s.createdAt)} · ${plural(s.tabCount, 'tab')} in ${plural(s.windowCount, 'window')} · ${s.kind === 'auto' ? 'automatic' : 'manual'}`),
        h('button', { type: 'button', class: 'btn', onClick: () => restoreSnapshot(s) }, 'Restore')))));
}

// ---------- actions ----------
async function openSaveDialog() {
  let suggestion = '';
  try { suggestion = suggestWorkspaceName(await getWindowTabs(state.windowId), new Date()); } catch { suggestion = ''; }
  const scope = h('select', { id: 'save-scope' },
    h('option', { value: 'window' }, 'All tabs in this window'),
    h('option', { value: 'selected' }, 'Selected tabs only'),
    h('option', { value: 'empty' }, 'Empty workspace'));
  const name = h('input', { type: 'text', id: 'save-name', maxlength: 80, value: suggestion, autocomplete: 'off' });
  const tags = h('input', { type: 'text', id: 'save-tags', autocomplete: 'off' });
  const result = await openDialog({
    title: 'Save workspace',
    content: [
      h('div', { class: 'field' }, h('label', { for: 'save-name' }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: 'save-tags' }, 'Tags'), tags, h('span', { class: 'hint' }, 'Separate with commas. Up to 10 tags.')),
      h('div', { class: 'field' }, h('label', { for: 'save-scope' }, 'What to save'), scope,
        h('span', { class: 'hint' }, 'To save selected tabs, Ctrl/Cmd-click or Shift-click them in the tab strip first.'))
    ],
    collect: () => ({ name: name.value, tags: tags.value, scope: scope.value }),
    actions: [{ label: 'Cancel', value: null }, { label: 'Save workspace', value: 'save', primary: true }]
  });
  if (!result) return;
  const outcome = await runSaveFlow({ ...result.data, windowId: state.windowId });
  await refresh();
  if (outcome.ok) select(outcome.data.workspaceId);
}

async function editDetails(ws) {
  const values = await formDialog({
    title: 'Edit workspace',
    fields: [
      { name: 'name', label: 'Name', value: ws.name, maxLength: 80, required: true },
      { name: 'description', label: 'Description', value: ws.description, type: 'textarea', maxLength: 300 },
      { name: 'tags', label: 'Tags', value: ws.tags.join(', '), hint: 'Separate with commas. Up to 10 tags.' }
    ]
  });
  if (!values) return;
  state.focusKey = 'edit-details';
  await run(() => actions.editWorkspace(ws.id, (w) => updateDetails(w, values)), 'Workspace updated.');
}

async function editTabLabel(ws, tab) {
  const values = await formDialog({
    title: 'Edit tab label',
    description: 'This changes how the tab is shown in TabVault. The saved web address stays the same.',
    fields: [{ name: 'title', label: 'Label', value: tab.title, maxLength: 500, required: true }]
  });
  if (!values) return;
  state.focusKey = `edit:${tab.id}`;
  await run(() => actions.editWorkspace(ws.id, (w) => setTabTitle(w, tab.id, values.title)), 'Label updated.');
}

async function addActiveTab(ws) {
  const response = await send(MESSAGE_TYPES.SAVE_ACTIVE_TAB, { workspaceId: ws.id, windowId: state.windowId });
  if (!response.ok) showToast(response.error.message, { kind: 'error' });
  else if (response.data.alreadySaved) showToast('That tab is already in this workspace.', { kind: 'info' });
  else showToast('Added the active tab.');
  await refresh();
}

async function duplicate(ws) {
  const copy = await run(() => actions.duplicateWorkspaceById(ws.id), 'Workspace duplicated.');
  if (copy) select(copy.id);
}

async function remove(ws) {
  const confirmed = await confirmDialog({
    title: `Delete “${ws.name}”?`,
    message: `This permanently deletes the workspace and its ${plural(ws.tabs.length, 'saved tab')}. Open tabs are not affected. Export a backup first if you might need it.`,
    confirmLabel: 'Delete workspace', danger: true
  });
  if (!confirmed) return;
  state.selectedId = null;
  await run(() => actions.deleteWorkspace(ws.id), 'Workspace deleted.');
}

async function createSnapshot() {
  const response = await send(MESSAGE_TYPES.CREATE_RECOVERY_SNAPSHOT);
  if (!response.ok) showToast(response.error.message, { kind: 'error' });
  else showToast(`Snapshot saved: ${plural(response.data.tabCount, 'tab')} in ${plural(response.data.windowCount, 'window')}.`);
  await refresh();
}

async function restoreSnapshot(snap) {
  const confirmed = await confirmDialog({
    title: 'Restore snapshot?',
    message: `This opens ${plural(snap.tabCount, 'tab')} in ${plural(snap.windowCount, 'new window')}. Existing windows are not changed.`,
    confirmLabel: 'Restore snapshot'
  });
  if (!confirmed) return;
  await reportRestore(await send(MESSAGE_TYPES.RESTORE_SNAPSHOT, { snapshotId: snap.id }));
}

// ---------- wiring ----------
let searchTimer;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.query = els.search.value; render(); }, 120);
});
els.search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && els.search.value) { els.search.value = ''; state.query = ''; render(); } });
els.clear.addEventListener('click', () => { els.search.value = ''; state.query = ''; render(); els.search.focus(); });
els.sort.addEventListener('change', () => { state.sort = els.sort.value; render(); });
els.tag.addEventListener('change', () => { state.tag = els.tag.value; render(); });
els.fav.addEventListener('click', () => { state.favoritesOnly = !state.favoritesOnly; render(); });
els.save.addEventListener('click', openSaveDialog);

els.headerActions.append(
  iconButton({
    icon: 'moon', label: 'Toggle light and dark theme',
    onClick: async () => {
      const next = toggledTheme(state.settings?.theme);
      applyTheme(next);
      const response = await send(MESSAGE_TYPES.UPDATE_SETTINGS, { settings: { theme: next } });
      if (response.ok) state.settings = response.data.settings;
      else showToast(response.error.message, { kind: 'error' });
    }
  }),
  iconButton({ icon: 'gear', label: 'Open TabVault settings', onClick: () => chrome.runtime.openOptionsPage() })
);

// Other surfaces (popup, context menu, options) change storage; keep this view current.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('tabvault.'))) refresh();
});

(async () => {
  render();
  try { state.windowId = (await chrome.windows.getCurrent()).id; } catch { state.windowId = undefined; }
  await refresh();
})();
