import assert from 'node:assert/strict';
import { macHooks } from '../src/mac-hooks.js';
import { ControlLease } from '../src/control-lease.js';

const hooks=macHooks(process.execPath);
const config={};
await hooks.config(config);
const owner=config.mcp.computer.environment.OPENCODE_CU_MAC_OWNER;
async function bind(sessionID,tool='computer_windows',args={}){
  await hooks['tool.execute.before']({sessionID,tool},{args});
  return args._cu && new ControlLease(owner,args._cu);
}
try {
  const left=await bind('first');
  const right=await bind('second');
  assert.notEqual(left.id,right.id);
  assert.equal((await bind('first')).id,left.id);
  assert.equal(left.kind(),'mac');
  await assert.rejects(bind('first','computer_browser',{_cu:right.id}),/Invalid/);
  await hooks.event({event:{type:'session.idle',properties:{sessionID:'first'}}});
  assert.equal(left.kind(),'');
  assert.equal(right.kind(),'mac');
  assert.notEqual((await bind('first')).id,left.id);
  await bind('second','bash');
  assert.equal(right.kind(),'');
  console.log('PASS isolated chat bindings, idle cleanup and revocation');
} finally {await hooks.dispose()}
