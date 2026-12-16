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
let arrivals = 0;
let loading;
let imageRequest;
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
      '<a href="https://example.org/" target="_blank">External</a><a href="/detail" target="other">Popup</a>' +
      '<a href="javascript:window.open(&quot;//example.org/&quot;)">Offsite</a>' +
      '<a href="javascript:window.open(destination)">Computed</a>' +
      '<a href="#" onclick="window.mixedRan=true;window.open(&quot;/detail&quot;)">Mixed</a>' +
      '<button type="button" id="route" onclick="location.assign(&quot;/route&quot;)">Route</button>' +
      '<a role="link" data-href="/route">In app</a>' +
      '<script>navigation.addEventListener("navigate",e=>{if(new URL(e.destination.url).pathname==="/route")' +
      'e.intercept({handler:async()=>{document.title="Routed";window.routed=true}})})</script>' +
      '<a href="/detail" download>File</a><a href="mailto:test@example.org">Mail</a>' +
      '<a href="detail" id="changed">Changed</a><a href="#section">Jump</a>' +
      '<h2 id="section">Section</h2><button type="button" onclick="window.location.href=&quot;/detail?sample=1&quot;">Details</button>');
  }
  if (request.url === '/detail?sample=1' && request.headers.cookie === 'trial=' + session) {
    arrivals++;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end('<!doctype html><title>Details</title><input aria-label="Note" value="New">' +
      '<a href="/final" target="_blank">Final</a><img src="/waiting-image" width="1" height="1">');
  }
  if (request.url === '/waiting-image') {
    imageRequest = response;
    return;
  }
  if (request.url === '/final' && request.headers.cookie === 'trial=' + session) {
    arrivals++;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end('<!doctype html><title>Final</title><input aria-label="Note" value="Last"><a href="/slow">Slow</a>');
  }
  if (request.url === '/slow' && request.headers.cookie === 'trial=' + session) {
    loading = response;
    return;
  }
  if (request.url === '/redirect') {
    response.writeHead(302, { Location: '/unexpected' });
    return response.end();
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
  function ref(pattern, source = tree) {
    const line = source.split('\n').find(row => pattern.test(row));
    assert(line, 'missing ' + pattern);
    return /\[([^\]]+)\]/.exec(line)[1];
  }
  const inspect = async ref => JSON.parse(await bg('inspect', { ref }));
  async function follow(pattern, source = tree) {
    const next = await bg('follow', { ref: ref(pattern, source) });
    assert(next.startsWith('TARGET ' + target + '\nFOLLOWED\nTREE '), 'expected a fresh tree with the same session target');
    assert.equal(indicatorMode(), 'background ' + target);
    assert.equal(indicatorOwner(), owner);
    return next;
  }
  return { tree, bg, ref, inspect, follow };
}

async function stillHidden(page) {
  assert(await page.read('document.hidden && !document.hasFocus() && window.fixtureFocus === 0'));
  assert(await fixture.unchanged(), 'a tab became active or a new tab opened');
}

