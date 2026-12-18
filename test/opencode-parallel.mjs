import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brokerIsUp, humanStopSeconds, indicatorIsUp, indicatorOwner, requestIndicatorStop, sleep } from '../src/backend.js';
import { installOpenCode } from '../src/install-opencode.js';

assert(!indicatorIsUp() && !brokerIsUp() && !Number.isFinite(humanStopSeconds()), 'finish the existing session first');
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-oc-pair-'));
console.log('OpenCode parallel report folder', folder);
const configDir = join(folder, 'config', 'opencode');
const installed = installOpenCode({ configDir, configPath: join(configDir, 'opencode.json'), mode: 'BackgroundOnly' });
const report = { status: 'running', agents: {}, stopped: [] };
const save = () => writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
save();
const waiting = new Map();
let fault;
let owner;
let release;
const stopped = new Promise(resolve => { release = resolve; });
async function nextAction(input) {
  if (!input.tools?.some(tool => tool.function?.name === 'computer_background')) return;
  const user = JSON.stringify(input.messages.filter(message => message.role === 'user'));
  const name = user.match(/PAIR-(edge|chrome)/)?.[1];
  assert(name, 'missing local session name');
  const results = input.messages.filter(message => message.role === 'tool').map(message => JSON.stringify(message.content));
  if (!results.length) return ['computer_background', { action: name, url: origin + '/' + name }];
  const first = results[0];
  const target = /TARGET ((?:edge|chrome):[0-9a-f]{32})/.exec(first)?.[1];
  const ref = /\[(\d+-1-[a-f0-9]{16})\] Edit /.exec(first)?.[1];
  const label = /Agent ([AB]) \|/.exec(first)?.[1];
  const reason = /browser status unavailable \([a-z ]*[A-Z]+\)|no browser capacity \([a-z ]+\)|countdown timed out/.exec(first);
  assert(target?.startsWith(name + ':') && label && ref,
    name + ' did not get its own browser and label' + (reason ? ' (' + reason[0] + ')' : ''));
  report.agents[name] = label;
  save();
  if (results.length === 1) return ['computer_background', { action: 'append', target, ref, value: ' ' + name }];
  assert.match(results[1], /VERIFIED append/);
  if (results.length === 2) {
    if (name === 'edge') return ['computer_indicator', { action: 'stop' }];
    await Promise.race([stopped, new Promise((_, reject) => setTimeout(() => reject(Error('Edge did not stop')), 20000).unref())]);
    assert(indicatorIsUp(), 'Chrome must remain after Edge stops');
    return ['computer_background', { action: 'inspect', target, ref }];
  }
  if (name === 'chrome') {
    assert.match(results[2], /Draft chrome/);
    if (results.length === 3) return ['computer_indicator', { action: 'stop' }];
  }
  assert(results.at(-1).includes('STOPPED agent ' + label), 'missing scoped stop');
  report.stopped.push(name);
  if (name === 'edge') release();
}
const fixture = createServer(async (req, res) => {
  try {
    if (req.method === 'GET') {
      if (!['/edge', '/chrome'].includes(req.url)) { res.writeHead(404).end(); return; }
      waiting.set(req.url, res);
      if (waiting.size === 2) {
        owner = indicatorOwner();
        for (const page of waiting.values()) {
          page.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          page.end('<!doctype html><title>Pair</title><input aria-label="Note" value="Draft">');
        }
      }
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    const action = fault ? null : await nextAction(input);
    const id = 'call_' + randomUUID();
    const message = action ? { role: 'assistant', tool_calls: [{ id, type: 'function',
      function: { name: action[0], arguments: JSON.stringify(action[1]) } }] } : { role: 'assistant', content: 'Done' };
    const finish = action ? 'tool_calls' : 'stop';
    if (!input.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id, object: 'chat.completion', model: 'local', choices: [{ index: 0, message, finish_reason: finish }] }));
      return;
    }
    if (action) message.tool_calls[0].index = 0;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const [delta, finish_reason] of [[message, null], [{}, finish]]) {
      res.write('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: 'local',
        choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    }
    res.end('data: [DONE]\n\n');
  } catch (error) {
    fault ??= error;
    release();
    res.writeHead(400).end();
  }
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + fixture.address().port;
const model = { providerID: 'cu-fixture', modelID: 'local' };
const config = {
  model: 'cu-fixture/local', enabled_providers: ['cu-fixture'],
  provider: { 'cu-fixture': { npm: '@ai-sdk/openai-compatible', name: 'Local pair fixture',
    options: { baseURL: origin + '/v1', apiKey: 'fixture' },
    models: { local: { name: 'Local fixture', tool_call: true, limit: { context: 65536, output: 2048 } } } } },
};
const password = randomUUID();
const binary = process.argv[2] || join(process.env.APPDATA, 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
const server = spawn(binary, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: folder,
  env: { ...process.env, XDG_CONFIG_HOME: join(folder, 'config'), OPENCODE_CONFIG: installed.config,
    XDG_DATA_HOME: join(folder, 'data'), XDG_STATE_HOME: join(folder, 'state'),
    OPENCODE_SERVER_USERNAME: 'opencode', OPENCODE_SERVER_PASSWORD: password,
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_CONFIG_DIR: configDir, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
});
let address;
let output = '';
const listen = data => {
  output = (output + data).slice(-2000);
  address ??= /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0];
};
server.stdout.on('data', listen);
server.stderr.on('data', listen);
const exited = new Promise(resolve => server.once('exit', resolve));
async function post(path, data) {
  const res = await fetch(address + path, { method: 'POST', signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('opencode:' + password).toString('base64') },
    body: JSON.stringify(data) });
  assert(res.ok, 'OpenCode HTTP ' + res.status);
  return res.json();
}
try {
  for (let i = 0; i < 300 && !address && server.exitCode === null; i++) await sleep(100);
  assert(address, 'OpenCode server did not start');
  const agents = ['edge', 'chrome'];
  const sessions = [];
  for (const name of agents) sessions.push(await post('/session', { title: 'Local pair ' + name }));
  assert(sessions[0].id && sessions[0].id !== sessions[1].id);
  const responses = await Promise.all(sessions.map(({ id }, index) => post('/session/' + id + '/message',
    { model, parts: [{ type: 'text', text: 'PAIR-' + agents[index] }] })));
  if (fault) throw fault;
  assert(responses.every(response => !response.info.error), 'OpenCode returned a session error');
  assert.equal(waiting.size, 2);
  assert.deepEqual(Object.values(report.agents).sort(), ['A', 'B']);
  assert.deepEqual(report.stopped, agents);
  assert(!indicatorIsUp() && !Number.isFinite(humanStopSeconds()));
  report.status = 'passed';
  console.log('PASS two OpenCode sessions, simultaneous pages, independent edits and scoped stops', report.agents);
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  save();
  if (owner) requestIndicatorStop(owner);
  if (server.exitCode === null) server.kill();
  await exited;
  fixture.closeAllConnections();
  fixture.close();
}
