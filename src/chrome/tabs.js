// Chrome tabs/windows adapter. The only place (besides alarms.js) that touches browser tab APIs.
const visible = (tab) => !tab.incognito;

export async function resolveWindowId(windowId) {
  if (Number.isInteger(windowId)) return windowId;
  try {
    const last = await chrome.windows.getLastFocused();
    if (last.type === 'normal' && !last.incognito) return last.id;
  } catch {
    // fall through to the scan below
  }
  const windows = (await chrome.windows.getAll()).filter((w) => w.type === 'normal' && !w.incognito);
  const chosen = windows.find((w) => w.focused) ?? windows[0];
  if (!chosen) throw new Error('No browser window available.');
  return chosen.id;
}

export async function getWindowTabs(windowId) {
  return (await chrome.tabs.query({ windowId })).filter(visible);
}
export async function getHighlightedTabs(windowId) {
  return (await chrome.tabs.query({ windowId, highlighted: true })).filter(visible);
}
export async function getActiveTab(windowId) {
  const [tab] = (await chrome.tabs.query({ windowId, active: true })).filter(visible);
  return tab;
}
export async function getAllOpenTabs() {
  return (await chrome.tabs.query({})).filter(visible);
}
/** Returns one array of tabs per normal, non-incognito window. */
export async function getAllWindowsTabs() {
  const windows = await chrome.windows.getAll({ populate: true });
  return windows
    .filter((w) => w.type === 'normal' && !w.incognito)
    .map((w) => (w.tabs ?? []).filter(visible));
}
export function createWindow(url) {
  return chrome.windows.create({ url, focused: true, type: 'normal' });
}
export function createTab(windowId, url) {
  return chrome.tabs.create({ windowId, url, active: false });
}