try {
  assert.equal((await readings.next()).value, 'READY');
  report.browserVersion = await fixture.open();
  const account = await share(local + '/');
  assert(authenticated && await account.read('document.title==="Signed in"'));
  await call({ action, url: 'https://wrong.example.org' }, /no matching share/);
  assert(!indicatorIsUp());
  pass('reject an active tab and a different origin before control starts');
  const { tree, bg, ref, inspect, follow } = await start(account);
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
  const updated = await bg('tree');
  assert(updated.includes('Done'));
  await stillHidden(account);
  for (const [pattern, error] of [[/Hyperlink "External"/, /shared origin/], [/Hyperlink "Mail"/, /shared origin/],
    [/Hyperlink "Offsite"/, /shared origin/], [/Hyperlink "Mixed"/, /without running/],
    [/Hyperlink "Computed"/, /without running/],
    [/Hyperlink "Popup"/, /popups/], [/Hyperlink "File"/, /downloads/]]) {
    await bg('follow', { ref: ref(pattern, updated) }, error);
  }
  const changed = ref(/Hyperlink "Changed"/, updated);
  await account.read('document.getElementById("changed").href="/final"');
  await bg('follow', { ref: changed }, /stale/);
  await bg('follow', { ref: note }, /visible hyperlink/);
  const route = ref(/Hyperlink "Route"/, updated);
  await bg('invoke', { ref: route }, /use follow/);
  await account.read('document.getElementById("route").setAttribute("onclick","location.href=\u0027/final\u0027")');
  await bg('follow', { ref: route }, /stale/);
  assert(await account.read('!window.mixedRan && !window.routed'));
  assert.equal(arrivals, 0);
  await stillHidden(account);
  pass('refuse computed, mixed, changed, external, named, download and non-link routes without opening tabs');
  const section = await follow(/Hyperlink "Jump"/, updated);
  assert(await account.read('location.hash==="#section"'));
  await bg('inspect', { ref: note }, /stale/);
  await stillHidden(account);
  pass('follow a fragment and invalidate old refs without switching tabs');
  const routed = await follow(/Hyperlink "In app"/, section);
  assert(routed.includes('TREE Routed') && await account.read('window.routed && location.pathname==="/route"'));
  await bg('inspect', { ref: ref(/Hyperlink "Details"/, section) }, /stale/);
  await stillHidden(account);
  pass('follow a browser Navigation API route and invalidate refs in the retained document');
  const details = await follow(/Hyperlink "Details"/, routed);
  assert(details.includes('TREE Details') && !details.includes('sample=1'));
  await until(() => !!imageRequest, 'slow image request');
  assert(await account.read('document.readyState==="interactive"'));
  assert.equal(arrivals, 1);
  await bg('inspect', { ref: ref(/Edit "Note"/, section) }, /stale/);
  const fresh = ref(/Edit "Note"/, details);
  assert.equal((await inspect(fresh)).value, 'New');
  await bg('append', { ref: fresh, value: ' checked' });
  assert.equal((await inspect(fresh)).value, 'New checked');
  imageRequest.writeHead(204);
  imageRequest.end();
  await stillHidden(account);
  const finalPage = await follow(/Hyperlink "Final"/, details);
  assert.equal((await inspect(ref(/Edit "Note"/, finalPage))).value, 'Last');
  assert.equal(arrivals, 2);
  await stillHidden(account);
  pass('follow an inline location and a _blank link on one authenticated grant while an image is pending');
  await activate(account.targetId);
  await until(() => !indicatorIsUp() && !indicatorMode(), 'automatic stop');
  await bg('append', { ref: note, value: 'forbidden' }, /unknown browser session|ended/);
  assert(await account.read('document.querySelector("input").value==="Last"'));
  pass('return to the tab to revoke access and reject a stale session');
  await share(local + '/', account);
  const pending = call({ action, url: local }, /no matching share|shared tab changed|tab sharing ended/);
  await until(() => indicatorMode().startsWith('background ' + action + ':'), 'countdown');
  await activate(account.targetId);
  await pending;
  await until(() => !indicatorIsUp() && !indicatorMode(), 'countdown cancellation');
  assert(await account.read('document.querySelector("input").value==="Last"'));
  pass('revoke during countdown before the first page read');
  await share(local + '/', account);
  const interrupted = await start(account);
  const inflight = interrupted.bg('follow', { ref: interrupted.ref(/Hyperlink "Slow"/) }, /ended|closed/);
  await until(() => !!loading, 'in-flight navigation');
  await activate(account.targetId);
  await inflight;
  await until(() => !indicatorIsUp() && !indicatorMode(), 'release during navigation');
  loading.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  loading.end('<!doctype html><title>Slow</title><a href="/redirect">Redirect</a>');
  await until(() => account.read('document.title==="Slow"'), 'original browser request to finish');
  await interrupted.bg('tree', {}, /unknown browser session|ended/);
  pass('revoke access while a page loads and keep it revoked after the response');
  await share(local + '/', account);
  const redirected = await start(account);
  await redirected.bg('follow', { ref: redirected.ref(/Hyperlink "Redirect"/) }, /ended|closed/);
  await until(() => !indicatorIsUp() && !indicatorMode(), 'redirect stop');
  await stillHidden(account);
  pass('release the share if a link redirects to an unexpected page');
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
    const index = await form.follow(/Hyperlink "Return to index"/, await form.bg('tree'));
    assert(index.includes('TREE Index of Available Pages'));
    assert(await selenium.read('location.pathname.endsWith("/index.html")'));
    await stop();
    await until(async () => await fixture.badge() === '', 'toolbar stop');
    await stillHidden(selenium);
    pass('selenium.dev edit, verify, restore and follow Return to index without submitting the form');
    const clicks = await share('https://www.selenium.dev/selenium/web/clicks.html');
    const routes = await start(clicks);
    const xhtml = await routes.follow(/Hyperlink "I open a window with javascript"/);
    assert(xhtml.includes('TREE XHTML Test Page') && await clicks.read('location.pathname.endsWith("/xhtmlTest.html")'));
    await stillHidden(clicks);
    const frames = await routes.follow(/Hyperlink "Create a new anonymous window"/, xhtml);
    assert(frames.includes('TREE This page has iframes') && await clicks.read('location.pathname.endsWith("/iframes.html")'));
    await stillHidden(clicks);
    await stop();
    pass('selenium.dev follow javascript:window.open then target=_blank on one grant in the original tab');
    const site = await share('https://the-internet.herokuapp.com/');
    const check = await start(site);
    const boxes = await check.follow(/Hyperlink "Checkboxes"/);
    assert(await site.read('location.pathname==="/checkboxes"'));
    const box = check.ref(/CheckBox /, boxes);
    const initial = (await check.inspect(box)).toggle;
    assert.equal(initial, 'Off');
    await check.bg('toggle', { ref: box });
    assert.equal((await check.inspect(box)).toggle, 'On');
    assert(await site.read('document.querySelector("input").checked'));
    await check.bg('toggle', { ref: box });
    assert.equal((await check.inspect(box)).toggle, initial);
    await stop();
    await stillHidden(site);
    pass('the-internet.herokuapp.com follow Checkboxes, toggle, verify and restore without activation');
    const windows = await share('https://the-internet.herokuapp.com/windows');
    const links = await start(windows);
    const result = await links.follow(/Hyperlink "Click Here"/);
    assert(result.includes('TREE New Window') && await windows.read('location.pathname==="/windows/new"'));
    await stillHidden(windows);
    await stop();
    pass('the-internet.herokuapp.com open New Window in the shared tab without creating another tab');
    const books = await share('https://books.toscrape.com/');
    const catalog = await start(books);
    const travel = await catalog.follow(/Hyperlink "Travel"/);
    assert(await books.read('document.querySelector("h1").textContent.trim()==="Travel"'));
    await stillHidden(books);
    const product = await catalog.follow(/Hyperlink "It.s Only the Himalayas"/, travel);
    assert(product.includes('Himalayas'));
    assert(await books.read('document.querySelector("h1").textContent.includes("Himalayas")'));
    await stillHidden(books);
    await stop();
    pass('books.toscrape.com open the Travel category and a book page in one shared tab');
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
