import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, indicatorMode, indicatorOwner, powershell, requestIndicatorStop, root, sleep } from '../src/backend.js';
import { openPair } from './pair-client.mjs';
import { sourceFingerprint } from '../src/selftest.js';

assert.equal(process.platform, 'win32');
assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-parallel-'));
console.log('Parallel report folder', folder);
const report = { sourceSha256: sourceFingerprint(root), status: 'running', checks: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
save();
function pass(name) {
  assert(!Number.isFinite(humanStopSeconds()), 'physical ESC interrupted the check');
  report.checks.push(name);
  console.log('PASS', name);
  save();
}
const files = () => readdirSync(tmpdir()).filter(file => /^opencode-cu(-web-|\.(team-|lease-))/.test(file));
const existing = new Set(files());
const remaining = () => files().filter(file => !existing.has(file));
async function holdStatus() {
  const file = remaining().find(name => /^opencode-cu\.team-[0-9a-f]{32}-A\.action$/.test(name));
  assert(file);
  const child = spawn(powershell(), ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; $stream=[IO.File]::OpenRead($env:CU_FIXTURE_STATUS); " +
    "try { [Console]::WriteLine('held'); Start-Sleep -Milliseconds 350 } finally { $stream.Dispose() }"],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CU_FIXTURE_STATUS: join(tmpdir(), file) } });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  assert.equal((await lines.next()).value, 'held');
  return { exited };
}
async function until(condition) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await condition()) return;
    await sleep(60);
  }
  throw Error('timed out waiting for fixture state');
}

