import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const sites = {
  5: 'https://www.wikipedia.org/',
  6: 'https://www.selenium.dev/selenium/web/web-form.html',
  7: 'https://news.ycombinator.com/',
  8: 'https://the-internet.herokuapp.com/add_remove_elements/'
};
const keys = process.argv.slice(3);
if (process.platform !== 'darwin' || process.argv[2] !== '--live' || !keys.every(k => Object.hasOwn(sites, k)))
  throw Error('Use node test/mac-sites.mjs --live [5 6 7 8] for live web tests on macOS');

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

function* steps(id) {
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

async function scenario(id) {
  const iterator = steps(id);
  const secret = randomUUID();
  let previous, failure, complete = false, timer, force;
  const folder = mkdtempSync(join(tmpdir(), 'mac-sites-'));
  const server = createServer(async (request, response) => {
    if (request.headers.authorization !== 'Bearer ' + secret) return response.writeHead(403).end();
    let task;
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const input = JSON.parse(Buffer.concat(chunks));
      if (!failure && !complete && input.tools?.some(t => t.function?.name === 'computer_browser')) {
        let result;
        if (previous) {
          const msg = input.messages.findLast(m => m.role === 'tool');
          assert.equal(msg?.tool_call_id, previous);
          try { result = JSON.parse(msg.content); }
          catch { throw Error('Tool error or truncated result: ' + String(msg.content).slice(0, 100)); }
          if (id === '8' && result === 'stale browser ref; read the tree again') result = { stale: true };
          else if (typeof result === 'string') throw Error(result.slice(0, 150));
        }
        const step = iterator.next(result);
        complete = step.done;
        task = step.value;
        if (task?.action === 'read') await delay(1000);
        if (task) console.log(id, task.action);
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
    const config = {
      model:'cu-fixture/local', enabled_providers:['cu-fixture'],
      provider:{'cu-fixture':{
        npm:'@ai-sdk/openai-compatible', name:'Local live browser fixture',
        options:{baseURL:'http://127.0.0.1:' + server.address().port + '/v1',apiKey:secret},
        models:{local:{name:'Local fixture',tool_call:true,limit:{context:131072,output:2048}}}
      }}
    };
    const child = spawn(resolve('mac-opencode'), ['run','--format','json','--model',config.model,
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
    console.log('PASS', id);
  } finally {
    clearTimeout(timer);
    clearTimeout(force);
    server.closeAllConnections();
    server.close();
    rmSync(folder, { recursive:true,force:true });
  }
}

for (const key of keys.length ? keys : Object.keys(sites)) {
  try { await scenario(key); }
  catch (error) {
    process.exitCode = 1;
    console.error('FAIL',key,error.message);
    if (/cancel|stopped|escape/i.test(error.message)) break;
  }
}
