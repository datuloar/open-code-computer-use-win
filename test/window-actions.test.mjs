import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from '../src/backend.js';
import { areaPlan, areaReceipt, WindowEditor, WindowReview, executeWindowPlan, windowPlan, windowOperands } from '../src/window-actions.js';
import { teamConnection } from '../src/browser-team.js';

const target = '123:456:987';
const ref = '1-2-0000000000000000';
const other = '2-2-0000000000000001';
const frame = 'a'.repeat(24);
const edit = (value, extra) => JSON.stringify({ control: { role: 'Edit' }, valueStatus: 'available', truncated: false, value, ...extra });
const key = value => ({ action: 'key', ref, value });

function harness() {
  const values = new Map([[ref, 'one'], [other, 'two']]);
  const editor = new WindowEditor();
  let called = 0;
  async function send({ action, ref, value }, expected) {
    called++;
    if (action === 'inspect') return edit(values.get(ref));
    if (action === 'set') {
      if (expected !== undefined) assert.match(expected, /^[0-9A-F]{64}$/);
      values.set(ref, value);
      return 'VERIFIED set ' + value.length;
    }
    return 'DELIVERED ' + action;
  }
  async function run(steps, dispatch = send, check = () => {}) {
    return executeWindowPlan(windowPlan({ action: 'batch', steps, target }), editor, dispatch, check, true);
  }
  return { run, editor, values, send, count: () => called };
}

test('window batches reject all malformed steps before the first write', async () => {
  const app = harness();
  const first = { action: 'set', ref, value: 'write' };
  for (const bad of [null, [], { ...first, target }, { ...first, pid: 2 }, { ...first, value: false },
    { action: 'batch', steps: [first] }, { action: 'copy', ref, value: 'x' }, key('Ctrl+X'), key('Alt+Tab'),
    { action: 'click', ref }, { action: 'type', ref, value: '\0' }, { ...first, check_ref: 'junk', expect: 'x' }])
    await assert.rejects(app.run([first, bad]));
  for (const list of [[], Array(9).fill(first), 'oops']) await assert.rejects(app.run(list));
  assert.equal(app.count(), 0);
});

test('each window keeps its own text clipboard and caret with exact whitespace and Unicode', async () => {
  const a = harness(), b = harness();
  a.values.set(ref, '  катер 🌊');
  b.values.set(ref, 'Other');
  await Promise.all([a.run([key('Shift+Left'), key('Ctrl+C')]), b.run([key('Ctrl+A'), key('Ctrl+C')])]);
  const receipt = JSON.parse(await a.run([key('Ctrl+Home'), key('Ctrl+V'), { action: 'inspect', ref, expect: '🌊  катер 🌊' }]));
  assert.equal(receipt.completed, 3);
  assert(!JSON.stringify(receipt).includes('катер'));
  await b.run([{ action: 'paste', ref: other, expect: 'Other' }]);
  assert.equal(b.values.get(other), 'Other');
  await a.run([{ action: 'copy', ref }, { action: 'paste', ref: other }]);
  assert.equal(a.values.get(other), '🌊  катер 🌊');
  await a.run([key('Ctrl+End'), key('Backspace'), key('Ctrl+Home'), key('Delete'), { action: 'type', ref, value: 'a' }]);
  assert.equal(a.values.get(ref), 'a  катер ');
  a.editor.reset();
  await assert.rejects(a.run([key('Ctrl+V')]), /clipboard is empty/);
});

test('uncertain delivery requires an explicit observation before more input', async () => {
  const review = new WindowReview();
  await review.submit(async () => 'VERIFIED set 4 chars');
  review.check('batch');
  await review.submit(async () => 'DELIVERED stroke CHANGED near path');
  for (const action of ['batch', 'stroke', 'set', 'paste']) assert.throws(() => review.check(action), /prior action/);
  for (const action of ['tree', 'inspect', 'capture']) review.check(action);
  assert.throws(() => review.check('set'), /prior action/);
  review.observed();
  review.check('set');
  await assert.rejects(review.submit(async () => { throw Error('connection lost'); }));
  assert.throws(() => review.check('key'), /prior action/);
});

test('a stale selection or unavailable value never becomes a write', async () => {
  const a = harness();
  await a.run([key('Ctrl+A')]);
  a.values.set(ref, 'new');
  await assert.rejects(a.run([{ action: 'type', value: 'hi', ref }]), /Field changed/);
  assert.equal(a.values.get(ref), 'new');
  for (const extra of [{ truncated: true }, { valueStatus: 'unavailable' }, { valueStatus: 'protected' },
    { control: { role: 'Button' } }, { value: null }, { value: 'x'.repeat(2001) }]) {
    await a.run([{ action: 'copy', ref }]);
    await assert.rejects(a.run([{ action: 'copy', ref }], async () => edit('private', extra)));
    assert.equal(a.editor.clip, undefined);
  }
});

test('stops at uncertain, mismatched and cancelled steps with no replay', async () => {
  const a = harness();
  const first = { action: 'invoke', ref };
  const last = { action: 'set', ref, value: 'never' };
  await assert.rejects(a.run([first, last]), /step 1.*unverified/);
  assert.equal(a.count(), 1);
  await assert.rejects(a.run([{ ...first, check_ref: other, expect: 'no' }, last]), /step 1.*did not match/);
  assert.equal(a.count(), 3);
  const c = new AbortController();
  await assert.rejects(a.run([{ action: 'inspect', ref }, last], async args => {
    c.abort();
    return a.send(args);
  }, () => c.signal.throwIfAborted()), /aborted/);
  assert.equal(a.count(), 4);
  assert.equal(a.values.get(ref), 'one');
  await a.run([{ ...first, check_ref: other, expect: 'two' }, { ...last, value: 'yes' }]);
  assert.equal(a.values.get(ref), 'yes');
});

