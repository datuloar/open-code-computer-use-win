import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createOpenCodeHooks } from '../src/opencode.js';
import { once } from 'node:events';
import { writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { root, sleep } from '../src/backend.js';

const state = () => readdirSync(tmpdir()).filter(f => /^opencode-cu\.window-/.test(f));

export async function windowsTest({ fixture, pass, report, folder }) {
  const baseline = new Set(state());
  const files = () => state().filter(f => !baseline.has(f));
  const windows = [await fixture(false, 'Left'), await fixture(false, 'Right')];
  const human = await fixture(true, 'Front');
  await human.send('track');
  const before = await human.send('activity');
  assert.ok(before.focused);
  const clients = [];
  const routed = process.argv.includes('--routed');
  const owner = 'window-test:' + randomUUID();
  const hooks = createOpenCodeHooks({ owner });
  async function connect(app) {
    const sessionID = randomUUID();
    const server = spawn(process.execPath, [join(root, 'opencode/mcp.js'), ...routed ? [] : ['--window-team']], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env,
        ...(routed ? { OPENCODE_CU_OWNER: owner, OPENCODE_CU_ROUTED: '1' } : {}),
        OPENCODE_CU_FIXTURE_PID: String(app.pid), OPENCODE_CU_ANNOUNCE_SECONDS: '3' },
    });
    clients.push(server);
    const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
    let id = 0;
    async function call(name, args, refuse) {
      const tool = 'computer_' + name;
      if (routed) {
        if (args.action === 'bind') args.parallel = true;
        await hooks['tool.execute.before']({ tool, sessionID }, { args });
      }
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
      let timer;
      try {
        const response = await Promise.race([lines.next(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('window MCP timeout')), 35000);
        })]);
        const reply = JSON.parse(response.value);
        assert.equal(reply.id, id);
        const text = reply.result.content[0].text;
        assert.equal(!!reply.result.isError, !!refuse, text);
        if (refuse) assert.match(text, refuse);
        return { text, data: reply.result.content[1]?.data };
      } finally {
        clearTimeout(timer);
        if (routed) await hooks['tool.execute.after']({ sessionID, tool, args });
      }
    }
    const { text } = await call('background', { action: 'bind', pid: app.pid, window: app.title });
    const target = /^TARGET (\S+)/.exec(text)?.[1];
    const ref = /\[(\d+-\d+-[a-f0-9]{16})\]/.exec(text.split('\n').find(row => row.includes('"Test editor"')))?.[1];
    assert.ok(target && ref, text);
    const bg = (action, extra = {}, refuse) => call('background', { action, target, ...extra }, refuse);
    return { target, bg, call, set: (value, refuse) => bg('set', { ref, value }, refuse),
      stop: () => call('indicator', { action: 'stop' }) };
  }
  try {
    const [a, b] = await Promise.all(windows.map(connect));
    const pair = [a, b];
    await a.bg('tree', { target: b.target }, /bound to this session/);
    if (!routed) await a.call('focus', { pid: windows[0].pid }, /native window tools/);
    const t0 = Date.now();
    const writes = await Promise.all(pair.map((c, i) => c.set(i ? 'Right window' : 'Left window')));
    report.startupMs = Date.now() - t0;
    assert.ok(report.startupMs >= 2950);
    const agents = writes.map(r => /Agent ([A-F])/.exec(r.text)?.[1]);
    assert.ok(agents.every(Boolean) && agents[0] !== agents[1]);
    assert.equal(files().filter(f => f.endsWith('.ready')).length, 2);
    for (const [i, w] of windows.entries())
      assert.equal(readFileSync(join(w.dir, 'text.txt'), 'utf8'), i ? 'Right window' : 'Left window');
    pass('two independent countdowns, labels and verified text writes');
    const duplicate = await connect(windows[0]);
    await duplicate.set('blocked', /another agent owns this window/);
    pass('reject a competing writer in another MCP process');
    const first = (await human.send('pointers')).visible;
    const surfaces = await Promise.all(windows.map(w => w.send('surface')));
    const frames = await Promise.all(pair.map(c => c.bg('capture')));
    await Promise.all(pair.map((c, i) => {
      const { x, y, width, height } = surfaces[i];
      return c.bg('drag', { frame: frames[i].text.split(' ')[1], x, y: i ? y + height : y,
        to_x: x + width, to_y: i ? y : y + height });
    }));
    const events = await Promise.all(windows.map(w => w.send('surface')));
    for (const e of events) assert.deepEqual(e.counts, [1, 12, 1, 0]);
    const [l, r] = events.map(e => e.interval);
    report.overlapMs = Math.min(l[1], r[1]) - Math.max(l[0], r[0]);
    assert.ok(report.overlapMs > 0, 'native drags did not overlap');
    const last = (await human.send('pointers')).visible;
    for (const [i, letter] of agents.entries()) {
      assert.ok(first[letter] && last[letter], 'agent ' + letter + ' cursor not visible');
      assert.notDeepEqual(first[letter], last[letter]);
      const { bounds } = await windows[i].send('window-state');
      const surface = surfaces[i];
      assert.ok(Math.abs(last[letter][0] - bounds.x - surface.x - surface.width) <= 1);
      assert.ok(Math.abs(last[letter][1] - bounds.y - surface.y - (i ? 0 : surface.height)) <= 1);
    }
    report.pointers = { first, last };
    pass('both labelled cursor windows moved to their own drag endpoints');
    const pictures = await Promise.all(pair.map(c => c.bg('capture')));
    for (const [i, pic] of pictures.entries()) {
      assert.notEqual(pic.text, frames[i].text);
      writeFileSync(join(folder, 'window-' + i + '.png'), Buffer.from(pic.data, 'base64'));
    }
    pass('native drag overlap ' + report.overlapMs + ' ms and changed window pixels');
    await a.stop();
    assert.equal(files().filter(f => f.endsWith('.ready')).length, 1);
    await b.set('Completed');
    const after = await human.send('activity');
    assert.ok(after.clean && after.focused && after.ticks > before.ticks + 20);
    assert.deepEqual([after.lost, after.clipboard, after.x, after.y], [0, before.clipboard, before.x, before.y]);
    pass('independent stop, foreground typing, focus, cursor and clipboard');
    await b.stop();
  } finally {
    await hooks.dispose();
    await Promise.all(clients.map(async server => {
      if (server.exitCode !== null) return;
      const exit = once(server, 'exit');
      server.stdin.end();
      const timer = setTimeout(() => server.kill(), 6000);
      try { await exit; } finally { clearTimeout(timer); }
    }));
    await sleep(100);
  }
  assert.deepEqual(files(), []);
  pass('all private indicators cleaned up');
}
