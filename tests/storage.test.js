import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEYS } from '../src/core/schema.js';
import {
  StorageError, deleteAllData, getSettings, getWorkspaces, updateSettings, updateWorkspaces
} from '../src/core/storage.js';
import { buildWorkspace } from '../src/core/workspaces.js';
import { useFakeStorage } from './helpers/fakes.js';

const add = (name) => updateWorkspaces((l) => ({ workspaces: [...l, buildWorkspace({ name })], result: null }));

test('empty storage gives defaults without writing', async () => {
  const area = useFakeStorage();
  assert.deepEqual(await getWorkspaces(), []);
  assert.equal((await getSettings()).theme, 'system');
  assert.deepEqual(area.data, {});
});

test('failed write throws and preserves existing data', async () => {
  const area = useFakeStorage();
  await add('first');
  area.failWrites = true;
  await assert.rejects(add('second'), (e) => e instanceof StorageError && e.code === 'WRITE_FAILED');
  area.failWrites = false;
  assert.deepEqual((await getWorkspaces()).map((w) => w.name), ['first']);
});

test('quota failure gives a clear message and keeps data', async () => {
  const area = useFakeStorage();
  await add('first');
  area.quotaBytes = JSON.stringify(area.data).length + 10;
  await assert.rejects(add('x'.repeat(80)), (e) => e.code === 'WRITE_FAILED' && /full/.test(e.message));
  assert.equal((await getWorkspaces()).length, 1);
});

test('data from a newer schema is never overwritten', async () => {
  const area = useFakeStorage();
  area.data[STORAGE_KEYS.schemaVersion] = 99;
  area.data[STORAGE_KEYS.workspaces] = [{ future: true }];
  await assert.rejects(add('x'), (e) => e.code === 'NEWER_SCHEMA');
  assert.deepEqual(area.data[STORAGE_KEYS.workspaces], [{ future: true }]);
});

test('damaged stored data is left untouched', async () => {
  const area = useFakeStorage();
  area.data[STORAGE_KEYS.schemaVersion] = 1;
  area.data[STORAGE_KEYS.workspaces] = 'garbage';
  await assert.rejects(add('x'), (e) => e.code === 'CORRUPT');
  assert.equal(area.data[STORAGE_KEYS.workspaces], 'garbage');
});

test('mutator errors abort without writing', async () => {
  const area = useFakeStorage();
  await add('keep');
  const before = JSON.stringify(area.data);
  await assert.rejects(updateWorkspaces(() => { throw new Error('boom'); }));
  assert.equal(JSON.stringify(area.data), before);
});

test('concurrent mutations are serialised with no lost updates', async () => {
  useFakeStorage();
  await Promise.all(Array.from({ length: 25 }, (_, i) => add(`ws ${i}`)));
  assert.equal((await getWorkspaces()).length, 25);
});

test('deleting one workspace leaves the others', async () => {
  useFakeStorage();
  await add('a'); await add('b'); await add('c');
  const list = await getWorkspaces();
  await updateWorkspaces((l) => ({ workspaces: l.filter((w) => w.id !== list[1].id), result: null }));
  assert.deepEqual((await getWorkspaces()).map((w) => w.name), ['a', 'c']);
});

test('settings validate and persist; invalid values are rejected', async () => {
  useFakeStorage();
  const merged = await updateSettings({ theme: 'dark', autoSnapshotEnabled: true });
  assert.equal(merged.theme, 'dark');
  assert.equal((await getSettings()).autoSnapshotEnabled, true);
  await assert.rejects(updateSettings({ theme: 'neon' }));
  await assert.rejects(updateSettings({ bogus: 1 }));
});

test('workspace count limit is enforced', async () => {
  useFakeStorage();
  await updateWorkspaces(() => ({ workspaces: Array.from({ length: 500 }, (_, i) => buildWorkspace({ name: `w${i}` })), result: null }));
  await assert.rejects(add('one too many'), (e) => e.code === 'LIMIT');
});

test('delete all data clears everything but keeps a version marker', async () => {
  const area = useFakeStorage();
  await add('a');
  await deleteAllData();
  assert.deepEqual(await getWorkspaces(), []);
  assert.deepEqual(Object.keys(area.data), [STORAGE_KEYS.schemaVersion]);
});