test('window profiles and strokes are validated independently of the MCP schema', () => {
  const bind = { action: 'bind', pid: 23, label: 'Лес 2', color: '#06cFA1' };
  assert.deepEqual(windowPlan(bind), [{ action: 'bind', pid: 23 }]);
  for (const extra of [{ color: 'rgb' }, { label: 'X\nText' }, { label: 'ab\u202E' }, { label: '1234567890123' }])
    assert.throws(() => windowPlan({ ...bind, ...extra }));
  const stroke = { action: 'stroke', frame, value: '1 2 4 5 7 11', target };
  const prepared = windowOperands(windowPlan(stroke)[0]);
  assert.ok(prepared.writes);
  assert.equal(prepared.operands.length, 12);
  for (const bad of [{ target: 'chrome:' + '0'.repeat(32) }, { value: '1 2' }, { value: '1 2 44000 3' },
    { value: '0 0 1 -3' }, { frame: 'old' }, { label: 'X' }, { value: Array(34).fill('1 2').join(' ') }])
    assert.throws(() => windowPlan({ ...stroke, ...bad }));
});

test('area selection uses a single control or a fresh window point', () => {
  const select = input => windowPlan({ target, action: 'area', ...input });
  assert.equal(select({ ref })[0].ref, ref);
  assert.equal(select({ frame, x: 0, y: 1 })[0].x, 0);
  for (const bad of [{}, { ref, x: 1 }, { ref, frame }, { ref: '1' }, { ref, label: 'team' },
    { target: 'chrome:' + '0'.repeat(32), ref }, { frame, x: 1 }, { frame, x: '1', y: 1 },
    { frame, x: 1.5, y: 0 }, { frame, x: -1, y: 0 }, { frame: 'old', x: 1, y: 2 }])
    assert.throws(() => select(bad));
  const token = 'f'.repeat(32);
  assert.deepEqual(areaReceipt(token + ' field 12 20 100 80'),
    { key: token, kind: 'field', x: 12, y: 20, width: 100, height: 80 });
  for (const bad of ['bad', token + ' button 1 1 20 40', token + ' field 0 0 0 40',
    token + ' surface 8110 122 90 18', token + ' surface 40 112 22 9000'])
    assert.throws(() => areaReceipt(bad));
});

test('scoped batches reject mixed references, navigation and cross-field checks before input', () => {
  const check = steps => areaPlan({ kind: 'field' }, windowPlan({ action: 'batch', target, steps }));
  const set = { action: 'set', ref, value: 'ok' };
  check([set, key('Ctrl+A'), { action: 'type', ref, value: 'fine', expect: 'fine' }]);
  for (const last of [key('Tab'), key('Enter'), { action: 'invoke', ref }, { action: 'inspect', ref: other },
    { ...set, ref: other }, { ...set, expect: 'ok', check_ref: other }]) assert.throws(() => check([set, last]));
  assert.throws(() => areaPlan({ kind: 'surface' }, [set]));
  assert.throws(() => areaPlan({ kind: 'field' }, [{ action: 'click' }]));
  assert.throws(() => areaPlan({ kind: 'surface' }, [{ action: 'area' }]));
});

test('a surface translates every endpoint from local pixels and rejects edge overflow', () => {
  const area = areaReceipt('f'.repeat(32) + ' surface 10 30 100 80');
  const convert = input => {
    const plan = windowPlan({ target, frame, ...input });
    areaPlan(area, plan);
    return windowOperands(plan[0], area).operands;
  };
  const drag = { action: 'drag', x: 0, y: 0, to_x: 99, to_y: 79 };
  assert.deepEqual(convert(drag).slice(-4), ['10', '30', '109', '109']);
  assert.deepEqual(convert({ action: 'click', x: 0, y: 4 }).slice(8, 10), ['10', '34']);
  assert.equal(convert({ action: 'stroke', value: '0 0 40 16 99 79' })[3], '10 30 50 46 109 109');
  for (const bad of [{ ...drag, x: 100 }, { ...drag, to_y: 80 }, { action: 'stroke', value: '1 1 100 4 25 6' }])
    assert.throws(() => convert(bad), /outside the chosen area/);
});

test('Windows native paths preserve both sets of corners and report local pixel changes',
  { skip: process.platform !== 'win32' }, () => {
    const result = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', join(root, 'test', 'window-geometry.ps1')], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.match(result, /Geometry OK/);
  });

test('standalone MCP validates batch structure and keeps window tools out of browser teams', async () => {
  for (const native of [true, false]) {
    const team = teamConnection({ native });
    const handle = (method, params) => team.handle({ jsonrpc: '2.0', id: 8, method, params });
    const list = (await handle('tools/list')).result.tools;
    const schema = list.find(tool => tool.name === 'background').inputSchema.properties;
    assert.equal(!!schema.steps, native);
    assert.equal(schema.action.enum.includes('batch'), native);
    assert.equal(schema.action.enum.includes('area'), native);
    for (const steps of [[], [null], [{ action: 'set', ref, value: 42 }], [key('Ctrl+X')]]) {
      const reply = await handle('tools/call', { name: 'background', arguments: { action: 'batch', target, steps } });
      assert.equal(reply.result.isError, true);
    }
  }
});
