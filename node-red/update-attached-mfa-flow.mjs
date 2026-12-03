import fs from 'node:fs';
import assert from 'node:assert/strict';
import {mfaTools,mfaStep} from './mfa-runtime.mjs';
import {patchOperatorUsername} from './operator-username-patch.mjs';
if(!process.argv[2])throw Error('Supply the current MFA authentication export.');
const original=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
let updated=0;
const nodes=original.filter(n=>!['mongodb4-client','global-config'].includes(n.type)).map(before=>{
  const n=patchOperatorUsername(before);
  if(n.type==='function'&&n.func.includes('async function authStep')){
    const first='const mfaTools=',middle=';\n  const invokeMfa=phase=>(',last=')(msg,env,crypto,Buffer,flow,{db,finish,fail,verify,publicUser,cookie},phase);';
    const start=n.func.indexOf(first),split=n.func.indexOf(middle,start),end=n.func.indexOf(last,split);
    if(start<0||split<0||end<0||n.func.indexOf(first,start+first.length)>=0)throw Error('Unsupported MFA runtime in '+n.id);
    n.func=n.func.slice(0,start)+first+mfaTools.toString()+middle+mfaStep.toString()+n.func.slice(end);
    assert.deepEqual(n.wires,before.wires);assert.equal(n.z,before.z);updated++;
  }
  if(n.type==='function')new Function('msg','env','global','Buffer','flow','node',n.func);
  return n;
});
assert(updated>0,'No existing MFA functions found');
const ids=new Set(nodes.map(n=>n.id));assert.equal(ids.size,nodes.length);
const endpoints=new Set();
for(const n of nodes){
  for(const wire of n.wires||[])for(const id of wire)assert(ids.has(id),'Missing wire '+id);
  if(n.type==='http in'){const key=n.method+' '+n.url;assert(!endpoints.has(key),'Duplicate API '+key);endpoints.add(key);}
}
const beforeById=new Map(original.map(n=>[n.id,n]));
const patch=nodes.filter(n=>JSON.stringify(n)!==JSON.stringify(beforeById.get(n.id)));
for(const file of ['user-auth-mfa.attached.complete.flow.json','user-auth-mfa.complete.flow.json'])fs.writeFileSync(new URL(file,import.meta.url),JSON.stringify(nodes,null,2)+'\n');
fs.writeFileSync(new URL('./user-auth-mfa.patch.flow.json',import.meta.url),JSON.stringify(patch,null,2)+'\n');
console.log(`Updated ${updated} existing MFA/auth functions. Complete selection: ${nodes.length} nodes, ${endpoints.size} unique endpoints. IDs/wiring retained; connection credentials excluded.`);
