import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, indicatorMode, root, sleep } from '../src/backend.js';

const separate = process.argv.includes('--separate');
const mac = process.platform === 'darwin';
const healthy = () => assert(!Number.isFinite(humanStopSeconds()), 'Physical stop');
assert(mac || process.platform === 'win32');
assert(!indicatorIsUp() && !brokerIsUp(), 'Desktop in use');
healthy();
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-team-test-'));
console.log('Team report', folder);
const report = { separate, checks: [], status: 'running' };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2));
function pass(check) {
  healthy();
  report.checks.push(check);
  console.log('PASS', check);
  save();
}
save();
const files = () => readdirSync(tmpdir()).filter(file => /^opencode-cu(-web-|\.(team-|lease-))/.test(file));
const baseline = new Set(files());
const leftovers = () => files().filter(file => !baseline.has(file));
const key = randomBytes(32).toString('hex');
const clients = [];
function connect() {
  const env = { ...process.env, OPENCODE_CU_MAX_BROWSERS: '2', OPENCODE_CU_PREVIEW: 'actions' };
  delete env.OPENCODE_CU_ANNOUNCE_SECONDS;
  if (separate) env.OPENCODE_CU_TEAM_KEY = key;
  else delete env.OPENCODE_CU_TEAM_KEY;
  const child = spawn(process.execPath, [join(root, 'opencode/mcp.js'), '--team'],
    { env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const replies = new Map();
  let id = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    const msg = JSON.parse(line);
    replies.get(msg.id)?.(msg);
  });
  const send = data => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  function request(method, params) {
    const number = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timed out ' + method)), 45000);
      replies.set(number, msg => {
        replies.delete(number);
        clearTimeout(timer);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      send({ id: number, method, params });
    });
  }
  const client = {
    async init() {
      const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'team-test', version: '1' } });
      assert.equal(init.serverInfo.name, 'computer-team');
      send({ method: 'notifications/initialized' });
      assert.deepEqual((await request('tools/list')).tools.map(t => t.name).sort(), ['background','indicator','session']);
    },
    async call(action, args = {}, refusal) {
      const name = ['open','close'].includes(action) ? 'session' : action === 'stop' ? 'indicator' : 'background';
      const result = await request('tools/call', { name, arguments: { action, ...args } });
      const text = result.content.map(part => part.text).join('\n');
      assert.equal(Boolean(result.isError), Boolean(refusal), text);
      if (refusal) assert.match(text, refusal);
      return text;
    },
    get id() { return id; },
    cancel: requestId => send({ method: 'notifications/cancelled', params: { requestId } }),
    async close() {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 8000);
      const code = await exited;
      clearTimeout(timer);
      assert.equal(code, 0);
    },
  };
  clients.push(client);
  return client;
}
async function until(predicate) {
  const deadline = Date.now() + 15000;
  do {
    healthy();
    if (await predicate()) return;
    await sleep(100);
  } while (Date.now() < deadline);
  throw Error('Condition timed out');
}
const waiting = new Map();
let slow = false;
let unexpected = 0;
const http = createServer((req, res) => {
  if (req.url === '/slow') { slow = true; return; }
  if (req.url === '/forbidden') unexpected++;
  if (!['/a','/b'].includes(req.url)) return res.writeHead(404).end();
  waiting.set(req.url, res);
  if (waiting.size === 2) for (const [path, reply] of waiting) {
    reply.writeHead(200, { 'Content-Type': 'text/html' });
    reply.end('<title>Page ' + path + '</title><input aria-label="Note" value="Draft"><button onclick="this.textContent=\'Done\'">Save</button>');
  }
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + http.address().port;
try {
  const a = connect(), b = separate ? connect() : a;
  await Promise.all(clients.map(c => c.init()));
  const capacity = async () => JSON.parse(await a.call('capacity', { jobs: 5 }));
  await until(async () => (await capacity()).recommended === 2);
  const first = JSON.parse(await a.call('open')), second = JSON.parse(await b.call('open'));
  assert.notEqual(first.session, second.session);
  if (separate) await b.call('stop', first, /Unknown/);
  await a.call('stop', {}, /session/);
  await a.call('bind', { pid: 1 }, /action|argument/);
  pass('discover limited tools, recommend two workers and refuse an unscoped stop');
  const start = Date.now();
  const opening = a.call('edge', { ...first, url: url + '/a', resource: 'form-a' });
  await until(async () => /starting|countdown/.test(await b.call('sessions')));
  await b.call('chrome', { ...second, url: url + '/forbidden', resource: 'form-a' }, /resource/i);
  const other = JSON.parse(await b.call('open'));
  const pages = await Promise.all([opening, b.call('chrome', { ...other, url: url + '/b', resource: 'form-b' })]);
  report.elapsedMs = Date.now() - start;
  assert(report.elapsedMs >= 3000 && !unexpected);
  assert.equal(leftovers().filter(file => file.includes('-web-')).length, 2);
  if (!mac) assert(indicatorMode().startsWith('background team:'));
  assert.equal((await capacity()).additional, 0);
  const progress = await b.call('sessions');
  assert(![url, first.session, other.session, 'form-a', 'form-b'].some(value => progress.includes(value)));
  assert(progress.includes('A') && progress.includes('B'));
  pass('three-second default, resource conflict, simultaneous HTTP barrier, two profiles and private status');
  const fields = (page, token) => {
    const raw = mac ? JSON.parse(page) : null;
    const tree = mac ? raw.text : page;
    return { ...token, target: mac ? raw.target : /^TARGET (\S+)/.exec(tree)[1],
      ref: /\[([^\]]+)\] Edit /.exec(tree)?.[1] };
  };
  const one = fields(pages[0], first), two = fields(pages[1], other);
  assert(one.ref && two.ref && one.target !== two.target);
  await a.call('append', { ...one, target: two.target, value: 'wrong' }, /belong|unknown/i);
  await Promise.all([a.call('append', { ...one, value: ' Alice' }), b.call('append', { ...two, value: ' Bob' })]);
  assert.match(await a.call('inspect', one), /Draft Alice/);
  const verify = async () => assert.match(await b.call('inspect', two), /Draft Bob/);
  await verify();
  pass('refuse a crossed target and verify concurrent edits');
  const stalled = a.call('navigate', { ...first, target: one.target, url: url + '/slow' }, /abort|cancel|stopped|closed|disconnect|browser/i);
  const requestId = a.id;
  await until(() => slow);
  await verify();
  a.cancel(requestId);
  await stalled;
  await a.call('tree', { ...first, target: one.target }, /expired|Unknown/);
  await verify();
  pass('cancel blocked navigation and retire only its token');
  const next = JSON.parse(await a.call('open'));
  const cancelled = a.call('edge', { ...next, url: url + '/forbidden', resource: 'form-a' }, /abort|cancel|stopped|closed|disconnect|browser/i);
  await until(async () => /starting|countdown/.test(await b.call('sessions')));
  await a.call('stop', next);
  await cancelled;
  assert.equal(unexpected, 0);
  if (separate) await a.close();
  await verify();
  pass('reuse a resource and stop a countdown without touching the other browser');
  await b.close();
  await until(() => !indicatorIsUp() && !leftovers().length);
  pass('disconnect removes the remaining profile, leases and indicator');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  await Promise.allSettled(clients.map(client => client.close()));
  http.closeAllConnections();
  http.close();
  save();
}
