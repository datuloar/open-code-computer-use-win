import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

function query(socketPath,path,{method='GET',headers,body,signal}) {
  return new Promise((resolve,reject)=>{
    const req=request({socketPath,path:'/v1/'+path,method,headers,signal,agent:false},response=>{
      const chunks=[];
      let length=0;
      response.on('error',reject);
      response.on('data',chunk=>{
        if((length+=chunk.length)>1024*1024)response.destroy(Error('Vision response too large'));
        else chunks.push(chunk);
      });
      response.on('end',()=>resolve({ok:response.statusCode===200,status:response.statusCode,
        json:async()=>JSON.parse(Buffer.concat(chunks).toString('utf8'))}));
    });
    req.on('error',reject);
    req.end(body);
  });
}

let busy=false;
export async function managedVision(signal,run){
  if(busy)throw Error('Local vision is busy');
  busy=true;
  let dir,child,ended;
  try{
    dir=await mkdtemp('/private/tmp/ocu-vision-');
    const socket=dir+'/model.sock';
    const script=fileURLToPath(new URL('../install-vision-mac.sh',import.meta.url));
    child=spawn('/bin/bash',[script,'managed',socket],{stdio:'ignore'});
    ended=new Promise(resolve=>{
      child.once('error',resolve);
      child.once('exit',resolve);
    });
    const call=(path,options)=>query(socket,path,options);
    for(;;){
      signal.throwIfAborted();
      if(child.exitCode!==null||child.signalCode||!child.pid)
        throw Error('Cannot start local vision. Check llama-server and run bash install-vision-mac.sh check');
      try{
        const response=await call('models',{signal});
        if(response.ok)break;
        if(response.status!==503)throw Error('Local vision HTTP '+response.status);
      }catch(error){
        if(!['ENOENT','ECONNREFUSED'].includes(error.code))throw error;
      }
      await delay(200,undefined,{signal});
    }
    return await run(call);
  }finally{
    try{
      if(child?.pid && child.exitCode===null && !child.signalCode){
        child.kill('SIGTERM');
        const force=setTimeout(()=>child.kill('SIGKILL'),3000);
        try{await ended}finally{clearTimeout(force)}
      }
      if(dir)await rm(dir,{recursive:true,force:true});
    }finally{busy=false}
  }
}
