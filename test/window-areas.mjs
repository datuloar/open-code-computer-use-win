import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from '../src/backend.js';

const refs = tree => [...tree.matchAll(/\[(\d+-\d+-[a-f0-9]{16})\] (?:Edit|Document)\b/g)].map(m => m[1]);
const frame = capture => capture.text.split(' ')[1];
async function both(pair, task) {
  const results = await Promise.allSettled(pair.map(task));
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map(r => r.value);
}

async function fields({ app, pair, real, connect, pass, files, report }) {
  const values = real ? ['Agent-test.7z', '32M'] : ['Pines', 'Ocean'];
  const controls = await both(pair, async ({ target, tree, bg }, i) => {
    let ref;
    if (real) {
      assert.equal(target, [app.handle, app.pid, app.stamp].join(':'));
      const comboEdits = tree.split('\n').filter(line => /^\s+\[.*?\] Edit\b/.test(line));
      assert.equal(comboEdits.length, 2, 'Expected only the two editable combo boxes');
      ref = refs(comboEdits[i])[0];
      const state = JSON.parse((await bg('inspect', { ref })).text);
      assert.ok(state.control.id === '1001' && state.valueStatus === 'available' && !state.truncated &&
        state.value === (i ? '' : app.name), 'Unexpected archive or volume field');
    } else {
      const row = tree.split('\n').find(line => line.includes(i ? '"Test subject"' : '"Test editor"'));
      ref = /\[(\d+-\d+-[a-f0-9]{16})\]/.exec(row)?.[1];
    }
    assert.ok(ref);
    const result = await bg('area', { ref });
    assert.match(result.text, /^AREA field /);
    await bg('key', { ref, value: 'Tab' }, /unavailable in this area/);
    return ref;
  });
  assert.notEqual(controls[0], controls[1]);
  await pair[0].bg('inspect', { ref: controls[1] }, /outside the chosen area/);
  await pair[0].bg('set', { ref: controls[1], value: 'blocked' }, /outside the chosen area/);
  const started = Date.now();
  const receipts = await both(pair, ({ bg }, i) => bg('set', { ref: controls[i], value: values[i] }));
  report.fieldPairMs = Date.now() - started;
  assert.ok(report.fieldPairMs >= 2950);
  const agents = receipts.map(r => /VERIFIED set .*?\nAgent ([A-F])/.exec(r.text)?.[1]);
  assert.ok(agents.every(Boolean) && agents[0] !== agents[1]);
  assert.equal(files().filter(f => f.endsWith('.ready')).length, 2);
  async function checkValues() {
    await both(pair, async ({ bg }, i) => {
      const fields = refs((await bg('tree', { depth: 10 })).text);
      assert.equal(fields.length, 1, 'Expected one scoped field');
      const state = JSON.parse((await bg('inspect', { ref: fields[0] })).text);
      assert.ok(state.valueStatus === 'available' && !state.truncated && state.value === values[i]);
    });
  }
  await checkValues();
  pass(real ? 'one 7-Zip dialog, separate archive and volume edits verified' : 'two verified fields in one inactive window');
  if (real) {
    assert.ok(!existsSync(join(app.dir, app.name)) && !existsSync(join(app.dir, values[0])));
  } else {
    assert.deepEqual((await app.send('split')).fields, values);
    const duplicate = await connect(app);
    await duplicate.bg('area', { ref: controls[0] });
    await duplicate.bg('set', { ref: controls[0], value: 'blocked' }, /area overlaps agent/);
    const whole = await connect(app);
    await whole.set('blocked', /another agent owns an area/);
    await checkValues();
    pass('overlapping and whole-window competitors refused across MCP processes');
  }
  await both(pair, c => c.stop());
}

