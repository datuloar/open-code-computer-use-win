import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { sourceFingerprint } from '../src/selftest.js';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, indicatorOwner, indicatorMode, requestIndicatorStop, root, sleep } from '../src/backend.js';

assert.equal(process.platform, 'win32');
assert.ok(!indicatorIsUp() && !brokerIsUp(), 'finish the active session first');
assert.ok(!Number.isFinite(humanStopSeconds()), 'physical ESC stopped control');
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-background-'));
console.log('Background report folder', folder);
const owner = 'background-test:' + randomUUID();
const fixtures = [];
const report = { version: JSON.parse(readFileSync(join(root, 'package.json'))).version, sourceSha256: sourceFingerprint(root),
  status: 'running', checks: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
save();
function pass(name) {
  assert.ok(!Number.isFinite(humanStopSeconds()), 'physical ESC stopped the test');
  report.checks.push(name);
  save();
  console.log('PASS', name);
}

async function until(test, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    await sleep(60);
  }
  throw new Error('test fixture timed out');
}

async function foreground(send) {
  const state = await send('window-state');
  return state.focused && state.foreground;
}

async function fixture(companion = false, pane) {
  const dir = mkdtempSync(join(folder, companion ? 'foreground-' : 'target-'));
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'test', 'desktop-fixture.ps1'),
    dir, ...(pane ? ['-Pane', pane] : []), ...(companion ? ['-Companion'] : ['-BackgroundFixture'])], { windowsHide: true, stdio: 'ignore' });
  fixtures.push({ child, dir });
  await until(() => existsSync(join(dir, 'ready.json')));
  const info = JSON.parse(readFileSync(join(dir, 'ready.json')));
  assert.equal(info.pid, child.pid);
  let id = 0;
  async function send(action) {
    writeFileSync(join(dir, 'request.tmp'), JSON.stringify({ action, id: ++id }));
    renameSync(join(dir, 'request.tmp'), join(dir, 'request.json'));
    let response;
    await until(() => {
      try { response = JSON.parse(readFileSync(join(dir, 'response.json'))); }
      catch { return false; }
      return response.id === id;
    });
    assert.ok(!response.error, response.error);
    return response;
  }
  const interactive = process.argv.includes('--interactive');
  if (pane && pane !== 'Touch' && !companion) return { ...info, send, dir };
  if (process.argv.includes('--prepare-focus') && !await foreground(send)) {
    const env = { ...process.env, OPENCODE_CU_OWNER: owner, OPENCODE_CU_FIXTURE_PID: String(child.pid) };
    const prepare = (...args) => promisify(execFile)(process.execPath, [join(root, 'src/cli.js'), ...args],
      { env, windowsHide: true, timeout: 35000 });
    try {
      await prepare('overlay', '--announce', '3');
      assert.equal(child.exitCode, null);
      await prepare('focus', String(child.pid));
    } finally { await prepare('overlay', '--stop'); }
  }
  if (interactive) console.log('If Windows leaves the test window inactive, select its title bar once:', info.title);
  await until(() => foreground(send), interactive ? 60000 : 12000)
    .catch(error => {
      if (error.message !== 'test fixture timed out') throw error;
      assert.fail('Windows did not grant foreground to the test fixture: ' + (companion ? 'companion' : 'target'));
    });
  return { ...info, send, dir };
}

