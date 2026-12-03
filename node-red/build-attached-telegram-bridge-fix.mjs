import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {nodes} from './build-telegram-ruhana-flow.mjs';
const input=process.argv[2];if(!input)throw Error('Pass attached bridge flow path.');
const attached=JSON.parse(readFileSync(input,'utf8'));
const actual=attached.find(n=>n.id==='f5628a0d6c965b98');
assert.equal(actual?.name,'Telegram / Ruhana state machine');
const updated={...actual,func:nodes.find(n=>n.id==='rx_tgra_step').func};
const oldCatch="catch { node.error('Telegram bridge failed. Check configuration.', msg); return; }";
assert(updated.func.includes(oldCatch));
updated.func=updated.func.replace(oldCatch,`catch (error) {
  const kind=String(error?.name||'Error');
  const failureKind=['TypeError','ReferenceError','RangeError','SyntaxError'].includes(kind)?kind:'Error';
  const propertyPathError=/property expression|INVALID_EXPR/.test(String(error?.message||''));
  const store=env.get('TELEGRAM_CONTEXT_STORE')||undefined;
  try {if(flow.get('tgRuhana.lock',store)?.id===msg.tg?.id){flow.set('tgRuhana.lock',null,store);flow.set('tgRuhana.typing',null,store);}}catch{}
  return [null,null,null,{payload:{ok:false,description:'Telegram bridge function failed.',stage:msg.tg?.stage||'unknown',failureKind,propertyPathError}}];
}`);
new Function('msg','env','flow','node',updated.func);
assert.deepEqual(updated.wires,actual.wires);
writeFileSync(new URL('./telegram-bridge-context-fix.attached.patch.flow.json',import.meta.url),JSON.stringify([updated],null,2)+'\n');
console.log('Generated one existing-node replacement, preserving actual ID, tab and wiring. No credentials exported.');
