import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedOutput } from '../src/backend.js';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('broker failures are tool errors, including UTF-8 BOM and multiline output', () => {
  assert.equal(checkedOutput('\uFEFFCLICKED 12,34 left\r\n'), 'CLICKED 12,34 left');
  assert.throws(() => checkedOutput('\uFEFFERROR SendInput failed\r\n'), /SendInput failed/);
  assert.throws(() => checkedOutput('partial output\nERROR input stopped'), /input stopped/);
});

test('an old ESC marker survives timeouts, unattended resume attempts and legacy overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'opencode-cu-esc-test-'));
  const marker = join(dir, 'opencode-cu.cancelled');
  const env = { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir, OPENCODE_CU_ALLOW_NO_INDICATOR: '1' };
  const backend = new URL('../src/backend.js', import.meta.url).href;
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const run = (args) => spawnSync(process.execPath, args, { env, encoding: 'utf8', windowsHide: true, timeout: 8000 });
  try {
    writeFileSync(marker, 'fixture');
    utimesSync(marker, 1, 1);
    const result = run(['--input-type=module', '-e', `import {requireIndicator} from '${backend}'; requireIndicator()`]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Physical ESC stopped input/);
    if (process.platform === 'win32') {
      const resume = run([cli, 'resume']);
      assert.notEqual(resume.status, 0);
      assert.match(resume.stderr, /interactive terminal/);
    }
    assert.ok(existsSync(marker));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
