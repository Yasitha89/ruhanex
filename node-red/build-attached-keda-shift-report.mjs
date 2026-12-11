import fs from 'node:fs';
import assert from 'node:assert/strict';
import {kedaDesignOutputRows} from './telegram-keda-design-output.mjs';
if(!process.argv[2])throw Error('Pass the attached current shift-report flow.');
const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const original=source.find(n=>n.id==='11770a326cd0350d');assert.equal(original?.name,'Wait for all lines + deliver report');
const node=structuredClone(original);
const start=node.func.indexOf('      const codes = new Map();');
const end=node.func.indexOf('      rows.push(`',start+1);
// The first rows.push after the code loop is the downtime row (code rows use inline for).
assert(start>=0&&end>start,'Expected design formatting block');
const existing=node.func.slice(start,end);
assert(existing.includes('s.codeWiseProduction'));assert(existing.includes('fmt(area)'));
node.func=kedaDesignOutputRows.toString()+'\n'+node.func.slice(0,start)+
  "      if (/^Keda [123]$/.test(line)) {\n        rows.push(...kedaDesignOutputRows(s.codeWiseProduction));\n      } else {\n"+existing+"      }\n"+node.func.slice(end);
new Function('msg','env','flow','node',node.func);assert.deepEqual(node.wires,original.wires);
const complete=source.filter(n=>!['mongodb4-client','global-config'].includes(n.type)).map(n=>n.id===node.id?node:n);
fs.writeFileSync(new URL('./telegram-shift-summary-keda-output.patch.flow.json',import.meta.url),JSON.stringify([node],null,2)+'\n');
fs.writeFileSync(new URL('./telegram-shift-summary-keda-output.complete.flow.json',import.meta.url),JSON.stringify(complete,null,2)+'\n');
console.log('Updated one existing report function; exported patch and complete attached selection. Delivery logic and wiring preserved; no connection credentials exported.');
