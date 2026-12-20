import {MacPipe,macCapacity} from '../src/mac-browser.js';
import {checkHumanStop} from '../src/mac-indicator.js';
import {browserLimit} from '../src/browser-capacity.js';
import {existsSync} from 'node:fs';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';

if(process.platform!=='darwin'||process.argv[2]!=='--headless')throw Error('Use --headless on macOS');
const pipes=[];
const limit=Math.min(browserLimit(),Math.floor(cpus().length/2));
async function blank(pipe){
  checkHumanStop();
  const {targetInfos}=await pipe.send('Target.getTargets');
  const pages=targetInfos.filter(t=>t.type==='page');
  assert.equal(pages.length,1);
  assert.equal(pages[0].url,'about:blank');
  return pages[0].targetId;
}
try{
  for(let i=0;i<limit;i++){
    const budget=await macCapacity(1);
    if(!budget.additional){console.log('Admission stopped',budget.reason);break}
    checkHumanStop();
    const pipe=new MacPipe();
    pipes.push(pipe);
    pipe.engine='chrome';
    await pipe.start();
    await blank(pipe);
  }
  assert(pipes.length);
  const ids=await Promise.all(pipes.map(blank));
  assert.equal(new Set(ids).size,pipes.length);
  assert.equal(new Set(pipes.map(p=>p.profile)).size,pipes.length);
  await pipes[0].close();
  assert.deepEqual(await Promise.all(pipes.slice(1).map(blank)),ids.slice(1));
  console.log('PASS isolated blank profiles',pipes.length,'of',limit);
}finally{
  await Promise.all(pipes.map(p=>p.close()));
  for(const p of pipes)if(p.profile)assert(!existsSync(p.profile));
}