async function surfaces({ app, pair, pass, report, folder, human }) {
  const choices = await both(pair, async ({ bg, tree }, i) => {
    const row = tree.split('\n').find(line => line.includes(i ? '"Second surface"' : '"Drawing surface"'));
    const ref = /\[(\d+-\d+-[a-f0-9]{16})\]/.exec(row)?.[1];
    assert.ok(ref);
    let selection = { ref };
    if (i) {
      const [x, y] = (await app.send('split')).right;
      selection = { frame: frame(await bg('capture')), x, y };
    }
    const selected = await bg('area', selection);
    const [, width, height, x, y] = /^AREA surface (\d+)x(\d+) at (\d+),(\d+)/.exec(selected.text);
    const pic = await bg('capture');
    assert.ok(pic.text.endsWith(width + 'x' + height + ' area-local pixels'));
    const png = Buffer.from(pic.data, 'base64');
    assert.equal(png.readUInt32BE(16), Number(width));
    assert.equal(png.readUInt32BE(20), Number(height));
    const scale = points => points.map((n, k) => Math.round(n * (k % 2 ? height / 448 : width / 392)));
    return { pic, w: Number(width), x: Number(x), y: Number(y), scale };
  });
  assert.notEqual(frame(choices[0].pic), frame(choices[1].pic));
  const [a, b] = pair;
  await a.bg('drag', { frame: frame(choices[0].pic), x: 25, y: 25, to_x: choices[0].w, to_y: 120 }, /outside the chosen area/);
  const draw = (c, pic, value, refusal) => c.bg('stroke', { frame: frame(pic), value: value.join(' ') }, refusal);
  const pine = [196,58, 112,165, 155,165, 82,255, 140,255, 53,345, 174,345, 174,385,
    218,385, 218,345, 339,345, 252,255, 310,255, 237,165, 280,165, 196,58];
  const sail = [168,257, 168,129, 83,257, 196,257, 196,57, 316,257, 196,257, 196,292,
    60,292, 106,352, 286,352, 332,292, 196,292];
  const lines = [choices[0].scale(pine), choices[1].scale(sail)];
  const result = await both(pair, (c, i) => draw(c, choices[i].pic, lines[i]));
  assert.ok(result.every(r => /DELIVERED stroke CHANGED near path/.test(r.text)));
  const { first, second } = await app.send('split');
  report.overlapMs = Math.min(first[1], second[1]) - Math.max(first[0], second[0]);
  assert.ok(report.overlapMs > 0, 'same-window strokes must overlap');
  const agents = result.map(r => /Agent ([A-F])/.exec(r.text)[1]);
  const { visible } = await human.send('pointers');
  const { bounds } = await app.send('window-state');
  for (const [i, id] of agents.entries()) {
    const { x, y } = choices[i];
    assert.ok(visible[id] && Math.abs(visible[id][0] - bounds.x - x - lines[i].at(-2)) <= 1);
    assert.ok(Math.abs(visible[id][1] - bounds.y - y - lines[i].at(-1)) <= 1);
  }
  report.pointers = visible;
  pass('two visible pointers, separate changed canvases, overlap ' + report.overlapMs + ' ms');
  const pictures = await both(pair, c => c.bg('capture'));
  for (const [i, pic] of pictures.entries()) {
    assert.notEqual(frame(pic), frame(choices[i].pic));
    writeFileSync(join(folder, 'area-' + i + '.png'), Buffer.from(pic.data, 'base64'));
  }
  await draw(a, pictures[1], [46,70,94,70], /stale background frame/);
  await draw(a, pictures[0], choices[0].scale([76,385, 316,385]));
  await a.stop();
  const wave = choices[1].scale([56,385, 91,371, 126,385, 161,371, 196,385, 231,371, 266,385, 301,371, 336,385]);
  assert.match((await draw(b, pictures[1], wave)).text, /CHANGED near path/);
  pass('neighbor changes and stop preserve the remaining area frame, crossed frames refused');
  await b.bg('capture');
  await app.send('resize-pane');
  await b.bg('capture', {}, /area moved or changed|stopped|expired|bind a new session/i);
  await b.stop();
  pass('resized area revoked');
}

export async function exerciseAreas(context) {
  const { app, real, connect, human, before, pass, files } = context;
  const open = () => both([0, 1], i => connect(app, i));
  await fields({ ...context, pair: await open() });
  if (!real) await surfaces({ ...context, pair: await open() });
  const after = await human.send('activity');
  assert.ok(after.clean && after.focused && after.ticks > before.ticks);
  assert.deepEqual([after.lost, after.clipboard, after.x, after.y], [0, before.clipboard, before.x, before.y]);
  await sleep(150);
  assert.deepEqual(files(), []);
  pass('unchanged foreground, system pointer and clipboard, all area workers stopped');
}
