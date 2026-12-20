import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const [modes,textPid,calcPid,folderTitle,documentTitle,summaryTitle]=process.argv.slice(2);
assert(/^[12349]+$/.test(modes),'Provide test numbers, disposable TextEdit and Calculator PIDs, test Finder title and two disposable .txt document titles');
const folder=mkdtempSync(join(tmpdir(),'cu-desktop-'));
const token=randomUUID();
const call=(name,args={})=>['computer_'+name,args];
const bg=(action,args)=>call('background',{action,...args});
const stop=(session)=>call('indicator',{action:'stop',session});
const pass=(n)=>console.log('PASS OpenCode desktop scenario',n);
function* exercise(){
  const a=yield call('windows');
  assert(a.trusted&&a.frontmostPID>0,'Accessibility or foreground application unavailable');
  function find(name,pid){
    const x=a.apps.find(x=>name.test(x.name)&&(!pid||Number(pid)===x.pid));
    assert(x&&x.pid!==a.frontmostPID,'Missing or active test application');
    return x;
  }
  function* edit(window,initial,suffix,session){
    assert(/^OpenCode-[a-z0-9-]+\.txt$/i.test(window));
    const app=find(/^TextEdit$/,textPid);
    const b=yield bg('bind',{pid:app.pid,window,session});
    assert(!b.truncated&&b.elements.filter(e=>e.role==='AXWindow'&&e.title===window).length===1);
    const field=b.elements.find(e=>e.role==='AXTextArea'&&e.editable&&e.value===initial);
    assert(field,'Expected test contents missing, stopping without changes');
    const result=yield bg('append',{session,target:b.target,ref:field.ref,value:suffix});
    assert(result.verified&&result.frontmostBefore===result.frontmostAfter);
    const tree=yield bg('tree',{session,target:b.target});
    assert(tree.elements.some(e=>e.role==='AXTextArea'&&e.value===initial+suffix),'TextEdit readback failed');
  }
  if(modes.includes('1')){
    const app=find(/^TextEdit$/,textPid);
    const tree=yield bg('bind',{pid:app.pid,window:documentTitle});
    assert(tree.elements.some(e=>e.role==='AXWindow'&&e.title===documentTitle));
    assert.equal((yield call('windows')).frontmostPID,a.frontmostPID);
    pass(1);
  }
  if(modes.includes('4')){
    assert(/^MacTest-[a-z0-9-]+$/i.test(folderTitle));
    const app=find(/^Finder$/);
    const tree=yield bg('bind',{pid:app.pid,window:folderTitle,query:'.txt'});
    for(const name of ['alpha.txt','beta.txt'])assert(tree.elements.some(e=>[e.value,e.title,e.description].includes(name)),'Missing Finder test item');
    assert.equal((yield call('windows')).frontmostPID,a.frontmostPID);
    pass(4);
  }
  if(modes.includes('2')){
    yield* edit(documentTitle,'Привет',', это тест фонового управления macOS!');
    yield stop();
    pass(2);
  }
  if(modes.includes('3')){
    assert(Number(calcPid)>1);
    const app=find(/^(Calculator|Калькулятор)$/,calcPid);
    let b=yield bg('bind',{pid:app.pid,window:app.name});
    const display=()=>b.elements.find(e=>e.role==='AXStaticText')?.value?.replace(/[^0-9]/g,'');
    const previous=b.elements.filter(e=>e.role==='AXStaticText').map(e=>e.value?.replace(/[^0-9]/g,''));
    assert(['0',''].includes(display())||previous.includes('4318'),'Calculator has unexpected state');
    for(const label of [/^(AC|C|Clear( All)?|Очистить( все)?)$/i,/^1$/,/^2$/,/^7$/,/^(Multiply|Умножить)$/i,/^3$/,/^4$/,/^(Equals?|Равно)$/i]){
      const buttons=b.elements.filter(e=>e.role==='AXButton'&&e.press&&label.test(e.title||e.description));
      if(label.source.includes('AC')&&!buttons.length&&['0',''].includes(display()))continue;
      assert.equal(buttons.length,1,'Missing or ambiguous button '+label);
      const result=yield bg('invoke',{target:b.target,ref:buttons[0].ref});
      assert(result.accepted&&result.frontmostBefore===result.frontmostAfter);
      b=yield bg('tree',{target:b.target});
    }
    assert(b.elements.some(e=>e.role==='AXStaticText'&&e.value?.replace(/[^0-9]/g,'')==='4318'),'Expected 4318');
    yield stop();
    pass(3);
  }
  if(modes.includes('9')){
    const browser=(yield call('session',{action:'open'})).session;
    const editor=(yield call('session',{action:'open'})).session;
    assert(browser&&editor&&browser!==editor);
    yield call('browser',{action:'open',session:browser,url:'https://en.wikipedia.org/wiki/MacOS'});
    const page=yield call('browser',{action:'read',session:browser});
    assert(/macOS/i.test(page.title)&&['2001','Apple','OS X'].every(x=>page.text.includes(x)),'Expected facts missing in live article');
    yield call('browser',{action:'close',session:browser});
    yield* edit(summaryTitle,'','macOS разработала Apple. Система вышла в 2001 году под названием Mac OS X. Позднее её называли OS X и macOS.',editor);
    for(const session of [editor,browser])yield call('session',{action:'close',session});
    pass(9);
  }
}
let step=0,verified=false,failure;
const iterator=exercise();
const server=createServer(async(request,response)=>{
  if(request.headers.authorization!=='Bearer '+token){response.writeHead(403);response.end();return}
  let body='';
  for await(const chunk of request)body+=chunk;
  const input=JSON.parse(body);
  let action=null;
  if(input.tools?.some(t=>t.function?.name==='computer_windows')&&!verified&&!failure){
    try{
      const last=input.messages.filter(m=>m.role==='tool').at(-1);
      assert(!step||last?.tool_call_id==='fixture-'+step,'Missing or repeated result');
      let data;
      if(last){
        try{data=JSON.parse(last.content)}catch{throw Error('Missing JSON result')}
        if(typeof data==='string')throw Error(data.slice(0,140));
      }
      const next=iterator.next(data);
      action=next.value;
      verified=next.done;
      step++;
      if(action)console.log(step,action[0],action[1].action??'');
    }catch(e){failure=e}
  }
    const id = `fixture-${step}`;
    const message = action
      ? { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: action[0], arguments: JSON.stringify(action[1]) } }] }
      : { role: 'assistant', content: 'Local OpenCode integration fixture completed.' };
    if (input.stream) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const delta = action
        ? { role: 'assistant', tool_calls: message.tool_calls.map((tool) => ({ index: 0, ...tool })) }
        : message;
      for (const [value, finish] of [[delta, null], [{}, action ? 'tool_calls' : 'stop']]) {
        response.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: 'local', choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`);
      }
      response.end('data: [DONE]\n\n');
    } else {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ id, object: 'chat.completion', created: 1, model: 'local', choices: [{ index: 0, message, finish_reason: action ? 'tool_calls' : 'stop' }] }));
    }
});
server.keepAliveTimeout=240000;
server.listen(0,'127.0.0.1');
await once(server,'listening');
const {port}=server.address();
const binary=resolve('mac-opencode'),root=folder,configDir=join(folder,'config','opencode');
const config = {
  model: 'cu-fixture/local',
  enabled_providers: ['cu-fixture'],
  provider: {
    'cu-fixture': {
      npm: '@ai-sdk/openai-compatible',
      name: 'Local computer-use test fixture',
      options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: token },
      models: { local: { name: 'Local fixture', tool_call: true, limit: { context: 262144, output: 2048 } } },
    },
  },
};
const child = spawn(binary, ['run', '--format', 'json', '--model', 'cu-fixture/local', '--title', 'Computer-use local fixture', '--dir', root, 'Run the local integration fixture.'], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, XDG_CONFIG_HOME: join(folder, 'config'), XDG_CACHE_HOME: join(folder,"cache"),
    XDG_DATA_HOME: join(folder, 'data'), XDG_STATE_HOME: join(folder, 'state'),
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_CONFIG_DIR: configDir, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
});
child.stdout.resume();
child.stderr.pipe(process.stderr);
const timer=setTimeout(()=>child.kill('SIGKILL'),150000);
try {
 const [code]=await once(child,'close');
 if(failure)throw failure;
 assert.equal(code,0);
 assert(verified,'No computer_windows result');

}finally{
 clearTimeout(timer);
 server.closeAllConnections();
 server.close();
 rmSync(folder,{recursive:true,force:true});
}
