import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { configure } from './macos.js';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const folder=resolve(process.env.XDG_CONFIG_HOME||join(homedir(),'.config'),'opencode');
const path=join(folder,'opencode.json');
const record=join(folder,'.computer-use-mac.json');
const plugin=pathToFileURL(join(root,'opencode/plugin.js')).href;
const guide=join(root,'opencode/MAC.md');
const mac=join(root,'backends/macos');
const encode=value=>JSON.stringify(value,null,2)+'\n';
function read(file){
  const stat=lstatSync(file,{throwIfNoEntry:false});
  if(!stat)return null;
  if(!stat.isFile()||stat.uid!==process.getuid())throw Error('Expected a regular file owned by you: '+file);
  return readFileSync(file,'utf8');
}
function replace(file,before,after){
  const tmp=file+'.'+randomUUID();
  if(after!==null)writeFileSync(tmp,after,{flag:'wx',mode:0o600});
  try{
    if(read(file)!==before)throw Error('Concurrent edit, check '+file);
    if(after===null)unlinkSync(file);
    else renameSync(tmp,file);
  }finally{if(existsSync(tmp))unlinkSync(tmp)}
}
function settings(raw){
  let c;
  try{c=JSON.parse(raw??'{}')}catch{throw Error('Expected strict JSON. Use mac-opencode for JSONC.')}
  const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
  if(!object(c)||('mcp'in c&&!object(c.mcp))||['plugin','instructions'].some(k=>k in c&&!Array.isArray(c[k])))throw Error('Unexpected config shape');
  return c;
}
function update(install){
  if(process.env.OPENCODE_CONFIG||existsSync(path+'c')||existsSync(join(folder,'config.json')))throw Error('Custom configuration detected. Use the process-local mac-opencode launcher.');
  mkdirSync(folder,{recursive:true,mode:0o700});
  const lock=join(folder,'.computer-use-mac.lock');
  writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
  try{
    const original=read(path), c=settings(original), receipt=read(record);
    const previous=receipt===null?null:JSON.parse(receipt);
    if(previous&&previous.root!==root)throw Error('Run uninstall from the installed copy first');
    if(install&&previous){
      if(!same(c.mcp?.computer,previous.server)||!c.plugin?.some(p=>same(p,previous.entry))||!c.instructions?.includes(guide))
        throw Error('Installed config changed. Check backup before continuing.');
      return console.log('Already installed');
    }
    if(!install&&!previous)return console.log('Already disconnected');
    const backup='opencode.json.'+randomUUID()+'.bak';
    let next;
    if(install){
      if(Object.hasOwn(c.mcp||{},'computer')||c.plugin?.some(p=>(Array.isArray(p)?p[0]:p)===plugin)||c.instructions?.includes(guide))
        throw Error('Existing computer integration detected. No changes made.');
      const missing=['instructions','plugin','mcp'].filter(k=>!(k in c));
      configure(c,process.execPath);
      const entry=[plugin,{node:process.execPath}];
      (c.plugin??=[]).push(entry);
      next=encode({root,server:c.mcp.computer,entry,missing,backup:original===null?null:backup});
    }else{
      if(!same(c.mcp?.computer,previous.server))throw Error('MCP entry changed. Refusing to overwrite.');
      delete c.mcp.computer;
      if(c.plugin)c.plugin=c.plugin.filter(p=>!same(p,previous.entry));
      if(c.instructions)c.instructions=c.instructions.filter(p=>p!==guide);
      for(const k of ['mcp','instructions','plugin'])if(previous.missing.includes(k)&&!Object.keys(c[k]||{}).length)delete c[k];
      next=null;
    }
    if(original!==null)writeFileSync(join(folder,backup),original,{flag:'wx',mode:0o600});
    let result=encode(c);
    if(!install){
      if(!previous.backup&&!Object.keys(c).length)result=null;
      if(/^opencode\.json\.[a-f0-9-]+\.bak$/.test(previous.backup)){
        const prior=read(join(folder,previous.backup));
        if(prior!==null&&same(settings(prior),c))result=prior;
      }
    }
    replace(path,original,result);
    try{replace(record,receipt,next)}catch(e){replace(path,result,original);throw e}
    console.log(install?'Connected. Restart OpenCode.':'Disconnected. Restart OpenCode.');
    if(original!==null)console.log('Backup',join(folder,backup));
  }finally{unlinkSync(lock)}
}

function executable(file){
  try{accessSync(file,constants.X_OK);return true}catch{return false}
}
function check(cmd,args,options={}){
  return spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:15000,...options});
}
function doctor(){
  const cfg=settings(read(path));
  const results={
    node:Number(process.versions.node.split('.')[0])>=18,
    opencode:check('/usr/bin/which',['opencode']).status===0||executable(join(root,'../OpenCode/node_modules/opencode-darwin-'+process.arch+'/bin/opencode')),
    helpers:['confirm','vision','input','preview','foreground'].every(n=>executable(join(mac,n))),
    mcp:existsSync(join(root,'opencode/mcp.js')),
    configured:cfg.mcp?.computer?.command?.[1]===join(root,'opencode/mcp.js'),
    chrome:existsSync('/Applications/Google Chrome.app'),
    edge:existsSync('/Applications/Microsoft Edge.app'),
    tabs:check(process.execPath,['install-tabs-mac.mjs','check']).status===0,
    accessibility:check(join(mac,'Mac Window Control.app/Contents/MacOS/MacWindowControl'),['--trusted']).status===0,
    screen:check(join(mac,'vision'),['status']).stdout?.includes('"screenRecording":true')??false,
    llama:check('/usr/bin/which',['llama-server']).status===0,
    model:['model','mmproj'].every(n=>existsSync(join(homedir(),'Library/Application Support/OpenCodeComputerUse/vision',n+'.gguf'))),
    controlBlocked:['human-stop','human-pause'].some(n=>existsSync(join(homedir(),'Library/Application Support/OpenCodeComputerUse',n)))
  };
  console.log(encode(results));
  if(!results.node||!results.opencode||!results.helpers||!results.mcp)process.exitCode=1;
}
function selftest(){
  const probe=check(process.execPath,['opencode/mcp.js'],{
    env:{PATH:process.env.PATH,HOME:homedir()},
    input:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n'
  });
  const names=JSON.parse(probe.stdout).result.tools.map(t=>t.name);
  if(!['browser','background','vision'].every(n=>names.includes(n))||names.includes('click'))throw Error('Unexpected default MCP surface');
  for(const [command,...args] of [[join(mac,'vision'),'selftest'],[join(mac,'foreground'),'--test-text']]){
    if(check(command,args).status!==0)throw Error('Failed '+args[0]);
  }
  console.log('PASS background MCP, OCR and Unicode. No inputs posted.');
}
try{
  if(process.platform!=='darwin')throw Error('macOS required');
  switch(process.argv[2]){
    case 'install':update(true);break;
    case 'uninstall':update(false);break;
    case 'doctor':doctor();break;
    case 'self-test':selftest();break;
    default:throw Error('Use install, uninstall, doctor or self-test');
  }
}catch(e){console.error(e.message);process.exitCode=1}
