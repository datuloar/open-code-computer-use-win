import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundWindows, validate } from '../src/mac-tools.js';
import { describeLocal } from '../src/mac-vision.js';

test('browser vision accepts a bounded question and no caller-supplied image or destination',()=>{
  const request={action:'see',question:'Describe the chart'};
  validate('browser',request);
  for(const extra of [{question:''},{question:' '},{question:'x'.repeat(2001)},{question:2},{url:'https://example.org'},{png:'raw'},{path:'/tmp/image'}])
    assert.throws(()=>validate('browser',{...request,...extra}));
  assert.throws(()=>validate('browser',{action:'see'}));
});

test('local vision verifies its model before capture and disallows redirects',async t=>{
  const signal=new AbortController().signal;
  let captures=0;
  const capture=async()=>{captures++;return {png:'AQID',width:1280,height:800,x:0,y:0}};
  const base='http://127.0.0.1:19472/v1/';
  let available=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(url===base+'models')return Response.json({data:[{id:available?'opencode-vision':'other'}]});
    assert.equal(url,base+'chat/completions');
    const body=JSON.parse(opts.body);
    assert.equal(body.model,'opencode-vision');
    assert.equal(body.messages[1].content[1].image_url.url,'data:image/png;base64,AQID');
    return Response.json({choices:[{message:{content:JSON.stringify({answer:'OK',found:true,bbox:[0,0,500,500]})}}]});
  });
  await assert.rejects(describeLocal('test',capture,signal),/Start local/);
  assert.equal(captures,0);
  available=true;
  const result=await describeLocal('test',capture,signal);
  assert.deepEqual(result.screen_point,[320,200]);
  await assert.rejects(describeLocal('test',capture,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(captures,1);
});

test('vision model self-test rejects target, question and image parameters',()=>{
  validate('vision',{action:'model_test'});
  for(const field of ['target','window','question','png','url'])
    assert.throws(()=>validate('vision',{action:'model_test',[field]:'input'}),/Unexpected/);
});

test('window vision limits a title binding to one stable window ID',()=>{
  const binding={window:'A'};
  const a={id:1,title:'A'}, b={id:2,title:'B'}, next={id:3,title:'A'};
  assert.deepEqual(boundWindows(binding,[a,b]),[a]);
  for(const rows of [[b],[a,next],[next]])assert.throws(()=>boundWindows(binding,rows),/Bound window/);
  validate('vision',{action:'see',target:'fixture',window:1,question:'Describe it'});
  assert.throws(()=>validate('vision',{action:'see',target:'fixture',question:'Describe it'}));
});