const waiting = new Map();
let slow = false;
let visits = 0;
const serve = (res, title) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('<!doctype html><title>' + title + '</title><style>body{margin:160px;background:#f3f5f8;color:#17233a;font:16px Segoe UI}' +
    'label{display:block;font-weight:600;margin-bottom:8px}input,button{padding:10px 14px;border:1px solid #cdd4df;border-radius:8px;font:inherit}' +
    'button{background:#274997;color:white;border:0;margin-left:12px}</style>' +
    '<label>Project note</label><input aria-label="Note" value="Draft"><button onclick="this.textContent=\'Saved\'">Save draft</button>');
};
const http = createServer((req, res) => {
  if (req.url === '/slow') { slow = true; return; }
  if (req.url === '/later') { visits++; serve(res, 'Later'); return; }
  if (!['/alpha', '/beta'].includes(req.url)) { res.writeHead(404).end(); return; }
  waiting.set(req.url, res);
  if (waiting.size === 2) for (const [path, response] of waiting) serve(response, path.slice(1));
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + http.address().port;
const client = await openPair();
const { owner, hooks, call, cancel } = client;
const status = () => call('observer', 'sessions');
const controls = text => ({ target: /^TARGET (\S+)/.exec(text)[1], ref: /\[([^\]]+)\] Edit /.exec(text)[1] });
const observer = spawn(powershell(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'test', 'focus-monitor.ps1')],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
const readings = createInterface({ input: observer.stdout })[Symbol.asyncIterator]();
try {
  assert.equal((await readings.next()).value, 'READY');
  const plan = async jobs => JSON.parse(await call('observer', 'capacity', { jobs }));
  const pairReady = () => until(async () => (await plan(2)).recommended === 2);
  await pairReady();
  assert.equal((await plan(1)).recommended, 1);
  assert.equal((await plan(0)).recommended, 0);
  await call(null, 'edge', { url: url + '/later' }, /binding required/);
  await call(null, 'edge', { url: url + '/later', _cu: '0'.repeat(32) }, /session ended/);
  assert(!indicatorIsUp() && visits === 0);
  pass('reject unbound and forged starts');
  await pairReady();
  const begin = Date.now();
  const [a, b] = await Promise.all([call('one', 'edge', { url: url + '/alpha' }), call('two', 'chrome', { url: url + '/beta' })]);
  assert.match(a, /TREE alpha/);
  assert.match(b, /TREE beta/);
  assert.match(a, /Agent A \| edge/);
  assert.match(b, /Agent B \| chrome/);
  assert(Date.now() - begin >= 3000 && indicatorOwner() === owner && indicatorMode().startsWith('background team:'));
  assert.equal(remaining().filter(file => file.includes('-web-')).length, 2);
  assert.equal(await status(), 'A edge ready navigate\nB chrome ready navigate');
  assert.equal((await plan(7)).recommended, 0);
  pass('two simultaneous HTTP requests, distinct profiles and redacted status');
  const one = controls(a);
  const two = controls(b);
  await call('one', 'tree', { target: two.target }, /does not belong/);
  await call('one', 'append', { ...two, value: 'wrong' }, /does not belong/);
  await call(null, 'stop', {}, /binding required/);
  await assert.rejects(call('three', 'edge', { url }), /isolated browsers are busy/);
  await assert.rejects(call('three', 'edge_tab', { url }), /another OpenCode/);
  await assert.rejects(call('three', 'stop'), /another OpenCode/);
  await assert.rejects(call('one', 'bind', { pid: 1 }), /switching modes/);
  pass('reject foreign targets, third browser, native actions and shared tabs');
  await call('one', 'inspect', { ...one, ref: two.ref }, /foreign or stale/);
  assert.match(await status(), /A edge error inspect/);
  assert.doesNotMatch(await call('one', 'inspect', one), /Agent A/);
  assert.match(await status(), /A edge ready inspect/);
  pass('show failed actions until recovery and omit repeated session banners');
  const held = await holdStatus();
  await Promise.all([call('one', 'append', { ...one, value: ' Alice' }, null, true),
    call('two', 'append', { ...two, value: ' Bob' }, null, true)]);
  assert.equal(await held.exited, 0);
  const changed = await call('one', 'inspect', one);
  assert.equal(JSON.parse(changed.split('\n')[0]).value, 'Draft Alice');
  pass('recover from a 350 ms Windows status file lock without duplicating text');
  const frame = /FRAME (\w+)/.exec(await call('one', 'capture', { target: one.target }))[1];
  const [, x, y] = /Button "Save draft" @(\d+),(\d+)/.exec(a);
  const ref = /\[([^\]]+)\] Button "Save draft"/.exec(b)[1];
  await Promise.all([
    call('one', 'click', { target: one.target, frame, x: Number(x), y: Number(y) }, null, true),
    call('two', 'invoke', { target: two.target, ref }, null, true),
  ]);
  assert.match(await call('one', 'tree', { target: one.target }), /Button "Saved"/);
  assert.match(await call('two', 'tree', { target: two.target }), /Button "Saved"/);
  pass('show two local field highlights and both click previews without sharing images with the model');
  assert.match(await call('one', 'inspect', one), /Draft Alice/);
  const verify = async () => assert.match(await call('two', 'inspect', two), /Draft Bob/);
  await verify();
  assert.match(await call('one', 'stop'), /STOPPED agent A/);
  await verify();
  assert.equal(await status(), 'B chrome ready inspect');
  pass('independent edits and owner-scoped stop');
  const cancelled = call('three', 'chrome', { url: url + '/later' }, /cancel|stopped|ended/);
  const requestId = client.count;
  await until(async () => (await status()).includes('A chrome starting'));
  await verify();
  cancel(requestId);
  await cancelled;
  assert.equal(visits, 0);
  await verify();
  pass('cancel A during countdown while B continues');
  const later = Date.now();
  const c = controls(await call('three', 'chrome', { url: url + '/later' }));
  assert(Date.now() - later >= 3000 && visits === 1 && c.target !== two.target);
  await call('three', 'tree', { target: one.target }, /does not belong/);
  pass('replacement gets a fresh countdown and cannot reuse an old target');
  const stalled = call('three', 'navigate', { target: c.target, url: url + '/slow' }, /cancel|closed|ended|stopped|disconnect|browser/);
  const navigation = client.count;
  await until(() => slow);
  assert.match(await status(), /A chrome busy navigate/);
  await verify();
  cancel(navigation);
  await stalled;
  await verify();
  pass('cancel a blocked navigation without cancelling its sibling');
  await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'two' } } });
  await until(() => !indicatorIsUp() && !indicatorMode() && !remaining().length);
  assert.equal(await status(), 'No isolated agents active');
  pass('last idle event removes both profiles, bindings and indicator');
  await pairReady();
  await Promise.all(['one', 'two'].map(id => call(id, 'edge', { url: url + '/later' })));
  assert(!requestIndicatorStop('opencode:foreign') && indicatorOwner() === owner);
  assert(requestIndicatorStop(owner));
  await until(() => !indicatorIsUp() && !indicatorMode() && !remaining().length);
  assert.equal(await status(), 'No isolated agents active');
  pass('one owner-bound indicator stop retires both browsers');
  observer.stdin.end('stop\n');
  report.monitor = JSON.parse((await readings.next()).value);
  assert(report.monitor.samples > 100);
  assert.equal(report.monitor.clipboardChanges, 0, 'clipboard sequence changed during the test');
  assert.equal(report.monitor.foregroundChanges, 0, 'foreground changed during the test');
  pass('foreground and clipboard remain unchanged');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  save();
  if (!observer.stdin.writableEnded) observer.stdin.end('stop\n');
  await client.close();
  http.closeAllConnections();
  http.close();
}
