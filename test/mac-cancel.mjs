import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
const proc=spawn(process.execPath,['opencode/mcp.js'],{stdio:['pipe','pipe','inherit'],env:{...process.env,OPENCODE_CU_ANNOUNCE_SECONDS:'5'}});
const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
const send=(id,name,args)=>proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');
const read=async()=>JSON.parse((await lines.next()).value);
try{
  send(1,'browser',{action:'click',ref:'x',url:'https://example.invalid/'});
  assert.match((await read()).result.content[0].text,/Unexpected url/);
  send(2,'input',{action:'click',target:'x',frame:'y',x:10,y:10,key:'Space'});
  assert.match((await read()).result.content[0].text,/Unexpected key/);
  send(3,'browser',{action:'open',url:'http://127.0.0.1:1/'});
  await delay(600);
  send(4,'indicator',{action:'stop'});
  const responses=[await read(),await read()].sort((a,b)=>a.id-b.id);
  assert.match(responses[0].result.content[0].text,/Cancelled/);
  assert.equal(responses[1].result.isError,false);
  send(5,'browser',{action:'tree'});
  assert.match((await read()).result.content[0].text,/Open browser first/);
  console.log('PASS invalid parameter guards, cancellation before browser launch');
}finally{proc.stdin.end()}
