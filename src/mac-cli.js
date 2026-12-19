import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseShotArgs, parseReadArgs, parseWindowArgs, parseControlArgs } from './commands.js';
import { ToolError } from './tool-error.js';

const path = relative => fileURLToPath(new URL(relative,import.meta.url));
const help = `opencode-cu [--windowless | --foreground] COMMAND
  doctor | self-test | mcp | resume | tools
  windows [--json] | background ACTION [--field VALUE ...]
  browser ACTION [--field VALUE ...] | vision ACTION | unity ACTION --project PATH
  call TOOL '{"action":"..."}' | batch (one {name,arguments} JSON object per line)
  Foreground only: display, wait-window TITLE [seconds], tree, find, inspect, tap, invoke, highlight, focus, wait-control,
  move, click, drag, wheel, type, key, keys, shot, read, see.
  Each invocation owns one MCP server. Use batch to reuse targets and refs.
  See docs/MAC_CLI.md for session and permission details.`;

function expect(condition,message='Unexpected macOS command arguments'){
  if(!condition)throw new ToolError(message);
}
function number(s){
  expect(typeof s==='string' && /^-?\d+$/.test(s) && Number.isSafeInteger(Number(s)),'Expected an integer');
  return Number(s);
}
function options([action,...args],tool){
  expect(action && args.length%2===0);
  const out={action};
  for(let i=0;i<args.length;i+=2){
    expect(/^--[a-zA-Z][a-zA-Z_-]*$/.test(args[i]));
    let key=args[i].slice(2).replaceAll('-','_');
    if(tool!=='background' && ['to_x','to_y'].includes(key))key=key==='to_x'?'toX':'toY';
    expect(!Object.hasOwn(out,key));
    const numeric=['pid','depth','offset','jobs','x','y','to_x','to_y','toX','toY'].includes(key) || (key==='window'&&tool==='vision');
    out[key]=numeric?number(args[i+1]):args[i+1];
  }
  return out;
}

export function parseMacCommand([command,...args]){
  const req=(name,params,file)=>({name,arguments:params,file});
  if(command==='call'){
    expect(args.length===2);
    return req(args[0],JSON.parse(args[1]));
  }
  if(['background','browser','vision','input','unity','indicator','session'].includes(command))
    return req(command,options(args,command));
  if(command==='display'){
    expect(!args.length);
    return req('display',{});
  }
  if(command==='wait-window'){
    expect(args.length===1||args.length===2);
    return req('wait_window',{window:args[0],seconds:args.length===2?number(args[1]):10});
  }
  if(command==='windows'){
    expect(!args.length || args.length===1 && args[0]==='--json');
    return req('windows',{});
  }
  if(['read','shot','see'].includes(command)){
    const question=command==='see'?args.shift():undefined;
    const {region,file,language}=command==='read'?parseReadArgs(args):parseShotArgs(args);
    expect(!file||command==='shot');
    const [x,y,width,height]=region??[];
    return req({read:'read_text',shot:'screenshot',see:'see'}[command],{x,y,width,height,lang:language??undefined,question},file);
  }
  if(['inspect','wait-control','tree','find','tap','invoke','highlight'].includes(command)){
    const wait=command==='wait-control', inspect=command==='inspect', tree=command==='tree';
    let ref;
    if(['tap','invoke','highlight'].includes(command) && args[0]==='--ref'){
      args.shift();
      ref=args.shift();
      expect(ref);
    }
    const o=wait||inspect?parseControlArgs(args,wait):parseWindowArgs(args,!tree,tree);
    expect(!o.all && (tree || o.depth===null) && (!(ref||tree) || !o.rest.length));
    const selectors={pid:o.pid??undefined,window:o.title??undefined,role:o.role};
    if(tree)return req('ui_tree',{...selectors,depth:o.depth??undefined,numbered:o.numbered});
    const text=ref?undefined:o.needle??o.rest.join(' ');
    expect(text||ref);
    if(wait)return req('wait',{...selectors,text,state:o.state,seconds:o.seconds});
    if(inspect)return req('find',{...selectors,text,details:true,max_chars:o.maxChars});
    if(command==='invoke')return req('tap',{...selectors,text,ref,method:'invoke'});
    return req(command,{...selectors,text,ref});
  }
  if(command==='focus'){
    if(args.length===2 && args[0]==='--title')return req('focus',{window:args[1]});
    expect(args.length===1);
    return req('focus',{pid:number(args[0])});
  }
  if(['key','keys','type'].includes(command)){
    expect(args.length===1);
    return req(command==='type'?'type':'press',command==='type'?{text:args[0]}:{keys:args[0]});
  }
  if(command==='wheel'){
    const horizontal=args.at(-1)==='--horizontal';
    if(horizontal)args.pop();
    expect([1,3].includes(args.length));
    const [delta,x,y]=args.map(number);
    expect(delta!==0 && delta%120===0,'Use multiples of 120 for wheel delta');
    return req('scroll',{notches:delta/120,x,y,horizontal});
  }
  if(['drag','move','click'].includes(command)){
    const button=command==='click' && args.length===3?args.pop():undefined;
    expect(args.length===(command==='drag'?4:2));
    const [x,y,to_x,to_y]=args.map(number);
    return req(command,{x,y,to_x,to_y,button});
  }
  throw new ToolError('Unsupported macOS command. Use --help.');
}

