import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { browserAlias } from '../src/mac-compat.js';
import { parseMacCommand } from '../src/mac-cli.js';

test('macOS Windows-style browser routes isolate targets and validate frame operands',()=>{
  const {args,target}=browserAlias({action:'chrome',url:'https://example.org/',resource:'fixture'});
  assert.deepEqual(args,{action:'open',url:'https://example.org/',resource:'fixture',engine:'chrome'});
  assert.match(target,/^chrome:[0-9a-f]{32}$/);
  const drag={action:'drag',target,frame:'f'.repeat(24),x:2,y:3,to_x:5,to_y:10};
  assert.throws(()=>browserAlias(drag),/Unknown/);
  assert.throws(()=>browserAlias(drag,'chrome:'+'1'.repeat(32)),/Unknown/);
  assert.throws(()=>browserAlias({...drag,frame:'stale'},target),/frame/);
  assert.deepEqual(browserAlias(drag,target).args,{action:'drag',frame:drag.frame,x:2,y:3,toX:5,toY:10});
  assert.equal(browserAlias({action:'bind',pid:42}),undefined);
  assert.throws(()=>browserAlias({action:'edge_tab',url:'https://example.org/path'}),/origin/);
  assert.equal(browserAlias({action:'edge_tab',url:'https://example.org'}).args.action,'edge_tab');
});

test('macOS CLI parses commands without executing UI operations',()=>{
  const parsed=s=>JSON.parse(JSON.stringify(parseMacCommand(s.split(' '))));
  assert.deepEqual(parsed('background tree --target test --offset 9').arguments,{action:'tree',target:'test',offset:9});
  assert.deepEqual(parsed('invoke Button --pid 33'),{name:'tap',arguments:{text:'Button',pid:33,method:'invoke'}});
  assert.deepEqual(parsed('wheel -240 --horizontal').arguments,{notches:-2,horizontal:true});
  assert.deepEqual(parsed('shot --region 4 5 6 7').arguments,{x:4,y:5,width:6,height:7});
  for(const s of ['key Enter down','run shell','focus','background bind --pid NaN','click 1 4 2 extra','wheel 10'])assert.throws(()=>parsed(s));
});

function request(call, env = {}) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', "import {serve} from './src/macos.js';serve()"], {
    input: JSON.stringify({ id: 1, jsonrpc: '2.0', ...call }) + '\n', encoding: 'utf8', timeout: 5000,
    env: { PATH: process.env.PATH, ...env }
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout).result;
}

test('macOS MCP advertises the installed package version', () => {
  const info = request({ method: 'initialize', params: { protocolVersion: '2025-06-18' } }).serverInfo;
  assert.equal(info.version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('macOS windowless dispatch and targeted input are enforced beyond tools/list',()=>{
  const rpc = (env, name, args) => request(name
    ? { method: 'tools/call', params: { name, arguments: args } }
    : { method: 'tools/list' }, env);
  const env={OPENCODE_CU_MAC_WINDOWLESS:'1',OPENCODE_CU_MAC_FOREGROUND:'1',OPENCODE_CU_MAC_TARGETED:'1'};
  const list=rpc(env).tools;
  assert.deepEqual(list.map(t=>t.name).sort(),['browser','indicator','session','vision']);
  for(const [name,action] of [['browser','open'],['vision','capture'],['background','bind'],['input','click'],['indicator','start']]){
    const result=rpc(env,name,{action});
    assert(result.isError);
    assert.match(result.content[0].text,/unavailable/);
  }
  assert.match(rpc({},'input',{action:'click'}).content[0].text,/unavailable/);
  assert.equal(rpc({},'background',{action:'sessions'}).isError,false);
});
