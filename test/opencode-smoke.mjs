import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { humanStopSeconds, indicatorIsUp, indicatorOwner, requestIndicatorStop, root } from '../src/backend.js';
import { installOpenCode } from '../src/install-opencode.js';
import { tabFixture } from './tab-fixture.mjs';

assert.ok(!indicatorIsUp(), 'stop the current computer-use session before this test');
assert.ok(!Number.isFinite(humanStopSeconds()), 'physical ESC stopped control; this test will not resume it');
const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-opencode-smoke-'));
const configDir = join(folder, 'config', 'opencode');
const restricted = process.argv.includes('--background-only');
const shared = process.argv.includes('--shared-tab');
const browser = shared || process.argv.includes('--browser');
const installed = installOpenCode({ configDir, configPath: join(configDir, 'opencode.json'), mode: restricted ? 'BackgroundOnly' : 'Both' });
console.log(`OpenCode smoke artifacts: ${folder}`);
const actions = [
  ['skill', { name: 'opencode-computer-use' }],
  ['computer_windows', {}],
  ['computer_indicator', restricted ? { action: 'stop' } : { action: 'start', hide_cursor: false }],
  ['read', { filePath: join(root, 'package.json'), offset: 1, limit: 5 }],
];
let step = 0;
if (browser && !shared && restricted) {
  actions[0] = ['computer_background', { action: 'capacity', jobs: 1 }];
  actions[1] = ['computer_background', { action: 'sessions' }];
}
let originalTarget;
let owner = '';
let instructionsLoaded = false;
const guidance = restricted ? { background: false, restrictedCatalog: false, skillDiscovery: false } :
  { background: false, toolChoice: false, smallObservations: false, inputVerification: false, sessionEfficiency: false,
  skillDiscovery: false, semanticVerification: false, conditionalReadiness: false, guardedActions: false };
