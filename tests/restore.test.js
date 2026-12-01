import test from 'node:test';
import assert from 'node:assert/strict';
import { executeRestore, planRestore } from '../src/core/restore.js';
import { createFakeTabs } from './helpers/fakes.js';

const saved = (...urls) => urls.map((url, i) => ({ id: String(i), url }));
const noSleep = async () => {};

test('duplicate detection uses normalised URLs', () => {
  const plan = planRestore(saved('https://a.com/x', 'https://b.com/'), ['https://A.com/x/'], 'skip');
  assert.equal(plan.duplicateCount, 1);
  assert.deepEqual(plan.toOpen.map((t) => t.url), ['https://b.com/']);
  assert.equal(plan.skipped.length, 1);
});

test('restore-all and ask keep duplicates in the plan', () => {
  for (const mode of ['restore-all', 'ask']) {
    const plan = planRestore(saved('https://a.com/'), ['https://a.com'], mode);
    assert.equal(plan.toOpen.length, 1);
    assert.equal(plan.duplicateCount, 1);
  }
});

test('unsafe saved URLs are reported as invalid and never opened', () => {
  const plan = planRestore(saved('javascript:alert(1)', 'https://ok.com/', 'file:///x'), []);
  assert.equal(plan.invalid.length, 2);
  assert.deepEqual(plan.toOpen.map((t) => t.url), ['https://ok.com/']);
});

test('new window: first URL creates the window, the rest are tabs in it, in order', async () => {
  const api = createFakeTabs();
  const r = await executeRestore({ urls: ['https://1.com/', 'https://2.com/', 'https://3.com/'], target: 'new-window', api, sleep: noSleep });
  assert.equal(r.opened, 3);
  assert.deepEqual(api.calls.createdWindows, ['https://1.com/']);
  assert.deepEqual(api.calls.createdTabs.map((c) => c.url), ['https://2.com/', 'https://3.com/']);
  assert.ok(api.calls.createdTabs.every((c) => c.windowId === r.windowId));
});

test('current window: opens tabs in that window and never needs to close anything', async () => {
  const api = createFakeTabs();
  assert.equal(typeof api.closeTab, 'undefined');
  const r = await executeRestore({ urls: ['https://1.com/', 'https://2.com/'], target: 'current', windowId: 7, api, sleep: noSleep });
  assert.equal(r.opened, 2);
  assert.deepEqual(api.calls.createdWindows, []);
  assert.ok(api.calls.createdTabs.every((c) => c.windowId === 7));
});

test('failures are reported (redacted) and remaining tabs still open', async () => {
  const api = createFakeTabs({ failUrls: ['https://bad.com/p?token=SECRET'] });
  const r = await executeRestore({ urls: ['https://1.com/', 'https://bad.com/p?token=SECRET', 'https://3.com/'], target: 'current', windowId: 1, api, sleep: noSleep });
  assert.equal(r.opened, 2);
  assert.equal(r.failed.length, 1);
  assert.ok(!JSON.stringify(r.failed).includes('SECRET'));
});

test('if the first URL cannot open a window, the next one does', async () => {
  const api = createFakeTabs({ failUrls: ['https://bad.com/'] });
  const r = await executeRestore({ urls: ['https://bad.com/', 'https://2.com/', 'https://3.com/'], target: 'new-window', api, sleep: noSleep });
  assert.equal(r.opened, 2);
  assert.equal(r.failed.length, 1);
  assert.deepEqual(api.calls.createdWindows, ['https://2.com/']);
});

test('batches pause between groups', async () => {
  const api = createFakeTabs();
  const sleeps = [];
  await executeRestore({ urls: Array.from({ length: 11 }, (_, i) => `https://${i}.com/`), target: 'current', windowId: 1, api, batchSize: 5, sleep: async (ms) => sleeps.push(ms) });
  assert.equal(sleeps.length, 2);
});
