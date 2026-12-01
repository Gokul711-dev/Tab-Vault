// Restore planning (pure) and batched execution against an injected tabs API.
import { isRestorableUrl, normalizeUrl, redactUrl } from './urls.js';

export const RESTORE_BATCH_SIZE = 5;
export const RESTORE_BATCH_DELAY_MS = 75;

/**
 * Compares saved tabs with currently open URLs.
 * mode 'skip' drops duplicates; 'ask' and 'restore-all' keep them (the caller handles 'ask').
 */
export function planRestore(savedTabs, openUrls, mode = 'restore-all') {
  const open = new Set(openUrls.map((u) => normalizeUrl(u)).filter(Boolean));
  const toOpen = [];
  const skipped = [];
  const invalid = [];
  let duplicateCount = 0;
  for (const tab of savedTabs) {
    if (!isRestorableUrl(tab.url)) {
      invalid.push(tab);
      continue;
    }
    const isDuplicate = open.has(normalizeUrl(tab.url));
    if (isDuplicate) duplicateCount += 1;
    if (isDuplicate && mode === 'skip') skipped.push(tab);
    else toOpen.push(tab);
  }
  return { toOpen, skipped, invalid, duplicateCount };
}

const reasonOf = (e) => String(e?.message ?? 'Chrome could not open this address.').replace(/https?:\/\/\S+/gi, '[url]').slice(0, 120);
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * api: { createWindow(url) -> {id}, createTab(windowId, url) }.
 * Opens tabs one at a time in order, pausing between batches. Never closes anything.
 */
export async function executeRestore({
  urls, target, windowId, api,
  batchSize = RESTORE_BATCH_SIZE, delayMs = RESTORE_BATCH_DELAY_MS, sleep = defaultSleep
}) {
  const queue = [...urls];
  const failed = [];
  let opened = 0;
  let targetWindow = windowId;
  if (target === 'new-window') {
    targetWindow = undefined;
    while (queue.length > 0 && targetWindow === undefined) {
      const url = queue.shift();
      try {
        const created = await api.createWindow(url);
        targetWindow = created.id;
        opened += 1;
      } catch (e) {
        failed.push({ url: redactUrl(url), reason: reasonOf(e) });
      }
    }
  }
  for (let i = 0; i < queue.length; i += 1) {
    try {
      await api.createTab(targetWindow, queue[i]);
      opened += 1;
    } catch (e) {
      failed.push({ url: redactUrl(queue[i]), reason: reasonOf(e) });
    }
    if ((i + 1) % batchSize === 0 && i + 1 < queue.length) await sleep(delayMs);
  }
  return { opened, failed, windowId: targetWindow };
}