let stoppedBeforeFinal = false;
let serverError = null;
const server = createServer(async (request, response) => {
  try {
    if (browser && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(shared && request.url === '/check'
        ? '<!doctype html><title>Local start</title><a target="_blank" href="javascript:window.open(&quot;/detail&quot;,&quot;_blank&quot;)">Details</a>'
        : '<!doctype html><title>Local check</title><input aria-label="Local note" value="Draft">');
      return;
    }
    let body = '';
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    const isMain = input.tools?.some((tool) => tool.function?.name === 'computer_indicator');
    let action = null;
    if (isMain) {
      const system = JSON.stringify(input.messages.filter((message) => ['system', 'developer'].includes(message.role)));
      writeFileSync(join(folder, 'tools.json'), JSON.stringify(input.tools, null, 2));
      instructionsLoaded ||= system.includes(restricted ? 'Background windows only' : 'Windows desktop control in OpenCode');
      const schema = (name) => input.tools.find((tool) => tool.function?.name === 'computer_' + name)?.function.parameters.properties;
      guidance.background ||= Boolean(schema('background')?.target && schema('background')?.ref && schema('background')?.frame
        && schema('background')?.url && schema('background')?.action.enum.includes('edge')
        && schema('background')?.action.enum.includes('chrome') && system.includes('computer_background')
        && ['edge_tab', 'chrome_tab'].every(name => schema('background').action.enum.includes(name) && system.includes(name)));
      if (restricted) {
        if (browser && !shared && step === 1) {
          assert(schema('background').jobs && system.includes('recommended'));
          assert(JSON.stringify(input.messages.filter(message => message.role === 'tool').at(-1)).includes('recommended'));
        }
        const catalog = input.tools.map((tool) => tool.function?.name).filter((name) => name?.startsWith('computer_')).sort();
        assert.deepEqual(catalog, ['computer_background', 'computer_indicator', 'computer_windows']);
        assert.deepEqual(schema('indicator').action.enum, ['stop']);
        guidance.restrictedCatalog = true;
      } else {
        guidance.toolChoice ||= system.includes('Use file and shell tools for code') && system.includes('computer_find');
        guidance.smallObservations ||= system.includes('Do not take a full') && system.includes('observed window bounds');
        guidance.inputVerification ||= system.includes('extra/duplicate characters') && system.includes('before retrying');
        guidance.semanticVerification ||= system.includes('details: true') && system.includes('valueStatus') && system.includes('truncated');
        guidance.conditionalReadiness ||= system.includes('conditional readiness') && system.includes('polls without input');
        guidance.guardedActions ||= Boolean(schema('ui_tree')?.numbered && schema('tap')?.ref && schema('tap')?.method
          && schema('highlight')?.ref && schema('type')?.pid && system.includes('computer_highlight'));
        guidance.sessionEfficiency ||= system.includes('do not stop/restart after every click');
      }
      guidance.skillDiscovery ||= input.tools.some((tool) => tool.function?.name === 'skill')
        && system.includes('Inspect and operate Windows apps, browser UI');
      guidance.setupSkill ||= system.includes('opencode-computer-use-setup') && system.includes('Install, update or troubleshoot');
      if (step === 3 && (browser || !restricted)) {
        owner = indicatorOwner();
        assert.match(owner, /^opencode:/);
        assert.ok(existsSync(join(tmpdir(), 'opencode-cu.ready')), 'countdown must finish before the next tool');
      }
      const editStep = shared ? 4 : 3;
      if (browser && step >= 3 && step <= editStep + 2) {
        const answer = JSON.stringify(input.messages.filter(message => message.role === 'tool').at(-1));
        if (shared && step === 3) {
          originalTarget = /TARGET (edge_tab:[a-f0-9]{32})/.exec(answer)?.[1];
          const ref = /\[(\d+-1-[a-f0-9]{16})\] Hyperlink /.exec(answer)?.[1];
          assert(originalTarget && ref && schema('background').action.enum.includes('follow') && system.includes('follow'));
          actions.splice(3, 0, ['computer_background', { action: 'follow', target: originalTarget, ref }]);
        }
        if (step === editStep) {
          const target = /TARGET (edge(?:_tab)?:[a-f0-9]{32})/.exec(answer)?.[1];
          assert(target && target.startsWith(shared ? 'edge_tab:' : 'edge:'));
          if (shared) assert(target === originalTarget && answer.includes('FOLLOWED'));
          else {
            assert(answer.includes('Agent A | edge | ready'), 'expected the OpenCode session label');
            assert(schema('background').query && schema('background').offset && system.includes('query'));
            assert(answer.includes('Local note') && !answer.includes('] Document '), 'expected a label-filtered tree');
          }
          const ref = /\[(\d+-1-[a-f0-9]{16})\] Edit /.exec(answer)?.[1];
          assert(target && ref, 'browser did not return a local edit ref');
          actions.splice(editStep, 0,
            ['computer_background', { action: 'append', target, ref, value: ' checked' }],
            ['computer_background', { action: 'inspect', target, ref }]);
        }
        if (step === editStep + 1) assert(answer.includes('VERIFIED append'), 'expected browser verification');
        if (step === editStep + 2) assert(answer.includes('Draft checked'), 'expected exact browser field');
      }
      if (step === (browser ? editStep + 3 : 4)) {
        stoppedBeforeFinal = !indicatorIsUp() && (restricted || indicatorOwner() !== owner);
        assert.ok(stoppedBeforeFinal, 'native hook must stop the indicator before the read result reaches the model');
      }
      action = actions[step++] || null;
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
  } catch (error) {
    serverError = error;
    response.writeHead(500, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: { message: error.message } }));
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;
if (browser) actions[2] = ['computer_background', { action: 'edge', url: 'http://127.0.0.1:' + port + '/check', query: 'Local note' }];
const tab = shared ? tabFixture('edge') : null;
let page;
if (tab) {
  try {
    await tab.open();
    page = await tab.share(actions[2][1].url);
    actions[2] = ['computer_background', { action: 'edge_tab', url: page.origin }];
  } catch (error) {
    await tab.close();
    server.close();
    throw error;
  }
}
const binary = process.argv.slice(2).find((arg) => !['--browser', '--background-only', '--shared-tab'].includes(arg)) ||
  join(process.env.APPDATA, 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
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
  env: { ...process.env, XDG_CONFIG_HOME: join(folder, 'config'), OPENCODE_CONFIG: installed.config,
    XDG_DATA_HOME: join(folder, 'data'), XDG_STATE_HOME: join(folder, 'state'),
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_CONFIG_DIR: configDir, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
});
let stdout = '';
let stderr = '';
child.stdout.on('data', (chunk) => { stdout += chunk; writeFileSync(join(folder, 'events.jsonl'), stdout); });
child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-6000); writeFileSync(join(folder, 'stderr.txt'), stderr); });
let timedOut = false;
const timer = setTimeout(() => { timedOut = true; child.kill(); }, 90000);
try {
  const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
  writeFileSync(join(folder, 'events.jsonl'), stdout);
  writeFileSync(join(folder, 'stderr.txt'), stderr);
  if (serverError) throw serverError;
  assert.ok(!timedOut, `OpenCode loopback timed out after ${step} requests`);
  assert.equal(code, 0, stderr);
  const events = stdout.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const errors = events.filter((event) => event.type === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors));
  const tools = events.filter((event) => event.type === 'tool_use').map((event) => ({ name: event.part.tool, status: event.part.state.status }));
  assert.deepEqual(tools.map((tool) => tool.name), actions.map((action) => action[0]));
  assert.ok(tools.every((tool) => tool.status === 'completed'), JSON.stringify(tools));
  assert.ok(instructionsLoaded, 'native instructions must reach the model');
  for (const [name, loaded] of Object.entries(guidance)) assert.ok(loaded, `${name} guidance must reach the model automatically`);
  assert.ok(stoppedBeforeFinal);
  const report = { passed: true, tools, instructionsLoaded, guidance, stoppedBeforeFinal, artifacts: folder };
  if (tab) {
    await tab.until(async () => await tab.badge() === '', 'OpenCode release of the original tab');
    assert(await page.read('document.hidden && window.fixtureFocus===0 && document.querySelector("input").value==="Draft checked"'));
    report.sharedTabVerified = true;
    assert(await tab.unchanged() && await page.read('location.pathname === "/detail"'));
    report.followVerified = true;
  }
  writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  clearTimeout(timer);
  if (child.exitCode === null) child.kill();
  if (owner) requestIndicatorStop(owner);
  if (tab) await tab.close();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
}
