import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTabUrl, isRestorableUrl, normalizeUrl, redactUrl } from '../src/core/urls.js';

test('accepts http and https only', () => {
  assert.equal(isRestorableUrl('https://example.com/a?b=1#c'), true);
  assert.equal(isRestorableUrl('http://example.com'), true);
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'chrome://extensions',
    'chrome-extension://abc/page.html', 'about:blank', 'ftp://x.com', 'not a url', '', '   ', null, undefined, 42]) {
    assert.equal(isRestorableUrl(bad), false, String(bad));
  }
});

test('rejects control characters and over-long URLs', () => {
  assert.equal(isRestorableUrl('https://example.com/\u0000'), false);
  assert.equal(isRestorableUrl(`https://example.com/${'a'.repeat(5000)}`), false);
});

test('normalisation ignores trailing slash, host case and default port', () => {
  assert.equal(normalizeUrl('https://Example.com/docs/'), normalizeUrl('https://example.com/docs'));
  assert.equal(normalizeUrl('https://example.com'), normalizeUrl('https://example.com/'));
  assert.equal(normalizeUrl('https://example.com:443/x'), normalizeUrl('https://example.com/x'));
});

test('normalisation keeps scheme, query and fragment significant', () => {
  assert.notEqual(normalizeUrl('http://example.com/'), normalizeUrl('https://example.com/'));
  assert.notEqual(normalizeUrl('https://example.com/?a=1'), normalizeUrl('https://example.com/?a=2'));
  assert.notEqual(normalizeUrl('https://example.com/#/a'), normalizeUrl('https://example.com/#/b'));
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
});

test('classifyTabUrl separates restricted from invalid', () => {
  assert.deepEqual(classifyTabUrl('chrome://settings'), { ok: false, reason: 'restricted' });
  assert.deepEqual(classifyTabUrl('file:///a.txt'), { ok: false, reason: 'restricted' });
  assert.deepEqual(classifyTabUrl(''), { ok: false, reason: 'invalid' });
  assert.deepEqual(classifyTabUrl(undefined), { ok: false, reason: 'invalid' });
  assert.deepEqual(classifyTabUrl('https://a.com'), { ok: true });
});

test('redactUrl removes query and fragment', () => {
  const out = redactUrl('https://example.com/path?token=SECRET#frag');
  assert.ok(!out.includes('SECRET') && !out.includes('frag'));
  assert.equal(redactUrl('chrome://x'), '[chrome URL]');
  assert.equal(redactUrl('???'), '[invalid URL]');
});
