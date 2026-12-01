import test from 'node:test';
import assert from 'node:assert/strict';
import { createService, QUICK_SAVES_NAME } from '../src/core/service.js';
import { MESSAGE_TYPES } from '../src/core/messages.js';
import { syncAutoSnapshotAlarm, AUTO_SNAPSHOT_ALARM } from '../src/chrome/alarms.js';
import { getSettings, getSnapshots, getWorkspaces, updateSettings } from '../src/core/storage.js';
import { createFakeTabs, useFakeStorage } from './helpers/fakes.js';

const T = (url, extra = {}) => ({ url, title: extra.title ?? url, index: 0, ...extra });
const setup = (windows) => {
  const area = useFakeStorage();
  const tabs = createFakeTabs({ windows });
  return { area, tabs, service: createService({ tabs, now: () => new Date(2026, 10, 30) }) };
};
const call = (service, type, payload) => service.dispatch({ type, payload });
const SAVE = MESSAGE_TYPES.SAVE_CURRENT_WINDOW;

test('saving a window with no eligible tabs explains why and stores nothing', async () => {
  const { service, area } = setup({ 1: [T('chrome://extensions'), T('chrome://settings')] });
  const r = await call(service, SAVE, { name: 'x' });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'NO_ELIGIBLE_TABS');
  assert.match(r.error.message, /2 browser or extension pages/);
  assert.deepEqual(await getWorkspaces(), []);
  assert.deepEqual(area.data, {});
});

test('mixed tabs: restricted are excluded and reported; name is suggested when blank', async () => {
  const { service } = setup({ 1: [T('https://a.com/', { index: 0, title: 'Alpha', active: true }), T('chrome://x', { index: 1 }), T('https://b.com/', { index: 2 })] });
  const r = await call(service, SAVE, { name: '' });
  assert.equal(r.ok, true);
  assert.equal(r.data.saved, 2);
  assert.equal(r.data.skipped.restricted, 1);
  assert.equal(r.data.name, '2026-11-30 · Alpha');
  assert.equal((await getWorkspaces())[0].tabs.length, 2);
});

test('duplicates: ask first without saving, then keep-one or keep-all', async () => {
  const { service } = setup({ 1: [T('https://a.com/x', { index: 0 }), T('https://a.com/x/', { index: 1 }), T('https://b.com/', { index: 2 })] });
  const asked = await call(service, SAVE, { name: 'D' });
  assert.equal(asked.data.needsDecision, true);
  assert.equal(asked.data.duplicateCount, 1);
  assert.equal((await getWorkspaces()).length, 0);
  const one = await call(service, SAVE, { name: 'One', duplicateMode: 'keep-one' });
  assert.equal(one.data.saved, 2);
  assert.equal(one.data.removedDuplicates, 1);
  const all = await call(service, SAVE, { name: 'All', duplicateMode: 'keep-all' });
  assert.equal(all.data.saved, 3);
});

test('selected tabs: fewer than two selected gives guidance; two or more saves only those', async () => {
  const { service } = setup({ 1: [T('https://a.com/', { index: 0, highlighted: true }), T('https://b.com/', { index: 1 })] });
  const none = await call(service, SAVE, { name: 'S', scope: 'selected' });
  assert.equal(none.error.code, 'NO_SELECTION');
  const { service: s2 } = setup({ 1: [T('https://a.com/', { index: 0, highlighted: true }), T('https://b.com/', { index: 1, highlighted: true }), T('https://c.com/', { index: 2 })] });
  const some = await call(s2, SAVE, { name: 'S', scope: 'selected' });
  assert.equal(some.data.saved, 2);
});

test('invalid inputs are rejected with clear errors', async () => {
  const { service } = setup({ 1: [T('https://a.com/')] });
  assert.equal((await call(service, SAVE, { name: 'x'.repeat(81) })).ok, false);
  assert.equal((await call(service, SAVE, { name: 'ok', tags: Array(11).fill('t').map((t, i) => t + i) })).ok, false);
  assert.equal((await call(service, SAVE, { name: 'ok', scope: 'everything' })).error.code, 'BAD_REQUEST');
  assert.equal((await call(service, 'NOPE', {})).error.code, 'BAD_MESSAGE');
  assert.equal((await call(service, 'constructor', {})).error.code, 'BAD_MESSAGE');
  assert.equal((await service.dispatch(null)).ok, false);
});

