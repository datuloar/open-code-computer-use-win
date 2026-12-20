import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { requestIndicatorStop, root } from '../src/backend.js';
import { createOpenCodeHooks } from '../src/opencode.js';

export async function openPair({ preview = 'actions', image, limit = 2 } = {}) {
  const owner = 'opencode:' + randomUUID();
  const hooks = createOpenCodeHooks({ owner });
  const config = { mcp: { computer: { command: ['node', join(root, 'opencode/mcp.js')],
    environment: { OPENCODE_CU_BACKGROUND_ONLY: '1', OPENCODE_CU_PREVIEW: preview,
      OPENCODE_CU_MAX_BROWSERS: String(limit) } } } };
  await hooks.config(config);
  const { command, environment } = config.mcp.computer;
  const env = { ...process.env, ...environment };
  delete env.OPENCODE_CU_ANNOUNCE_SECONDS;
  const server = spawn(process.execPath, command.slice(1), {
    env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = new Promise(resolve => server.once('exit', resolve));
  const replies = new Map();
  let count = 0;
  createInterface({ input: server.stdout }).on('line', line => {
    const { id, result } = JSON.parse(line);
    replies.get(id)(result);
  });
  const send = message => server.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const cancel = requestId => send({ method: 'notifications/cancelled', params: { requestId } });
  async function call(sessionID, action, extra = {}, refuse, expectPreview = false) {
    const id = ++count;
    const name = action === 'stop' ? 'indicator' : 'background';
    const args = { action, ...extra };
    const meta = { sessionID, callID: String(id), tool: 'computer_' + name };
    if (sessionID) await hooks['tool.execute.before'](meta, { args });
    let timer;
    try {
      const result = await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('MCP request timeout: ' + action)), 45000);
        replies.set(id, resolve);
        send({ id, method: 'tools/call', params: { name, arguments: args } });
      });
      const text = result.content.map(part => part.text).join('\n');
      assert.equal(Boolean(result.isError), Boolean(refuse), text);
      if (refuse) assert.match(text, refuse);
      if (expectPreview) {
        assert.equal(result._meta?.localPreview, true, 'missing local preview for ' + action);
        assert(!text.includes('Local preview shown'));
      }
      if (action === 'capture' && !refuse) image?.(sessionID, result.content[1].data);
      return text;
    } finally {
      clearTimeout(timer);
      replies.delete(id);
      if (sessionID) await hooks['tool.execute.after']({ ...meta, args }, {});
    }
  }
  async function close() {
    server.stdin.end();
    const timer = setTimeout(() => server.kill(), 10000);
    await exited;
    clearTimeout(timer);
    await hooks.dispose();
    requestIndicatorStop(owner);
  }
  return { owner, hooks, call, cancel, close, get count() { return count; } };
}
