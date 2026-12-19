import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
const s=spawn(process.execPath,['opencode/mcp.js'],{stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:s.stdout})[Symbol.asyncIterator]();
let id=0;
async function rpc(method,params={}){
  s.stdin.write(JSON.stringify({id:++id,jsonrpc:'2.0',method,params})+'\n');
  const r=JSON.parse((await lines.next()).value);
  assert.equal(r.id,id);
  return r.result;
}
const tool=(name,args={})=>rpc('tools/call',{name,arguments:args});
const data=r=>{assert(!r.isError,r.content[0].text);return JSON.parse(r.content[0].text)};
try{
  await rpc('initialize');
  const names=(await rpc('tools/list')).tools.map(t=>t.name);
  for(const name of ['background','browser','indicator','input','session','vision','windows','click','drag','focus','see','screenshot','wait'])assert(names.includes(name));
  const a=data(await tool('windows'));
  console.log('apps',a.apps.length,'trusted',a.trusted);
  assert(a.trusted);
  const pid=a.apps.find(x=>x.pid===Number(process.argv[2])&&x.pid!==a.frontmostPID)?.pid;
  assert(pid,'Pass an inactive test app PID');
  assert((await tool('background',{action:'bind',pid:a.frontmostPID})).isError);
  const {target,elements}=data(await tool('background',{action:'bind',pid}));
  assert(elements.length);
  const ref=elements[0].ref;
  assert.equal(data(await tool('background',{action:'inspect',target,ref})).role,'AXWindow');
  assert((await tool('background',{action:'invoke',target,ref})).isError);
  data(await tool('background',{action:'tree',target}));
  assert((await tool('background',{action:'inspect',target,ref})).isError);
  data(await tool('indicator',{action:'stop'}));
  assert((await tool('background',{action:'tree',target})).isError);
  console.log('PASS',elements.length,'elements');
}finally{s.stdin.end()}
