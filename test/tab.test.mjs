import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from '../src/backend.js';
import { backgroundCli, isBrowserTarget, parseBackground, tabOrigin } from '../src/background.js';
import { decoder, extensionId, frameMessage, offeredTab, slotName } from '../src/tab-protocol.js';
import { resolveLink, withinOrigin } from '../src/extension/tab-policy.js';

test('only an observed hyperlink in a shared tab can request follow', () => {
  const ref = '5-1-f1234567890abcde';
  const target = 'chrome_tab:' + 'd'.repeat(32);
  const request = { action: 'follow', ref, target };
  assert.equal(parseBackground(backgroundCli(request).slice(1)).writes, true);
  for (const command of [
    { ...request, url: 'https://example.org/' }, { ...request, value: 'elsewhere' }, { ...request, x: 1 },
    { ...request, target: 'chrome:' + 'd'.repeat(32) }, { ...request, target: '1:2:3' },
    { action: 'follow', target }, { ...request, ref: '1' },
  ]) assert.throws(() => backgroundCli(command));
});

test('a follow destination stays on the exact origin without embedded credentials or special schemes', () => {
  const site = 'https://example.org';
  for (const url of [site + '/', site + '/directory/page?index=2#header', site + '/a%20b'])
    assert(withinOrigin(url, site));
  for (const url of [undefined, '/example', 'https://sub.example.org/', 'https://example.org:8443/',
    'https://example.org.example.com/', 'http://example.org/', 'https://user:pass@example.org/',
    'blob:https://example.org/object', 'data:text/plain,value', 'javascript:void(0)', 'file:///test',
    'https://example.org\\@test.invalid', site + '/' + 'x'.repeat(8192)])
    assert.equal(withinOrigin(url, site), false);
});

const base = 'https://example.org/folder/start';
test('literal browser routes resolve against the document base without executing code', () => {
  for (const script of [
    "javascript:window.open('next', '_blank')", "open('next')", 'window.location.href = "next";',
    "location='next';return false;", "document.location.assign('next')", "window.location.replace('next')",
    "window.open('next', '_blank', 'noopener')",
  ]) assert.equal(resolveLink({ base, script }), 'https://example.org/folder/next');
  assert.equal(resolveLink({ base, href: '#details', script: null }), base + '#details');
  assert.equal(resolveLink({ base, href: '../page?a=1', script: null }), 'https://example.org/page?a=1');
});

test('computed, mixed and ambiguous JavaScript destinations fail closed', () => {
  for (const script of [
    "open('next' + code)", "location.href = url", "window.open('a','named')", "open('a');open('b')",
    "location='a';navigator.clipboard.writeText('x')", "location='a\\nb'", "location='a\nb'",
    'javascript:void(0)', "if(ok) location='a'", "history.pushState(null,'','/a')", "open('')", "open('a') //",
  ]) assert.equal(resolveLink({ base, script }), undefined);
  assert.equal(resolveLink({ base, href: 'other', script: "open('next')" }), undefined);
});

test('JavaScript routes do not widen the origin or grant special schemes', () => {
  for (const url of ['//evil.example/', 'https://user@example.org', 'data:text/html,test',
    'javascript:alert(1)', 'https://example.org:9000/', 'http://example.org/']) {
    const href = resolveLink({ base, script: "window.open('" + url + "')" });
    assert(!withinOrigin(href, 'https://example.org'));
  }
});

test('the shipped tab action has a stable ID, matching native host and no persistent site access', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'src/extension/manifest.json')));
  const id = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32)
    .replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16)));
  assert.equal(id, extensionId);
  assert.equal(manifest.version, JSON.parse(readFileSync(join(root, 'package.json'))).version);
  assert.equal(manifest.incognito, 'not_allowed');
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'nativeMessaging', 'scripting']);
  for (const key of ['host_permissions', 'optional_host_permissions', 'optional_permissions', 'externally_connectable', 'content_scripts'])
    assert.equal(manifest[key], undefined);
  assert(readFileSync(join(root, 'install-tabs.ps1'), 'utf8').includes('chrome-extension://' + id + '/'));
});

