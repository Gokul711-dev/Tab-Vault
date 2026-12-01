import { setStorageArea } from '../../src/core/storage.js';

export function createFakeArea({ quotaBytes = Infinity, failWrites = false } = {}) {
  const data = {};
  const area = {
    data,
    failWrites,
    quotaBytes,
    async get(keys) {
      const list = keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(items) {
      if (area.failWrites) throw new Error('storage failure');
      const next = { ...data, ...structuredClone(items) };
      if (JSON.stringify(next).length > area.quotaBytes) throw new Error('QUOTA_BYTES quota exceeded');
      Object.assign(data, structuredClone(items));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    }
  };
  return area;
}

export function useFakeStorage(options) {
  const area = createFakeArea(options);
  setStorageArea(area);
  return area;
}

let nextTabId = 1;
export const tab = (url, extra = {}) => ({ id: nextTabId++, url, title: extra.title ?? `Title ${nextTabId}`, index: 0, ...extra });

/** Fake tabs adapter. It deliberately has no close/remove method: restore must never need one. */
export function createFakeTabs({ windows = { 1: [] }, failUrls = [] } = {}) {
  const calls = { createdWindows: [], createdTabs: [] };
  return {
    calls,
    async resolveWindowId(id) { return Number.isInteger(id) ? id : Number(Object.keys(windows)[0]); },
    async getWindowTabs(id) { return windows[id] ?? []; },
    async getHighlightedTabs(id) { return (windows[id] ?? []).filter((t) => t.highlighted); },
    async getActiveTab(id) { return (windows[id] ?? []).find((t) => t.active); },
    async getAllOpenTabs() { return Object.values(windows).flat(); },
    async getAllWindowsTabs() { return Object.values(windows); },
    async createWindow(url) {
      if (failUrls.includes(url)) throw new Error(`Cannot open ${url}`);
      calls.createdWindows.push(url);
      return { id: 900 + calls.createdWindows.length };
    },
    async createTab(windowId, url) {
      if (failUrls.includes(url)) throw new Error(`Cannot open ${url}`);
      calls.createdTabs.push({ windowId, url });
      return { id: 1000 + calls.createdTabs.length };
    }
  };
}