test('empty workspace scope needs a name and stores no tabs', async () => {
  const { service } = setup({ 1: [] });
  assert.equal((await call(service, SAVE, { scope: 'empty', name: '' })).ok, false);
  const r = await call(service, SAVE, { scope: 'empty', name: 'Blank' });
  assert.equal(r.data.saved, 0);
});

test('save active tab: Quick saves is created once, then reused; repeats are not added twice', async () => {
  const { service } = setup({ 1: [T('https://a.com/', { active: true })] });
  const first = await call(service, MESSAGE_TYPES.SAVE_ACTIVE_TAB, {});
  assert.equal(first.data.name, QUICK_SAVES_NAME);
  assert.equal(first.data.added, 1);
  const again = await call(service, MESSAGE_TYPES.SAVE_ACTIVE_TAB, {});
  assert.equal(again.data.alreadySaved, true);
  const list = await getWorkspaces();
  assert.equal(list.length, 1);
  assert.equal(list[0].tabs.length, 1);
});

test('save active tab refuses restricted pages', async () => {
  const { service } = setup({ 1: [T('chrome://extensions', { active: true })] });
  const r = await call(service, MESSAGE_TYPES.SAVE_ACTIVE_TAB, {});
  assert.equal(r.error.code, 'NO_ELIGIBLE_TABS');
});

async function savedWorkspace(service, name = 'W') {
  const r = await call(service, SAVE, { name, duplicateMode: 'keep-all' });
  return r.data.workspaceId;
}
const RESTORE = MESSAGE_TYPES.RESTORE_WORKSPACE;

test('restore: ask pauses on duplicates without opening anything; skip opens only new tabs', async () => {
  const { service, tabs } = setup({ 1: [T('https://a.com/', { index: 0 }), T('https://b.com/', { index: 1 })] });
  const id = await savedWorkspace(service);
  tabs.calls.createdTabs.length = 0;
  const asked = await call(service, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'ask' });
  assert.equal(asked.data.needsDecision, true);
  assert.equal(asked.data.duplicateCount, 2);
  assert.equal(tabs.calls.createdTabs.length, 0);
  const skipped = await call(service, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'skip' });
  assert.equal(skipped.data.status, 'nothing');
  assert.equal(skipped.data.skippedDuplicates, 2);
  const all = await call(service, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'restore-all' });
  assert.equal(all.data.status, 'complete');
  assert.equal(all.data.opened, 2);
});

test('restore to new window leaves the original window untouched', async () => {
  const { service, tabs } = setup({ 1: [T('https://a.com/', { index: 0 })] });
  const id = await savedWorkspace(service);
  const r = await call(service, RESTORE, { workspaceId: id, target: 'new-window', duplicateMode: 'restore-all' });
  assert.equal(r.data.status, 'complete');
  assert.deepEqual(tabs.calls.createdWindows, ['https://a.com/']);
  assert.equal(tabs.calls.createdTabs.length, 0);
});

test('restore reports partial and failed outcomes honestly', async () => {
  const { service, area } = setup({ 1: [T('https://a.com/', { index: 0 }), T('https://b.com/', { index: 1 })] });
  const id = await savedWorkspace(service);
  const failing = createService({ tabs: createFakeTabs({ windows: { 1: [] }, failUrls: ['https://b.com/'] }) });
  const partial = await call(failing, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'restore-all' });
  assert.equal(partial.data.status, 'partial');
  assert.equal(partial.data.opened, 1);
  const allBad = createService({ tabs: createFakeTabs({ windows: { 1: [] }, failUrls: ['https://a.com/', 'https://b.com/'] }) });
  const failed = await call(allBad, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'restore-all' });
  assert.equal(failed.data.status, 'failed');
  assert.equal(failed.data.opened, 0);
  assert.ok(area);
});

