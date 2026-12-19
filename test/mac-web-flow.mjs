import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {MacBrowser} from '../src/mac-browser.js';
import {existsSync} from 'node:fs';
process.env.OPENCODE_CU_PREVIEW='off';
const server=createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(req.url==='/item')return res.end('<title>Описание</title><button onclick="localStorage.setItem(\'saved\',\'yes\');document.title=\'Сохранено\'">Сохранить</button>');
  res.end(`<title>Каталог</title>
    <input aria-label="Поиск" id="term">
    <button onclick="if(document.querySelector('#term').value==='Книга')document.querySelector('#item').hidden=false">Найти</button>
    <a id="item" hidden href="/item">Книга</a>
    <script>if(localStorage.getItem('saved'))document.title='Избранное'</script>`);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
const first=new MacBrowser(),second=new MacBrowser();
const run=async(action,args={})=>(await first.run({action,...args})).text;
async function tree(pattern){
  let text;
  for(let i=0;i<10;i++){
    text=await run('tree');
    if(pattern.test(text))return text;
    await wait(120);
  }
  throw Error(text);
}
async function ref(role,label){
  const pattern=new RegExp('\\[([^\\]]+)\\] '+role+' "' +label+'"');
  return (await tree(pattern)).match(pattern)[1];
}
try{
  await run('open',{url});
  assert.match(await run('set',{ref:await ref('Edit','Поиск'),value:'Книга'}),/VERIFIED/);
  await run('click',{ref:await ref('Button','Найти')});
  await run('click',{ref:await ref('Hyperlink','Книга')});
  await run('click',{ref:await ref('Button','Сохранить')});
  await tree(/TREE Сохранено/);
  await run('navigate',{url});
  await tree(/TREE Избранное/);
  const profile=first.session.pipe.profile;
  await first.close();
  assert(!existsSync(profile));
  const fresh=await second.run({action:'open',url});
  assert.match(fresh.text,/TREE Каталог/);
  console.log('PASS Cyrillic search, dynamic link, saved state, new profile isolation');
}finally{
  await Promise.allSettled([first.close(),second.close()]);
  server.closeAllConnections();
  server.close();
}
