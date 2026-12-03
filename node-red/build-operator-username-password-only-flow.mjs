import fs from 'node:fs';
import assert from 'node:assert/strict';
import {patchOperatorUsername} from './operator-username-patch.mjs';
import {operatorLines,operatorWriteGuard} from './operator-access.mjs';
const directory=new URL('./',import.meta.url);
const input=process.argv[2]||new URL('./user-auth-vapid.flow.json',directory);
const source=JSON.parse(fs.readFileSync(input,'utf8'));
const auth=source.filter(n=>n.type==='function'&&n.func.includes('async function authStep')).map(patchOperatorUsername);
assert(auth.length>0,'Expected current password/session authentication functions.');
for(const n of auth){
  assert(!n.func.includes('mfaRequired')&&!n.func.includes('function mfaStep'),'Input contains MFA; provide the existing password-only flow instead.');
  new Function('msg','env','global','Buffer','flow','node',n.func);
}
const guards=JSON.parse(fs.readFileSync(new URL('./operator-line-write-guard.flow.json',directory),'utf8'));
const guard=guards.find(n=>n.id==='rx_op_guard_fn');assert(guard,'Expected existing operator write guard.');
guard.func=`${operatorLines.toString()}\nreturn (${operatorWriteGuard.toString()})(msg,global);`;
new Function('msg','global',guard.func);
const output=process.argv[3]||'operator-username-line-access.password-only.patch.flow.json';
fs.writeFileSync(new URL(output,directory),JSON.stringify(process.argv[2]?auth:[...auth,guard],null,2)+'\n');
fs.writeFileSync(new URL('./operator-username-write-guard.patch.flow.json',directory),JSON.stringify([guard],null,2)+'\n');
console.log(`Generated ${auth.length} password-only authentication replacements; operator write guard also exported separately. Existing IDs preserved; no MFA, endpoints or accounts added.`);
