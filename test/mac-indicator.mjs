import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { indicator } from '../src/mac-indicator.js';

if (process.platform !== 'darwin' || process.argv[2] !== '--gui')
  throw Error('Run node test/mac-indicator.mjs --gui in a macOS desktop session');

const unexpected = [];
const gate = indicator(reason => unexpected.push(reason));
const seconds = 2;
process.env.OPENCODE_CU_ANNOUNCE_SECONDS = String(seconds);
async function time(label) {
  const start = performance.now();
  await gate.ready('test',0,label);
  return performance.now() - start;
}
try {
  const first = await time('Test · first action');
  const second = await time('Test · same session');
  assert(first >= seconds * 1000);
  assert(second < seconds * 1000);
  await assert.rejects(gate.ready('other',0,'Other target'), /Stop the previous/);
  await gate.stop();
  const next = await time('Test · new session');
  assert(next >= seconds * 1000);
  assert.deepEqual(unexpected,[]);
  console.log('PASS first, repeat and restart (ms)', ...[first,second,next].map(Math.round));
} finally {
  await gate.stop();
}
