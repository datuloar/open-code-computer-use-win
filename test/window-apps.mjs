import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { humanStopSeconds, sleep } from '../src/backend.js';

const manager = join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7zFM.exe');

function identity(app, close = false) {
  const cmd = [
    '$ErrorActionPreference="Stop"',
    '$app=Get-Process -Id ([int]$env:BENCH_PROCESS)',
    'if ($app.Path -ne $env:BENCH_EXE -or $app.StartTime.ToUniversalTime().Ticks.ToString() -ne $env:BENCH_STAMP -and $env:BENCH_STAMP) {throw "unexpected test process"}',
    'if ($app.MainWindowHandle -eq 0) {return}',
    close
      ? 'if ($app.MainWindowHandle.ToString() -eq $env:BENCH_WINDOW) { [void]$app.CloseMainWindow() }'
      : 'Write-Output ($app.StartTime.ToUniversalTime().Ticks.ToString()+" "+$app.MainWindowHandle.ToString())',
  ];
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd.join('\n')], {
    windowsHide: true, timeout: 5000, encoding: 'utf8', env: { ...process.env,
      BENCH_PROCESS: String(app.pid), BENCH_EXE: app.exe, BENCH_STAMP: app.stamp ?? '', BENCH_WINDOW: app.handle ?? '' },
  }).trim();
}

function check() {
  assert.ok(!Number.isFinite(humanStopSeconds()), 'physical ESC stopped the test');
}

export async function launchManagers(folder, apps, shared = false) {
  const exe = shared ? join(manager, '..', '7zG.exe') : manager;
  assert.ok(existsSync(exe), '7-Zip must be installed under Program Files');
  for (const prefix of shared ? ['archive-'] : ['forest-', 'sea-']) {
    check();
    const dir = mkdtempSync(join(folder, prefix));
    const name = 'Area-test.7z';
    if (shared) writeFileSync(join(dir, 'sample.txt'), 'Area test');
    const child = spawn(exe, shared ? ['-ad', 'a', name, 'sample.txt'] : [dir], { cwd: dir, stdio: 'ignore' });
    child.unref();
    const app = { child, pid: child.pid, dir, exe, name };
    apps.push(app);
    for (let i = 0; i < 10; i++) {
      await sleep(250);
      check();
      assert.equal(child.exitCode, null, '7-Zip reused an existing window');
      const info = identity(app);
      if (info) { [app.stamp, app.handle] = info.split(' '); break; }
    }
    assert.ok(app.handle && app.stamp, '7-Zip did not open a new window');
  }
}

export function closeManagers(apps) {
  for (const app of apps) {
    if (Number.isFinite(humanStopSeconds()) || app.child.exitCode !== null || !app.stamp || !app.handle) continue;
    try { identity(app, true); } catch { console.warn('Close the disposable 7-Zip window manually.'); }
  }
}

export async function managerField(app, tree, target, bg, expected) {
  assert.ok(target.startsWith(app.handle + ':' + app.pid + ':'), 'Only test windows may receive input');
  const matches = tree.split('\n').map(line => /\[(\d+-\d+-[a-f0-9]{16})\] Edit\b/.exec(line)?.[1]).filter(Boolean);
  const fields = [];
  for (const ref of matches) {
    const state = JSON.parse((await bg('inspect', { ref })).text);
    if (state.valueStatus !== 'available' || state.truncated !== false || typeof state.value !== 'string') continue;
    const match = expected === undefined
      ? normalize(state.value).replace(/[\\/]$/, '').toLowerCase() === normalize(app.dir).toLowerCase()
      : state.value === expected;
    if (match) fields.push({ ref, value: state.value });
  }
  assert.equal(fields.length, 1, 'Expected exactly one matching test address');
  if (expected === undefined) app.initial = fields[0].value;
  return fields[0].ref;
}

export async function exerciseManagers({ apps, pair, human, before, pass, report }) {
  const run = async batched => {
    check();
    const start = performance.now();
    const outcome = await Promise.allSettled(pair.map(async (client, i) => {
      const { bg, target } = client;
      const edit = async (steps, expected) => {
        if (batched) {
          const response = JSON.parse((await bg('batch', { steps })).text);
          assert.equal(response.completed, steps.length);
        } else {
          for (const { action, ...args } of steps) {
            check();
            assert.match((await bg(action, args)).text, /^VERIFIED /);
          }
        }
        const { text } = await bg('tree', { depth: 10 });
        client.ref = await managerField(apps[i], text, target, bg, expected);
      };
      const value = i ? 'Sea 2' : 'Forest 1';
      await edit([
        { action: 'copy', ref: client.ref, expect: apps[i].initial },
        { action: 'key', ref: client.ref, value: 'Ctrl+A' },
        { action: 'type', ref: client.ref, value },
      ], value);
      await edit([
        { action: 'key', ref: client.ref, value: 'Ctrl+A', expect: value },
        { action: 'key', ref: client.ref, value: 'Ctrl+V' },
      ], apps[i].initial);
    }));
    const failures = outcome.flatMap((result, i) => {
      if (result.status === 'fulfilled') return [];
      const message = String(result.reason?.message ?? 'unknown error').split('\n')[0]
        .replaceAll(apps[i].initial, '<test folder>').replace(/[A-Za-z]:\\.*/g, '<path>');
      return ['window ' + (i + 1) + ' ' + message.slice(0, 250)];
    });
    if (failures.length) throw Error('7-Zip verification failed. ' + failures.join(' / '));
    const elapsed = Math.round(performance.now() - start);
    const after = await human.send('activity');
    assert.ok(after.clean && after.focused && after.ticks > before.ticks);
    assert.deepEqual([after.lost, after.clipboard, after.x, after.y], [0, before.clipboard, before.x, before.y]);
    return elapsed;
  };
  report.realApp = '7-Zip File Manager';
  report.firstPairMs = await run(true);
  pass('two disposable address fields restored, independent private buffers');
  report.timings = [];
  for (const batch of [false, true, true, false]) {
    report.timings.push({ batch, editCalls: batch ? 4 : 10, ms: await run(batch) });
    pass('verified text, unchanged foreground focus, pointer and system clipboard');
  }
  await Promise.all(pair.map(c => c.stop()));
}
