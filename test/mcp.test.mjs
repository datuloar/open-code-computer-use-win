import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, TOOLS } from '../src/mcp.js';

const request = (method, params, id = 1) => handle({ jsonrpc: '2.0', id, method, params });

test('initialize answers with the requested protocol and the server name', async () => {
  const response = await request('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  assert.equal(response.result.protocolVersion, '2025-03-26');
  assert.equal(response.result.serverInfo.name, 'opencode-computer-use');
  assert.ok(response.result.capabilities.tools);
  assert.ok(response.result.instructions.length > 40);
});

test('an unknown protocol version falls back to the newest one this server speaks', async () => {
  const response = await request('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(response.result.protocolVersion, '2025-06-18');
});

test('tools/list publishes every tool with an object schema and no duplicates', async () => {
  const response = await request('tools/list', {});
  const names = response.result.tools.map((tool) => tool.name);
  assert.equal(new Set(names).size, names.length);
  for (const tool of response.result.tools) {
    assert.match(tool.name, /^[a-z_]{1,32}$/);
    assert.equal(tool.inputSchema.type, 'object');
    assert.ok(tool.description.length > 10, `${tool.name} needs a description`);
  }
  assert.ok(names.includes('ui_tree') && names.includes('tap') && names.includes('screenshot'));
});

test('the tool list stays small enough to send with every request', () => {
  const bytes = JSON.stringify(TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })))
    .length;
  assert.ok(bytes < 7000, `tool definitions grew to ${bytes} bytes`);
});

test('paired touch validates both local paths before opening the foreground gate', async () => {
  const { publishedTools, isInputTool } = await import('../src/mcp.js');
  const spec = publishedTools(false).find(t => t.name === 'touch_pair');
  assert.equal(isInputTool(spec, {}), true);
  assert.equal(publishedTools(true).some(t => t.name === 'touch_pair'), false);
  const a = '110:11:123 ' + 'a'.repeat(24) + ' 120 300 800 301';
  const b = '120:22:456 ' + 'b'.repeat(24) + ' 200 300 440 500';
  assert.deepEqual(spec.cli({ a, b }), ['touch-pair', ...a.split(' '), ...b.split(' ')]);
  const shared = a.replace('120 300 800 301', '160 330 700 352');
  assert.deepEqual(spec.cli({ a, b: shared }), ['touch-pair', ...a.split(' '), ...shared.split(' ')]);
  for (const bad of [a, shared.replace('aaaa', 'ddee'), b.replace('120:22:456', 'edge:' + 'c'.repeat(32)), b.replace('500', '32768'),
    b.replace('440 500', '200 300'), b.replace('440', '-8'), b.replace('200', '1'),
    b.replace('bbbb', '----'), b + ' extra', b.replace('440', '4.4'), '', undefined]) {
    const response = await request('tools/call', { name: 'touch_pair', arguments: { a, b: bad } });
    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, /touch|contact|integer|required|must not be empty|coordinate/i);
  }
});

test('desktop agent labels are scoped to full Windows MCP', async () => {
  const { publishedTools } = await import('../src/mcp.js');
  const spec = restricted => publishedTools(restricted).find(t => t.name === 'indicator').inputSchema.properties;
  assert.deepEqual(spec(false).agent.enum, [...'ABCDEF']);
  assert.equal(spec(true).agent, undefined);
  const invalid = await request('tools/call', { name: 'indicator', arguments: { action: 'start', agent: 'Z' } });
  assert.equal(invalid.result.isError, true);
  assert.match(invalid.result.content[0].text, /agent/);
});

test('notifications get no answer and unknown methods get a JSON-RPC error', async () => {
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const response = await request('resources/list', {});
  assert.equal(response.error.code, -32601);
});

