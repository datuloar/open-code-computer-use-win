import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('macOS browser reports a persistent stop after cleanup and still allows close', {
  skip: process.platform !== 'darwin'
}, () => {
  const home = mkdtempSync(join(tmpdir(), 'mac-stop-'));
  try {
    const dir = join(home, 'Library/Application Support/OpenCodeComputerUse');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'human-stop'), '');
    for (const action of ['read', 'close', 'read']) {
      const request = { jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'browser', arguments: { action } } };
      const child = spawnSync(process.execPath, ['opencode/mcp.js'], {
        encoding: 'utf8', input: JSON.stringify(request) + '\n', timeout: 5000,
        env: { HOME: home, PATH: process.env.PATH }
      });
      assert.equal(child.status, 0, child.stderr);
      const { result } = JSON.parse(child.stdout);
      assert.equal(result.isError, action !== 'close');
      if (action === 'read') assert.match(result.content[0].text, /Stopped by user.*mac-opencode resume/);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
