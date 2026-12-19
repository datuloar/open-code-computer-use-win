import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

if(process.platform!=='darwin')throw Error('Requires macOS');
const dir=mkdtempSync(join(tmpdir(),'mac-team-'));
const gates=[];
const unexpected=[];
const old=process.env.OPENCODE_CU_ANNOUNCE_SECONDS;
try{
  const source=readFileSync('backends/macos/confirm.swift','utf8')
    .replace(/^let directory = .*$/m,'let directory = URL(fileURLWithPath:CommandLine.arguments[0]).deletingLastPathComponent()')
    .replace('panel.orderFrontRegardless()','').replace('p.orderFrontRegardless()','')
    .replace('guard panel.occlusionState.contains(.visible)','guard !panel.isVisible && panel.ignoresMouseEvents')
    .replace('let down = escape()','let down = false')
    .replace(/^    guard RegisterEventHotKey.*$/m,'    exit(11)')
    .replace('phase = "Working"\n            detail',`if line.contains("verify") {
                guard let count = Int(String(line.suffix(1))), composition.count == count,
                      let row=composition.firstIndex(of:slot),
                      panel.frame.maxY == area.maxY-(row==0 ? 16 : 44)-CGFloat(row)*34,
                      header.isHidden == (row != 0), hint.isHidden == (row != 0),
                      phase == (line.contains("failed") ? "Error" : "Ready") else {exit(12)}
            }
            phase = "Working"
            detail`);
  for(const key of ['orderFront','RegisterEventHotKey','let down = escape()','fm.homeDirectoryForCurrentUser'])
    assert(!source.includes(key),key);
  assert(source.includes('composition.count == count'));
  const swift=join(dir,'team.swift'),binary=join(dir,'confirm');
  writeFileSync(swift,source);
  const build=spawnSync('swiftc',[swift,'-o',binary],{encoding:'utf8'});
  assert.equal(build.status,0,build.stderr);
  const js=readFileSync('src/mac-indicator.js','utf8')
    .replace("'./settings.js'",JSON.stringify(pathToFileURL(resolve('src/settings.js')).href))
    .replace("'../backends/macos/confirm'","'./confirm'");
  assert(!js.includes('backends/macos/confirm'));
  const module=join(dir,'gate.mjs');
  writeFileSync(module,js);
  const {indicator,browserAgents,browserResult}=await import(pathToFileURL(module));
  process.env.OPENCODE_CU_ANNOUNCE_SECONDS='1';
  const create=()=>{const gate=indicator(reason=>unexpected.push(reason));gates.push(gate);return gate};
  const open=gate=>gate.ready('browser:0',0,'chrome  ·  open  ·  private.example');
  await Promise.all(Array.from({length:6},()=>open(create())));
  assert.deepEqual(browserAgents().map(a=>a.agent),[...'ABCDEF']);
  assert(browserAgents().every(a=>a.phase==='busy'&&a.action==='open'&&a.engine==='chrome'));
  assert(!JSON.stringify(browserAgents()).includes('private.example'));
  const seventh=indicator(()=>{});
  try {await assert.rejects(open(seventh),/Another session/)} finally {await seventh.stop()}
  const verify=async count=>{
    const active=gates.filter(g=>g.pid);
    assert.equal(active.length,count);
    for(const g of active)browserResult(g.pid,g.slot!==3);
    await delay(550);
    assert.equal(browserAgents().filter(a=>a.phase==='error').length,1);
    await Promise.all(active.map(g=>g.ready('browser:0',0,'chrome  ·  verify  ·  '+(g.slot===3?'failed':'ok')+count)));
  };
  await verify(6);
  await gates.find(g=>g.slot===0).stop();
  await verify(5);
  await open(create());
  await verify(6);
  assert.deepEqual(unexpected,[]);
}finally{
  await Promise.all(gates.map(g=>g.stop()));
  if(old===undefined)delete process.env.OPENCODE_CU_ANNOUNCE_SECONDS;
  else process.env.OPENCODE_CU_ANNOUNCE_SECONDS=old;
  rmSync(dir,{recursive:true,force:true});
}
console.log('PASS six hidden indicator slots, header handoff, overflow, error, release and reuse');
