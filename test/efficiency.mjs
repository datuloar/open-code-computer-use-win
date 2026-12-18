import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPair } from './pair-client.mjs';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, root } from '../src/backend.js';
import { publishedTools } from '../src/mcp.js';

assert.equal(process.platform, 'win32');
assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
const browser = process.argv[2] || 'edge';
assert(['edge', 'chrome'].includes(browser));
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-efficiency-'));
console.log('Efficiency report', folder);
const catalog = restricted => JSON.stringify(publishedTools(restricted).map(({ name, description, inputSchema }) =>
  ({ name, description, inputSchema })));
const filtered = Boolean(publishedTools(true).find(tool => tool.name === 'background').inputSchema.properties.query);
const report = { status: 'running', version: JSON.parse(readFileSync(join(root, 'package.json'))).version,
  browser, filtered, compositing: filtered && (process.env.OPENCODE_CU_COMPOSITING ?? 'software') === 'software' ? 'software' : 'browser',
  observations: {}, timings: {}, samples: 11 };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2));
save();
const samples = { bothTools: catalog(false), backgroundTools: catalog(true) };
for (const name of ['INSTRUCTIONS', 'BACKGROUND', 'SKILL']) {
  samples[name] = readFileSync(join(root, 'opencode', name + '.md'), 'utf8').replaceAll('\r\n', '\n');
}
const controls = Array.from({ length: 159 }, (_, i) => {
  if (i === 108) return '<input aria-label="Project note" value="Draft">';
  if (i === 157) return '<input aria-label="Archive note" value="Archive">';
  if (i === 158) return '<button aria-label="Restricted" disabled>Blocked</button>';
  return '<button>Open project ' + String(i + 1).padStart(3, '0') + '</button>';
}).join('');
const http = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('<!doctype html><title>Project index</title><style>button{width:125px;height:26px}</style>' + controls);
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + http.address().port + '/';
const images = [];
const client = await openPair({ preview: 'clicks', image: (_, data) => images.push(Buffer.byteLength(data, 'base64')) });
const call = (action, args) => client.call('reader', action, args);
const observe = (key, text) => {
  samples[key] = text;
  report.observations[key] = Buffer.byteLength(text);
  return text;
};
const measure = async (label, action) => {
  const values = [];
  let result = await action();
  for (let i = 0; i < report.samples; i++) {
    const start = performance.now();
    result = await action();
    values.push(Math.round((performance.now() - start) * 10) / 10);
  }
  values.sort((a, b) => a - b);
  report.timings[label] = { medianMs: values[Math.floor(values.length / 2)], maxMs: values.at(-1), minMs: values[0] };
  return result;
};
try {
  const started = performance.now();
  const open = observe('open', await call(browser, { url, ...(filtered && { query: 'Project note' }) }));
  report.startupMs = Math.round(performance.now() - started);
  assert(report.startupMs >= 5000 && indicatorIsUp());
  const target = /^TARGET (\S+)/.exec(open)?.[1];
  const ref = /\[([^\]]+)\] Edit "Project note"/.exec(open)?.[1];
  assert(target && ref, 'missing project note in first observation');
  const step = (action, extra) => call(action, { target, ...extra });
  const first = observe('tree', await measure('tree', () => step('tree')));
  report.firstRows = first.split('\n').filter(line => line.startsWith('[')).length;
  assert(!first.includes('Archive note'));
  const invoke = /\[([^\]]+)\] Button "Open project 001"/.exec(first)?.[1];
  assert(invoke);
  if (filtered) {
    assert.equal(report.firstRows, 32);
    assert.match(await step('tree', { query: 'Open project', offset: 32 }), /32 controls, top frame, next offset=64\)\n\[.+?\] Button "Open project 033"/);
    const focused = observe('focused', await measure('focused', () => step('tree', { query: 'PROJECT   NOTE' })));
    assert(focused.includes(ref) && !focused.includes('Open project') && !open.includes('Open project'));
    assert.match(await step('tree', { query: 'Archive note' }), /Edit "Archive note"/);
    assert.match(await step('tree', { query: 'Restricted' }), /"Restricted".*disabled/);
    const all = new Set();
    let page = first;
    const pages = [];
    for (let i = 0; i < 10; i++) {
      pages.push(page);
      for (const match of page.matchAll(/^\[([^\]]+)\]/gm)) {
        assert(!all.has(match[1]), 'duplicate ref across pages');
        all.add(match[1]);
      }
      const next = /next offset=(\d+)/.exec(page);
      if (!next) break;
      page = await step('tree', { offset: Number(next[1]) });
    }
    assert.equal(all.size, 160);
    assert.equal(pages.length, 5);
    observe('unfilteredPages', pages.join('\n'));
    report.pagedRows = all.size;
  }
  const read = () => step('inspect', { ref });
  observe('inspect', await measure('inspect', read));
  observe('append', await step('append', { ref, value: ' checked' }));
  const verified = observe('verified', await read());
  const field = JSON.parse(verified.split('\n')[0]);
  assert.equal(field.valueStatus, 'available');
  assert.equal(field.truncated, false);
  assert.equal(field.value, 'Draft checked');
  if (filtered) assert.match(await step('tree', { query: 'Draft checked' }), /0 controls, top frame\)/);
  observe('invoke', await measure('invokeWithPreview', () => step('invoke', { ref: invoke })));
  await measure('capture', () => step('capture'));
  assert.equal(images.length, report.samples + 1);
  report.imageBytes = images.at(-1);
  observe('stop', await call('stop'));
  assert(!indicatorIsUp() && !Number.isFinite(humanStopSeconds()));
  writeFileSync(join(folder, 'samples.json'), JSON.stringify(samples));
  report.status = 'passed';
  console.log(JSON.stringify(report));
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
