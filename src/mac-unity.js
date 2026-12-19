import { randomUUID } from 'node:crypto';
import { access, link, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const actions = ['status','hierarchy','play','pause','resume','stop','step'];
const pending = new Set();

async function exchange(dir, action, signal) {
  const session = await readFile(join(dir,'session'),'utf8');
  if (!/^[0-9a-f]{32}$/.test(session)) throw Error('Invalid Unity Bridge session');
  const id = randomUUID().replaceAll('-','');
  const temp = join(dir,id+'.tmp');
  const request = join(dir,id+'.request');
  const reply = join(dir,id+'.reply');
  const expires = Date.now()+4000;
  signal?.throwIfAborted();
  await writeFile(temp,[id,session,expires,action].join('|'),{flag:'wx',mode:0o600});
  try {
    signal?.throwIfAborted();
    await link(temp,request);
    while(Date.now()<expires) {
      await delay(55,undefined,{signal});
      let result;
      try { result=JSON.parse(await readFile(reply,'utf8')); }
      catch(error){
        if(error.code!=='ENOENT')throw error;
        if(action==='status' && await readFile(join(dir,'session'),'utf8')!==session)
          throw Error('Unity reloading');
        continue;
      }
      if(result.error)throw Error(result.error);
      return result;
    }
    throw Error('Unity reply timed out. Check status before retrying');
  } finally {
    const file=await stat(temp).catch(()=>null);
    const queued=await stat(request).catch(()=>null);
    if(file && queued?.ino===file.ino)await unlink(request).catch(()=>{});
    await unlink(temp).catch(()=>{});
    await unlink(reply).catch(()=>{});
  }
}

export async function unity({project,action,signal}) {
  if(!actions.includes(action))throw Error('Unknown Unity action');
  if(typeof project!=='string'||!isAbsolute(project))throw Error('Provide an absolute Unity project path');
  signal?.throwIfAborted();
  const root=await realpath(project);
  await access(join(root,'ProjectSettings/ProjectVersion.txt'));
  const dir=join(root,'Temp/OpenCodeBridge');
  if(await realpath(dir).catch(()=>null)!==dir)throw Error('Open a trusted project with the Unity Bridge package installed');
  if(pending.has(root))throw Error('Unity project busy');
  pending.add(root);
  try {
    const initial=await exchange(dir,action,signal);
    if(['status','hierarchy'].includes(action))return initial;
    const deadline=Date.now()+12000;
    while(Date.now()<deadline) {
      await delay(250,undefined,{signal});
      let after;
      try { after=await exchange(dir,'status',signal); }
      catch(error) {
        if(error.message==='Unity reloading'||error.message==='Invalid Unity Bridge session')continue;
        throw error;
      }
      if(after.pid!==initial.pid)throw Error('Editor restarted');
      if(after.busy)continue;
      if(action==='stop'? !after.playing : after.playing && (action==='step' ? after.paused && after.frame>initial.frame :
          action==='pause'?after.paused:!after.paused)) return {...after,verified:true};
    }
    throw Error('Unity transition unverified. Check status before retrying');
  }finally{pending.delete(root)}
}
