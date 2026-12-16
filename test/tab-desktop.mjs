import { tabFixture } from './tab-fixture.mjs';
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
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-tab-test-'));
console.log('Tab report folder', folder);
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
const live = process.argv.includes('--live');
const session = randomUUID();
let authenticated = false;
const http = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(302, { 'Set-Cookie': 'trial=' + session + '; HttpOnly; SameSite=Strict; Path=/', Location: '/account' });
    return response.end();
  }
  if (request.url === '/account' && request.headers.cookie === 'trial=' + session) {
    authenticated = true;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end('<!doctype html><title>Signed in</title><input aria-label="Note" value="Draft">' +
      '<input type="password" aria-label="Secret" value="private-test"><input autocomplete="one-time-code" aria-label="Code" value="000000">' +
      '<button onclick="this.textContent=&quot;Wrong&quot;">Copy</button><button onclick="this.textContent=&quot;Done&quot;">Check</button>' +
      '<a href="https://example.org/" target="_blank">External</a>');
  }
  response.writeHead(404);
  response.end();
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const local = 'http://127.0.0.1:' + http.address().port;
const owner = 'tab-test:' + randomUUID();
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

const action = app + '_tab';
const call = async (args, refuse) => (await tool('background', args, refuse)).text;
const stop = () => tool('indicator', { action: 'stop' });
const fixture = tabFixture(app, async origin => {
  await call({ action, url: origin }, /no matching share/);
  assert(!indicatorIsUp());
});
const { share, activate, until } = fixture;

async function start(fixture) {
  const time = Date.now();
  const tree = await call({ action, url: fixture.origin });
  const target = /^TARGET (\S+)/.exec(tree)?.[1];
  assert(target?.startsWith(action + ':'));
  assert(Date.now() - time >= 5000 && indicatorOwner() === owner && indicatorMode() === 'background ' + target);
  const bg = (action, extra = {}, refuse) => call({ action, target, ...extra }, refuse);
  function ref(pattern) {
    const line = tree.split('\n').find(row => pattern.test(row));
    assert(line, 'missing ' + pattern);
    return /\[([^\]]+)\]/.exec(line)[1];
  }
  const inspect = async ref => JSON.parse(await bg('inspect', { ref }));
  return { tree, bg, ref, inspect };
}

async function stillHidden(fixture) {
  assert(await fixture.read('document.hidden && !document.hasFocus() && window.fixtureFocus === 0'));
}

try {
  assert.equal((await readings.next()).value, 'READY');
  report.browserVersion = await fixture.open();
  const account = await share(local + '/');
  assert(authenticated && await account.read('document.title==="Signed in"'));
  await call({ action, url: 'https://wrong.example.org' }, /no matching share/);
  assert(!indicatorIsUp());
  pass('reject an active tab and a different origin before control starts');
  const { tree, bg, ref, inspect } = await start(account);
  assert(tree.includes('Signed in') && !tree.includes('private-test') && !tree.includes('000000'));
  const note = ref(/Edit "Note"/);
  assert.equal((await inspect(note)).value, 'Draft');
  await bg('append', { ref: note, value: ' Проверено' });
  assert.equal((await inspect(note)).value, 'Draft Проверено');
  assert(await account.read('document.querySelector("input").value==="Draft Проверено"'));
  pass('append and verify Unicode in an existing tab with an HttpOnly test session after countdown');
  for (const protectedRef of [ref(/Edit "Secret"/), ref(/Edit "Code"/)]) {
    assert.equal((await inspect(protectedRef)).valueStatus, 'protected');
    await bg('set', { ref: protectedRef, value: 'blocked' }, /protected/);
  }
  await bg('invoke', { ref: ref(/Button "Copy"/) }, /clipboard/);
  await bg('invoke', { ref: ref(/Hyperlink "External"/) }, /navigation/);
  await bg('capture', {}, /shared tabs/);
  await bg('navigate', { url: local }, /shared tabs/);
  assert(await account.read('document.querySelector("button").textContent==="Copy"'));
  pass('block clipboard commands, password and code access, external links, navigation and screenshots');
  await bg('invoke', { ref: ref(/Button "Check"/) });
  assert((await bg('tree')).includes('Done'));
  await stillHidden(account);
  await activate(account.targetId);
  await until(() => !indicatorIsUp() && !indicatorMode(), 'automatic stop');
  await bg('append', { ref: note, value: 'forbidden' }, /unknown browser session|ended/);
  assert(await account.read('document.querySelector("input").value==="Draft Проверено"'));
  pass('return to the tab to revoke access and reject a stale session');
  await share(local + '/', account);
  const pending = call({ action, url: local }, /no matching share|shared tab changed|tab sharing ended/);
  await until(() => indicatorMode().startsWith('background ' + action + ':'), 'countdown');
  await activate(account.targetId);
  await pending;
  await until(() => !indicatorIsUp() && !indicatorMode(), 'countdown cancellation');
  assert(await account.read('document.querySelector("input").value==="Draft Проверено"'));
  pass('revoke during countdown before the first page read');
  if (live) {
    const selenium = await share('https://www.selenium.dev/selenium/web/web-form.html');
    const form = await start(selenium);
    const field = form.ref(/Edit "Text input/);
    const original = (await form.inspect(field)).value;
    assert.equal(original, '');
    await form.bg('set', { ref: field, value: 'OpenCode 42' });
    assert.equal((await form.inspect(field)).value, 'OpenCode 42');
    assert(await selenium.read('document.querySelector("[name=my-text]").value==="OpenCode 42"'));
    await form.bg('set', { ref: field, value: original });
    assert.equal((await form.inspect(field)).value, original);
    await form.bg('invoke', { ref: form.ref(/Button "Submit"/) }, /form submission/);
    await stop();
    await until(async () => await fixture.badge() === '', 'toolbar stop');
    await stillHidden(selenium);
    pass('selenium.dev web form edit, verify and restore without submission or tab activation');
    const site = await share('https://the-internet.herokuapp.com/checkboxes');
    const check = await start(site);
    const box = check.ref(/CheckBox /);
    const initial = (await check.inspect(box)).toggle;
    assert.equal(initial, 'Off');
    await check.bg('toggle', { ref: box });
    assert.equal((await check.inspect(box)).toggle, 'On');
    assert(await site.read('document.querySelector("input").checked'));
    await check.bg('toggle', { ref: box });
    assert.equal((await check.inspect(box)).toggle, initial);
    await stop();
    await stillHidden(site);
    pass('the-internet.herokuapp.com toggle, verify and restore in a second inactive site');
  }
  await fixture.close();
  assert.equal(remaining().length, 0);
  assert(!indicatorIsUp() && !indicatorMode());
  pass('explicit cleanup leaves no test profile or active indicator');
  observer.stdin.end('stop\n');
  report.monitor = JSON.parse((await readings.next()).value);
  assert(report.monitor.samples > 100);
  assert.equal(report.monitor.clipboardChanges, 0, 'clipboard sequence changed during the test');
  assert.equal(report.monitor.foregroundChanges, 0, 'foreground changed during the test');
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
  await fixture.close();
  if (!observer.stdin.writableEnded) observer.stdin.end();
  http.closeAllConnections();
  await new Promise(resolve => http.close(resolve));
  if (server.exitCode === null) await new Promise(resolve => server.once('exit', resolve));
}
