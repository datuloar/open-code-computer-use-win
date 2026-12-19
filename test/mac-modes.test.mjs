import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {foregroundTools} from '../src/mac-foreground.js';

function rpc(env,method,params={}){
  const result=spawnSync(process.execPath,['--input-type=module','-e',"import {serve} from './src/macos.js'; serve()"],{
    env:{PATH:process.env.PATH,...env},input:JSON.stringify({id:1,jsonrpc:'2.0',method,params})+'\n',
    encoding:'utf8',timeout:5000
  });
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout).result;
}

test('macOS defaults to background tools and rejects direct foreground calls',()=>{
  const {tools}=rpc({},'tools/list');
  const names=tools.map(t=>t.name);
  for(const {name} of foregroundTools)assert(!names.includes(name),name);
  for(const name of ['browser','unity','vision','input','background','session'])assert(names.includes(name),name);
  assert.deepEqual(tools.find(t=>t.name==='indicator').inputSchema.properties.action.enum,['stop']);
  const refusal=rpc({},'tools/call',{name:'focus',arguments:{}});
  assert(refusal.isError);
  assert.match(refusal.content[0].text,/Tool unavailable/);
});
test('explicit foreground launch supports desktop tools and respects restricted mode',()=>{
  const env={OPENCODE_CU_MAC_FOREGROUND:'1'};
  const {tools}=rpc(env,'tools/list');
  for(const {name} of foregroundTools)assert(tools.some(t=>t.name===name),name);
  const restricted=rpc({...env,OPENCODE_CU_BACKGROUND_ONLY:'1'},'tools/list');
  assert.deepEqual(restricted.tools.map(t=>t.name).sort(),['background','indicator','windows']);
});