export async function macCLI(argv){
  const flags=argv.slice();
  const mode=['--foreground','--windowless'].includes(flags[0])?flags.shift():null;
  const [command,...args]=flags;
  if(!command || ['-h','help','--help'].includes(command))return console.log(help);
  const env={...process.env,OPENCODE_CU_MAC_FOREGROUND:mode==='--foreground'?'1':'0'};
  if(mode==='--windowless')env.OPENCODE_CU_MAC_WINDOWLESS='1';
  if(['doctor','self-test','resume'].includes(command)){
    expect(!args.length);
    const resume=command==='resume';
    expect(!resume || env.OPENCODE_CU_MAC_WINDOWLESS!=='1','Resume requires interactive mode');
    const child=resume?spawnSync(path('../backends/macos/confirm'),['resume'],{env,stdio:'inherit'}):
      spawnSync(process.execPath,[path('./mac-setup.js'),command],{env,stdio:'inherit'});
    if(child.error)throw child.error;
    process.exitCode=child.status??1;
    return;
  }
  if(command==='mcp'){
    expect(!args.length);
    process.env.OPENCODE_CU_MAC_FOREGROUND=env.OPENCODE_CU_MAC_FOREGROUND;
    if(mode==='--windowless')process.env.OPENCODE_CU_MAC_WINDOWLESS='1';
    return (await import('./macos.js')).serve();
  }
  const stream=command==='batch';
  if(stream||command==='tools')expect(!args.length);
  const single=stream||command==='tools'?null:parseMacCommand(flags);
  const child=spawn(process.execPath,[path('../opencode/mcp.js')],{env,stdio:['pipe','pipe','inherit']});
  const replies=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  child.stdin.on('error',()=>{});
  child.on('error',()=>child.stdout.destroy());
  let seq=0;
  async function send(request){
    expect(request && typeof request.name==='string' && !Array.isArray(request.arguments)
      && request.arguments && typeof request.arguments==='object','Use {name,arguments}');
    const method=command==='tools'?'tools/list':'tools/call';
    const params={name:request.name.replace(/^computer_/,''),arguments:request.arguments};
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method,params})+'\n');
    const line=await replies.next();
    expect(!line.done,'Server closed');
    const {id,result}=JSON.parse(line.value);
    expect(id===seq && result,'Unexpected MCP response');
    if(result.tools)return console.log(JSON.stringify(result.tools));
    const data=JSON.parse(result.content[0].text);
    if(result.isError)throw new ToolError(String(data));
    const image=result.content.find(c=>c.type==='image');
    if(image && single?.file){
      writeFileSync(single.file,Buffer.from(image.data,'base64'),{mode:0o600,flag:'wx'});
      data.file=single.file;
    }else if(image)data.png=image.data;
    console.log(JSON.stringify(data));
  }
  try{
    if(stream){
      for await(const line of createInterface({input:process.stdin}))if(line.trim())await send(JSON.parse(line));
    }else await send(single??{name:'tools',arguments:{}});
  }finally{child.stdin.end()}
}
