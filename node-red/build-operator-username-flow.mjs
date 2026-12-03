import fs from 'node:fs';
import {patchOperatorUsername} from './operator-username-patch.mjs';
import {operatorLines,operatorWriteGuard} from './operator-access.mjs';
const directory=new URL('./',import.meta.url);
const input=process.argv[2]||new URL('./user-auth-mfa.complete.flow.json',directory);
const original=JSON.parse(fs.readFileSync(input,'utf8'));
const nodes=original.map(patchOperatorUsername);
const patch=nodes.filter(n=>n.type==='function'&&n.func.includes('async function authStep'));
if(!patch.length)throw Error('Expected existing authentication functions.');
const guards=JSON.parse(fs.readFileSync(new URL('./operator-line-write-guard.flow.json',directory),'utf8'));
const guard=guards.find(n=>n.id==='rx_op_guard_fn');
if(!guard)throw Error('Existing operator write guard not found.');
guard.func=`${operatorLines.toString()}\nreturn (${operatorWriteGuard.toString()})(msg,global);`;
new Function('msg','global',guard.func);
fs.writeFileSync(new URL('./operator-username-line-access.patch.flow.json',directory),JSON.stringify([...patch,guard],null,2)+'\n');
fs.writeFileSync(new URL('./operator-line-write-guard.flow.json',directory),JSON.stringify(guards,null,2)+'\n');
if(!process.argv[2])fs.writeFileSync(input,JSON.stringify(nodes,null,2)+'\n');
if(!process.argv[2])for(const filename of ['user-auth-mfa.patch.flow.json','user-auth-vapid.flow.json','operator-access-permissions.patch.flow.json']){
  const url=new URL(filename,directory);
  if(fs.existsSync(url)){
    const related=JSON.parse(fs.readFileSync(url,'utf8')).map(patchOperatorUsername);
    fs.writeFileSync(url,JSON.stringify(related,null,2)+'\n');
  }
}
console.log(`Generated ${patch.length} existing auth replacements and one write guard. Preserved source IDs and MFA logic; no accounts created.`);
