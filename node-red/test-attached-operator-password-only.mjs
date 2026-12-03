import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {patchOperatorUsername} from './operator-username-patch.mjs';
import {operatorLines,authorizeOperator} from './operator-access.mjs';
const original=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const patch=JSON.parse(fs.readFileSync(new URL('./operator-username-line-access.password-only.patch.flow.json',import.meta.url)));
assert.equal(patch.length,17);
for(const node of patch){
  const before=original.find(n=>n.id===node.id);assert(before,'Node must already exist in attached flow');
  assert.deepEqual(node,patchOperatorUsername(before),'Only operator helper and authenticated scope call may change');
  assert.deepEqual(node.wires,before.wires);assert.equal(node.z,before.z);
  assert(!node.func.includes('mfaRequired'));assert.equal(node.type,'function');
}
const source=patch.find(n=>n.name==='Advance auth state').func;
const tail=source.slice(source.lastIndexOf('(async function authStep'));
const end=tail.lastIndexOf(")(msg, env, global.get('crypto')");assert(end>0);
const step=new Function('global','operatorLines','authorizeOperator',`return ${tail.slice(0,end+1)}`)({get:k=>k==='crypto'?crypto:undefined},operatorLines,authorizeOperator);
for(const [username,role,line,other]of [['kiln1','Kiln Operator','Kiln 1','Kiln 2'],['kiln2','Kiln Operator','Kiln 2','Kiln 1'],['glaze1','Glaze Operator','Glaze Line 1','Glaze Line 3'],['keda2','Keda Operator','Keda 2','Keda 1']]){
  for(const [requested,status]of [[line,204],[other,403]]){
    const msg={auth:{action:'authorize',stage:'authenticated',body:{},session:{authVersion:1,accountGeneration:'gen'}},payload:{_id:username,role,enabled:true,authVersion:1,accountGeneration:'gen'},req:{headers:{'x-original-uri':'/api/production/live-summary?line='+encodeURIComponent(requested),'x-original-method':'GET'}}};
    const out=await step(msg,{get:()=>''},crypto,Buffer,{get:()=>({})});assert.equal(out[1].statusCode,status);
  }
}
console.log('PASS: 17 exact attached IDs, unchanged wiring/tab and existing auth code, no MFA/endpoints, assigned-line gateway allow/deny. No live backend requests.');
