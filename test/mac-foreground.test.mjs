import {test} from 'node:test';
import assert from 'node:assert/strict';
import {foregroundTools,foreground,validateForeground} from '../src/mac-foreground.js';

test('macOS foreground tools reject ambiguous targets and incomplete arguments',()=>{
  assert.equal(foregroundTools.length,17);
  for(const [name,args] of [
    ['wait_window',{window:'Test',seconds:31}],['display',{x:0}],['focus',{}],['focus',{window:'Calculator',pid:42}],['tap',{text:'ok',ref:'other'}],
    ['click',{x:1}],['scroll',{notches:0}],['scroll',{notches:1,x:5}],
    ['type',{text:'a'.repeat(2001)}],['press',{keys:'a',pid:-1}],
    ['screenshot',{x:0,y:2}],['wait',{seconds:31}],['wait',{seconds:0,role:'button'}],
    ['find',{text:'OK',max_chars:1}],['drag',{x:0,y:1,to_x:2,to_y:3,unexpected:true}]
  ]) assert.throws(()=>validateForeground(name,args),name);
  validateForeground('tap',{ref:'control',method:'invoke',pid:50});
  validateForeground('ui_tree',{depth:10,numbered:true});
  validateForeground('scroll',{notches:-3,horizontal:true});
  validateForeground('read_text',{pid:50,x:20,y:40,width:300,height:200,lang:'ru'});
});
test('macOS foreground rejected before dispatch on app switch and abort',async()=>{
  const controller = new AbortController();
  const {signal} = controller;
  await assert.rejects(foreground('press',{keys:'a',pid:20},signal,30),/changed/);
  const waiting = foreground('wait',{seconds:30},signal);
  controller.abort();
  await assert.rejects(waiting,/abort/i);
  await assert.rejects(foreground('type',{text:'test'},signal),/abort/i);
});
