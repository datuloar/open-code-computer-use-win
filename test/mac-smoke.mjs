import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import assert from 'node:assert/strict';
const folder=mkdtempSync(join(tmpdir(),'mac-cu-'));
let step=0,verified=false;
const server=createServer(async(request,response)=>{
    let body='';
    for await (const chunk of request) body+=chunk;
    const input=JSON.parse(body);
    const found=input.tools?.some(t=>t.function?.name==='computer_windows');
    const action=found&&step++===0?['computer_windows',{}]:null;
    verified ||= input.messages?.some(m=>m.role==='tool'&&JSON.stringify(m).includes('frontmostPID'));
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
      options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'local-fixture' },
      models: { local: { name: 'Local fixture', tool_call: true, limit: { context: 65536, output: 2048 } } },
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
const timer=setTimeout(()=>child.kill(),30000);
try {
 const [code]=await once(child,'close');
 assert.equal(code,0);
 assert(verified,'No computer_windows result');
 console.log('PASS OpenCode computer_windows');
}finally{
 clearTimeout(timer);
 server.closeAllConnections();
 server.close();
 rmSync(folder,{recursive:true,force:true});
}