let server;
async function single() {
  const touch = process.argv.includes('--touch');
  const app = await fixture(false, touch ? 'Touch' : undefined);
  server = spawn(process.execPath, [join(root, 'opencode/mcp.js')], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, OPENCODE_CU_OWNER: owner,
      OPENCODE_CU_FIXTURE_PID: String(app.pid), OPENCODE_CU_BACKGROUND_ONLY: '0', OPENCODE_CU_ANNOUNCE_SECONDS: touch ? '3' : '5' },
  });
  const reader = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function tool(name, args, refuse) {
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
    let timer;
    try {
      const result = await Promise.race([reader.next(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('MCP request timeout')), 35000);
      })]);
      const reply = JSON.parse(result.value);
      assert.equal(reply.id, id);
      const text = reply.result.content[0].text;
      assert.equal(Boolean(reply.result.isError), Boolean(refuse), text);
      if (refuse) assert.match(text, refuse);
      return { text, image: reply.result.content[1]?.data };
    } finally { clearTimeout(timer); }
  }
  const { text: tree } = await tool('background', { action: 'bind', pid: app.pid, window: app.title });
  const target = /^TARGET (\S+)/.exec(tree)?.[1];
  assert.ok(target, tree);
  const bg = (action, extra = {}, refuse) => tool('background', { action, target, ...extra }, refuse);
  if (touch) {
    const { x, y, width, height } = await app.send('surface');
    const before = await bg('capture');
    let frame = before.text.split(' ')[1];
    const spec = coords => [target, frame, ...coords].join(' ');
    const left = [x + 20, y + height - 20, x + Math.floor(width / 4), y + 20,
      x + Math.floor(width / 2) - 25, y + height - 20];
    const right = [x + Math.floor(width / 2) + 25, y + 24, x + width - 25, y + height - 25];
    await tool('touch_pair', { a: spec(left), b: spec(left) }, /separate boxes/);
    assert.deepEqual((await app.send('touch')).events, [0, 0, 0, 0]);
    assert.ok(!indicatorIsUp());
    const started = Date.now();
    await tool('indicator', { action: 'start' });
    if (process.argv.includes('--prepare-focus')) await tool('focus', { pid: app.pid });
    assert.ok(await foreground(app.send), 'test canvas needs focus before touch');
    frame = (await bg('capture')).text.split(' ')[1];
    await until(async () => {
      const current = (await bg('capture')).text.split(' ')[1];
      const stable = frame === current;
      frame = current;
      return stable;
    }, 3500);
    const a = spec(left), b = spec(right);
    const result = await tool('touch_pair', { a, b });
    assert.ok(Date.now() - started >= 2950);
    assert.match(result.text, /DELIVERED 2 contacts .*A CHANGED near path .*B CHANGED near path/);
    const { events } = await app.send('touch');
    const [starts, peak, moves, ends] = events;
    assert.deepEqual([starts, peak, ends], [2, 2, 2]);
    assert.ok(moves >= 2);
    report.contacts = { starts, peak, moves, ends };
    pass('one native surface received two concurrent pointer IDs and both releases');
    const after = await bg('capture');
    assert.notEqual(after.text.split(' ')[1], frame);
    writeFileSync(join(folder, 'touch.png'), Buffer.from(after.image, 'base64'));
    await tool('touch_pair', { a, b }, /touch window changed/);
    assert.deepEqual((await app.send('touch')).events, events);
    pass('overlapping paths and stale shared frames refused without another gesture');
    await app.send('one-pen');
    frame = (await bg('capture')).text.split(' ')[1];
    const yMid = y + Math.floor(height / 2);
    const partial = await tool('touch_pair', {
      a: spec([x + 25, yMid, x + Math.floor(width / 2) - 25, yMid]),
      b: spec([x + Math.floor(width / 2) + 25, yMid, x + width - 25, yMid]),
    });
    assert.match(partial.text, /A CHANGED near path .*B CHANGED elsewhere only 0\/\d+ samples.*STOP/);
    await bg('capture');
    await tool('indicator', { action: 'stop' });
    pass('ignored second contact reports no local change and warns the coordinator');
    return;
  }
  function ref(label, source = tree) {
    const row = source.split('\n').find((line) => line.includes('"' + label + '"') && !line.includes(' disabled'));
    const token = /\[(\d+-\d+-[a-f0-9]{16})\]/.exec(row)?.[1];
    assert.ok(token, 'missing ' + label + ' in ' + source);
    return token;
  }
  const edit = ref('Test editor');
  const button = ref('Test action');
  assert(await foreground(app.send), 'test fixture lost foreground before the refusal check');
  await bg('invoke', { ref: button }, /must stay in the background/);
  assert.ok(!indicatorIsUp());
  pass('reject a foreground target before starting control');

  const human = await fixture(true);
  const front = await human.send('window-state');
  const rear = await app.send('window-state');
  assert.deepEqual(front.bounds, rear.bounds);
  assert.equal(rear.focused, false);
  await human.send('track');
  const before = await human.send('activity');
  assert.ok(before.focused);
  const inspect = async (item) => JSON.parse((await bg('inspect', { ref: item })).text);
  assert.equal((await inspect(ref('Test password'))).valueStatus, 'protected');
  await bg('set', { ref: ref('Test password'), value: 'blocked' }, /protected/);
  await bg('set', { ref: ref('Test value'), value: 'blocked' }, /read-only/);
  await bg('invoke', { ref: ref('Copy') }, /clipboard operations/);
  assert.ok(!existsSync(join(app.dir, 'copy-attempt.txt')) && !indicatorIsUp());
  pass('reject a clipboard command before dispatch');
  await bg('tree', { target: target.slice(0, -1) + (target.endsWith('9') ? '8' : '9') }, /stale background/);
  assert.ok(!indicatorIsUp());
  pass('bind, read and refuse protected, read-only and stale targets without input');
  const picture = await bg('capture');
  assert.ok(picture.image && /^FRAME /.test(picture.text));
  writeFileSync(join(folder, 'background.png'), Buffer.from(picture.image, 'base64'));
  pass('capture the covered window through PrintWindow');
  const changed = bg('set', { ref: edit, value: 'do not overwrite' }, /input target changed/);
  await until(() => indicatorMode() === 'background ' + target);
  await app.send('edit-draft');
  await changed;
  assert.equal((await inspect(edit)).value, 'changed during countdown');
  await tool('indicator', { action: 'stop' });
  assert.ok(!indicatorIsUp() && !indicatorMode());
  pass('preserve a concurrent edit made during the countdown and stop explicitly');
  const initial = '  Данные "OpenCode" 😀  ';
  const start = Date.now();
  assert.match((await bg('set', { ref: edit, value: initial })).text, /VERIFIED set/);
  assert.ok(Date.now() - start >= 5000);
  assert.equal(indicatorOwner(), owner);
  assert.equal(indicatorMode(), 'background ' + target);
  assert.equal((await inspect(edit)).value, initial);
  await bg('append', { ref: edit, value: '-Quiet' });
  assert.equal(readFileSync(join(app.dir, 'text.txt'), 'utf8'), initial + '-Quiet');
  pass('set, append and read exact Unicode through a five-second gated session');
  const subject = ref('Test subject');
  await bg('set', { ref: subject, value: 'Draft' });
  assert.equal((await inspect(subject)).value, 'Draft');
  await bg('set', { ref: subject, value: '' });
  assert.equal((await inspect(subject)).value, '');
  pass('write and clear a single-line field with UI Automation readback');
  await tool('focus', { pid: app.pid }, /blocked during background/);
  await tool('type', { text: 'blocked', pid: app.pid }, /blocked during background/);
  await tool('screenshot', {}, /blocked during background/);
  await tool('indicator', { action: 'start', hide_cursor: true }, /blocked during background/);
  await bg('tree', { target: target + '0' }, /blocked during background/);
  pass('block foreground input, screen capture, cursor changes and rebinding');
  await bg('toggle', { ref: ref('Test toggle') });
  assert.equal((await inspect(ref('Test toggle'))).toggle, 'Off');
  pass('toggle a covered control and read its state');
  await bg('select', { ref: ref('Item Beta') });
  assert.equal((await inspect(ref('Item Beta'))).selected, true);
  await bg('select', { ref: ref('Item Alpha') });
  assert.equal((await inspect(ref('Item Alpha'))).selected, true);
  assert.equal((await inspect(ref('Item Beta'))).selected, false);
  pass('select two list rows without moving foreground focus');
  await bg('invoke', { ref: button });
  await until(() => existsSync(join(app.dir, 'clicked.txt')));
  pass('invoke a covered button in exactly one process');
  await bg('click', { frame: picture.text.split(' ')[1], x: 120, y: 120 }, /stale background frame/);
  const { x, y } = await app.send('surface');
  const frame = async () => (await bg('capture')).text.split(' ')[1];
  await bg('drag', { frame: await frame(), x, y, to_x: 32767, to_y: y }, /outside the captured window/);
  await bg('click', { frame: await frame(), x: 120, y: 120 }, /may take focus/);
  await bg('click', { frame: await frame(), x, y });
  await bg('drag', { frame: await frame(), x, y, to_x: x + 24, to_y: y });
  await bg('key', { ref: edit, value: 'Home' });
  assert.deepEqual((await app.send('surface')).counts, [2, 12, 2, 1]);
  pass('deliver window-local click, drag and navigation without global input');
  await app.send('move-button');
  await bg('invoke', { ref: button }, /stale control/);
  pass('reject stale pixels and stale element references');
  const after = await human.send('activity');
  assert.ok(after.clean && after.focused && after.ticks > before.ticks + 20);
  assert.equal(after.lost, 0);
  assert.equal(after.clipboard, before.clipboard);
  assert.deepEqual([after.x, after.y], [before.x, before.y]);
  assert.ok(!existsSync(join(human.dir, 'clicked.txt')));
  report.foregroundUpdates = after.ticks - before.ticks;
  pass('foreground typing simulation, focus, pointer and clipboard stay independent');
  assert.ok(indicatorIsUp());
  await human.send('yield-focus');
  await app.send('take-focus');
  await until(() => foreground(app.send));
  await until(() => !indicatorIsUp() && !indicatorMode());
  await bg('append', { ref: edit, value: 'forbidden' }, /must stay in the background/);
  pass('switching back to the target closes the gate');
  await tool('indicator', { action: 'stop' });
  assert.ok(!indicatorIsUp() && !indicatorMode());
  pass('stop removes the window binding');
}

try {
  if (process.argv.includes('--windows')) {
    const { windowsTest } = await import('./window-team-desktop.mjs');
    await windowsTest({ fixture, pass, report, folder });
  } else await single();
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  save();
  requestIndicatorStop(owner);
  server?.stdin.end();
  for (const { dir } of fixtures) writeFileSync(join(dir, 'stop'), 'stop');
  await sleep(600);
  for (const { child } of fixtures) if (child.exitCode === null) child.kill();
  if (server && server.exitCode === null) server.kill();
}
