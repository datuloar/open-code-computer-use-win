import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

if(process.platform!=='darwin')throw Error('macOS required');
const dir=mkdtempSync(join(tmpdir(),'mac-setup-'));
const folder=join(dir,'opencode');
const path=join(folder,'opencode.json');
const run=(action,status=0)=>{
  const r=spawnSync(process.execPath,['src/mac-setup.js',action],{env:{PATH:process.env.PATH,XDG_CONFIG_HOME:dir,HOME:dir},encoding:'utf8'});
  assert.equal(r.status,status,r.stderr);
};
const read=()=>readFileSync(path,'utf8');
try{
  mkdirSync(folder);
  run('install');
  run('uninstall');
  assert(!existsSync(path));
  const original=JSON.stringify({model:'example',mcp:{custom:{enabled:false}},plugin:['custom']});
  writeFileSync(path,original);
  run('install');
  const first=read();
  assert(readdirSync(folder).some(f=>f.endsWith('.bak')&&readFileSync(join(folder,f),'utf8')===original));
  run('install');
  assert.equal(first,read());
  run('uninstall');
  assert.equal(read(),original);
  run('install');
  writeFileSync(path,JSON.stringify({...JSON.parse(read()),model:'changed'}));
  run('uninstall');
  assert.deepEqual(JSON.parse(read()),{...JSON.parse(original),model:'changed'});
  for(const text of ['{"mcp":{"computer":{}}}','invalid JSON']){
    writeFileSync(path,text);
    run('install',1);
    assert.equal(read(),text);
  }
  console.log('PASS isolated setup, backup, conflict detection and removal');
}finally{rmSync(dir,{recursive:true,force:true})}
