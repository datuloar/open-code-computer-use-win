import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { MacBrowser } from '../src/mac-browser.js';

process.env.OPENCODE_CU_PREVIEW = 'off';
const local = createServer((req,res) => {
  res.setHeader('Content-Type','text/html; charset=UTF-8');
  res.end(req.url === '/done' ? '<title>Second page</title>' :
    '<title>Local probe</title><input aria-label="Example"><button onclick="document.title=document.querySelector(\'input\').value">Save</button>');
});
local.listen(0,'127.0.0.1');
await once(local,'listening');
const url = 'http://127.0.0.1:' + local.address().port;
const browser = new MacBrowser();
const run = (action,args={}) => browser.run({action,...args});
try {
  const {text} = await run('open',{url});
  const field = text.match(/\[([^\]]+)\] \w+ "Example"/)[1];
  const button = text.match(/\[([^\]]+)\] Button "Save"/)[1];
  assert.equal(JSON.parse((await run('inspect',{ref:field})).text).value,'');
  assert.match((await run('set',{ref:field,value:'Проверка'})).text,/VERIFIED/);
  await run('click',{ref:button});
  assert.match((await run('tree')).text,/TREE Проверка/);
  assert.match((await run('navigate',{url:url+'/done'})).text,/Second page/);
  await assert.rejects(run('click',{ref:button}),/stale/);
  await assert.rejects(run('navigate',{url:'file:///test'}),/HTTP/);
  const profile = browser.session.pipe.profile;
  await assert.rejects(run('tree',{signal:AbortSignal.abort()}),/abort/i);
  assert(!existsSync(profile));
  console.log('PASS local browser open, set, click, tree, navigation, stale references, abort, profile removal');
} finally {
  await browser.close();
  local.closeAllConnections();
  local.close();
}
