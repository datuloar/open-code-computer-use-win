import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { indicatorIsUp, indicatorOwner, indicatorMode, brokerIsUp, humanStopSeconds, powershell, root,
  requestIndicatorStop, sleep } from '../src/backend.js';
import { sourceFingerprint } from '../src/selftest.js';

assert.equal(process.platform, 'win32');
assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
const app = process.argv[2] ?? 'edge';
assert(['edge', 'chrome'].includes(app));
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-browser-test-'));
console.log('Browser report folder', folder);
const report = { version: JSON.parse(readFileSync(join(root, 'package.json'))).version,
  sourceSha256: sourceFingerprint(root), app, status: 'running', checks: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
const profiles = () => readdirSync(tmpdir()).filter(file => file.startsWith('opencode-cu-web-'));
const existing = new Set(profiles());
const remaining = () => profiles().filter(file => !existing.has(file));
save();
function pass(name) {
  assert(!Number.isFinite(humanStopSeconds()), 'physical ESC interrupted the check');
  report.checks.push(name);
  console.log('PASS', name);
  save();
}
const html = [
  '<!doctype html><meta charset="utf-8"><title>OpenCode browser check</title>',
  '<label>Note <input aria-label="Note" value="Draft"></label>',
  '<input type="password" aria-label="Password" value="test-private-field">',
  '<button id="check">Check note</button><button id="counter" style="width:160px;height:60px">Count</button>',
  '<input type="checkbox" aria-label="Enabled"><button id="stale">Change note</button>',
  '<select aria-label="Color"><option>Green</option><option>Red</option><option disabled>Locked</option></select>',
  '<h2 id="permissions">Waiting</h2><script>',
  'const note=document.querySelector("input");',
  'check.onclick=()=>check.textContent="Result "+note.value;',
  'counter.onclick=()=>counter.textContent="Counted";',
  'stale.onclick=()=>note.value="Changed by page";',
  'Promise.all(["clipboard-read","clipboard-write"].map(name=>navigator.permissions.query({name})))',
  '.then(entries=>document.getElementById("permissions").textContent=entries.map(e=>e.state).join(" "));',
  '</script>',
].join('');
let slow;
const startedSlow = new Promise(resolve => { slow = resolve; });
const http = createServer((request, response) => {
  if (request.url === '/slow') { slow(); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(html);
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + http.address().port + '/';
const owner = 'web-test:' + randomUUID();
const server = spawn(process.execPath, [join(root, 'opencode/mcp.js')], {
  env: { ...process.env, OPENCODE_CU_OWNER: owner, OPENCODE_CU_BACKGROUND_ONLY: '1', OPENCODE_CU_ANNOUNCE_SECONDS: '5' },
  windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
});
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
let id = 0;
async function tool(name, args, refuse) {
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
  let timer;
  try {
    const response = await Promise.race([lines.next(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('MCP request timeout')), 55000);
    })]);
    const msg = JSON.parse(response.value);
    assert.equal(msg.id, id);
    const text = msg.result.content[0].text;
    assert.equal(Boolean(msg.result.isError), Boolean(refuse), text);
    if (refuse) assert.match(text, refuse);
    return { text, data: msg.result.content[1]?.data };
  } finally { clearTimeout(timer); }
}
const observer = spawn(powershell(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'test', 'focus-monitor.ps1')],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
const readings = createInterface({ input: observer.stdout })[Symbol.asyncIterator]();

try {
  assert.equal((await readings.next()).value, 'READY');
  await tool('background', { action: app, url: 'file:///test' }, /HTTP/);
  assert(!indicatorIsUp());
  const start = Date.now();
  const { text } = await tool('background', { action: app, url });
  const target = /^TARGET (\S+)/.exec(text)?.[1];
  assert(target?.startsWith(app + ':'), text);
  assert.equal(remaining().length, 1);
  assert(Date.now() - start >= 5000 && indicatorOwner() === owner && indicatorMode() === 'background ' + target);
  pass('start an isolated browser with a five-second gate');
  const bg = (action, extra = {}, refuse) => tool('background', { action, target, ...extra }, refuse);
  const tree = async () => (await bg('tree')).text;
  const row = (source, name) => {
    const line = source.split('\n').find(l => l.includes('"' + name + '"'));
    assert(line, 'missing ' + name + ' in ' + source);
    return { ref: /\[([^\]]+)\]/.exec(line)[1], xy: /@(\d+),(\d+)/.exec(line) };
  };
  const page = await tree();
  assert(!page.includes('test-private-field'));
  assert(page.includes('denied denied'), page);
  const note = row(page, 'Note').ref;
  const secret = row(page, 'Password').ref;
  const inspect = async ref => JSON.parse((await bg('inspect', { ref })).text);
  assert.equal((await inspect(secret)).valueStatus, 'protected');
  await bg('set', { ref: secret, value: 'blocked' }, /protected/);
  await bg('tree', { target: app + ':' + '0'.repeat(32) }, /blocked/);
  pass('deny clipboard permissions, password access and another session');
  assert.equal((await inspect(note)).value, 'Draft');
  await bg('append', { ref: note, value: ' Бета 42' });
  assert.equal((await inspect(note)).value, 'Draft Бета 42');
  await bg('invoke', { ref: row(page, 'Check note').ref });
  assert((await tree()).includes('Result Draft Бета 42'));
  pass('verify a Unicode edit and a button result on the local page');
  const beforeFrame = await bg('capture');
  assert(Buffer.from(beforeFrame.data, 'base64').subarray(1, 4).toString() === 'PNG');
  const frame = beforeFrame.text.split(' ')[1];
  const [, x, y] = row(await tree(), 'Count').xy;
  await bg('click', { frame, x: Number(x), y: Number(y) });
  assert((await tree()).includes('Counted'));
  await bg('click', { frame, x: Number(x), y: Number(y) }, /stale browser frame/);
  pass('click a current window frame and refuse stale pixels');
  const toggle = row(await tree(), 'Enabled').ref;
  await bg('toggle', { ref: toggle });
  assert.equal((await inspect(toggle)).toggle, 'On');
  const list = row(await tree(), 'Color').ref;
  await bg('select', { ref: list, value: 'Locked' }, /enabled option/);
  await bg('select', { ref: list, value: 'Red' });
  assert.equal((await inspect(list)).value, 'Red');
  pass('select by exact option label and reject a disabled option');
  await bg('invoke', { ref: row(await tree(), 'Change note').ref });
  await bg('set', { ref: note, value: 'do not overwrite' }, /field changed/);
  assert.equal((await inspect(note)).value, 'Changed by page');
  await bg('navigate', { url: url + 'next' });
  await bg('inspect', { ref: note }, /stale/);
  pass('verify toggle, preserve a concurrent edit and invalidate previous document refs');
  await tool('indicator', { action: 'stop' });
  await sleep(350);
  assert(!indicatorIsUp() && !indicatorMode());
  assert.equal(remaining().length, 0);
  await bg('tree', {}, /unknown browser session/);
  pass('stop and retire the isolated target');
  const cancelled = tool('background', { action: app, url: url + 'slow' }, /cancel|stopp|closed/i);
  const signal = await Promise.race([startedSlow.then(() => true), cancelled.then(() => false, () => false),
    new Promise(resolve => setTimeout(resolve, 25000, false).unref())]);
  assert(signal, 'the second, isolated navigation must start');
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } }) + '\n');
  await cancelled;
  for (let attempt = 0; attempt < 60 && (indicatorIsUp() || remaining().length); attempt++) await sleep(100);
  assert(!indicatorIsUp() && !indicatorMode());
  assert.equal(remaining().length, 0);
  pass('cancel an in-flight browser navigation and verify profile cleanup');
  observer.stdin.end('stop\n');
  report.monitor = JSON.parse((await readings.next()).value);
  assert(report.monitor.samples > 100);
  assert.equal(report.monitor.clipboardChanges, 0, 'clipboard sequence changed during the test');
  assert.equal(report.monitor.foregroundChanges, 0, 'the foreground window changed during the test');
  pass('foreground window and clipboard sequence remain stable');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  save();
  requestIndicatorStop(owner);
  server.stdin.end();
  if (!observer.stdin.writableEnded) observer.stdin.end();
  http.closeAllConnections();
  http.close();
  if (server.exitCode === null) await new Promise(resolve => server.once('exit', resolve));
}
