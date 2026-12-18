import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { indicatorIsUp, humanStopSeconds, brokerIsUp } from '../src/backend.js';
import { openPair } from './pair-client.mjs';

assert.equal(process.platform, 'win32');
assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-scale-'));
const report = { status: 'running', jobs: 12, delayMs: 180, samples: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2));
save();
console.log('Scale report', folder);
let peak = 0, pending = 0;
const http = createServer((req, res) => {
  if (!/^\/job-\d+$/.test(req.url)) { res.writeHead(404).end(); return; }
  pending++;
  peak = Math.max(peak, pending);
  setTimeout(() => {
    pending--;
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>' + req.url.slice(1) + '</title><button>Check</button>');
  }, report.delayMs);
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + http.address().port + '/job-';
const client = await openPair({ limit: 6, preview: 'off' });
const capacity = async () => JSON.parse(await client.call('coordinator', 'capacity'));
try {
  report.capacity = await capacity();
  console.log('Initial capacity', report.capacity);
  const count = report.capacity.additional;
  assert(count >= 2, 'at least two available browsers required to compare throughput');
  const ids = Array.from({ length: count }, (_, i) => 'session-' + i);
  const started = Date.now();
  const pages = await Promise.all(ids.map((id, i) => client.call(id, i % 2 ? 'chrome' : 'edge',
    { resource: 'slot-' + i, url: url + i })));
  report.startupMs = Date.now() - started;
  assert(report.startupMs >= 5000 && pages.every((page, i) => page.includes('TREE job-' + i + ' ')));
  assert.equal(new Set(pages.map(text => /Agent ([A-F]) \|/.exec(text)[1])).size, count);
  const targets = pages.map(text => /^TARGET (\S+)/.exec(text)[1]);
  assert.equal(new Set(targets).size, count);
  assert.equal((await capacity()).active, count);
  for (const workers of [1, 2, 3, 4, 6].filter(n => n <= count)) {
    peak = 0;
    const start = performance.now();
    let next = 0;
    await Promise.all(ids.slice(0, workers).map(async (id, index) => {
      while (next < report.jobs) {
        const job = next++;
        const result = await client.call(id, 'navigate', { target: targets[index], url: url + job });
        assert(result.includes('TREE job-' + job + ' '));
      }
    }));
    const elapsedMs = Math.round(performance.now() - start);
    const sample = { workers, elapsedMs, peak, pagesPerSecond: Number((1000 * report.jobs / elapsedMs).toFixed(2)) };
    report.samples.push(sample);
    console.log(sample);
    save();
    if (workers > 1) assert(peak >= 2);
  }
  await client.call(ids.at(-1), 'stop');
  await client.call('overlap', 'edge', { resource: 'slot-0', url: url + '0' }, /resource is held/);
  assert.equal((await capacity()).active, count - 1);
  await Promise.all(ids.slice(0, -1).map(id => client.call(id, 'stop')));
  assert.equal((await capacity()).active, 0);
  assert(!indicatorIsUp() && !Number.isFinite(humanStopSeconds()));
  report.status = 'passed';
  console.log('PASS isolated targets, concurrent work, resource conflict and independent release');
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  save();
  await client.close();
  http.closeAllConnections();
  http.close();
}
