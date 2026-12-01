// Pure workspace logic: no Chrome APIs, no storage.
import {
  LIMITS, ValidationError, cleanText, newId, nowIso, normalizeTags,
  sanitizeFavicon, validateDescription, validateName
} from './schema.js';
import { classifyTabUrl, hostnameOf, normalizeUrl, parseRestorableUrl } from './urls.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export const emptySkipped = () => ({ restricted: 0, invalid: 0, incognito: 0, overLimit: 0 });

/** Converts Chrome tab objects to TabRecords, excluding anything unsafe or restricted. */
export function recordsFromTabs(chromeTabs, { now = nowIso() } = {}) {
  const skipped = emptySkipped();
  const records = [];
  const ordered = [...chromeTabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const tab of ordered) {
    if (tab.incognito) {
      skipped.incognito += 1;
      continue;
    }
    const kind = classifyTabUrl(tab.url);
    if (!kind.ok) {
      skipped[kind.reason] += 1;
      continue;
    }
    if (records.length >= LIMITS.maxTabsPerWorkspace) {
      skipped.overLimit += 1;
      continue;
    }
    const url = parseRestorableUrl(tab.url).href;
    const hostname = hostnameOf(url);
    const record = {
      id: newId(),
      title: truncate(cleanText(tab.title) || hostname, LIMITS.titleMax),
      url,
      hostname,
      position: records.length,
      savedAt: now
    };
    const favicon = sanitizeFavicon(tab.favIconUrl);
    if (favicon) record.faviconUrl = favicon;
    records.push(record);
  }
  return { records, skipped };
}

export function suggestWorkspaceName(chromeTabs, date = new Date()) {
  const active = chromeTabs.find((t) => t.active) ?? chromeTabs[0];
  const title = cleanText(active?.title);
  const base = title ? `${localDate(date)} · ${title}` : `${localDate(date)} workspace`;
  return truncate(base, LIMITS.nameMax);
}

export function countDuplicates(tabs) {
  const seen = new Set();
  let dupes = 0;
  for (const tab of tabs) {
    const key = normalizeUrl(tab.url) ?? tab.url;
    if (seen.has(key)) dupes += 1;
    else seen.add(key);
  }
  return dupes;
}

/** Keeps the first tab for each normalised URL. */
export function dedupeTabs(tabs) {
  const seen = new Set();
  const kept = [];
  for (const tab of tabs) {
    const key = normalizeUrl(tab.url) ?? tab.url;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(tab);
  }
  return { kept, removed: tabs.length - kept.length };
}

const reindex = (tabs) => tabs.map((t, i) => ({ ...t, position: i }));
const touch = (ws, changes) => ({ ...ws, ...changes, updatedAt: nowIso() });

export function buildWorkspace({ name, description = '', tags = [], tabs = [] }) {
  const stamp = nowIso();
  return {
    id: newId(),
    name: validateName(name),
    description: validateDescription(description),
    tags: normalizeTags(tags),
    isFavorite: false,
    createdAt: stamp,
    updatedAt: stamp,
    tabs: reindex(tabs)
  };
}

export function updateDetails(ws, { name, description, tags }) {
  return touch(ws, {
    name: name === undefined ? ws.name : validateName(name),
    description: description === undefined ? ws.description : validateDescription(description),
    tags: tags === undefined ? ws.tags : normalizeTags(tags)
  });
}

export const toggleFavorite = (ws) => touch(ws, { isFavorite: !ws.isFavorite });

export function duplicateWorkspace(ws) {
  const stamp = nowIso();
  const suffix = ' (copy)';
  const name = ws.name.length + suffix.length > LIMITS.nameMax
    ? `${ws.name.slice(0, LIMITS.nameMax - suffix.length).trimEnd()}${suffix}`
    : `${ws.name}${suffix}`;
  return {
    ...structuredClone(ws),
    id: newId(),
    name,
    isFavorite: false,
    createdAt: stamp,
    updatedAt: stamp,
    tabs: ws.tabs.map((t, i) => ({ ...structuredClone(t), id: newId(), position: i }))
  };
}

export function addTabs(ws, records) {
  if (ws.tabs.length + records.length > LIMITS.maxTabsPerWorkspace) {
    throw new ValidationError(`A workspace can hold at most ${LIMITS.maxTabsPerWorkspace} tabs.`, 'LIMIT');
  }
  return touch(ws, { tabs: reindex([...ws.tabs, ...records]) });
}

export function removeTab(ws, tabId) {
  return touch(ws, { tabs: reindex(ws.tabs.filter((t) => t.id !== tabId)) });
}

/** delta -1 moves a tab up, +1 moves it down. Out-of-range moves are no-ops. */
export function moveTab(ws, tabId, delta) {
  const from = ws.tabs.findIndex((t) => t.id === tabId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ws.tabs.length) return ws;
  const tabs = [...ws.tabs];
  [tabs[from], tabs[to]] = [tabs[to], tabs[from]];
  return touch(ws, { tabs: reindex(tabs) });
}

/** Changes the display label only; the saved URL is never altered. */
export function setTabTitle(ws, tabId, title) {
  const label = cleanText(title);
  if (!label) throw new ValidationError('Enter a title for the tab.');
  if (label.length > LIMITS.titleMax) {
    throw new ValidationError(`Titles can be at most ${LIMITS.titleMax} characters.`);
  }
  return touch(ws, { tabs: ws.tabs.map((t) => (t.id === tabId ? { ...t, title: label } : t)) });
}

/** Favourites are always pinned first; `key` orders within each group. */
export function sortWorkspaces(list, key = 'updated') {
  const compare = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    tabs: (a, b) => b.tabs.length - a.tabs.length
  }[key] ?? ((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return [...list].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || compare(a, b));
}
