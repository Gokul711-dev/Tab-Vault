// Orchestration for save / restore / snapshot flows. Chrome tab access is injected for testing.
import {
  ValidationError, cleanText, isPlainObject, isUuid, newId, normalizeTags, nowIso, validateName, validateSettings
} from './schema.js';
import { fail, ok, MESSAGE_TYPES } from './messages.js';
import { executeRestore, planRestore } from './restore.js';
import {
  getSettings, getSnapshots, getWorkspaces, StorageError, updateSettings, updateSnapshots, updateWorkspaces
} from './storage.js';
import { normalizeUrl } from './urls.js';
import {
  addTabs, buildWorkspace, countDuplicates, dedupeTabs, emptySkipped, recordsFromTabs, suggestWorkspaceName
} from './workspaces.js';

export const QUICK_SAVES_NAME = 'Quick saves';

export class ServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
  }
}

const intOrUndefined = (v) => (Number.isInteger(v) ? v : undefined);
const oneOf = (value, allowed, fallback, label) => {
  const v = value ?? fallback;
  if (!allowed.includes(v)) throw new ServiceError('BAD_REQUEST', `Unknown ${label}.`);
  return v;
};

function describeNothingSavable(skipped) {
  const parts = [];
  if (skipped.restricted) parts.push(`${skipped.restricted} browser or extension page${skipped.restricted === 1 ? '' : 's'} (such as chrome://) can't be saved`);
  if (skipped.invalid) parts.push(`${skipped.invalid} tab${skipped.invalid === 1 ? ' has' : 's have'} no usable address`);
  if (skipped.incognito) parts.push(`${skipped.incognito} private tab${skipped.incognito === 1 ? ' is' : 's are'} never saved`);
  return parts.length ? `No savable tabs found: ${parts.join('; ')}.` : 'No tabs were found to save.';
}

