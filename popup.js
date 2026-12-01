import { getSettings, getWorkspaces } from './src/core/storage.js';
import { MESSAGE_TYPES, send } from './src/core/messages.js';
import { sortWorkspaces, suggestWorkspaceName } from './src/core/workspaces.js';
import { getWindowTabs } from './src/chrome/tabs.js';
import { $, clear, h, iconButton } from './src/ui/dom.js';
import { runRestoreFlow, runSaveFlow } from './src/ui/flows.js';
import { emptyState, errorState, loadingState, plural } from './src/ui/render.js';
import { showToast } from './src/ui/toast.js';
import { applyTheme, toggledTheme } from './src/ui/theme.js';

const nameInput = $('#name');
const recent = $('#recent');
let settings;
let windowId;

async function loadRecent() {
  clear(recent);
  recent.append(loadingState());
  try {
    const list = sortWorkspaces(await getWorkspaces(), 'updated').slice(0, 5);
    clear(recent);
    if (list.length === 0) {
      recent.append(emptyState({ title: 'No workspaces yet', text: 'Save your current window to get started.' }));
      return;
    }
    for (const ws of list) {
      recent.append(h('div', { class: 'recent-item' },
        h('div', { class: 'recent-item__text' },
          h('span', { class: 'recent-item__name' }, ws.name),
          h('span', { class: 'recent-item__meta' }, plural(ws.tabs.length, 'tab'))),
        h('button', {
          type: 'button', class: 'btn', 'aria-label': `Restore ${ws.name}`,
          onClick: () => runRestoreFlow({ workspace: ws, target: settings.restoreTarget, windowId, settings })
        }, 'Restore')));
    }
  } catch (e) {
    clear(recent);
    recent.append(errorState(e?.message || 'Could not load workspaces.', loadRecent));
  }
}

async function save(scope) {
  const result = await runSaveFlow({ name: nameInput.value, tags: [], scope, windowId });
  if (result.ok) {
    await suggestName();
    await loadRecent();
  }
}

async function saveActive() {
  const response = await send(MESSAGE_TYPES.SAVE_ACTIVE_TAB, { windowId });
  if (!response.ok) return showToast(response.error.message, { kind: 'error' });
  const d = response.data;
  showToast(d.alreadySaved ? `Already saved in “${d.name}”.` : `Saved the active tab to “${d.name}”.`, { kind: d.alreadySaved ? 'info' : 'success' });
  return loadRecent();
}

async function suggestName() {
  try {
    const tabs = await getWindowTabs(windowId);
    nameInput.value = suggestWorkspaceName(tabs);
  } catch {
    nameInput.value = '';
  }
}

async function openPanel() {
  try {
    await chrome.sidePanel.open({ windowId });
    window.close();
  } catch {
    showToast('Could not open the side panel. Use the Chrome side panel menu to pick TabVault.', { kind: 'error' });
  }
}

function themeButton() {
  const host = $('#header-actions');
  clear(host);
  host.append(iconButton({
    icon: 'moon', label: 'Toggle light and dark theme',
    onClick: async () => {
      const next = toggledTheme(settings.theme);
      applyTheme(next);
      const response = await send(MESSAGE_TYPES.UPDATE_SETTINGS, { settings: { theme: next } });
      if (response.ok) settings = response.data.settings;
      else showToast(response.error.message, { kind: 'error' });
    }
  }));
}

async function init() {
  $('#save-window').addEventListener('click', () => save('window'));
  $('#save-selected').addEventListener('click', () => save('selected'));
  $('#save-active').addEventListener('click', saveActive);
  $('#open-panel').addEventListener('click', openPanel);
  try {
    windowId = (await chrome.windows.getCurrent()).id;
    settings = await getSettings();
    applyTheme(settings.theme);
    themeButton();
    await suggestName();
    await loadRecent();
  } catch (e) {
    clear(recent);
    recent.append(errorState(e?.message || 'TabVault could not start.', () => window.location.reload()));
  }
}

init();
