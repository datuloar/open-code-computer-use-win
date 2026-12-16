import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { backgroundActions, backgroundCli, backgroundImage, parseBackground } from '../src/background.js';
import { isInputTool, publishedTools } from '../src/mcp.js';
import { parseOverlayFlags as parseOverlay } from '../src/commands.js';
import { root } from '../src/backend.js';

const target = '47502:256:133900000000000000';
const ref = '12-6-94bdcb72878d2613';
const frame = '0123456789abcdefabadcafe';
const input = { target, ref };
const parse = (args) => parseBackground(backgroundCli(args).slice(1));

test('background actions share gating between CLI, OpenCode and MCP', () => {
  const tool = publishedTools().find((item) => item.name === 'background');
  assert.deepEqual(tool.inputSchema.properties.action.enum, backgroundActions);
  for (const action of backgroundActions) {
    const args = { bind: { pid: 56 }, tree: { target }, capture: { target }, key: { ...input, value: 'Home' },
      set: { ...input, value: '' }, append: { ...input, value: ' -Quiet \n' }, scroll: { ...input, value: 'down' },
      click: { target, frame, x: 0, y: 1 }, drag: { target, frame, x: 0, y: 1, to_x: 3, to_y: 4 } }[action] || input;
    const task = parse({ action, ...args });
    assert.equal(task.writes, !['bind', 'tree', 'inspect', 'capture'].includes(action));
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
