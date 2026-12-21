import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { backgroundActions, backgroundCli, backgroundImage, browserUrl, parseBackground } from '../src/background.js';
import { isInputTool, publishedTools } from '../src/mcp.js';
import { parseOverlayFlags as parseOverlay } from '../src/commands.js';
import { humanStopSeconds, indicatorIsUp, root } from '../src/backend.js';
import { ChromiumPipe, browserPath } from '../src/chromium-pipe.js';
import { BrowserSession } from '../src/browser-session.js';
import { previewEnabled, previewPacket } from '../src/browser-preview.js';
import { browserBudget, browserLimit } from '../src/browser-capacity.js';

test('browser capacity uses the tightest limit and never evicts existing sessions', () => {
  const capacity = options => browserBudget({ limit: 6, active: 0, starting: 0, busy: 0, threads: 16, freeGiB: 16, ...options });
  assert.equal(capacity({}).additional, 6);
  assert.equal(capacity({ threads: 4, active: 1 }).additional, 1);
  assert.equal(capacity({ limit: 3, active: 2 }).additional, 1);
  assert.equal(capacity({ busy: .91, active: 2 }).additional, 0);
  assert.equal(capacity({ freeGiB: 4, starting: 1, active: 1 }).additional, 1);
  assert.equal(capacity({ blocked: 'exclusive' }).additional, 0);
  assert.equal(capacity({ blocked: 'human stop' }).additional, 0);
  assert.equal(capacity({ freeGiB: 1, active: 4 }).active, 4);
  for (const n of [0, -1, 7, '2.5', 'auto']) assert.throws(() => browserLimit(n), /between/);
  assert.throws(() => parseBackground(['edge', '--url', 'https://example.org/', '--resource', 'bad key']), /resource/);
});

test('capacity recommends the smallest number of new browsers for the same number of rounds', () => {
  const budget = { threads: 16, freeGiB: 16, busy: 0, active: 0, starting: 0, limit: 6 };
  assert(!Object.hasOwn(browserBudget(budget), 'recommended'));
  assert.equal(browserBudget({ ...budget, jobs: 7 }).recommended, 4);
  assert.equal(browserBudget({ ...budget, jobs: 7, busy: .91 }).recommended, 0);
  assert.equal(browserBudget({ ...budget, jobs: 2, blocked: 'exclusive' }).recommended, 0);
  for (let active = 0; active <= 6; active++) {
    for (let jobs = 0; jobs <= 100; jobs++) {
      const { recommended, additional } = browserBudget({ ...budget, jobs, active });
      assert(recommended <= Math.min(jobs, additional));
      if (!jobs || !additional) assert.equal(recommended, 0);
      else {
        assert(recommended >= 1);
        const rounds = Math.ceil(jobs / additional);
        assert.equal(Math.ceil(jobs / recommended), rounds);
        assert((recommended - 1) * rounds < jobs);
      }
    }
  }
  assert(!parseBackground(['capacity', '--jobs', '0']).writes);
  for (const jobs of ['-1', '1.5', '2147483648']) assert.throws(() => parseBackground(['capacity', '--jobs', jobs]), /range/);
  assert.throws(() => parseBackground(['sessions', '--jobs', '1']), /unexpected/);
});

test('local previews honor mode, viewport bounds and exact coordinates without forwarding typed values', () => {
  const saved = process.env.OPENCODE_CU_PREVIEW;
  const data = Buffer.alloc(40).toString('base64');
  const task = { action: 'append', value: 'sample-contents' };
  const box = [40, 50, 200, 30];
  try {
    delete process.env.OPENCODE_CU_PREVIEW;
    for (const action of ['click', 'drag', 'invoke', 'toggle']) assert(previewEnabled(action));
    for (const action of ['tree', 'capture', 'navigate', 'inspect', 'append', 'key', 'follow']) assert(!previewEnabled(action));
    assert.equal(previewPacket(task, box, data), undefined);
    const click = previewPacket({ action: 'click', x: 41, y: 58 }, box, data);
    assert.equal(click.readInt32LE(8), 41);
    assert.equal(click.readInt32LE(12), 58);
    assert.equal(previewPacket({ action: 'drag', x: 41, y: 58, to_x: 1280, to_y: 1 }, box, data), undefined);
    process.env.OPENCODE_CU_PREVIEW = 'actions';
    const edit = previewPacket(task, box, data);
    assert.equal(edit.readInt32LE(8), 140);
    assert.equal(edit.readInt32LE(12), 65);
    assert(!edit.includes(task.value));
    assert.equal(previewPacket(task, [0, -100, 50, 50], data), undefined);
    assert.equal(previewPacket(task, null, data), undefined);
    for (const mode of ['off', 'invalid']) {
      process.env.OPENCODE_CU_PREVIEW = mode;
      assert(!backgroundActions.some(previewEnabled));
    }
  } finally {
    if (saved === undefined) delete process.env.OPENCODE_CU_PREVIEW;
    else process.env.OPENCODE_CU_PREVIEW = saved;
  }
});

