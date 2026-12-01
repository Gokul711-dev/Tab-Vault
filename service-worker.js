// MV3 service worker: message routing, context menus, auto-snapshot alarm. Listeners register synchronously.
import { createService } from './src/core/service.js';
import { MESSAGE_TYPES } from './src/core/messages.js';
import { getSettings } from './src/core/storage.js';
import { AUTO_SNAPSHOT_ALARM, syncAutoSnapshotAlarm } from './src/chrome/alarms.js';
import * as tabs from './src/chrome/tabs.js';

const service = createService({ tabs });
const MENU = { page: 'tabvault-save-page', window: 'tabvault-save-window', selected: 'tabvault-save-selected' };

function flashBadge(text, color) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 3000);
}

async function syncAlarm() {
  try {
    await syncAutoSnapshotAlarm(await getSettings());
  } catch (e) {
    console.warn('TabVault: could not sync snapshot alarm', e?.name);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU.page, title: 'Save this page to TabVault', contexts: ['page'] });
    chrome.contextMenus.create({ id: MENU.window, title: 'Save current window to TabVault', contexts: ['action'] });
    chrome.contextMenus.create({ id: MENU.selected, title: 'Save selected tabs to TabVault', contexts: ['action'] });
  });
  syncAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.action.setBadgeText({ text: '' });
  syncAlarm();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const windowId = tab?.windowId;
  let response;
  if (info.menuItemId === MENU.page) {
    response = await service.dispatch({ type: MESSAGE_TYPES.SAVE_ACTIVE_TAB, payload: { windowId } });
  } else if (info.menuItemId === MENU.window || info.menuItemId === MENU.selected) {
    // No dialog is available here, so duplicates are preserved rather than removed silently.
    response = await service.dispatch({
      type: MESSAGE_TYPES.SAVE_CURRENT_WINDOW,
      payload: { windowId, scope: info.menuItemId === MENU.selected ? 'selected' : 'window', duplicateMode: 'keep-all' }
    });
  } else {
    return;
  }
  if (response.ok) flashBadge('OK', '#0f766e');
  else flashBadge('!', '#b42318');
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== AUTO_SNAPSHOT_ALARM) return;
  try {
    await service.runAutoSnapshot();
  } catch (e) {
    console.warn('TabVault: automatic snapshot failed', e?.name);
  }
});

// Keeps the alarm in step with settings changed from any surface (options, import, delete all).
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes['tabvault.settings']) syncAlarm();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  service.dispatch(message).then(sendResponse);
  return true;
});