test('bad arguments fail as a tool error before anything touches the machine', async () => {
  const cases = [
    ['click', { x: 'abc', y: 1 }, /x must be a number/],
    ['scroll', { notches: 0 }, /must not be zero/],
    ['read_text', { x: 1, y: 2 }, /all four of x, y, width and height/],
    ['focus', {}, /exactly one of window or pid/],
    ['ui_tree', { window: 'a', pid: 1 }, /not both/],
    ['nonsense', {}, /unknown tool/],
    ['type', {}, /text is required/],
    ['type', { text: null }, /text must be a string/],
    ['click', { x: null, y: 1 }, /x must be a number/],
    ['click', { x: 1.2, y: 1 }, /x must be an integer/],
    ['click', { x: 99999, y: 1 }, /between -32767 and 32767/],
    ['click', { x: 1, y: 1, button: 'sideways' }, /button must be/],
    ['scroll', { notches: 1, x: 1 }, /both x and y/],
    ['focus', { pid: -1 }, /pid must be positive/],
    ['ui_tree', { depth: 0 }, /depth must be at least 1/],
    ['wait', { seconds: -1 }, /seconds must be at least 0/],
    ['indicator', { action: 'start', hide_cursor: 'false' }, /hide_cursor must be a boolean/],
    ['type', { text: 'hello', extra: true }, /unknown argument/],
    ['type', { text: 'x'.repeat(2001) }, /at most 2000 characters/],
    ['see', { question: 'x'.repeat(2001) }, /at most 2000 characters/],
    ['find', { text: 'Field', max_chars: 100 }, /requires details/],
    ['find', { text: 'Field', details: true, max_chars: 2001 }, /at most 2000/],
    ['wait', { seconds: 0, text: 'Ready' }, /conditional wait seconds/],
    ['wait', { seconds: 1, pid: 123 }, /requires text/],
    ['wait', { seconds: 1, text: 'Ready', pid: 1, window: 'Test' }, /not both/],
    ['tap', { text: 'Oval', role: '' }, /role must not be empty/],
    ['tap', { text: 'Oval', role: 'Button.*' }, /role must be/],
    ['tap', {}, /exactly one/],
    ['tap', { ref: '1' }, /complete ref/],
    ['tap', { ref: '1-6-0123456789abcdef', role: 'Button' }, /without text or role/],
    ['tap', { ref: '1-6-0123456789abcdef', text: 'Save' }, /exactly one/],
    ['tap', { text: 'Save', method: 'force' }, /method must be/],
    ['highlight', { text: 'Send', method: 'invoke' }, /unknown argument/],
    ['ui_tree', { numbered: 'true' }, /boolean/],
    ['find', { text: 'Oval', role: null }, /role must be/],
    ['wait', { seconds: 1, role: 'Button' }, /requires text/],
  ];
  for (const [name, args, pattern] of cases) {
    const response = await request('tools/call', { name, arguments: args });
    assert.equal(response.result.isError, true, `${name} should fail`);
    assert.match(response.result.content[0].text, pattern);
  }
});

test('detailed finding uses the same CLI inspection without adding another model tool', () => {
  const find = TOOLS.find((tool) => tool.name === 'find');
  assert.deepEqual(find.cli({ text: 'Field', pid: 123, details: true, max_chars: 40 }),
    ['inspect', 'Field', '--pid', '123', '--max-chars', '40']);
  assert.deepEqual(find.cli({ text: 'Field' }), ['find', 'Field']);
  assert.equal(TOOLS.some((tool) => tool.name === 'inspect'), false);
});

test('role-qualified MCP actions preserve the observed target in CLI arguments', () => {
  const find = TOOLS.find((tool) => tool.name === 'find');
  const tap = TOOLS.find((tool) => tool.name === 'tap');
  assert.deepEqual(find.cli({ text: 'Oval', pid: 123, role: 'Button', details: true }),
    ['inspect', 'Oval', '--pid', '123', '--role', 'Button']);
  assert.deepEqual(tap.cli({ text: 'Oval', pid: 123, role: 'Button' }),
    ['tap', 'Oval', '--pid', '123', '--role', 'Button']);
});

test('numbered trees, guides and native invocations use the intended paths', () => {
  const tools = Object.fromEntries(TOOLS.map((tool) => [tool.name, tool]));
  const ref = '2-8-0123456789abcdef';
  assert.deepEqual(tools.ui_tree.cli({ pid: 3, numbered: true, depth: 8 }), ['tree', '--pid', '3', '--depth', '8', '--numbered']);
  assert.deepEqual(tools.highlight.cli({ pid: 3, ref }), ['highlight', '--ref', ref, '--pid', '3']);
  assert.deepEqual(tools.tap.cli({ pid: 3, ref, method: 'invoke' }), ['invoke', '--ref', ref, '--pid', '3']);
  assert.equal(tools.tap.gated, true);
  assert.ok(!tools.highlight.gated && !tools.resume);
});

test('wait runs locally and reports how long it waited', async () => {
  const response = await request('tools/call', { name: 'wait', arguments: { seconds: 0.01 } });
  assert.match(response.result.content[0].text, /^WAITED 0.01s$/);
});

test('malformed JSON-RPC values receive an invalid request error', async () => {
  for (const message of [null, [], 42, {}, { jsonrpc: '1.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', id: {}, method: 'ping' }, { jsonrpc: '2.0', id: true, method: 'ping' }]) {
    const response = await handle(message);
    assert.equal(response.error.code, -32600);
  }
});

test('MCP cancellation interrupts waits and skips queued work without replaying it', async () => {
  const start = Date.now();
  const waiting = request('tools/call', { name: 'wait', arguments: { seconds: 10 } }, 51);
  await new Promise((done) => setImmediate(done));
  const queued = request('tools/call', { name: 'wait', arguments: { seconds: 10 } }, 52);
  await handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 52 } });
  await handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 51 } });
  for (const response of await Promise.all([waiting, queued])) assert.equal(response.result.isError, true);
  assert.ok(Date.now() - start < 1000);
  assert.equal((await request('ping', {})).result.constructor, Object);
});

test('duplicate in-flight request ids fail without replacing the original', async () => {
  const first = request('tools/call', { name: 'wait', arguments: { seconds: 0.01 } }, 71);
  const duplicate = await request('tools/call', { name: 'wait', arguments: { seconds: 0 } }, 71);
  assert.equal(duplicate.error.code, -32600);
  assert.equal((await first).result.isError, undefined);
});
