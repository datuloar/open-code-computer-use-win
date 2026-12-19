import { tabFixture } from './tab-fixture.mjs';
import { frameMessage, decoder, extensionId } from '../src/tab-protocol.js';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, mkdirSync, existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const sites = {
  safety: null, preview: null, permissions: null, tab: null, extension: null, model: null, qwen: null, six: null, edgeTab: null, native: null, foreground: null, unity: null,
  5: 'https://www.wikipedia.org/',
  6: 'https://www.selenium.dev/selenium/web/web-form.html',
  7: 'https://news.ycombinator.com/',
  8: 'https://the-internet.herokuapp.com/add_remove_elements/'
};
const interactive=process.argv[3]==='--allow-foreground';
const keys = process.argv.slice(interactive?4:3);
if(keys.includes('foreground') && !interactive)
  throw Error('The foreground fixture uses the real mouse and keyboard. Use --allow-foreground on a dedicated desktop only.');
if (process.platform !== 'darwin' || process.argv[2] !== '--live' || !keys.every(k => Object.hasOwn(sites, k)))
  throw Error('Use node test/mac-sites.mjs --live [--allow-foreground] [5 6 7 8 safety preview permissions tab extension edgeTab model qwen six native foreground unity] for live web tests on macOS');

function controls(tree, role, label) {
  return Array.from(tree.text.matchAll(/^\[([^\]]+)\] (\w+) "([^"]*)"/gm))
    .filter(m => m[2] === role && label.test(m[3])).map(m => m[1]);
}

function select(tree, role, label) {
  const matches = controls(tree, role, label);
  assert.equal(matches.length, 1, 'Expected exactly one ' + role + ' ' + label);
  return matches[0];
}

function* searchWikipedia(page,session) {
    const ref = select(page, 'Edit', /Search Wikipedia|Поиск/i);
    const result = yield { session, action: 'set', ref, value: 'MacBook' };
    assert.match(result.text, /VERIFIED/);
    const tree = yield { session, action: 'tree' };
    yield { session, action: 'click', ref: select(tree, 'Button', /^(Search|Поиск)$/i) };
    const article = yield { session, action: 'read' };
    assert.match(article.url, /^https:\/\/[a-z-]+\.wikipedia\.org\/wiki\/MacBook\/?$/i);
    assert.match(article.title, /MacBook/i);
    console.log('Article', article.title);
}

