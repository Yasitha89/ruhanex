import fs from 'node:fs';
import assert from 'node:assert/strict';
import {codewiseCalculate} from './reliable-codewise-runtime.mjs';

if(!process.argv[2])throw Error('Supply the attached shift code-wise saving flow JSON.');
const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
const original=source.find(n=>n.id==='709bdc5d91712bf6');
assert(original?.type==='function','Expected the attached code-wise calculation function.');
assert(original.outputs===3,'Expected production / catalogue / attach-quality outputs.');
const updated={...original,func:`return (${codewiseCalculate.toString()})(msg,global);`};
new Function('msg','global',updated.func);
assert.deepEqual(updated.wires,original.wires);
fs.writeFileSync(new URL('./shift-save.mongodb-count.patch.flow.json',import.meta.url),JSON.stringify([updated],null,2)+'\n');
console.log('Generated one replacement function with attached node ID and original three output connections. No connection credentials included.');
