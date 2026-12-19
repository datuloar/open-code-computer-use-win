import {tabFixture} from './tab-fixture.mjs';
import {checkHumanStop} from '../src/mac-indicator.js';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';

const engine=process.argv[3];
if(process.platform!=='darwin'||process.argv[2]!=='--headless'||!['edge','chrome'].includes(engine))
  throw Error('Use --headless chrome or --headless edge');
checkHumanStop();
const auth=randomUUID();
const server=createServer((req,res)=>{
  if(req.url==='/start')return res.writeHead(302,{Location:'/private','Set-Cookie':'fixture='+auth+'; HttpOnly; SameSite=Strict; Path=/'}).end();
  if(req.url==='/private' && req.headers.cookie==='fixture='+auth)
    return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Fixture signed in</title>');
  res.writeHead(403).end();
});
const fixture=tabFixture(engine);
try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  console.log(await fixture.open());
  const tab=await fixture.share('http://127.0.0.1:'+server.address().port+'/start');
  assert(await tab.read('document.title==="Fixture signed in" && document.hidden && !document.hasFocus()'));
  assert(await fixture.unchanged());
  checkHumanStop();
  await fixture.activate(tab.targetId);
  await fixture.until(async()=>await fixture.badge()==='','share revocation');
  console.log('PASS synthetic sign-in, hidden share and revocation',engine);
}finally{
  server.closeAllConnections();
  server.close();
  await fixture.close();
}