function hashString(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export function createService({ tabs, now = () => new Date() }) {
  async function saveCurrentWindow(payload) {
    const scope = oneOf(payload.scope, ['window', 'selected', 'empty'], 'window', 'save scope');
    const duplicateMode = oneOf(payload.duplicateMode, ['ask', 'keep-one', 'keep-all'], 'ask', 'duplicate option');
    const tags = normalizeTags(payload.tags ?? []);
    let records = [];
    let skipped = emptySkipped();
    let suggestion = '';
    if (scope !== 'empty') {
      const windowId = await tabs.resolveWindowId(intOrUndefined(payload.windowId));
      const chromeTabs = scope === 'selected' ? await tabs.getHighlightedTabs(windowId) : await tabs.getWindowTabs(windowId);
      if (scope === 'selected' && chromeTabs.length < 2) {
        throw new ServiceError('NO_SELECTION', 'Select two or more tabs first (Ctrl/Cmd-click or Shift-click in the tab strip), or save the whole window instead.');
      }
      ({ records, skipped } = recordsFromTabs(chromeTabs, { now: nowIso() }));
      if (records.length === 0) throw new ServiceError('NO_ELIGIBLE_TABS', describeNothingSavable(skipped));
      suggestion = suggestWorkspaceName(chromeTabs, now());
    }
    const typed = cleanText(payload.name ?? '');
    const name = validateName(typed || suggestion);
    const dupes = countDuplicates(records);
    if (dupes > 0 && duplicateMode === 'ask') {
      return { needsDecision: true, duplicateCount: dupes, total: records.length };
    }
    let removedDuplicates = 0;
    if (dupes > 0 && duplicateMode === 'keep-one') {
      const { kept, removed } = dedupeTabs(records);
      records = kept;
      removedDuplicates = removed;
    }
    const workspace = buildWorkspace({ name, tags, tabs: records });
    await updateWorkspaces((list) => {
      list.push(workspace);
      return { workspaces: list, result: null };
    });
    return { workspaceId: workspace.id, name: workspace.name, saved: records.length, skipped, removedDuplicates };
  }

  async function saveActiveTab(payload) {
    if (payload.workspaceId !== undefined && !isUuid(payload.workspaceId)) {
      throw new ServiceError('BAD_REQUEST', 'Unknown workspace.');
    }
    const windowId = await tabs.resolveWindowId(intOrUndefined(payload.windowId));
    const active = await tabs.getActiveTab(windowId);
    const { records, skipped } = recordsFromTabs(active ? [active] : [], { now: nowIso() });
    if (records.length === 0) throw new ServiceError('NO_ELIGIBLE_TABS', describeNothingSavable(skipped));
    const [record] = records;
    return updateWorkspaces((list) => {
      let ws = payload.workspaceId
        ? list.find((w) => w.id === payload.workspaceId)
        : list.find((w) => w.name === QUICK_SAVES_NAME);
      if (payload.workspaceId && !ws) throw new ServiceError('NOT_FOUND', 'That workspace no longer exists.');
      if (!ws) {
        ws = buildWorkspace({ name: QUICK_SAVES_NAME, tabs: [] });
        list.push(ws);
      }
      const key = normalizeUrl(record.url);
      if (ws.tabs.some((t) => normalizeUrl(t.url) === key)) {
        return { result: { workspaceId: ws.id, name: ws.name, added: 0, alreadySaved: true } };
      }
      const index = list.findIndex((w) => w.id === ws.id);
      list[index] = addTabs(ws, [record]);
      return { workspaces: list, result: { workspaceId: ws.id, name: ws.name, added: 1, alreadySaved: false } };
    });
  }

  async function restoreWorkspace(payload) {
    if (!isUuid(payload.workspaceId)) throw new ServiceError('BAD_REQUEST', 'Unknown workspace.');
    const settings = await getSettings();
    const target = oneOf(payload.target, ['current', 'new-window'], settings.restoreTarget, 'restore target');
    const mode = oneOf(payload.duplicateMode, ['ask', 'skip', 'restore-all'], settings.duplicateBehavior, 'duplicate option');
    const workspace = (await getWorkspaces()).find((w) => w.id === payload.workspaceId);
    if (!workspace) throw new ServiceError('NOT_FOUND', 'That workspace no longer exists.');

    const openTabs = await tabs.getAllOpenTabs();
    const plan = planRestore(workspace.tabs, openTabs.map((t) => t.url), mode);
    if (mode === 'ask' && plan.duplicateCount > 0) {
      return { needsDecision: true, duplicateCount: plan.duplicateCount, total: workspace.tabs.length };
    }
    const invalidFailures = plan.invalid.map(() => ({ url: '[unsupported URL]', reason: 'Not a valid http or https address.' }));
    let opened = 0;
    let failed = invalidFailures;
    if (plan.toOpen.length > 0) {
      const windowId = target === 'current' ? await tabs.resolveWindowId(intOrUndefined(payload.windowId)) : undefined;
      const result = await executeRestore({ urls: plan.toOpen.map((t) => t.url), target, windowId, api: tabs });
      opened = result.opened;
      failed = [...invalidFailures, ...result.failed];
    }
    let status = 'complete';
    if (opened === 0 && failed.length > 0) status = 'failed';
    else if (failed.length > 0) status = 'partial';
    else if (opened === 0) status = 'nothing';
    return { status, target, opened, total: workspace.tabs.length, skippedDuplicates: plan.skipped.length, failed: failed.slice(0, 20), failedCount: failed.length };
  }

  async function createSnapshot(kind = 'manual', { skipIfUnchanged = false } = {}) {
    const windowTabs = await tabs.getAllWindowsTabs();
    const stamp = nowIso();
    const windows = windowTabs
      .map((list) => ({ tabs: recordsFromTabs(list, { now: stamp }).records }))
      .filter((w) => w.tabs.length > 0);
    const tabCount = windows.reduce((sum, w) => sum + w.tabs.length, 0);
    if (tabCount === 0) throw new ServiceError('NO_ELIGIBLE_TABS', 'There are no savable tabs open right now.');
    const signature = hashString(windows.map((w) => w.tabs.map((t) => normalizeUrl(t.url)).join('\n')).join('\n--\n'));
    return updateSnapshots((list, settings) => {
      const latest = list[list.length - 1];
      if (skipIfUnchanged && latest && latest.signature === signature) return { result: { created: false, reason: 'unchanged' } };
      list.push({ id: newId(), createdAt: stamp, kind, tabCount, windowCount: windows.length, signature, windows });
      const max = settings.maxRecoverySnapshots;
      const trimmed = list.length > max ? list.slice(list.length - max) : list;
      return { snapshots: trimmed, result: { created: true, tabCount, windowCount: windows.length } };
    });
  }

  async function restoreSnapshot(payload) {
    if (!isUuid(payload.snapshotId)) throw new ServiceError('BAD_REQUEST', 'Unknown snapshot.');
    const snapshot = (await getSnapshots()).find((s) => s.id === payload.snapshotId);
    if (!snapshot) throw new ServiceError('NOT_FOUND', 'That snapshot no longer exists.');
    let opened = 0;
    let failed = [];
    for (const win of snapshot.windows) {
      const plan = planRestore(win.tabs, [], 'restore-all');
      const result = await executeRestore({ urls: plan.toOpen.map((t) => t.url), target: 'new-window', api: tabs });
      opened += result.opened;
      failed = [...failed, ...plan.invalid.map(() => ({ url: '[unsupported URL]', reason: 'Not a valid http or https address.' })), ...result.failed];
    }
    let status = 'complete';
    if (opened === 0 && failed.length > 0) status = 'failed';
    else if (failed.length > 0) status = 'partial';
    else if (opened === 0) status = 'nothing';
    return { status, target: 'new-window', opened, total: snapshot.tabCount, skippedDuplicates: 0, failed: failed.slice(0, 20), failedCount: failed.length };
  }

  /** Alarm entry point. Does nothing when the user has turned automatic snapshots off. */
  async function runAutoSnapshot() {
    const settings = await getSettings();
    if (!settings.autoSnapshotEnabled) return { created: false, reason: 'disabled' };
    try {
      return await createSnapshot('auto', { skipIfUnchanged: true });
    } catch (e) {
      if (e instanceof ServiceError) return { created: false, reason: 'no-tabs' };
      throw e;
    }
  }

  const handlers = {
    [MESSAGE_TYPES.SAVE_CURRENT_WINDOW]: saveCurrentWindow,
    [MESSAGE_TYPES.SAVE_ACTIVE_TAB]: saveActiveTab,
    [MESSAGE_TYPES.GET_WORKSPACES]: async () => ({ workspaces: await getWorkspaces() }),
    [MESSAGE_TYPES.RESTORE_WORKSPACE]: restoreWorkspace,
    [MESSAGE_TYPES.CREATE_RECOVERY_SNAPSHOT]: () => createSnapshot('manual'),
    [MESSAGE_TYPES.RESTORE_SNAPSHOT]: restoreSnapshot,
    [MESSAGE_TYPES.UPDATE_SETTINGS]: async (payload) => {
      const check = validateSettings(payload.settings, { partial: true });
      if (!check.ok) throw new ServiceError('BAD_REQUEST', 'Those settings are not valid.');
      return { settings: await updateSettings(check.settings) };
    }
  };

  async function dispatch(message) {
    if (!isPlainObject(message) || typeof message.type !== 'string' || !Object.hasOwn(handlers, message.type)) {
      return fail('BAD_MESSAGE', 'Unrecognised request.');
    }
    const payload = isPlainObject(message.payload) ? message.payload : {};
    try {
      return ok(await handlers[message.type](payload));
    } catch (e) {
      if (e instanceof ServiceError || e instanceof ValidationError || e instanceof StorageError) {
        return fail(e.code, e.message);
      }
      console.error('TabVault: unexpected error handling', message.type, e?.name);
      return fail('UNEXPECTED', 'Something went wrong. Please try again.');
    }
  }

  return { dispatch, handlers, runAutoSnapshot };
}
