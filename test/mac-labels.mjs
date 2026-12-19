import assert from 'node:assert/strict';
import {buttonLabel} from '../src/macos.js';
const base={role:'AXButton',press:true,title:'',description:'Разделить'};
assert.equal(buttonLabel(base),'Разделить');
assert.equal(buttonLabel({...base,title:'  7  '}),'7');
for(const patch of [{press:false},{description:' '},{role:'AXWindow'},{description:'Копировать'},{title:'Paste'}]){
  assert.equal(buttonLabel({...base,...patch}),'');
}
console.log('PASS AX button titles, descriptions and refusals');
