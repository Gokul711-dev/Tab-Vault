import test from 'node:test';
import assert from 'node:assert/strict';
import { collectTags, searchWorkspaces } from '../src/core/search.js';
import { buildWorkspace, recordsFromTabs } from '../src/core/workspaces.js';

const mk = (name, tags, tabs, extra = {}) => ({
  ...buildWorkspace({ name, tags, tabs: recordsFromTabs(tabs.map((x, i) => ({ url: x[0], title: x[1], index: i }))).records }), ...extra
});
const data = [
  mk('Thesis research', ['school'], [['https://scholar.example.org/paper?id=7', 'Climate Paper'], ['https://wiki.example.com/', 'Wiki']]),
  mk('Dev docs', ['work', 'code'], [['https://developer.mozilla.org/docs', 'MDN Web Docs']], { isFavorite: true })
];

test('matches name, tag, title, hostname and URL case-insensitively', () => {
  const names = (q) => searchWorkspaces(data, q).map((r) => r.workspace.name);
  assert.deepEqual(names('THESIS'), ['Thesis research']);
  assert.deepEqual(names('code'), ['Dev docs']);
  assert.deepEqual(names('climate'), ['Thesis research']);
  assert.deepEqual(names('mozilla.org'), ['Dev docs']);
  assert.deepEqual(names('id=7'), ['Thesis research']);
  assert.deepEqual(names('nothing-matches'), []);
});

test('multiple terms must all match and matched tabs are reported', () => {
  const r = searchWorkspaces(data, 'thesis wiki');
  assert.equal(r.length, 1);
  assert.equal(r[0].matchedTabIds.length, 1);
  assert.equal(searchWorkspaces(data, 'thesis mdn').length, 0);
});

test('filters by tag and favourites; empty query returns everything', () => {
  assert.equal(searchWorkspaces(data, '').length, 2);
  assert.deepEqual(searchWorkspaces(data, '', { tag: 'WORK' }).map((r) => r.workspace.name), ['Dev docs']);
  assert.deepEqual(searchWorkspaces(data, '', { favoritesOnly: true }).map((r) => r.workspace.name), ['Dev docs']);
  assert.deepEqual(collectTags(data), ['code', 'school', 'work']);
});
