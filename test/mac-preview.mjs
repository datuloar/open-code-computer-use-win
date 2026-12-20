import assert from 'node:assert/strict';
import { browserTask, MacBrowser } from '../src/mac-browser.js';
import { previewPacket } from '../src/browser-preview.js';
import { BrowserSession } from '../src/browser-session.js';

const target = 'chrome:'+'a'.repeat(32);
const ref = '1-2-'+'0'.repeat(16);
const frame = 'f'.repeat(24);
const drag = {action:'drag',x:1,y:2,toX:12,toY:45,frame};
const task = input => browserTask(input,target);
assert.deepEqual(task(drag), {action:'drag',x:1,y:2,to_x:12,to_y:45,frame});
assert.equal(task({action:'click',ref}).action,'invoke');
assert.equal(task({action:'click',x:0,y:0,frame}).action,'click');
assert.equal(task({action:'open',url:'https://example.org',query:'search'}).action,'navigate');
for (const input of [{...drag,x:1280},{...drag,y:-1},{...drag,toY:800},{...drag,x:1.2},
  {...drag,frame:undefined},{...drag,frame:'a'},{...drag,ref},{action:'click',ref,frame},
  {action:'scroll',ref,value:'left'},{action:'key',ref,value:'Meta'},{action:'append',ref,value:''}])
  assert.throws(() => task(input));

const prior = process.env.OPENCODE_CU_PREVIEW;
try {
  process.env.OPENCODE_CU_PREVIEW = 'clicks';
  const png = Buffer.alloc(30).toString('base64');
  const packet = previewPacket(task(drag),[0,0,500,500],png);
  assert.deepEqual(Array.from({length:6},(_,i)=>packet.readInt32LE(i*4)),[30,1,1,2,12,45]);
  const browser = new MacBrowser();
  browser.started = true;
  let count = 0;
  const gate = {check(){}, ready:()=> 'READY', preview:async (_,input,box,data)=>{
    assert.equal(input.action,'drag');
    assert.deepEqual(box,[0,0,500,500]);
    assert.equal(data,png);
    count++;
    return true;
  }};
  const session = browser.session = new BrowserSession('chrome',undefined,{},gate);
  session.frame = async () => ({id:'frame',loaderId:'loader',url:'https://example.org'});
  session.page = async method => {
    if (method === 'Page.createIsolatedWorld') return {executionContextId:1};
    if (method === 'Runtime.callFunctionOn') return {result:{value:{text:'ok',box:[0,0,500,500]}}};
    if (method === 'Page.captureScreenshot') return {data:png};
    assert.fail(method);
  };
  const shot = await browser.run({action:'capture'});
  assert.equal(shot.png,png);
  await assert.rejects(browser.run(drag),/stale browser frame/);
  assert.equal(count,0);
  assert.equal((await browser.run({...drag,frame:shot.frame})).localPreview,true);
  process.env.OPENCODE_CU_PREVIEW='off';
  assert.equal((await browser.run({...drag,frame:shot.frame})).localPreview,undefined);
  assert.equal(count,1);
} finally {
  if (prior === undefined) delete process.env.OPENCODE_CU_PREVIEW;
  else process.env.OPENCODE_CU_PREVIEW = prior;
}
console.log('PASS browser command validation, frames, preview packet and dispatch');
