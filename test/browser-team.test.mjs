import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { root } from '../src/backend.js';
import { teamConnection } from '../src/browser-team.js';
import { parseAnnounceSeconds } from '../src/settings.js';

const request = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const value = msg => msg.result.content[0].text;
const session = async c => JSON.parse(value(await c.handle(request(1, 'session', { action: 'open' }))));
const start = { action: 'edge', url: 'https://example.org/' };

test('team shares only browser capacity and status, never tokens, request IDs or stop authority', async () => {
  const slots = new Set();
  const driver = {
    open() {
      const worker = {
        run: async () => ({ content: [{ type: 'text', text: 'ready' }] }),
        close: () => slots.delete(worker),
      };
      slots.add(worker);
      return worker;
    },
    status: () => slots.size,
  };
  const a = teamConnection(driver), b = teamConnection(driver);
  try {
    const [one, two] = await Promise.all([session(a), session(b)]);
    assert.notEqual(one.session, two.session);
    for (const invalid of [
      request(1, 'windows', {}),
      request(1, 'background', { ...one, action: 'bind', pid: 42 }),
      request(1, 'background', { ...one, ...start, action: 'edge_tab' }),
      request(1, 'background', { ...one, ...start, _cu: 'a'.repeat(32) }),
      request(1, 'background', { ...one, action: 'tree', target: '1:2:3' }),
      request(1, 'background', { ...one, action: 'tree', target: 'edge_tab:' + 'a'.repeat(32) }),
      request(1, 'background', { ...one, ...start, url: 'file:///private' }),
      request(1, 'background', start),
      request(1, 'indicator', { action: 'start' }),
      request(1, 'indicator', { action: 'stop' }),
    ]) assert.equal((await a.handle(invalid)).result.isError, true);
    assert.equal(slots.size, 0);
    const openings = await Promise.all([a.handle(request(2, 'background', { ...one, ...start })),
      b.handle(request(2, 'background', { ...two, ...start }))]);
    assert.deepEqual(openings.map(value), ['ready', 'ready']);
    assert.equal((await b.handle(request(3, 'indicator', { ...one, action: 'stop' }))).result.isError, true);
    assert.equal(slots.size, 2);
    await a.close();
    assert.equal(value(await b.handle(request(4, 'background', { action: 'sessions' }))), '1');
    const close = request(5, 'session', { ...two, action: 'close' });
    assert.equal(JSON.parse(value(await b.handle(close))).stopped, true);
    assert.equal((await b.handle(close)).result.isError, true);
    assert.equal(slots.size, 0);
  } finally { await Promise.all([a.close(), b.close()]); }
});

test('native team tokens isolate windows, reject global input and cancel just one worker', async () => {
  let opened = 0;
  const stopped = [];
  const c = teamConnection({
    native: true, limit: 2, windows: () => '[]', capacity: jobs => ({ recommended: Math.min(jobs, 2) }),
    open() {
      const n = ++opened;
      return {
        alive: () => true,
        close: () => stopped.push(n),
        run: (args, signal) => args.action === 'capture'
          ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('stopped')), { once: true }))
          : { content: [{ type: 'text', text: String(n) }] },
      };
    },
  });
  const call = (id, args) => c.handle(request(id, 'background', args));
  try {
    assert.equal(value(await c.handle(request(1, 'windows', {}))), '[]');
    assert.equal(JSON.parse(value(await call(1, { action: 'capacity', jobs: 5 }))).recommended, 2);
    const one = await session(c), two = await session(c);
    assert.ok((await c.handle(request(1, 'session', { action: 'open' }))).result.isError);
    for (const msg of [
      request(1, 'background', { ...start, ...one }),
      request(1, 'focus', { pid: 12 }),
      request(1, 'background', { action: 'bind', pid: 12 }),
      request(1, 'background', { action: 'bind', pid: 12, ...one, _cu: 'x' }),
      request(1, 'indicator', { action: 'stop' }),
    ]) assert.ok((await c.handle(msg)).result.isError);
    assert.equal(opened, 0);
    const pair = await Promise.all([call(2, { ...one, action: 'bind', pid: 12 }), call(3, { ...two, action: 'bind', pid: 34 })]);
    assert.deepEqual(pair.map(value), ['1', '2']);
    const pending = call(4, { ...one, action: 'capture', target: '1:2:3' });
    await c.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 4 } });
    assert.ok((await pending).result.isError);
    assert.deepEqual(stopped, [1]);
    assert.equal(value(await call(5, { ...two, action: 'tree', target: '4:5:6' })), '2');
  } finally { await c.close(); }
  assert.deepEqual(stopped, [1, 2]);
});

test('cancellation before capacity is sampled cannot start a browser later', async () => {
  let resolve, opens = 0;
  const connection = teamConnection({ ready: new Promise(done => { resolve = done; }), open() { opens++; } });
  const token = await session(connection);
  const task = request('call', 'background', { ...start, ...token });
  const running = connection.handle(task);
  assert.equal((await connection.handle(task)).error.code, -32600);
  await connection.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'call' } });
  resolve();
  assert.equal((await running).result.isError, true);
  assert.equal((await connection.handle(task)).result.isError, true);
  assert.equal(opens, 0);
  await connection.close();
});

test('team stdio entry supports one process and private local connections without desktop input', {
  skip: !['win32', 'darwin'].includes(process.platform), timeout: 30000,
}, async () => {
  assert.equal(parseAnnounceSeconds(), 3);
  const key = randomBytes(32).toString('hex');
  const clients = [];
  function launch(shared) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^OPENCODE_CU_/i.test(k)));
    if (shared) env.OPENCODE_CU_TEAM_KEY = key;
    const server = spawn(process.execPath, [join(root, 'opencode/mcp.js'), '--team'], {
      windowsHide: true, env, stdio: ['pipe', 'pipe', 'inherit'],
    });
    const exit = once(server, 'exit');
    const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
    const timer = setTimeout(() => server.kill(), 20000);
    const client = {
      async handle(message) {
        server.stdin.write(JSON.stringify(message) + '\n');
        const reply = await lines.next();
        assert.equal(reply.done, false);
        return JSON.parse(reply.value);
      },
      async close() {
        server.stdin.end();
        const [code] = await exit;
        clearTimeout(timer);
        assert.equal(code, 0);
      },
    };
    clients.push(client);
    return client;
  }
  try {
    const a = launch(true), b = launch(true);
    launch(false);
    await Promise.all(clients.map(async client => {
      const list = await client.handle({ id: 1, jsonrpc: '2.0', method: 'tools/list' });
      assert.deepEqual(list.result.tools.map(t => t.name).sort(), ['background', 'indicator', 'session']);
      const capacity = await client.handle(request(2, 'background', { action: 'capacity', jobs: 0 }));
      assert.equal(JSON.parse(value(capacity)).recommended, 0);
    }));
    const token = await session(a);
    const stop = request(3, 'indicator', { action: 'stop', ...token });
    assert.equal((await b.handle(stop)).result.isError, true);
    assert.equal(JSON.parse(value(await a.handle(stop))).stopped, true);
  } finally { await Promise.all(clients.map(c => c.close())); }
});
