import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { TOOLS } from './mcp.js';
import { describeLocal } from './mac-vision.js';
import { checkHumanStop } from './mac-indicator.js';

const descriptions = {
  screenshot: 'Return a PNG of the main display or a region in macOS points. Use the smallest region possible.',
  read_text: 'Read text using Apple Vision OCR. Returns screen coordinates in macOS points.',
  see: 'Ask local vision about a screen region. Use --local-vision or a trusted loopback server.',
  ui_tree: 'Read the active window AX tree with screen points and refs. PID or title must match.',
  tap: 'Click a unique visible active control or invoke its AXPress action. Refresh refs after changes.',
  press: 'Press a key or chord, e.g. enter or cmd+l, in the active app. Escape is reserved.',
  focus: 'Activate a regular GUI app by PID or unique visible window title and verify focus.'
};
export const foregroundTools = TOOLS.filter(t => !['indicator','background','windows','touch_pair'].includes(t.name))
  .map(({name,description,inputSchema}) => ({
    name, description: descriptions[name] ?? description,
    inputSchema: {...inputSchema, properties: {
      ...inputSchema.properties,
      ...(['move','drag','scroll','screenshot','read_text','see'].includes(name) ? {pid:{type:'integer',minimum:2}} : {}),
      ...('role' in inputSchema.properties ? {role:{type:'string',description:'AX role, e.g. AXButton'}} : {}),
      session:{type:'string'}
    }}
  }));

foregroundTools.push(
  {name:'display',description:'Primary display dimensions in macOS points and pixels.',
    inputSchema:{type:'object',properties:{session:{type:'string'}},required:[],additionalProperties:false}},
  {name:'wait_window',description:'Wait for a unique exact visible window title without activating it.',
    inputSchema:{type:'object',properties:{session:{type:'string'},window:{type:'string'},seconds:{type:'integer',minimum:1,maximum:30}},
      required:['window','seconds'],additionalProperties:false}}
);

export function validateForeground(name, args) {
  const schema = foregroundTools.find(t => t.name === name)?.inputSchema;
  if (!schema) throw Error('Unknown foreground tool');
  for (const key of schema.required) if (!Object.hasOwn(args,key)) throw Error('Missing '+key);
  for (const [key,value] of Object.entries(args)) {
    const p = Object.hasOwn(schema.properties,key) && schema.properties[key];
    if (!p || (p.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== p.type) ||
        (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value)>2147483647 ||
          value < p.minimum || value > p.maximum)) ||
        (typeof value === 'string' && (!value.length || value.length > (p.maxLength ?? 2000))) ||
        (p.enum && !p.enum.includes(value))) throw Error('Invalid '+key);
  }
  if (args.pid !== undefined && (args.pid < 2 || args.window)) throw Error('Use one PID or window');
  if (name === 'focus' && !args.pid && !args.window) throw Error('Specify PID or title');
  if (['tap','highlight'].includes(name) && !!args.text === !!args.ref) throw Error('Use text or ref');
  if (name === 'find' && args.max_chars && !args.details) throw Error('max_chars requires details');
  if (name === 'wait' && !args.text && (args.state || args.role || args.pid || args.window))
    throw Error('Conditional wait requires text');
  if (name === 'scroll' && (!args.notches || Math.abs(args.notches)>100 || ('x' in args)!==('y' in args)))
    throw Error('Use 1 to 100 notches in either direction and optionally both coordinates');
  if (['see','read_text','screenshot'].includes(name)) {
    const count = ['x','y','width','height'].filter(k=>k in args).length;
    if (count && count!==4) throw Error('Specify x, y, width and height');
  }
}

function helper(name,args,signal) {
  signal.throwIfAborted();
  checkHumanStop();
  return new Promise((resolve,reject)=>{
    const child = execFile(fileURLToPath(new URL('../backends/macos/foreground',import.meta.url)),[name],
      {signal,timeout:15000,maxBuffer:16*1024*1024},(error,out,err)=>{
        if (error) return reject(Error(err.trim() || error.message));
        try { resolve(JSON.parse(out)); } catch { reject(Error('Invalid foreground response')); }
      });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(args));
  });
}

export async function activePID(signal) {
  const {pid} = await helper('activePID',{},signal);
  if (!Number.isSafeInteger(pid) || pid<2) throw Error('Foreground unavailable');
  return pid;
}

export async function foreground(name,args,signal,expectedPID) {
  validateForeground(name,args);
  signal.throwIfAborted();
  if (expectedPID!==undefined) {
    if (!Number.isSafeInteger(expectedPID) || expectedPID<2 || (args.pid && args.pid!==expectedPID))
      throw Error('Foreground app changed');
    args = {...args,pid:expectedPID};
  }
  if (name==='see') return describeLocal(args.question,s=>helper('screenshot',args,s),signal);
  if (name==='wait_window'){
    const end=performance.now()+args.seconds*1000;
    do{
      const result=await helper(name,args,signal);
      if(performance.now()>end)break;
      if(result.found)return result;
      await delay(200,undefined,{signal});
    }while(performance.now()<end);
    throw Error('Window wait timed out');
  }
  if (name!=='wait') return helper(name,args,signal);
  if (!args.text) {
    await delay(args.seconds*1000,undefined,{signal});
    return {waited:args.seconds};
  }
  const end = performance.now()+args.seconds*1000;
  do {
    const {elements,truncated} = await helper('find',args,signal);
    if (performance.now()>end) break;
    if (truncated || elements.length>1) throw Error('Ambiguous or incomplete control search');
    if (elements.length===1 && (args.state!=='enabled'||elements[0].enabled)) return elements[0];
    await delay(Math.max(0,Math.min(200,end-performance.now())),undefined,{signal});
  } while (performance.now()<end);
  throw Error('Control wait expired');
}
