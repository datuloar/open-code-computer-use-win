import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const s=spawn(process.execPath,['opencode/mcp.js'],{stdio:['pipe','pipe','inherit']});
const pending=new Map();
let counter=0;
createInterface({input:s.stdout}).on('line',line=>{
  const {id,result}=JSON.parse(line);
  const {resolve,reject}=pending.get(id);
  pending.delete(id);
  const data=JSON.parse(result.content[0].text);
  if(result.isError)reject(Error(data));else resolve(data);
});
function call(name,args){
  return new Promise((resolve,reject)=>{
    const id=++counter;
    pending.set(id,{resolve,reject});
    s.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');
  });
}
const timer=setTimeout(()=>{s.kill();throw Error('Timed out')},25000);
try{
  const [{session:a},{session:b}]=await Promise.all([1,2].map(()=>call('session',{action:'open'})));
  assert.notEqual(a,b);
  const [x,y]=await Promise.all([a,b].map(session=>call('windows',{session})));
  assert(x.trusted&&y.trusted);
  const pid=x.apps.find(app=>app.pid===Number(process.argv[2])&&app.pid!==x.frontmostPID)?.pid;
  assert(pid,'Pass an inactive test app PID');
  const [left,right]=await Promise.all([a,b].map(session=>call('background',{action:'bind',pid,session})));
  assert.notEqual(left.target,right.target);
  await assert.rejects(call('background',{session:b,target:left.target,action:'tree'}),/Bind/);
  await assert.rejects(call('input',{session:a,action:'click',target:left.target,frame:'expired',x:1,y:1}),/fresh frame/);
  await call('session',{session:a,action:'close'});
  await assert.rejects(call('windows',{session:a}),/Unknown session/);
  const tree=await call('background',{action:'tree',target:right.target,session:b});
  assert(tree.elements.length);
  console.log('PASS concurrent bindings, isolation, stale frame, individual shutdown');
  await call('session',{session:b,action:'close'});
  console.log(await call('vision',{action:'status'}),await call('input',{action:'status'}));
  await assert.rejects(call('unity',{action:'status',project:process.cwd()}));
  await assert.rejects(call('browser',{action:'open',url:'file:///tmp'}));
}finally{clearTimeout(timer);s.stdin.end()}