test('cancellation wins over a simultaneous browser navigation error without replay', async () => {
  const control = new AbortController();
  const session = new BrowserSession('chrome', 'fixture', {});
  session.ready = async () => {};
  let attempts = 0;
  session.page = async method => {
    assert.equal(method, 'Page.navigate');
    attempts++;
    control.abort(new Error('request cancelled'));
    return { errorText: 'net::ERR_ABORTED' };
  };
  await assert.rejects(session.navigate({ url: 'https://example.org/' }, control.signal), /request cancelled/);
  assert.equal(attempts, 1);
});

const target = '47502:256:133900000000000000';
const ref = '12-6-94bdcb72878d2613';
const frame = '0123456789abcdefabadcafe';
const input = { target, ref };
const parse = (args) => parseBackground(backgroundCli(args).slice(1));

test('only isolated observations can filter by label or continue a page', () => {
  const web = 'edge:' + 'a'.repeat(32);
  const tab = 'chrome_tab:' + 'b'.repeat(32);
  const url = 'https://example.org/';
  const query = 'Белый фон';
  for (const action of ['edge', 'chrome', 'navigate'])
    assert(parse({ action, url, query, ...(action === 'navigate' && { target: web }) }).writes);
  for (const offset of [0, 32, 2999]) assert(!parse({ action: 'tree', target: web, query, offset }).writes);
  for (const offset of [-1, 0.3, 3000]) assert.throws(() => parse({ action: 'tree', target: web, offset }), /range/);
  for (const bad of ['', '  ', 'a'.repeat(101), 'a\0b'])
    assert.throws(() => parse({ action: 'tree', target: web, query: bad }), /query/);
  for (const t of [tab, target]) {
    assert.throws(() => parse({ action: 'tree', target: t, query }), /isolated/);
    assert.throws(() => parse({ action: 'tree', target: t, offset: 0 }), /isolated/);
  }
  assert.throws(() => parse({ action: 'tree', query }), /target/);
  assert.throws(() => parse({ action: 'inspect', target: web, ref, query }), /unexpected/);
  assert.throws(() => parse({ action: 'edge', url, offset: 32 }), /unexpected/);
  assert.throws(() => parse({ action: 'invoke', target: web, ref, offset: 0 }), /unexpected/);
});

test('software composition is limited to disposable browser sessions and can be disabled', () => {
  const saved = process.env.OPENCODE_CU_COMPOSITING;
  const flag = '--disable-gpu-compositing';
  const options = () => ChromiumPipe.isolated().launchOptions();
  try {
    delete process.env.OPENCODE_CU_COMPOSITING;
    assert(!new ChromiumPipe().launchOptions().includes(flag));
    assert.equal(options().includes(flag), process.platform === 'win32');
    assert(!options().includes('--disable-gpu'));
    for (const value of ['browser', 'unknown']) {
      process.env.OPENCODE_CU_COMPOSITING = value;
      assert(!options().includes(flag));
    }
  } finally {
    if (saved === undefined) delete process.env.OPENCODE_CU_COMPOSITING;
    else process.env.OPENCODE_CU_COMPOSITING = saved;
  }
});

test('background actions share gating between CLI, OpenCode and MCP', () => {
  const tool = publishedTools().find((item) => item.name === 'background');
  assert.deepEqual(tool.inputSchema.properties.action.enum, backgroundActions);
  for (const action of backgroundActions) {
    const url = 'https://example.org/';
    const args = { sessions: {}, capacity: {}, edge: { url }, chrome: { url }, edge_tab: { url }, chrome_tab: { url }, navigate: { target: 'edge:' + 'a'.repeat(32), url },
      bind: { pid: 56 }, tree: { target }, capture: { target }, key: { ...input, value: 'Home' },
      follow: { target: 'chrome_tab:' + 'b'.repeat(32), ref },
      set: { ...input, value: '' }, append: { ...input, value: ' -Quiet \n' }, scroll: { ...input, value: 'down' },
      click: { target, frame, x: 0, y: 1 }, drag: { target, frame, x: 0, y: 1, to_x: 3, to_y: 4 } }[action] || input;
    const task = parse({ action, ...args });
    assert.equal(task.writes, !['bind', 'tree', 'inspect', 'capture', 'sessions', 'capacity'].includes(action));
    assert.equal(isInputTool(tool, { action }), task.writes);
    assert.equal(task.operands.length, 12);
    if ('value' in args) assert.equal(task.operands[3], args.value);
  }
  assert.equal(parseOverlay(['--background', target]).background, target);
  for (const flag of ['--quiet', '--hide-cursor', '--stop', '--restore-cursor'])
    assert.throws(() => parseOverlay(['--background', target, flag]));
});

