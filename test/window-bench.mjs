import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { root } from '../src/backend.js';
import { sourceFingerprint } from '../src/selftest.js';

const pids = process.argv.slice(2).map(Number);
if (process.platform !== 'win32' || pids.length < 2 || pids.length > 6 ||
    new Set(pids).size !== pids.length || pids.some(pid => !Number.isInteger(pid) || pid < 1 || pid > 2147483647))
  throw Error('Use node test/window-bench.mjs <pid1> <pid2> [pid3 ... pid6] for 2-6 different visible processes');

const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-observe-'));
const report = { sourceSha256: sourceFingerprint(root), status: 'running', kind: 'read-only UIA',
  clients: [], sequentialMs: [], parallelMs: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(join(folder, 'report.json'));
save();

function client(pid, slot) {
  const child = spawn(process.execPath, [join(root, 'opencode/mcp.js')], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, OPENCODE_CU_BACKGROUND_ONLY: '1', OPENCODE_CU_FIXTURE_PID: String(pid) },
  });
  const ended = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const metrics = { slot, coldMs: null, references: [] };
  report.clients.push(metrics);
  let id = 0, target;
  async function observe() {
    const started = performance.now();
    const args = target ? { action: 'tree', target, depth: 10 } : { action: 'bind', pid, depth: 10 };
    const request = { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: 'background', arguments: args } };
    child.stdin.write(JSON.stringify(request) + '\n');
    let timer;
    try {
      const row = await Promise.race([lines.next(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('MCP timeout')), 30000);
      })]);
      const reply = JSON.parse(row.value);
      const text = reply.result?.content?.[0]?.text ?? '';
      if (reply.id !== id || reply.error || reply.result.isError) {
        const reason = /minimi[sz]ed|multiple windows|no matching window|stale background target|outside the test fixture|expired|timed out/i.exec(text);
        throw Error('Window ' + slot + ': ' + (reason?.[0] ?? 'read failed'));
      }
      const match = /^TARGET (-?\d+:(\d+):\d+)\r?\n/.exec(text);
      if (!match || Number(match[2]) !== pid || target && match[1] !== target) throw Error('Window binding changed');
      if (!target) metrics.coldMs = Math.round(performance.now() - started);
      target = match[1];
      metrics.references.push((text.match(/\[\d+-\d+-[a-f0-9]{16}\]/g) || []).length);
    } finally { clearTimeout(timer); }
  }
  return { observe, close: async () => { child.stdin.end(); await ended; } };
}

const clients = pids.map((pid, i) => client(pid, i + 1));
async function measure(parallel) {
  const started = performance.now();
  if (parallel) await Promise.all(clients.map(c => c.observe()));
  else for (const c of clients) await c.observe();
  const elapsed = Math.round(performance.now() - started);
  report[parallel ? 'parallelMs' : 'sequentialMs'].push(elapsed);
  save();
}

try {
  await Promise.all(clients.map(c => c.observe()));
  for (let i = 0; i < 6; i++) {
    await measure(i % 2 === 1);
    await measure(i % 2 === 0);
  }
  const median = samples => {
    const sorted = samples.slice().sort((a, b) => a - b);
    return (sorted[2] + sorted[3]) / 2;
  };
  report.sequentialMedianMs = median(report.sequentialMs);
  report.parallelMedianMs = median(report.parallelMs);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.reason = /^Window \d+: |^Window binding changed$|^MCP timeout$/.test(error.message) ? error.message : 'MCP connection failed';
  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map(c => c.close()));
  save();
  console.log(JSON.stringify(report));
}