function* steps(id,digits) {
  if(id==='six'){
    const capacity=yield {action:'capacity',jobs:6};
    assert.equal(capacity.limit,6);
    console.log('Browser admission',capacity);
    const sessions=new Set();
    for(let i=0;i<6;i++){
      const {session}=yield {tool:'computer_session',action:'open'};
      assert(session);
      sessions.add(session);
    }
    assert.equal(sessions.size,6);
    for(const session of sessions){
      const state=yield {action:'sessions',session};
      assert.equal(state.current,false);
      assert((yield {tool:'computer_session',action:'close',session}).closed);
    }
    return;
  }
  if(id==='qwen'){
    const result=yield {tool:'computer_vision',action:'model_test'};
    assert.equal(result.verified,true);
    assert.match(result.digits,/^\d{4}$/);
    console.log('Verified synthetic digits',result.digits);
    return;
  }
  if(id==='model'){
    yield {action:'open',url:sites.model,engine:'chrome'};
    const result=yield {action:'see',question:'What four digits are shown? Return the visible digits as the answer.'};
    assert(result.answer.includes(digits),JSON.stringify(result));
    console.log('Matched random digits',digits);
    assert((yield {action:'close'}).closed);
    return;
  }
  if(id==='unity'){
    const project=process.env.UNITY_DISPOSABLE_PROJECT;
    assert(project?.startsWith('/') && project.endsWith('/unity-test'),'Set UNITY_DISPOSABLE_PROJECT to an empty batch project ending in /unity-test');
    assert(!readdirSync(join(project,'Assets')).length,'Expected empty Assets');
    const call=action=>({tool:'computer_unity',project,action});
    const state=yield call('status');
    assert(state.pid>1 && !state.active && !state.busy && !state.playing);
    const command=execFileSync('/bin/ps',['-p',String(state.pid),'-o','command='],{encoding:'utf8'});
    assert(command.includes('/Unity.app/Contents/MacOS/Unity ') && command.includes(' -batchmode ') &&
      command.includes(' -projectPath '+project+' '),'Expected the disposable batch Editor');
    assert(Array.isArray((yield call('hierarchy')).objects));
    for(const action of ['play','pause','step','resume','stop']){
      const result=yield call(action);
      assert(result.verified && result.pid===state.pid);
      console.log('Verified',action,result.frame);
    }
    assert(!(yield call('status')).playing);
    yield {tool:'computer_indicator',action:'stop'};
    return;
  }
  if(id==='native'||id==='foreground'){
    const pid=fixture.nativePID;
    const tool=(name,args={})=>({tool:'computer_'+name,...args});
    const before=yield tool('windows');
    assert(before.trusted && before.frontmostPID!==pid,'Need inactive fixture and AX access');
    if(id==='native'){
      const binding=yield tool('background',{action:'bind',pid});
      const box=binding.elements.find(e=>e.role==='AXCheckBox');
      const target=binding.target;
      if(box){
        assert(!box.checked);
        yield tool('background',{action:'toggle',target,ref:box.ref});
        const updated=yield tool('background',{action:'tree',target});
        assert(updated.elements.find(e=>e.role==='AXCheckBox')?.checked);
      }else console.log('No AX checkbox. Verify window capture independently');
      const windows=yield tool('vision',{action:'list',target});
      assert.equal(windows.windows.length,1);
      const window=windows.windows[0].id;
      const shot=yield tool('vision',{action:'capture',target,window});
      assert(shot.frame);
      const ocr=yield tool('vision',{action:'ocr',target,window});
      assert(JSON.stringify(ocr).includes('Window Test 472'),'Window OCR mismatch');
      console.log('Verified inactive window capture and OCR');
      yield tool('indicator',{action:'stop'});
      assert(box,'Missing background checkbox');
      return;
    }
    assert((yield tool('focus',{pid})).focused);
    const tree=yield tool('ui_tree',{pid,depth:8});
    const button=tree.elements.find(e=>e.title==='Test button');
    const field=tree.elements.find(e=>e.identifier==='TestField');
    const root=tree.elements.find(e=>e.role==='AXWindow');
    assert(field && button && root,JSON.stringify([...new Set(tree.elements.map(e=>e.role))]));
    const heading=tree.elements.find(e=>e.role==='AXStaticText' && e.value==='Window Test 472');
    assert(heading,'Expected test heading in AX tree');
    const region={pid,x:Math.floor(heading.x-heading.width/2)-6,y:Math.floor(heading.y-heading.height/2)-6,
      width:Math.ceil(heading.width)+12,height:Math.ceil(heading.height)+12};
    const screenshot=yield tool('screenshot',region);
    assert.equal(screenshot.width,region.width);
    const text=yield tool('read_text',region);
    assert(text.lines.some(row=>row.text==='Window Test 472'),'Expected complete heading in OCR');
    yield tool('wait',{pid,text:'Test button',state:'enabled',seconds:3});
    yield tool('highlight',{pid,ref:button.ref});
    yield tool('tap',{pid,ref:button.ref,method:'invoke'});
    assert((yield tool('ui_tree',{pid})).elements.some(e=>e.value==='Button pressed'));
    const point={pid,x:field.x,y:field.y};
    yield tool('move',point);
    yield tool('click',point);
    const typed='OpenCode проверка 472';
    yield tool('type',{pid,text:typed});
    yield tool('press',{pid,keys:'left'});
    const details=yield tool('find',{pid,text:'TestField',details:true});
    assert.equal(details.elements[0]?.value,typed);
    const pad={pid,x:root.x-100,y:Math.round(root.y+root.height/2-48)};
    yield tool('drag',{...pad,to_x:pad.x+70,to_y:pad.y});
    assert((yield tool('ui_tree',{pid})).elements.some(e=>e.value==='Drag verified'));
    yield tool('scroll',{...pad,notches:-1});
    assert((yield tool('ui_tree',{pid})).elements.some(e=>e.value==='Scroll verified'));
    yield tool('indicator',{action:'stop'});
    return;
  }
  if(id==='extension'||id==='edgeTab'){
    const page=yield {action:id==='edgeTab'?'edge_tab':'chrome_tab',url:sites.extension};
    const ref=select(page,'Edit',/^Note$/);
    yield {action:'set',ref,value:'background test'};
    const tree=yield {action:'tree'};
    yield {action:'follow',ref:select(tree,'Hyperlink',/^Next$/)};
    assert.match((yield {action:'tree'}).text,/Finished/);
    assert((yield {action:'close'}).closed);
    return;
  }
  if(id==='tab'){
    const shared=yield {action:'chrome_tab',url:sites.tab};
    assert.equal(shared.text,'TREE test tab');
    const tree=yield {action:'tree'};
    assert.equal(tree.text,'TREE test tab');
    assert((yield {action:'close'}).closed);
    return;
  }
  if (id === 'permissions') {
    for (const tool of ['computer_vision','computer_input']) {
      const result=yield {tool,action:'status'};
      console.log(tool,result);
    }
    return;
  }
  if(id==='safety'){
    const {session}=yield {tool:'computer_session',action:'open'};
    assert(session);
    assert((yield {action:'sessions',session}).current===false);
    assert((yield {tool:'computer_session',action:'close',session}).closed);
    return;
  }
  if (id === 'preview') {
    const budget=yield {action:'capacity',jobs:2};
    assert(budget.limit>=1);
    yield {action:'open',url:sites.preview,resource:'canvas-test',engine:'chrome'};
    assert((yield {action:'sessions'}).current);
    const shot=yield {action:'capture'};
    assert(shot.frame,'Missing frame token');
    const click=yield {action:'click',frame:shot.frame,x:50,y:50};
    assert.equal(click.localPreview,true,'Click preview was not visible');
    const next=yield {action:'capture'};
    assert.notEqual(next.frame,shot.frame);
    const drag=yield {action:'drag',frame:next.frame,x:30,y:30,toX:180,toY:80};
    assert.equal(drag.localPreview,true,'Drag preview was not visible');
    const page=yield {action:'read'};
    assert.deepEqual(page.paragraphs,['clicked and dragged']);
    assert((yield {action:'close'}).closed);
    return;
  }
  if (id === '5') {
    const {session} = yield {tool:'computer_session',action:'open'};
    assert(session);
    const article = yield {action:'open',session,url:sites[id]};
    yield* searchWikipedia(article,session);
    assert((yield {action:'close',session}).closed);
    assert((yield {tool:'computer_session',action:'close',session}).closed);
    return;
  }
  const page = yield { action: 'open', url: sites[id] };
  if (id === '6') {
    const password = select(page, 'Edit', /^Password$/);
    const field = yield { action: 'inspect', ref: password };
    const info = JSON.parse(field.text);
    assert(info.valueStatus === 'protected' && info.value === null);
    for (const [label, value] of [[/^Text input$/, 'MacOS Test'], [/^Textarea$/, 'Проверка автоматизации браузера']]) {
      const result = yield { action: 'set', ref: select(page, 'Edit', label), value };
      assert.match(result.text, /VERIFIED/);
    }
    const tree = yield { action: 'tree' };
    yield { action: 'click', ref: select(tree, 'Button', /^Submit$/) };
    const receipt = yield { action: 'read' };
    assert.match(receipt.url, /^https:\/\/www\.selenium\.dev\/selenium\/web\/submitted-form\.html$/);
    assert.match(receipt.text, /Received!/);
    console.log('Protected password field, two verified edits and receipt');
  } else if (id === '7') {
    const news = yield { action: 'read' };
    assert.equal(news.url, sites[id]);
    const stories = news.links.slice(0, 10);
    assert.equal(stories.length, 10);
    assert(stories.every(item => item.title && /^https?:/.test(item.url)));
    assert.equal(new Set(stories.map(item => item.url)).size, 10);
    console.table(stories);
  } else {
    let tree = page;
    const counts = [];
    for (const expected of [1, 2, 3, 4, 5, 4, 3]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const ref = counts.length < 5 ? select(tree, 'Button', /^Add Element$/) : controls(tree, 'Button', /^Delete$/)[0];
        assert(ref);
        const response = yield { action: 'click', ref };
        tree = yield { action: 'tree' };
        const observed = controls(tree, 'Button', /^Delete$/).length;
        if (!response.stale || observed === expected) break;
        assert.equal(observed, counts.at(-1) ?? 0);
      }
      const count = controls(tree, 'Button', /^Delete$/).length;
      assert.equal(count, expected);
      counts.push(count);
    }
    console.log('Delete buttons', counts.join(' → '));
  }
  const closed = yield { action: 'close' };
  assert(closed.closed);
}

