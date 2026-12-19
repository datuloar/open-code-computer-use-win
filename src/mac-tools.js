import { browserAgents, browserResult } from './mac-indicator.js';
import { describeLocal } from './mac-vision.js';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { MacTab } from './mac-tabs.js';
import { isTabStart } from './background.js';
import { browserLimit } from './browser-capacity.js';

const str={type:'string'}, num={type:'integer',minimum:0};
function tool(name,description,actions,extra={}){
  return {name,description,inputSchema:{type:'object',required:['action'],additionalProperties:false,
    properties:{action:{type:'string',enum:actions},session:str,...extra}}};
}
const browserFields={
  open:['url','engine','query','resource'],chrome_tab:['url'],edge_tab:['url'],
  navigate:['url','query'],tree:['query','offset'],read:[],inspect:['ref'],capture:[],see:['question'],
  click:['ref'],drag:['frame','x','y','toX','toY'],invoke:['ref'],follow:['ref'],
  toggle:['ref'],expand:['ref'],collapse:['ref'],select:['ref','value'],
  scroll:['ref','value'],key:['ref','value'],set:['ref','value'],append:['ref','value'],
  capacity:['jobs'],sessions:[],close:[]
};
const resources=new Set();
export const extraTools=[
  tool('session','Open an isolated session. Pass returned session to subsequent calls. Close to release resources.',['open','close']),
  tool('vision','model_test checks local vision using synthetic digits only. Other window operations require a bound inactive target. list returns window IDs. capture returns PNG and one-use frame. ocr reads one window. see asks a local model about a bound inactive window using question.',['status','model_test','list','capture','ocr','see'],{target:str,window:num,question:{...str,maxLength:2000}}),
  tool('input','Experimental. Use target + fresh capture frame, PNG pixel x,y and toX,toY for drag. Only one visible app window. Verify effect separately.',['status','click','drag','key'],{target:str,frame:str,x:num,y:num,toX:num,toY:num,key:{enum:['Up','Down','Left','Right','Space','Tab','Enter','Escape','PageUp','PageDown','Home','End'],type:'string'}}),
  tool('browser','Open disposable Chromium with url, optional engine and resource. chrome_tab/edge_tab require an explicitly shared origin. tree for refs, read for article, capture for PNG, see with question for local vision on a disposable page only. click with ref or frame+x+y. drag adds toX,toY. Close when done.',Object.keys(browserFields),{url:str,ref:str,value:str,query:str,question:{...str,maxLength:2000},offset:num,frame:str,x:num,y:num,toX:num,toY:num,engine:{type:'string',enum:['auto','chrome','edge','chromium']},resource:str,jobs:num}),
  tool('unity','Local Unity bridge. Supply absolute project path. Confirm writes, verify status.',['status','hierarchy','play','pause','resume','step','stop'],{project:str})
];
const browsers=new Set();
const busy=new Set();
export async function exclusive(key,fn){
  if(busy.has(key))throw Error('Target busy in another session');
  busy.add(key);
  try{return await fn()}finally{busy.delete(key)}
}
function native(name,args,signal,body){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const proc=execFile(fileURLToPath(new URL('../backends/macos/'+name,import.meta.url)),args.map(String),
      {signal,timeout:15000,maxBuffer:16*1024*1024},(err,out,stderr)=>{
        if(err)return reject(Error(stderr.trim()||err.message));
        try{resolve(JSON.parse(out))}catch{reject(Error('Invalid helper output'))}
      });
    proc.stdin.on('error',()=>{});
    proc.stdin.end(body?JSON.stringify(body):'');
  });
}
export function validate(name,a){
  const schema=extraTools.find(t=>t.name===name)?.inputSchema;
  if(!schema||!Object.hasOwn(a,'action'))throw Error('Expected action');
  const fields={
    input:{status:[],key:['target','frame','key'],click:['target','frame','x','y'],drag:['target','frame','x','y','toX','toY']},
    browser:browserFields,
    vision:{status:[],model_test:[],see:['target','window','question'],list:['target'],capture:['target','window'],ocr:['target','window']},
    unity:Object.fromEntries(schema.properties.action.enum.map(action=>[action,['project']])),
    session:{open:[],close:[]}
  }[name];
  if(!schema.properties.action.enum.includes(a.action))throw Error('Invalid action');
  const allowed=name==='browser'&&a.action==='click'&&!Object.hasOwn(a,'ref')?['frame','x','y']:fields[a.action];
  for(const field of allowed)if(!['query','offset','engine','resource','jobs'].includes(field)&&!(a.action==='select'&&field==='value')&&!Object.hasOwn(a,field))throw Error('Missing '+field);
  for(const [k,v] of Object.entries(a)){
    if(!['action','session',...allowed].includes(k))throw Error('Unexpected '+k);
    if(k==='question' && (typeof v!=='string'||!v.trim()||v.length>2000))throw Error('Invalid question');
    const p=Object.hasOwn(schema.properties,k)&&schema.properties[k];
    if(!p || (p.type==='integer'?(!Number.isSafeInteger(v)||v<0):typeof v!=='string') || (p.enum&&!p.enum.includes(v)))throw Error('Unsupported parameter: '+k);
  }
}
export function boundWindows(binding,windows){
  if(!binding.window)return windows;
  const matches=windows.filter(w=>w.title===binding.window);
  if(matches.length!==1 || (binding.windowID!==undefined && binding.windowID!==matches[0].id))
    throw Error('Bound window is missing, ambiguous or replaced');
  binding.windowID=matches[0].id;
  return matches;
}

