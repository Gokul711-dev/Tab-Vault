import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, ValidationError, normalizeTags } from '../src/core/schema.js';
import {
  addTabs, buildWorkspace, countDuplicates, dedupeTabs, duplicateWorkspace, moveTab, recordsFromTabs,
  removeTab, setTabTitle, sortWorkspaces, suggestWorkspaceName, toggleFavorite, updateDetails
} from '../src/core/workspaces.js';

const t = (url, extra = {}) => ({ url, title: 'T', index: 0, ...extra });

test('restricted, invalid and incognito tabs are excluded and counted', () => {
  const { records, skipped } = recordsFromTabs([
    t('https://a.com/'), t('chrome://extensions'), t('chrome-extension://abc/x.html'), t('file:///x'),
    t(''), t(undefined), t('javascript:alert(1)'), t('https://secret.com/', { incognito: true }), t('http://b.com/')
  ]);
  assert.deepEqual(records.map((r) => r.url), ['https://a.com/', 'http://b.com/']);
  assert.deepEqual(skipped, { restricted: 4, invalid: 2, incognito: 1, overLimit: 0 });
  assert.deepEqual(records.map((r) => r.position), [0, 1]);
});

test('records keep tab order, truncate titles and only keep safe favicons', () => {
  const { records } = recordsFromTabs([
    t('https://b.com/', { index: 1, title: 'x'.repeat(900), favIconUrl: 'https://b.com/f.ico' }),
    t('https://a.com/', { index: 0, title: '', favIconUrl: 'javascript:alert(1)' })
  ]);
  assert.equal(records[0].hostname, 'a.com');
  assert.equal(records[0].title, 'a.com');
  assert.equal(records[0].faviconUrl, undefined);
  assert.equal(records[1].title.length, LIMITS.titleMax);
  assert.equal(records[1].faviconUrl, 'https://b.com/f.ico');
});

test('per-workspace tab limit is enforced during capture', () => {
  const many = Array.from({ length: LIMITS.maxTabsPerWorkspace + 3 }, (_, i) => t(`https://a.com/${i}`, { index: i }));
  const { records, skipped } = recordsFromTabs(many);
  assert.equal(records.length, LIMITS.maxTabsPerWorkspace);
  assert.equal(skipped.overLimit, 3);
});

test('duplicates are detected on normalised URLs and deduped only on request', () => {
  const { records } = recordsFromTabs([t('https://a.com/x'), t('https://a.com/x/'), t('https://A.com/x'), t('https://a.com/y')]);
  assert.equal(countDuplicates(records), 2);
  assert.equal(records.length, 4);
  const { kept, removed } = dedupeTabs(records);
  assert.equal(kept.length, 2);
  assert.equal(removed, 2);
});

test('name suggestion uses date and active tab title, within the limit', () => {
  const name = suggestWorkspaceName([t('https://a.com', { title: 'First' }), t('https://b.com', { title: 'Active' , active: true })], new Date(2026, 10, 30));
  assert.equal(name, '2026-11-30 · Active');
  assert.ok(suggestWorkspaceName([t('https://a.com', { title: 'y'.repeat(300), active: true })]).length <= LIMITS.nameMax);
});

test('name, description and tag validation', () => {
  assert.throws(() => buildWorkspace({ name: '   ' }), ValidationError);
  assert.throws(() => buildWorkspace({ name: 'x'.repeat(81) }), ValidationError);
  assert.throws(() => buildWorkspace({ name: 'ok', description: 'x'.repeat(301) }), ValidationError);
  assert.throws(() => normalizeTags(Array.from({ length: 11 }, (_, i) => `t${i}`)), ValidationError);
  assert.throws(() => normalizeTags(['x'.repeat(25)]), ValidationError);
  assert.deepEqual(normalizeTags('#Work, work, , Study '), ['Work', 'Study']);
});

test('rename, favourite, duplicate and tab edits', () => {
  const { records } = recordsFromTabs([t('https://a.com/'), t('https://b.com/'), t('https://c.com/')]);
  let ws = buildWorkspace({ name: 'Base', tabs: records });
  ws = updateDetails(ws, { name: 'Renamed', tags: 'one, two' });
  assert.equal(ws.name, 'Renamed');
  assert.deepEqual(ws.tags, ['one', 'two']);
  assert.equal(toggleFavorite(ws).isFavorite, true);

  const copy = duplicateWorkspace(ws);
  assert.notEqual(copy.id, ws.id);
  assert.equal(copy.name, 'Renamed (copy)');
  assert.deepEqual(copy.tabs.map((x) => x.url), ws.tabs.map((x) => x.url));
  assert.ok(copy.tabs.every((x, i) => x.id !== ws.tabs[i].id));

  const [a, b, c] = ws.tabs;
  assert.deepEqual(moveTab(ws, b.id, -1).tabs.map((x) => x.id), [b.id, a.id, c.id]);
  assert.deepEqual(moveTab(ws, a.id, -1).tabs.map((x) => x.id), [a.id, b.id, c.id]);
  assert.deepEqual(moveTab(ws, c.id, 1).tabs.map((x) => x.id), [a.id, b.id, c.id]);
  assert.deepEqual(removeTab(ws, b.id).tabs.map((x) => x.position), [0, 1]);

  const relabelled = setTabTitle(ws, a.id, '  My label ');
  assert.equal(relabelled.tabs[0].title, 'My label');
  assert.equal(relabelled.tabs[0].url, a.url);
  assert.throws(() => setTabTitle(ws, a.id, ' '), ValidationError);
});

test('adding tabs respects the workspace tab limit', () => {
  const ws = buildWorkspace({ name: 'Full', tabs: recordsFromTabs(Array.from({ length: LIMITS.maxTabsPerWorkspace }, (_, i) => t(`https://a.com/${i}`, { index: i }))).records });
  assert.throws(() => addTabs(ws, recordsFromTabs([t('https://z.com/')]).records), ValidationError);
});

test('sorting pins favourites first, then applies the chosen key', () => {
  const mk = (name, over) => ({ ...buildWorkspace({ name }), ...over });
  const list = [
    mk('b', { updatedAt: '2026-01-02T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }),
    mk('a', { updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-03T00:00:00.000Z', isFavorite: true }),
    mk('c', { updatedAt: '2026-01-03T00:00:00.000Z', createdAt: '2026-01-02T00:00:00.000Z', tabs: [{}, {}] })
  ];
  assert.deepEqual(sortWorkspaces(list, 'updated').map((w) => w.name), ['a', 'c', 'b']);
  assert.deepEqual(sortWorkspaces(list, 'name').map((w) => w.name), ['a', 'b', 'c']);
  assert.deepEqual(sortWorkspaces(list, 'created').map((w) => w.name), ['a', 'c', 'b']);
  assert.deepEqual(sortWorkspaces(list, 'tabs').map((w) => w.name), ['a', 'c', 'b']);
});