test('reject incomplete targets, action confusion, ambiguous flags and unsafe window input', () => {
  for (const args of [
    { action: 'bind', pid: 0 }, { action: 'tree', target, depth: 21 }, { action: 'tree', ...input },
    { action: 'capture', target: '12:34' }, { action: 'invoke', target, ref: '1' },
    { action: 'inspect', target, ref: '121-6-94bdcb72878d2613' }, { action: 'invoke', ...input, window: 'other' },
    { action: 'append', ...input, value: '' }, { action: 'set', ...input, value: 'x'.repeat(2001) },
    { action: 'set', ...input, value: 'a\0b' }, { action: 'key', ...input, value: 'Ctrl+V' },
    { action: 'scroll', ...input, value: 'right' }, { action: 'click', target, x: 5, y: 5 },
    { action: 'drag', target, frame, x: 0, y: 0, to_x: 32768, to_y: 1 },
    { action: 'click', target, frame, x: -1, y: 1 }, { action: '__proto__' },
  ]) assert.throws(() => parse(args), undefined, JSON.stringify(args));
  assert.throws(() => parseBackground(['bind', '--pid', '4', '--pid', '5']), /duplicate/);
  assert.throws(() => backgroundImage('SAVED screen.png'));
  assert.equal(backgroundImage('FRAME ' + frame + ' 10x20 aQ==').frame, frame);
});

test('isolated browsers require an explicit web URL and a session-specific target', () => {
  const token = 'chrome:' + 'b'.repeat(32);
  for (const url of ['file:///private', 'javascript:void(0)', 'data:text/plain,abc', 'https://test:example@example.org', 'chrome://settings', 'relative'])
    assert.throws(() => parse({ action: 'edge', url }), /HTTP/);
  assert.equal(browserUrl('https://example.org'), 'https://example.org/');
  assert.throws(() => parse({ action: 'chrome', url: 'https://example.org', pid: 214 }), /unexpected/);
  assert.throws(() => parse({ action: 'navigate', target, url: 'https://example.org' }), /browser session/);
  assert.throws(() => parse({ action: 'tree', target: token + '0' }), /complete target/);
  assert.throws(() => parse({ action: 'select', target, ref, value: 'Other' }), /browser lists/);
  assert.ok(parse({ action: 'select', target: token, ref, value: 'Red' }).writes);
});

test('browser traffic is framed, correlates responses and keeps field text in data', async () => {
  const channel = new ChromiumPipe();
  const outbound = [];
  channel.writer = { writable: true, write: chunk => outbound.push(chunk) };
  const value = ' \u0000 "Хром"\\\n';
  const one = channel.send('first', { value });
  const two = channel.send('second');
  assert.equal(outbound[0].split('\0').length, 2);
  assert.equal(JSON.parse(outbound[0].slice(0, -1)).params.value, value);
  channel.receive('{"id":2,"res');
  channel.receive('ult":42}\0{"id":1,"result":"ok"}\0');
  assert.deepEqual(await Promise.all([one, two]), ['ok', 42]);
  assert.equal(channel.pending.size, 0);
});

test('a broken private pipe cancels pending calls and does not reopen', async () => {
  const channel = new ChromiumPipe();
  channel.writer = { writable: true, write: () => {} };
  const pending = channel.send('test');
  channel.receive('not a message\0');
  await assert.rejects(pending, /stopped/);
  await assert.rejects(channel.send('test'), /closed/);
  assert.throws(() => browserPath('other'), /edge or chrome/);
});

test('a missing browser target cannot start a new session or inject input', async () => {
  const { handle } = await import('../src/mcp.js');
  const request = { name: 'background', arguments: { action: 'inspect', ref, target: 'chrome:' + '4'.repeat(32) } };
  const reply = await handle({ jsonrpc: '2.0', id: 33, method: 'tools/call', params: request });
  assert.equal(reply.result.isError, true);
  const message = reply.result.content[0].text;
  if (indicatorIsUp() && /another computer-use|blocked during background/.test(message)) return;
  if (Number.isFinite(humanStopSeconds())) {
    assert.match(message, /^The human pressed ESC \d+s ago .*Do not continue with input\./);
    return;
  }
  assert.match(message, /^unknown browser session/);
});

test('restricted server rejects hidden calls even if a client ignores tools/list', () => {
  const requests = [{ method: 'tools/list' }, ...['focus', 'type', 'screenshot', 'indicator'].map((name) =>
    ({ method: 'tools/call', params: { name, arguments: name === 'indicator' ? { action: 'start' } : {} } }))];
  const child = spawnSync(process.execPath, ['opencode/mcp.js'], { cwd: root, encoding: 'utf8', windowsHide: true,
    timeout: 10000, env: { ...process.env, OPENCODE_CU_OWNER: '', OPENCODE_CU_BACKGROUND_ONLY: '1' },
    input: requests.map((r, id) => JSON.stringify({ jsonrpc: '2.0', id, ...r }) + '\n').join('') });
  assert.equal(child.status, 0, child.stderr);
  const responses = child.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line)).sort((a, b) => a.id - b.id);
  assert.equal(responses.length, requests.length);
  assert.deepEqual(responses[0].result.tools.map(({ name }) => name).sort(), ['background', 'indicator', 'windows']);
  for (const reply of responses.slice(1)) assert.ok(reply.result.isError);
});