export function features(approve,check,slot=()=>undefined){
  let browser,frame;
  async function close(){
    frame=undefined;
    const current=browser;
    browser=undefined;
    if(current)try{await current.close()}finally{browsers.delete(current);resources.delete(current.resource)}
  }
  async function run(name,a,signal){
    validate(name,a);
    const {action,session,...args}=a;
    if(name==='unity'){
      if(!a.project?.startsWith('/'))throw Error('Absolute Unity project path required');
      const project=await realpath(a.project);
      const {unity}=await import('./mac-unity.js');
      return exclusive('project:'+project,async()=>{
        if(!['status','hierarchy'].includes(action)){
          const state=await unity({project,action:'status',signal});
          if(state.busy||state.active)throw Error('Unity is active or busy');
          return exclusive('pid:'+state.pid,async()=>{
            await approve('unity',state.pid,['Unity',action,project]);
            signal.throwIfAborted();
            const current=await unity({project,action:'status',signal});
            if(current.pid!==state.pid||current.scene!==state.scene||current.playing!==state.playing||current.paused!==state.paused)throw Error('Unity state changed');
            return unity({project,action,signal});
          });
        }
        signal.throwIfAborted();
        return unity({project,action,signal});
      });
    }
    if(name==='browser'){
      if(action==='close'){await close();return {closed:true}}
      if(action==='capacity'){
        const {macCapacity}=await import('./mac-browser.js');
        return macCapacity(a.jobs);
      }
      if(action==='sessions')return {active:browsers.size,limit:browserLimit(),current:!!browser,agents:browserAgents()};
      const opening=action==='open'||isTabStart(action);
      if(opening){
        if(browser)throw Error('Close current browser first');
        const {MacBrowser}=await import('./mac-browser.js');
        if(browsers.size>=browserLimit())throw Error('Browser capacity reached');
        if(a.resource!==undefined){
          if(!/^[a-zA-Z0-9._:-]{1,100}$/.test(a.resource))throw Error('Invalid resource key');
          if(resources.has(a.resource))throw Error('Browser resource already reserved');
          resources.add(a.resource);
        }
        browser=isTabStart(action)?new MacTab(action,a.url):new MacBrowser();
        browser.resource=a.resource;
        browser.engine=a.engine||'auto';
        browsers.add(browser);
      }
      if(!browser)throw Error('Open browser first');
      let indicatorPID;
      try{
        if(browser instanceof MacTab){
          if(action==='see')throw Error('Local vision is limited to isolated browsers');
          indicatorPID=await approve('tab',-1,['Shared tab',action,browser.origin]);
        }else{
          const url=a.url?new URL(a.url):null;
          if(url&&(!['https:','http:'].includes(url.protocol)||url.username||url.password))throw Error('Invalid URL');
          indicatorPID=await approve('browser',0,[browser.engine,action,url?.origin||browser.label(a.ref)]);
        }
        signal.throwIfAborted();
        browser.displaySlot=slot();
        if(action==='see'){
          const {answer,found,screen_box,screen_point}=await describeLocal(a.question,async signal=>{
            const {png}=await browser.run({action:'capture',signal});
            return {png,width:1280,height:800,x:0,y:0};
          },signal);
          browserResult(indicatorPID,true);
          return {answer,found,browser_box:screen_box,browser_point:screen_point};
        }
        const result=await browser.run({action,...args,signal,indicatorPID});
        browserResult(indicatorPID,true);
        return result;
      }catch(err){
        browserResult(indicatorPID,false);
        if(opening||signal.aborted||browser?.closed)await close();
        throw err;
      }
    }
    if(name==='vision' && action==='model_test'){
      let digits;
      const result=await describeLocal('Read the four digits. Return only these digits in the answer field.',async signal=>{
        const image=await native('vision',['model-test'],signal);
        digits=image.digits;
        return image;
      },signal);
      if(!/^\d{4}$/.test(digits)||result.answer.trim()!==digits)throw Error('Local vision did not recognize the synthetic code');
      return {verified:true,model:'opencode-vision',digits};
    }
    if(action==='status')return native(name,name==='vision'?['status']:['--status'],signal);
    const b=await check(a.target);
    const windows=async signal=>{
      const list=await native('vision',['list',b.pid],signal);
      await check(a.target);
      return boundWindows(b,list.windows);
    };
    const recheck=async(w,signal)=>{
      const current=(await windows(signal)).find(row=>row.id===w.id);
      if(!current||Object.keys(w).some(k=>current[k]!==w[k]))throw Error('Window changed during operation');
    };
    if(name==='vision'){
      const list={windows:await windows(signal)};
      if(action==='list')return list;
      const w=list.windows.find(x=>x.id===a.window);
      if(!w)throw Error('Expected a current window ID from list');
      frame=undefined;
      if(action==='see'){
        const {answer,found,screen_box,screen_point}=await describeLocal(a.question,async signal=>{
          await recheck(w,signal);
          const image=await native('vision',['capture',b.pid,w.id],signal);
          await recheck(w,signal);
          if(!image.bounds||Object.keys(w).some(k=>w[k]!==image.bounds[k])||!image.png)throw Error('Window changed during local vision');
          return {...image,x:0,y:0};
        },signal);
        await recheck(w,signal);
        return {answer,found,window_box:screen_box,window_point:screen_point};
      }
      const result=await native('vision',[action,b.pid,w.id],signal);
      await recheck(w,signal);
      if(action==='ocr')return result;
      const {png,width,height,bounds,...meta}=result;
      if(!bounds||Object.keys(w).some(k=>w[k]!==bounds[k]))throw Error('Window changed during capture');
      if(!png||!width||!height)throw Error('Invalid image');
      frame={id:randomUUID(),target:b.target,w,width,height,time:Date.now()};
      return {png,frame:frame.id,width,height,...meta};
    }
    return exclusive('pid:'+b.pid,async()=>{
      const f=frame;
      frame=undefined;
      if(!f||f.id!==a.frame||f.target!==b.target||Date.now()-f.time>30000)throw Error('Capture a fresh frame');
      await check(a.target,true);
      const {w,width,height}=f;
      if(!w.title)throw Error('Window title required');
      const point=(x,y)=>{
        if(!Number.isInteger(x)||!Number.isInteger(y)||x>=width||y>=height)throw Error('Outside PNG');
        return [Math.floor(x*w.width/width),Math.floor(y*w.height/height)];
      };
      const body={pid:b.pid,action,window:w.id,title:w.title,x:w.x,y:w.y,width:w.width,height:w.height};
      if(action==='key'){
        if(!a.key)throw Error('Key required');
        body.key=a.key;
      }else{
        [body.px,body.py]=point(a.x,a.y);
        if(action==='drag')[body.toX,body.toY]=point(a.toX,a.toY);
      }
      await approve('desktop',b.pid,[b.name,action,a.key||[a.x,a.y,a.toX,a.toY],w.title]);
      await check(a.target,true);
      await recheck(w,signal);
      if(Date.now()-f.time>75000)throw Error('Expired frame');
      const result=await native('input',[],signal,body);
      if(result.before!==result.after)throw Error('Active app changed. Inspect before retrying.');
      await check(a.target,true);
      return result;
    });
  }
  return {run,close};
}
