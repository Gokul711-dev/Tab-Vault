// Storage adapter over chrome.storage.local. All writes are serialised and atomic;
// a failed write never changes existing data.
import {
  LIMITS, SCHEMA_VERSION, STORAGE_KEYS as KEYS, DEFAULT_SETTINGS,
  isPlainObject, normalizeSettings, validateSettings
} from './schema.js';

export class StorageError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'StorageError';
    this.code = code;
  }
}

let injectedArea = null;
/** Test hook: supply a fake storage area. */
export function setStorageArea(area) {
  injectedArea = area;
}
function area() {
  if (injectedArea) return injectedArea;
  if (globalThis.chrome?.storage?.local) return globalThis.chrome.storage.local;
  throw new StorageError('UNAVAILABLE', 'Browser storage is not available.');
}

let fallbackChain = Promise.resolve();
/** Cross-context mutex (Web Locks) with an in-process fallback for tests. */
export function withLock(fn) {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) return locks.request('tabvault-storage', () => fn());
  const run = fallbackChain.then(() => fn());
  fallbackChain = run.catch(() => {});
  return run;
}

const ALL_KEYS = Object.values(KEYS);

async function readKeys(keys) {
  try {
    return await area().get(keys);
  } catch (cause) {
    throw new StorageError('READ_FAILED', 'Could not read TabVault data from browser storage.', { cause });
  }
}

async function writeKeys(items) {
  try {
    await area().set({ [KEYS.schemaVersion]: SCHEMA_VERSION, ...items });
  } catch (cause) {
    const quota = /quota/i.test(String(cause?.message));
    throw new StorageError(
      'WRITE_FAILED',
      quota
        ? 'Browser storage is full, so nothing was saved. Delete old workspaces or snapshots and try again.'
        : 'Could not save to browser storage. Your existing data was not changed.',
      { cause }
    );
  }
}

// Future schema upgrades: MIGRATIONS[n] converts state from version n to n + 1.
const MIGRATIONS = {};

async function readState() {
  const raw = await readKeys(ALL_KEYS);
  const version = raw[KEYS.schemaVersion];
  const hasData = [KEYS.workspaces, KEYS.settings, KEYS.snapshots].some((k) => raw[k] !== undefined);
  if (version === undefined && hasData) {
    throw new StorageError('CORRUPT', 'Stored TabVault data is missing its version marker. It was left untouched.');
  }
  if (version !== undefined && !Number.isInteger(version)) {
    throw new StorageError('CORRUPT', 'Stored TabVault data has an invalid version marker.');
  }
  if (version > SCHEMA_VERSION) {
    throw new StorageError('NEWER_SCHEMA', 'Your saved data was created by a newer version of TabVault. Update the extension.');
  }
  for (const key of [KEYS.workspaces, KEYS.snapshots]) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) {
      throw new StorageError('CORRUPT', 'Stored TabVault data is damaged and was left untouched.');
    }
  }
  let state = {
    workspaces: raw[KEYS.workspaces] ?? [],
    settings: normalizeSettings(raw[KEYS.settings]),
    snapshots: raw[KEYS.snapshots] ?? []
  };
  for (let v = version ?? SCHEMA_VERSION; v < SCHEMA_VERSION; v += 1) {
    if (!MIGRATIONS[v]) throw new StorageError('MIGRATION_FAILED', 'No migration path for stored data.');
    state = MIGRATIONS[v](state);
  }
  return state;
}

export const getState = () => readState();
export const getWorkspaces = async () => (await readState()).workspaces;
export const getSettings = async () => (await readState()).settings;
export const getSnapshots = async () => (await readState()).snapshots;

function checkWorkspaceCount(list) {
  if (list.length > LIMITS.maxWorkspaces) {
    throw new StorageError('LIMIT', `You can keep at most ${LIMITS.maxWorkspaces} workspaces.`);
  }
}

/**
 * mutator(clonedList) returns { workspaces?, result? }. Omit `workspaces` to skip the write.
 * Throwing inside the mutator aborts without writing.
 */
export function updateWorkspaces(mutator) {
  return withLock(async () => {
    const state = await readState();
    const out = (await mutator(structuredClone(state.workspaces))) ?? {};
    if (!out.workspaces) return out.result;
    checkWorkspaceCount(out.workspaces);
    await writeKeys({ [KEYS.workspaces]: out.workspaces });
    return out.result;
  });
}

export function updateSnapshots(mutator) {
  return withLock(async () => {
    const state = await readState();
    const out = (await mutator(structuredClone(state.snapshots), state.settings)) ?? {};
    if (!out.snapshots) return out.result;
    await writeKeys({ [KEYS.snapshots]: out.snapshots });
    return out.result;
  });
}

export function updateSettings(partial) {
  const check = validateSettings(partial, { partial: true });
  if (!check.ok) return Promise.reject(new StorageError('VALIDATION', 'Those settings are not valid.'));
  return withLock(async () => {
    const state = await readState();
    const merged = { ...DEFAULT_SETTINGS, ...state.settings, ...check.settings };
    await writeKeys({ [KEYS.settings]: merged });
    return merged;
  });
}

/** Used by "replace all" import. Caller must have validated the data first. */
export function replaceAllData({ workspaces, settings }) {
  if (!Array.isArray(workspaces) || !isPlainObject(settings)) {
    return Promise.reject(new StorageError('VALIDATION', 'Nothing was replaced: the data was not valid.'));
  }
  return withLock(async () => {
    await readState();
    checkWorkspaceCount(workspaces);
    await writeKeys({ [KEYS.workspaces]: workspaces, [KEYS.settings]: { ...DEFAULT_SETTINGS, ...settings } });
  });
}

export function clearSnapshots() {
  return withLock(async () => {
    await readState();
    await writeKeys({ [KEYS.snapshots]: [] });
  });
}

export function deleteAllData() {
  return withLock(async () => {
    try {
      await area().remove([KEYS.workspaces, KEYS.settings, KEYS.snapshots]);
      await area().set({ [KEYS.schemaVersion]: SCHEMA_VERSION });
    } catch (cause) {
      throw new StorageError('WRITE_FAILED', 'Could not delete TabVault data. Please try again.', { cause });
    }
  });
}
