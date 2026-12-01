// Versioned JSON export and validated import.
import { APP_NAME, LIMITS, SCHEMA_VERSION, nowIso } from './schema.js';
import { getSettings, getWorkspaces, replaceAllData, updateWorkspaces, StorageError } from './storage.js';

export async function buildBackup(now = nowIso()) {
  const [workspaces, settings] = await Promise.all([getWorkspaces(), getSettings()]);
  return { app: APP_NAME, schemaVersion: SCHEMA_VERSION, exportedAt: now, workspaces, settings };
}

export const serializeBackup = (backup) => JSON.stringify(backup, null, 2);

export function backupFileName(date = new Date()) {
  return `tabvault-backup-${date.toISOString().slice(0, 10)}.json`;
}

/** Adds workspaces whose ids are not already stored. Existing workspaces are never overwritten. */
export function importMerge(parsedBackup) {
  return updateWorkspaces((list) => {
    const existing = new Set(list.map((w) => w.id));
    const fresh = parsedBackup.workspaces.filter((w) => !existing.has(w.id));
    if (list.length + fresh.length > LIMITS.maxWorkspaces) {
      throw new StorageError('LIMIT', `Importing would exceed the ${LIMITS.maxWorkspaces} workspace limit. Nothing was imported.`);
    }
    if (fresh.length === 0) return { result: { added: 0, skipped: parsedBackup.workspaces.length } };
    return {
      workspaces: [...list, ...fresh],
      result: { added: fresh.length, skipped: parsedBackup.workspaces.length - fresh.length }
    };
  });
}

/** Replaces workspaces and settings. The caller must obtain explicit confirmation first. */
export async function importReplace(parsedBackup) {
  await replaceAllData({ workspaces: parsedBackup.workspaces, settings: parsedBackup.settings });
  return { added: parsedBackup.workspaces.length, skipped: 0 };
}