test('restore skips tampered unsafe URLs in storage', async () => {
  const { service, tabs, area } = setup({ 1: [T('https://a.com/')] });
  const id = await savedWorkspace(service);
  const key = 'tabvault.workspaces';
  area.data[key][0].tabs.push({ id: 'x', title: 'evil', url: 'javascript:alert(1)', hostname: '', position: 1, savedAt: 'x' });
  tabs.calls.createdTabs.length = 0;
  const r = await call(service, RESTORE, { workspaceId: id, target: 'current', duplicateMode: 'restore-all' });
  assert.equal(r.data.status, 'partial');
  assert.ok(tabs.calls.createdTabs.every((c) => !c.url.startsWith('javascript')));
});

test('restore rejects unknown workspaces and bad ids', async () => {
  const { service } = setup({ 1: [] });
  assert.equal((await call(service, RESTORE, { workspaceId: 'nope' })).error.code, 'BAD_REQUEST');
  assert.equal((await call(service, RESTORE, { workspaceId: crypto.randomUUID() })).error.code, 'NOT_FOUND');
});

test('snapshots: create, trim to the configured maximum, skip unchanged auto snapshots', async () => {
  const windows = { 1: [T('https://a.com/')] };
  const { service } = setup(windows);
  await updateSettings({ maxRecoverySnapshots: 2 });
  for (let i = 0; i < 3; i += 1) {
    windows[1] = [T(`https://a.com/${i}`)];
    assert.equal((await call(service, MESSAGE_TYPES.CREATE_RECOVERY_SNAPSHOT, {})).data.created, true);
  }
  assert.equal((await getSnapshots()).length, 2);
});

test('auto snapshot does nothing when disabled and skips duplicates when enabled', async () => {
  const { service } = setup({ 1: [T('https://a.com/')] });
  assert.deepEqual(await service.runAutoSnapshot(), { created: false, reason: 'disabled' });
  assert.equal((await getSnapshots()).length, 0);
  await updateSettings({ autoSnapshotEnabled: true });
  assert.equal((await service.runAutoSnapshot()).created, true);
  assert.equal((await service.runAutoSnapshot()).reason, 'unchanged');
  assert.equal((await getSnapshots()).length, 1);
});

test('restoring a snapshot opens each window as a new window', async () => {
  const { service, tabs } = setup({ 1: [T('https://a.com/')], 2: [T('https://b.com/')] });
  await call(service, MESSAGE_TYPES.CREATE_RECOVERY_SNAPSHOT, {});
  const [snap] = await getSnapshots();
  assert.equal(snap.windowCount, 2);
  const r = await call(service, MESSAGE_TYPES.RESTORE_SNAPSHOT, { snapshotId: snap.id });
  assert.equal(r.data.status, 'complete');
  assert.equal(tabs.calls.createdWindows.length, 2);
});

test('UPDATE_SETTINGS validates input', async () => {
  const { service } = setup({ 1: [] });
  assert.equal((await call(service, MESSAGE_TYPES.UPDATE_SETTINGS, { settings: { theme: 'dark' } })).ok, true);
  assert.equal((await getSettings()).theme, 'dark');
  assert.equal((await call(service, MESSAGE_TYPES.UPDATE_SETTINGS, { settings: { theme: 'nope' } })).ok, false);
});

test('alarm follows the setting: created when on, cleared when off', async () => {
  const log = [];
  const api = {
    existing: undefined,
    async clear(n) { log.push(['clear', n]); this.existing = undefined; },
    async get() { return this.existing; },
    async create(n, info) { log.push(['create', n, info]); this.existing = { periodInMinutes: info.periodInMinutes }; }
  };
  assert.equal(await syncAutoSnapshotAlarm({ autoSnapshotEnabled: true, autoSnapshotIntervalMinutes: 15 }, api), 'created');
  assert.equal(await syncAutoSnapshotAlarm({ autoSnapshotEnabled: true, autoSnapshotIntervalMinutes: 15 }, api), 'unchanged');
  assert.equal(await syncAutoSnapshotAlarm({ autoSnapshotEnabled: true, autoSnapshotIntervalMinutes: 60 }, api), 'created');
  assert.equal(await syncAutoSnapshotAlarm({ autoSnapshotEnabled: false, autoSnapshotIntervalMinutes: 60 }, api), 'cleared');
  assert.deepEqual(log.at(-1), ['clear', AUTO_SNAPSHOT_ALARM]);
  assert.equal(api.existing, undefined);
});
