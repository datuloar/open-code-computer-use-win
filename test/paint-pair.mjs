import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, root, sleep } from '../src/backend.js';
import { openPair } from './pair-client.mjs';
import { plan, paint } from './paint-canvas.mjs';
import { paintingPage } from './paint-view.mjs';

assert.equal(process.platform, 'win32');
assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
mkdirSync(join(root, 'dist'), { recursive: true });
const folder = mkdtempSync(join(root, 'dist', 'paint-'));
const prefix = '/' + randomUUID() + '/';
const record = { total: plan.length, labels: ['A', 'B'], rounds: [] };
const viewer = (poster, live) => paintingPage(record, poster, live, process.argv.includes('--english'));
const report = { status: 'running', strokes: 0 };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2));
save();
const pending = new Map();
const app = side => `<!doctype html><meta charset="utf-8"><title>Shared painting</title>
<style>body{margin:0;background:#18191c;color:white;font:16px Segoe UI}h2{height:90px;line-height:90px;margin:0 100px}canvas{display:block;margin:auto}</style>
<h2>Round 0</h2><canvas width="1080" height="620" aria-label="Drawing area"></canvas>
<script>
${paint.toString()}
const canvas=document.querySelector('canvas'),statusLine=document.querySelector('h2');
let path=[],round=0;
paint(canvas,[]);
const point=e=>[e.clientX-canvas.offsetLeft,e.clientY-canvas.offsetTop];
canvas.onmousedown=e=>{path=[point(e)]};
canvas.onmousemove=e=>{if(e.buttons===1)path.push(point(e))};
canvas.onmouseup=async e=>{
  path.push(point(e));
  const result=await fetch('stroke/${side}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({round,path})});
  if(!result.ok){statusLine.textContent='Rejected';return}
  paint(canvas,(await result.json()).flat());
  statusLine.textContent='Round '+(++round);
};
</script>`;
let origin;
const http = createServer(async (req, res) => {
  try {
    assert(req.url.startsWith(prefix));
    const page = req.url.slice(prefix.length);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET') {
      if (page === 'record') { res.end(JSON.stringify(record)); return; }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (page === '0' || page === '1') res.end(app(page));
      else if (page === 'poster') res.end(viewer(true));
      else if (!page) res.end(viewer(false, true));
      else res.writeHead(404).end();
      return;
    }
    assert(req.method === 'POST' && req.headers.origin === origin && /^stroke\/[01]$/.test(page));
    const side = Number(page.at(-1));
    let body = '';
    for await (const chunk of req) { body += chunk; assert(body.length < 2000); }
    const { round, path } = JSON.parse(body);
    assert(round === record.rounds.length && !pending.has(side));
    const [tool, x, y, u, v] = plan[round][side];
    assert.equal(path.length, 14);
    for (const point of path) {
      assert(Array.isArray(point) && point.length === 2 && point.every(Number.isInteger));
      assert(point[0] >= 0 && point[0] < 1080 && point[1] >= 0 && point[1] < 620);
    }
    assert.deepEqual(path[0], [x, y]);
    assert.deepEqual(path.at(-1), [u, v]);
    const z = round === 1 ? 3 - side : round * 2 + side;
    pending.set(side, { res, mark: { tool, path, z } });
    if (pending.size === 2) {
      record.rounds.push([pending.get(0).mark, pending.get(1).mark]);
      for (const { res: response } of pending.values()) response.end(JSON.stringify(record.rounds));
      pending.clear();
      report.strokes += 2;
      save();
    }
  } catch { res.writeHead(400).end(); }
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
origin = 'http://127.0.0.1:' + http.address().port;
const url = origin + prefix;
const watch = process.argv.includes('--watch');
const sessions = ['edge', 'chrome'];
const frames = new Map();
const client = await openPair({ preview: 'clicks', image: (id, data) => frames.set(id, Buffer.from(data, 'base64')) });
const both = fn => Promise.all(sessions.map(fn));
console.log('Paint report', folder);
try {
  if (watch) {
    console.log('Open the live viewer in your browser', url);
    await sleep(6000);
  }
  const pages = await both((id, side) => client.call(id, id, { url: url + side }));
  const targets = pages.map(text => /^TARGET (\S+)/.exec(text)[1]);
  record.labels = pages.map(text => /Agent ([AB]) \|/.exec(text)[1]);
  assert.equal(new Set(record.labels).size, 2);
  report.labels = record.labels;
  const tool = (side, action, args = {}) => client.call(sessions[side], action, { target: targets[side], ...args }, null, action === 'drag');
  for (const [round, tasks] of plan.entries()) {
    await both(async (id, side) => {
      const [, x, y, u, v] = tasks[side];
      const frame = /FRAME (\w+)/.exec(await tool(side, 'capture'))[1];
      const result = await tool(side, 'drag', { frame, x: x + 100, y: y + 90, to_x: u + 100, to_y: v + 90 });
      assert.match(result, /DELIVERED drag/);
    });
    await both(async (id, side) => {
      const deadline = Date.now() + 5000;
      while (!(await tool(side, 'tree')).includes('Round ' + (round + 1) + '"')) {
        assert(Date.now() < deadline, 'the two drawing layers did not synchronize');
        await sleep(60);
      }
    });
    console.log('PASS', round + 1, tasks[0][0], '+', tasks[1][0]);
    if (watch) await sleep(820);
  }
  assert.equal(report.strokes, plan.length * 2);
  await both((id, side) => tool(side, 'capture'));
  writeFileSync(join(folder, 'canvas.png'), frames.get('edge'));
  writeFileSync(join(folder, 'replay.html'), viewer());
  writeFileSync(join(folder, 'strokes.json'), JSON.stringify(record, null, 2));
  assert(frames.get('edge').equals(frames.get('chrome')), 'agents disagree on final pixels');
  await client.call('chrome', 'stop');
  await tool(0, 'navigate', { url: url + 'poster' });
  await tool(0, 'capture');
  writeFileSync(join(folder, 'poster.png'), frames.get('edge'));
  await client.call('edge', 'stop');
  assert(!indicatorIsUp() && !Number.isFinite(humanStopSeconds()));
  report.status = 'passed';
  console.log('Replay', join(folder, 'replay.html'));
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
