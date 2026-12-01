import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, SCHEMA_VERSION, DEFAULT_SETTINGS, newId } from '../src/core/schema.js';
import { parseBackup } from '../src/core/schema.js';
import { buildBackup, importMerge, importReplace, serializeBackup } from '../src/core/backup.js';
import { getSettings, getWorkspaces, updateWorkspaces } from '../src/core/storage.js';
import { buildWorkspace } from '../src/core/workspaces.js';
import { useFakeStorage } from './helpers/fakes.js';

const stamp = '2026-11-30T10:00:00.000Z';
const mkTab = (url = 'https://example.com/') => ({ id: newId(), title: 'T', url, hostname: 'example.com', position: 0, savedAt: stamp });
const mkWs = (over = {}) => ({ id: newId(), name: 'W', description: '', tags: ['a'], isFavorite: false, createdAt: stamp, updatedAt: stamp, tabs: [mkTab()], ...over });
const mkBackup = (over = {}) => ({ app: 'TabVault', schemaVersion: 1, exportedAt: stamp, workspaces: [mkWs()], settings: { ...DEFAULT_SETTINGS }, ...over });
const parse = (obj) => parseBackup(JSON.stringify(obj));

test('valid backup parses with counts', () => {
  const r = parse(mkBackup());
  assert.equal(r.ok, true);
  assert.deepEqual(r.counts, { workspaces: 1, tabs: 1 });
});

test('malformed JSON, wrong app, non-object are rejected', () => {
  assert.equal(parseBackup('{nope').ok, false);
  assert.equal(parseBackup('[]').ok, false);
  assert.equal(parse(mkBackup({ app: 'Other' })).ok, false);
  assert.equal(parseBackup(42).ok, false);
});

test('unsupported and newer schema versions give useful errors', () => {
  const newer = parse(mkBackup({ schemaVersion: SCHEMA_VERSION + 1 }));
  assert.equal(newer.ok, false);
  assert.match(newer.errors[0], /newer/);
  assert.equal(parse(mkBackup({ schemaVersion: 0 })).ok, false);
  assert.equal(parse(mkBackup({ schemaVersion: '1' })).ok, false);
});

test('unsafe URLs in a backup are rejected', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///x', 'chrome://x', 'chrome-extension://a/b']) {
    const ws = mkWs({ tabs: [mkTab(bad)] });
    assert.equal(parse(mkBackup({ workspaces: [ws] })).ok, false, bad);
  }
});

test('limits and type checks are enforced', () => {
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ name: 'x'.repeat(81) })] })).ok, false);
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ tags: Array(11).fill('t') })] })).ok, false);
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ isFavorite: 'yes' })] })).ok, false);
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ extra: 1 })] })).ok, false);
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ id: 'not-a-uuid' })] })).ok, false);
  const many = Array.from({ length: LIMITS.maxTabsPerWorkspace + 1 }, () => mkTab());
  assert.equal(parse(mkBackup({ workspaces: [mkWs({ tabs: many })] })).ok, false);
  const tooMany = Array.from({ length: LIMITS.maxWorkspaces + 1 }, () => mkWs());
  assert.equal(parse(mkBackup({ workspaces: tooMany })).ok, false);
  const ws = mkWs(); ws.tabs.push({ ...ws.tabs[0] });
  assert.equal(parse(mkBackup({ workspaces: [ws] })).ok, false, 'duplicate tab id');
  assert.equal(parse(mkBackup({ settings: { ...DEFAULT_SETTINGS, theme: 'neon' } })).ok, false);
  assert.equal(parse(mkBackup({ settings: undefined })).ok, false);
});

test('oversized files are rejected', () => {
  assert.equal(parseBackup(' '.repeat(LIMITS.maxImportBytes + 1)).ok, false);
});

test('__proto__ keys do not pollute and are rejected as unexpected', () => {
  const r = parseBackup('{"app":"TabVault","schemaVersion":1,"exportedAt":"2026-11-30T10:00:00.000Z","workspaces":[],"settings":' + JSON.stringify(DEFAULT_SETTINGS) + ',"__proto__":{"polluted":true}}');
  assert.equal(r.ok, false);
  assert.equal({}.polluted, undefined);
});

test('export then import round-trips without data loss (replace)', async () => {
  useFakeStorage();
  const ws = buildWorkspace({ name: 'Round trip', tags: ['x'], tabs: [mkTab('https://a.com/1'), mkTab('https://b.com/2')] });
  await updateWorkspaces((l) => ({ workspaces: [...l, ws], result: null }));
  const text = serializeBackup(await buildBackup());
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);
  useFakeStorage();
  await importReplace(parsed.backup);
  const restored = await getWorkspaces();
  assert.equal(restored.length, 1);
  assert.deepEqual(restored[0].tabs.map((t) => t.url), ['https://a.com/1', 'https://b.com/2']);
  assert.equal(restored[0].name, 'Round trip');
  assert.deepEqual(await getSettings(), DEFAULT_SETTINGS);
});

test('merge never overwrites existing ids and reports skipped', async () => {
  useFakeStorage();
  const existing = buildWorkspace({ name: 'Local version', tabs: [mkTab()] });
  await updateWorkspaces((l) => ({ workspaces: [...l, existing], result: null }));
  const incoming = [{ ...mkWs(), id: existing.id, name: 'Imported version' }, mkWs({ name: 'Brand new' })];
  const parsed = parse(mkBackup({ workspaces: incoming }));
  const result = await importMerge(parsed.backup);
  assert.deepEqual(result, { added: 1, skipped: 1 });
  const list = await getWorkspaces();
  assert.equal(list.find((w) => w.id === existing.id).name, 'Local version');
  assert.equal(list.length, 2);
});

test('failed validation leaves stored data untouched', async () => {
  const area = useFakeStorage();
  const ws = buildWorkspace({ name: 'Keep me', tabs: [mkTab()] });
  await updateWorkspaces((l) => ({ workspaces: [...l, ws], result: null }));
  const before = JSON.stringify(area.data);
  assert.equal(parseBackup('{"broken').ok, false);
  assert.equal(JSON.stringify(area.data), before);
});
