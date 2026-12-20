import { randomBytes } from 'node:crypto';
import { backgroundCli, isBrowserStart, isBrowserTarget, isTabStart } from './background.js';
import { TOOLS } from './mcp.js';

export function backgroundSchema(native, restricted) {
  const {properties} = TOOLS.find(t=>t.name==='background').inputSchema;
  for (const [k,v] of Object.entries(properties)) {
    if (!restricted || ['depth','offset'].includes(k)) native.inputSchema.properties[k]=v;
  }
  native.inputSchema.properties.value={type:'string',maxLength:4000};
  native.description+=' Native bind and tree support depth and offset. Pass nextOffset to continue inspection. Native text accepts up to 4000 UTF-16 units.';
  if(!restricted)native.description+=' chrome or edge with url opens an isolated browser. chrome_tab or edge_tab require a manually shared origin. Reuse the returned target in this session. Use indicator stop to close.';
}

export function browserAlias(a,current) {
  const {action,target,session,depth,to_x,to_y,...rest}=a;
  const opening=isBrowserStart(action);
  const monitoring=['capacity','sessions'].includes(action);
  if(!opening && !monitoring && !isBrowserTarget(target))return;
  if(!opening && !monitoring && (!current || target!==current))throw Error('Unknown browser target in this session');
  const {session:ignored,...request}=a;
  backgroundCli(request);
  if(depth!==undefined)throw Error('Depth is only supported for native trees');
  const args={action,...rest};
  if(opening && !isTabStart(action))Object.assign(args,{action:'open',engine:action});
  if(to_x!==undefined)args.toX=to_x;
  if(to_y!==undefined)args.toY=to_y;
  return {args,target:opening?action+':'+randomBytes(16).toString('hex'):target};
}

export function restrictTools(tools,{windowless,targeted}) {
  const allowed=new Map([
    ['browser',['sessions','capacity']],['vision',['model_test']],['indicator',['stop']],['session',['open','close']]
  ]);
  return tools.flatMap(tool=>{
    if(windowless&&!allowed.has(tool.name))return [];
    const actions=windowless?allowed.get(tool.name):tool.name==='input'&&!targeted?['status']:undefined;
    if(!actions)return [tool];
    const {name,inputSchema}=tool;
    const {session,action,jobs}=inputSchema.properties;
    const properties={action:{...action,enum:actions},session};
    if(actions.includes('capacity'))properties.jobs=jobs;
    return [{name,description:'Available actions: '+actions.join(', '),inputSchema:{...inputSchema,properties}}];
  });
}
