import assert from 'node:assert/strict';
import {unity} from '../src/mac-unity.js';
await assert.rejects(unity({project:'/tmp',action:'eval'}), /Unknown/);
await assert.rejects(unity({project:'relative',action:'status'}), /absolute/);
await assert.rejects(unity({project:'/tmp',action:'status',signal:AbortSignal.abort()}), {name:'AbortError'});
const project=process.argv[2];
if(project) {
  const run=action=>unity({project,action});
  const state=await run('status');
  assert(state.pid>0);
  assert(Array.isArray((await run('hierarchy')).objects));
  if(process.argv[3]==='--disposable-batch') {
    assert(!state.playing && !state.active && !state.busy);
    for(const action of ['play','pause','step','resume','stop']){
      const response=await run(action);
      assert(response.verified);
      console.log(action,response.frame);
    }
  }
}
console.log('Unity checks passed');
