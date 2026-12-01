// Data model, limits, validation and strict backup parsing.
import { hostnameOf, isRestorableUrl } from './urls.js';

export const APP_NAME = 'TabVault';
export const SCHEMA_VERSION = 1;
export const STORAGE_KEYS = Object.freeze({
  schemaVersion: 'tabvault.schemaVersion',
  workspaces: 'tabvault.workspaces',
  settings: 'tabvault.settings',
  snapshots: 'tabvault.recoverySnapshots'
});
export const LIMITS = Object.freeze({
  maxImportBytes: 5 * 1024 * 1024,
  maxWorkspaces: 500,
  maxTabsPerWorkspace: 500,
  nameMax: 80,
  descriptionMax: 300,
  tagsMax: 10,
  tagMax: 24,
  titleMax: 500,
  faviconMax: 2048
});
export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  restoreTarget: 'current',
  duplicateBehavior: 'ask',
  autoSnapshotEnabled: false,
  autoSnapshotIntervalMinutes: 30,
  maxRecoverySnapshots: 10
});

export class ValidationError extends Error {
  constructor(message, code = 'VALIDATION') {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const newId = () => globalThis.crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function cleanText(value) {
  return String(value ?? '').replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
}

export function validateName(value) {
  const name = cleanText(value);
  if (!name) throw new ValidationError('Enter a name for the workspace.');
  if (name.length > LIMITS.nameMax) {
    throw new ValidationError(`Names can be at most ${LIMITS.nameMax} characters.`);
  }
  return name;
}

export function validateDescription(value) {
  const text = cleanText(value);
  if (text.length > LIMITS.descriptionMax) {
    throw new ValidationError(`Descriptions can be at most ${LIMITS.descriptionMax} characters.`);
  }
  return text;
}

/** Accepts an array or a comma-separated string. Deduplicates case-insensitively. */
export function normalizeTags(input) {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(',');
  const seen = new Set();
  const tags = [];
  for (const item of raw) {
    const tag = cleanText(item).replace(/^#+/, '').trim();
    if (!tag) continue;
    if (tag.length > LIMITS.tagMax) {
      throw new ValidationError(`Tags can be at most ${LIMITS.tagMax} characters.`);
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  if (tags.length > LIMITS.tagsMax) {
    throw new ValidationError(`A workspace can have at most ${LIMITS.tagsMax} tags.`);
  }
  return tags;
}

export function sanitizeFavicon(value) {
  if (typeof value !== 'string' || value.length > LIMITS.faviconMax) return undefined;
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : undefined;
}

// ---- settings ----
const SETTING_RULES = {
  theme: (v) => ['system', 'light', 'dark'].includes(v),
  restoreTarget: (v) => ['current', 'new-window'].includes(v),
  duplicateBehavior: (v) => ['ask', 'skip', 'restore-all'].includes(v),
  autoSnapshotEnabled: (v) => typeof v === 'boolean',
  autoSnapshotIntervalMinutes: (v) => [15, 30, 60, 120].includes(v),
  maxRecoverySnapshots: (v) => Number.isInteger(v) && v >= 1 && v <= 50
};

/** Strict validation. partial=true lets callers send only some keys. */
export function validateSettings(input, { partial = false } = {}) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['Settings must be an object.'] };
  const settings = {};
  for (const key of Object.keys(input)) {
    if (!(key in SETTING_RULES)) errors.push('Unknown setting.');
  }
  for (const [key, rule] of Object.entries(SETTING_RULES)) {
    if (!(key in input)) {
      if (!partial) errors.push(`Missing setting "${key}".`);
      continue;
    }
    if (rule(input[key])) settings[key] = input[key];
    else errors.push(`Invalid value for setting "${key}".`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, settings };
}

/** Lenient: invalid or missing stored values fall back to defaults. */
export function normalizeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  if (!isPlainObject(raw)) return out;
  for (const [key, rule] of Object.entries(SETTING_RULES)) {
    if (key in raw && rule(raw[key])) out[key] = raw[key];
  }
  return out;
}

// ---- strict backup parsing ----
const BACKUP_KEYS = ['app', 'schemaVersion', 'exportedAt', 'workspaces', 'settings'];
const WORKSPACE_KEYS = ['id', 'name', 'description', 'tags', 'isFavorite', 'createdAt', 'updatedAt', 'tabs'];
const TAB_KEYS = ['id', 'title', 'url', 'hostname', 'faviconUrl', 'position', 'savedAt'];
const MAX_REPORTED_ERRORS = 10;

function isoOrNull(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseTab(raw, where, errors) {
  const fail = (msg) => {
    if (errors.length < MAX_REPORTED_ERRORS) errors.push(`${where}: ${msg}`);
    return null;
  };
  if (!isPlainObject(raw)) return fail('must be an object.');
  if (Object.keys(raw).some((k) => !TAB_KEYS.includes(k))) return fail('contains an unexpected field.');
  if (!isUuid(raw.id)) return fail('"id" must be a UUID.');
  if (typeof raw.title !== 'string' || raw.title.length > LIMITS.titleMax) {
    return fail(`"title" must be text of at most ${LIMITS.titleMax} characters.`);
  }
  if (typeof raw.url !== 'string' || !isRestorableUrl(raw.url)) {
    return fail('"url" must be a valid http or https address.');
  }
  if (raw.hostname !== undefined && typeof raw.hostname !== 'string') return fail('"hostname" must be text.');
  if (raw.faviconUrl !== undefined && typeof raw.faviconUrl !== 'string') return fail('"faviconUrl" must be text.');
  if (raw.position !== undefined && !(Number.isInteger(raw.position) && raw.position >= 0)) {
    return fail('"position" must be a non-negative integer.');
  }
  const savedAt = isoOrNull(raw.savedAt);
  if (!savedAt) return fail('"savedAt" must be an ISO 8601 timestamp.');
  const tab = {
    id: raw.id.toLowerCase(),
    title: raw.title,
    url: raw.url.trim(),
    hostname: hostnameOf(raw.url),
    position: 0,
    savedAt
  };
  const favicon = sanitizeFavicon(raw.faviconUrl);
  if (favicon) tab.faviconUrl = favicon;
  return tab;
}

function parseWorkspace(raw, where, errors) {
  const fail = (msg) => {
    if (errors.length < MAX_REPORTED_ERRORS) errors.push(`${where}: ${msg}`);
    return null;
  };
  if (!isPlainObject(raw)) return fail('must be an object.');
  if (Object.keys(raw).some((k) => !WORKSPACE_KEYS.includes(k))) return fail('contains an unexpected field.');
  if (!isUuid(raw.id)) return fail('"id" must be a UUID.');
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > LIMITS.nameMax) {
    return fail(`"name" must be 1-${LIMITS.nameMax} characters.`);
  }
  const description = raw.description === undefined ? '' : raw.description;
  if (typeof description !== 'string' || description.length > LIMITS.descriptionMax) {
    return fail(`"description" must be text of at most ${LIMITS.descriptionMax} characters.`);
  }
  if (!Array.isArray(raw.tags) || raw.tags.length > LIMITS.tagsMax) {
    return fail(`"tags" must be a list of at most ${LIMITS.tagsMax} items.`);
  }
  if (raw.tags.some((t) => typeof t !== 'string' || !t.trim() || t.length > LIMITS.tagMax)) {
    return fail(`each tag must be 1-${LIMITS.tagMax} characters.`);
  }
  if (typeof raw.isFavorite !== 'boolean') return fail('"isFavorite" must be true or false.');
  const createdAt = isoOrNull(raw.createdAt);
  const updatedAt = isoOrNull(raw.updatedAt);
  if (!createdAt || !updatedAt) return fail('"createdAt" and "updatedAt" must be ISO 8601 timestamps.');
  if (!Array.isArray(raw.tabs)) return fail('"tabs" must be a list.');
  if (raw.tabs.length > LIMITS.maxTabsPerWorkspace) {
    return fail(`has more than ${LIMITS.maxTabsPerWorkspace} tabs.`);
  }
  const tabs = [];
  const seen = new Set();
  for (let i = 0; i < raw.tabs.length; i += 1) {
    const tab = parseTab(raw.tabs[i], `${where}, tab ${i + 1}`, errors);
    if (!tab) return null;
    if (seen.has(tab.id)) return fail(`tab ${i + 1} reuses an id.`);
    seen.add(tab.id);
    tab.position = i;
    tabs.push(tab);
  }
  return {
    id: raw.id.toLowerCase(),
    name: cleanText(raw.name),
    description: cleanText(description),
    tags: raw.tags.map((t) => cleanText(t)),
    isFavorite: raw.isFavorite,
    createdAt,
    updatedAt,
    tabs
  };
}

/** Parses and validates backup text without touching storage. */
export function parseBackup(text) {
  const failure = (...errors) => ({ ok: false, errors });
  if (typeof text !== 'string') return failure('The backup must be a text file.');
  if (new TextEncoder().encode(text).length > LIMITS.maxImportBytes) {
    return failure(`The file is larger than the ${LIMITS.maxImportBytes / (1024 * 1024)} MB import limit.`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return failure('The file is not valid JSON.');
  }
  if (!isPlainObject(data)) return failure('The backup must be a JSON object.');
  if (data.app !== APP_NAME) return failure('This does not look like a TabVault backup.');
  if (!Number.isInteger(data.schemaVersion)) return failure('The backup has no valid schemaVersion.');
  if (data.schemaVersion > SCHEMA_VERSION) {
    return failure(`This backup uses schema version ${data.schemaVersion}, which is newer than this TabVault supports. Update TabVault and try again.`);
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    return failure(`Backup schema version ${data.schemaVersion} is not supported.`);
  }
  if (Object.keys(data).some((k) => !BACKUP_KEYS.includes(k))) return failure('The backup contains unexpected fields.');
  const exportedAt = isoOrNull(data.exportedAt);
  if (!exportedAt) return failure('"exportedAt" must be an ISO 8601 timestamp.');
  if (!Array.isArray(data.workspaces)) return failure('"workspaces" must be a list.');
  if (data.workspaces.length > LIMITS.maxWorkspaces) {
    return failure(`The backup has more than ${LIMITS.maxWorkspaces} workspaces.`);
  }
  const settingsResult = validateSettings(data.settings);
  if (!settingsResult.ok) return failure(...settingsResult.errors);

  const errors = [];
  const workspaces = [];
  const ids = new Set();
  for (let i = 0; i < data.workspaces.length; i += 1) {
    const ws = parseWorkspace(data.workspaces[i], `Workspace ${i + 1}`, errors);
    if (!ws) return { ok: false, errors };
    if (ids.has(ws.id)) return failure(`Workspace ${i + 1} reuses an id.`);
    ids.add(ws.id);
    workspaces.push(ws);
  }
  const tabCount = workspaces.reduce((sum, w) => sum + w.tabs.length, 0);
  return {
    ok: true,
    backup: { schemaVersion: data.schemaVersion, exportedAt, workspaces, settings: settingsResult.settings },
    counts: { workspaces: workspaces.length, tabs: tabCount }
  };
}