test('share requests accept an origin without private paths, credentials or plaintext remote sites', () => {
  assert.equal(tabOrigin('https://Example.org:443/'), 'https://example.org');
  assert.equal(tabOrigin('http://127.0.0.1:8000'), 'http://127.0.0.1:8000');
  for (const input of ['http://example.org', 'chrome://extensions', 'file:///file', 'https://user@example.com',
    'https://site.test/#action', 'https://site.test/?a=b', 'https://site.test/private', 'https://site.test/..',
    'https://a.test\\@example.org', 'https://example.org?'])
    assert.throws(() => tabOrigin(input));
});

test('shared tabs limit input to refs and reject pixel, key and navigation fallbacks', () => {
  const target = 'edge_tab:' + 'a'.repeat(32);
  const ref = '1-1-1234567812345678';
  assert(isBrowserTarget(target));
  assert(!isBrowserTarget(target + '0'));
  assert(!isBrowserTarget('other_tab:' + 'a'.repeat(32)));
  for (const command of [
    { action: 'capture' }, { action: 'key', ref, value: 'Enter' },
    { action: 'click', frame: '1'.repeat(24), x: 10, y: 30 },
    { action: 'drag', frame: '1'.repeat(24), x: 1, y: 1, to_x: 3, to_y: 4 },
    { action: 'navigate', url: 'https://example.org/' },
  ]) assert.throws(() => backgroundCli({ ...command, target }), /shared tabs/);
  const args = backgroundCli({ action: 'set', ref, target, value: '  Ä  ' });
  assert.equal(parseBackground(args.slice(1)).operands[3], '  Ä  ');
});

test('native message frames tolerate split UTF-8 bytes and coalesced responses', () => {
  const received = [];
  const input = decoder(message => received.push(message), () => assert.fail('invalid frame'));
  const samples = [{ text: 'Привет 😀' }, { id: 2 }];
  const bytes = Buffer.concat(samples.map(frameMessage));
  for (const byte of bytes.subarray(0, 16)) input(Buffer.from([byte]));
  input(bytes.subarray(16));
  assert.deepEqual(received, samples);
});

test('malformed, empty and oversized native frames stop once without accepting more input', () => {
  for (const bad of [Buffer.alloc(4), Buffer.alloc(4, 255), Buffer.from([1, 0, 0, 0, 123]), frameMessage([])]) {
    let count = 0;
    const input = decoder(() => assert.fail('accepted invalid input'), () => count++);
    input(bad);
    input(frameMessage({ id: 2 }));
    assert.equal(count, 1);
  }
  assert.throws(() => frameMessage({ text: 'x'.repeat(131072) }), /large/);
});

test('only a single fresh offer for the exact browser and origin can be selected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'opencode-cu-tab-unit-'));
  const origin = 'https://example.com';
  const get = () => offeredTab('edge', origin, dir);
  try {
    const offer = (browser, url, letter) => {
      const file = join(dir, slotName(browser, url, letter.repeat(64)));
      assert(!file.includes('example.com'));
      writeFileSync(file, '');
      const recent = new Date(Date.now() - 1500);
      utimesSync(file, recent, recent);
      return file;
    };
    offer('chrome', origin, 'c');
    offer('edge', origin + '.org', 'e');
    assert.throws(get, /no matching/);
    offer('edge', origin, 'a');
    assert.equal(get(), 'a'.repeat(64));
    const another = offer('edge', origin, 'b');
    assert.throws(get, /several/);
    utimesSync(another, 0, 0);
    assert.equal(get(), 'a'.repeat(64));
    const future = new Date(Date.now() + 60000);
    utimesSync(another, future, future);
    assert.equal(get(), 'a'.repeat(64));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