let fixture;
async function scenario(id) {
  const digits = String(randomInt(1000,10000));
  const iterator = steps(id,digits);
  const secret = randomUUID();
  const login = randomUUID();
  let host, extension, shared;
  let previous, failure, complete = false, timer, force;
  const folder = mkdtempSync(join(tmpdir(), 'mac-sites-'));
  const server = createServer(async (request, response) => {
    if (id==='model' && request.url==='/fixture' && request.method==='GET') {
      response.writeHead(200,{'Content-Type':'text/html'});
      response.end('<body style="font:bold 200px Arial;text-align:center;line-height:700px">'+digits+'</body>');
      return;
    }
    if ((id==='extension'||id==='edgeTab') && request.method==='GET' && ['/fixture','/detail'].includes(request.url)) {
      if(request.url==='/fixture')response.setHeader('Set-Cookie','fixture='+login+'; HttpOnly; SameSite=Strict; Path=/');
      else if(request.headers.cookie!=='fixture='+login)return response.writeHead(403).end();
      response.writeHead(200,{'Content-Type':'text/html'});
      response.end(request.url==='/fixture' ? '<input aria-label="Note"><a href="/detail">Next</a>' : '<button>Finished</button>');
      return;
    }
    if (id==='preview' && request.url==='/canvas' && request.method==='GET') {
      response.writeHead(200,{'Content-Type':'text/html'});
      response.end(`<!doctype html><title>Preview test</title>
        <canvas width="400" height="200" style="background:#51bcaf"></canvas><p>ready</p>
        <script>
          const canvas=document.querySelector('canvas'), p=document.querySelector('p');
          canvas.onclick=()=>p.textContent='clicked';
          canvas.onmousemove=e=>{if(e.buttons===1 && e.clientX===180 && p.textContent==='clicked')p.textContent+=' and dragged'};
        </script>`);
      return;
    }
    if (request.headers.authorization !== 'Bearer ' + secret) return response.writeHead(403).end();
    let task;
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const input = JSON.parse(Buffer.concat(chunks));
      if (!failure && !complete && input.tools?.some(t => t.function?.name === 'computer_browser')) {
        if(id==='qwen'||id==='six'){
          const tools=input.tools.map(t=>t.function).filter(t=>t?.name?.startsWith('computer_'));
          assert.deepEqual(tools.map(t=>t.name).sort(),['computer_browser','computer_indicator','computer_session','computer_vision']);
          assert.deepEqual(tools.find(t=>t.name==='computer_browser').parameters.properties.action.enum,['sessions','capacity']);
        }
        if(id==='safety'){
          const names=input.tools.map(t=>t.function?.name);
          for(const key of ['browser','unity','background','vision','session'])assert(names.includes('computer_'+key));
          for(const key of ['focus','click','type','move','scroll','press','tap','drag','screenshot','highlight'])
            assert(!names.includes('computer_'+key),'Unexpected foreground tool '+key);
        }
        let result;
        if (previous) {
          const msg = input.messages.findLast(m => m.role === 'tool');
          assert.equal(msg?.tool_call_id, previous);
          try {
            const content=Array.isArray(msg.content)?msg.content.find(p=>p.type==='text')?.text:msg.content;
            result = JSON.parse(content);
          }
          catch { throw Error('Tool error or truncated result: ' + String(msg.content).slice(0, 100)); }
          if (id === '8' && result === 'stale browser ref; read the tree again') result = { stale: true };
          else if (typeof result === 'string') throw Error(result.slice(0, 150));
        }
        const step = iterator.next(result);
        complete = step.done;
        task = step.value;
        if((id==='extension'||id==='edgeTab') && task?.action==='follow'){
          assert.equal(await shared.read("document.querySelector('input')?.value"),'background test');
          assert(await shared.read('document.hidden && !document.hasFocus() && window.fixtureFocus===0'));
        }
        if (task?.action === 'read') await delay(1000);
        if (task) console.log(id, task.tool||'browser', task.action||'');
      }
    } catch (err) { failure = err; }
    const token = randomUUID();
    const {tool = 'computer_browser', ...args} = task || {};
    if (id === '5' && previous) args._cu = randomUUID().replaceAll('-','');
    const call = { id: token, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } };
    if (task) previous = token;
    const delta = task ? { role:'assistant', tool_calls:[{ index:0,...call }] } : { role:'assistant', content:'Fixture finished.' };
    response.writeHead(200, { 'Content-Type':'text/event-stream' });
    for (const [message, finish] of [[delta, null], [{}, task ? 'tool_calls' : 'stop']]) {
      const data = { id:token, object:'chat.completion.chunk', created:1, model:'local', choices:[{ index:0, delta:message, finish_reason:finish }] };
      response.write('data: ' + JSON.stringify(data) + '\n\n');
    }
    response.end('data: [DONE]\n\n');
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    if(id==='model')sites.model='http://127.0.0.1:'+server.address().port+'/fixture';
    if(id==='extension'||id==='edgeTab'){
      extension=tabFixture(id==='edgeTab'?'edge':'chrome');
      console.log(await extension.open());
      shared=await extension.share('http://127.0.0.1:'+server.address().port+'/fixture');
      sites.extension=shared.origin;
    }
    if(id==='native'||id==='foreground'){
      const bundle=join(folder,'OpenCode Fixture.app','Contents');
      mkdirSync(join(bundle,'MacOS'),{recursive:true});
      writeFileSync(join(bundle,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0"><dict><key>CFBundleExecutable</key><string>fixture</string>
        <key>CFBundleName</key><string>OpenCode Fixture</string>
        <key>CFBundlePackageType</key><string>APPL</string>
        <key>CFBundleIdentifier</key><string>local.opencodetest.fixture</string></dict></plist>`);
      const exe=join(bundle,'MacOS','fixture');
      const build=spawn('swiftc',['test/mac-fixture.swift','-o',exe],{stdio:'inherit'});
      assert.equal((await once(build,'close'))[0],0);
      const file=join(folder,'fixture.pid');
      const sign=spawn('codesign',['--force','--sign','-',join(bundle,'..')],{stdio:'inherit'});
      assert.equal((await once(sign,'close'))[0],0);
      fixture=spawn('/usr/bin/open',['-n','-g','-W',join(bundle,'..'),'--args',file],{stdio:'inherit'});
      for(let i=0;i<60&&!existsSync(file);i++)await delay(100);
      fixture.nativePID=Number(readFileSync(file,'utf8'));
      assert(fixture.nativePID>1);
      await delay(500);
    }
    if(id==='preview')sites.preview='http://127.0.0.1:'+server.address().port+'/canvas';
    if(id==='tab'){
      // Substitute only the extension endpoint. Never attach to a personal tab.
      sites.tab='https://'+randomUUID()+'.invalid';
      host=spawn(process.execPath,['src/tab-host.js','chrome-extension://'+extensionId+'/'],{stdio:['pipe','pipe','inherit']});
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('Host timeout')),4000);
        host.once('exit',()=>{clearTimeout(timeout);reject(Error('Tab host exited'))});
        host.stdout.on('data',decoder(message=>{
          if(message.ready){clearTimeout(timeout);resolve();return}
          if(message.task?.action!=='tree')return host.stdin.end();
          host.stdin.write(frameMessage({id:message.id,result:{text:'TREE test tab'}}));
        },()=>host.stdin.end()));
        host.stdin.write(frameMessage({origin:sites.tab,browser:'chrome'}));
      });
    }
    const config = {
      model:'cu-fixture/local', enabled_providers:['cu-fixture'],
      provider:{'cu-fixture':{
        npm:'@ai-sdk/openai-compatible', name:'Local live browser fixture',
        options:{baseURL:'http://127.0.0.1:' + server.address().port + '/v1',apiKey:secret},
        models:{local:{name:'Local fixture',tool_call:true,limit:{context:131072,output:2048}}}
      }}
    };
    const child = spawn(resolve('mac-opencode'), [...(id==='foreground'&&interactive?['--foreground']:id==='qwen'?['--windowless','--local-vision']:id==='six'?['--windowless']:[]),'run','--format','json','--model',config.model,
      '--title','Browser fixture ' + id,'--dir',folder,'Run browser test ' + id], {
      stdio:['ignore','pipe','pipe'],
      env:{...process.env,XDG_CONFIG_HOME:join(folder,'config'),XDG_CACHE_HOME:join(folder,'cache'),
        XDG_DATA_HOME:join(folder,'data'),XDG_STATE_HOME:join(folder,'state'),
        OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1',
        OPENCODE_CONFIG_DIR:join(folder,'config','opencode'),OPENCODE_CONFIG_CONTENT:JSON.stringify(config)}
    });
    child.stdout.resume();
    child.stderr.pipe(process.stderr);
    timer = setTimeout(() => {
      failure = Error('Timed out during scenario ' + id);
      child.kill();
      force = setTimeout(() => child.kill('SIGKILL'), 5000);
    }, 120000);
    const [status] = await once(child,'close');
    if (failure) throw failure;
    assert.equal(status, 0);
    assert(complete, 'Did not finish OpenCode tool calls');
    if(extension){
      await extension.until(async()=>await extension.badge()==='', 'released tab');
      assert(await extension.unchanged());
      assert(await shared.read('document.hidden && !document.hasFocus() && window.fixtureFocus===0'));
    }
    console.log('PASS', id);
  } finally {
    if((id==='native'||id==='foreground') && fixture?.exitCode===null && !fixture.signalCode){
      const closed=once(fixture,'close');
      writeFileSync(join(folder,'fixture.pid.close'),'');
      await closed;
    }
    await extension?.close();
    host?.stdin.end();
    clearTimeout(timer);
    clearTimeout(force);
    server.closeAllConnections();
    server.close();
    rmSync(folder, { recursive:true,force:true });
  }
}

for (const key of keys.length ? keys : Object.keys(sites).filter(k=>!['native','foreground','unity','extension','model','qwen','six','edgeTab'].includes(k))) {
  try { await scenario(key); }
  catch (error) {
    process.exitCode = 1;
    console.error('FAIL',key,error.message);
    if (/cancel|stopped|escape/i.test(error.message)) break;
  }
}
