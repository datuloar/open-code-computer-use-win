import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from '../src/backend.js';
import { extensionId } from '../src/tab-protocol.js';
import { macTabGuard } from '../src/tab-mac-guard.js';
import { MacTab } from '../src/mac-tabs.js';

test('shared tabs reject invalid origins, invalid browser names and unverified owners', () => {
  assert.throws(() => new MacTab('open','https://example.org'), /Expected/);
  assert.throws(() => new MacTab('chrome_tab','https://example.org/path'), /origin/);
  assert.throws(() => new MacTab('edge_tab','http://example.org'), /origin/);
  assert.throws(() => macTabGuard('1:0:bad'), /owner/);
});

test('macOS native host registration is scoped, idempotent and preserves conflicts', {
  skip: process.platform !== 'darwin'
}, () => {
  const home = mkdtempSync(join(tmpdir(),"tab's test-"));
  try {
    const base = join(home, 'Library/Application Support');
    const file = browser => join(base,browser,'NativeMessagingHosts/win.opencode.computer_use.json');
    const command = (mode, success=true) => {
      const child = spawnSync(process.execPath,[join(root,'install-tabs-mac.mjs'),mode], {
        env:{ HOME:home, PATH:process.env.PATH }, encoding:'utf8',timeout:5000
      });
      assert.equal(child.status,success ? 0 : 1,child.stderr);
    };
    command('check',false);
    command('install');
    command('install');
    command('check');
    const chrome = file('Google/Chrome');
    const edge = file('Microsoft Edge');
    const content = readFileSync(chrome,'utf8');
    const manifest = JSON.parse(content);
    assert.equal(readFileSync(edge,'utf8'),content);
    assert.deepEqual(manifest.allowed_origins,['chrome-extension://' + extensionId + '/']);
    assert.equal(manifest.path,join(base,'OpenCodeComputerUse/tab-host'));
    const denied = spawnSync(manifest.path,['chrome-extension://invalid/'],{
      env:{ HOME:home, PATH:process.env.PATH },timeout:5000,encoding:'utf8'
    });
    assert.equal(denied.status,1,denied.stderr);
    writeFileSync(edge,'unrelated');
    command('install',false);
    command('uninstall',false);
    assert.equal(readFileSync(edge,'utf8'),'unrelated');
    assert.equal(readFileSync(chrome,'utf8'),content);
    writeFileSync(edge,content);
    command('uninstall');
    for (const path of [chrome,edge,manifest.path]) assert(!existsSync(path));
  } finally {
    rmSync(home,{recursive:true,force:true});
  }
});
