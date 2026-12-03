import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {operatorLines,authorizeOperator,operatorWriteGuard} from './operator-access.mjs';
import {operatorGroup,homePage,operatorPath} from '../src/utils/operatorAccess.js';
import {canAccessPage,canEditProduction,canExportProduction} from '../src/utils/permissions.js';
const nodes=JSON.parse(fs.readFileSync(new URL('./user-auth-mfa.complete.flow.json',import.meta.url)));
const source=nodes.find(n=>n.name==='Advance auth state').func;
const tail=source.slice(source.lastIndexOf('(async function authStep'));
const end=tail.lastIndexOf(")(msg, env, global.get('crypto')");
assert(end>0);
const step=new Function('global','operatorLines','authorizeOperator',`return ${tail.slice(0,end+1)}`)({get:k=>k==='crypto'?crypto:undefined},operatorLines,authorizeOperator);
const env={get:()=>''};
const request=(username,role,line)=>({auth:{action:'authorize',stage:'authenticated',body:{},session:{authVersion:1,accountGeneration:'gen'}},payload:{_id:username,role,enabled:true,authVersion:1,accountGeneration:'gen'},req:{headers:{'x-original-uri':'/api/production/live-summary?line='+encodeURIComponent(line),'x-original-method':'GET'}}});
for(const [group,role,prefix]of [['glaze','Glaze Operator','Glaze Line '],['kiln','Kiln Operator','Kiln '],['keda','Keda Operator','Keda ']]){
  for(let number=1;number<=3;number++){
    const username=group+number,line=prefix+number,id=group==='glaze'?'gl'+number:username;
    assert.deepEqual(operatorLines(role,username),[line]);
    assert.equal(homePage(role,username),operatorPath(group,id));
    assert.equal(operatorGroup(role,username).singleLine,true);
    assert.equal(canEditProduction(role),true);assert.equal(canExportProduction(role),false);
    assert.equal(canAccessPage(role,'/dashboard',username),false);assert.equal(canAccessPage(role,'/profile',username),true);
    for(let other=1;other<=3;other++){
      const allowed=other===number,otherId=group==='glaze'?'gl'+other:group+other;
      assert.equal(canAccessPage(role,operatorPath(group,otherId),username),allowed);
      assert.equal(authorizeOperator(role,'/api/production/live-summary?line='+encodeURIComponent(prefix+other),'GET',username),allowed);
      assert.equal(authorizeOperator(role,'/api/line-tile-size?line='+encodeURIComponent(prefix+other),'POST',username),allowed);
      const guarded={req:{headers:{'x-ruhanex-role':role,'x-ruhanex-user':username},body:{line:prefix+other},query:{line:prefix+other}},payload:{line:prefix+other}};
      const out=operatorWriteGuard(guarded,{});assert.equal(Boolean(out[0]),allowed);
      const auth=await step(request(username,role,prefix+other),env,crypto,Buffer,{get:()=>({})});assert.equal(auth[1].statusCode,allowed?204:403);
    }
    assert(!authorizeOperator(role,'/api/production/monthly-summary?line='+encodeURIComponent(line),'GET',username));
    assert(!authorizeOperator(role,'/api/production/live-summary?line='+encodeURIComponent(line)+'&device=other','GET',username));
  }
  assert.equal(operatorLines(role,group).length,3);assert.equal(operatorGroup(role,group).singleLine,undefined);
}
assert.deepEqual(operatorLines('Keda Operator','kiln1'),[]);
assert.equal(homePage('Keda Operator','kiln1'),'/profile');
assert.equal(authorizeOperator('Keda Operator','/api/design-grades','GET','kiln1'),false);
assert.equal(operatorGroup('Admin','kiln1'),undefined);assert.equal(homePage('Admin','kiln1'),'/dashboard');
assert.equal(canAccessPage('Admin','/kiln2','kiln1'),true);
const checked={req:{headers:{'x-ruhanex-role':'Kiln Operator','x-ruhanex-user':'kiln1'}},operatorChecked:true,payload:{line:'Kiln 2'}};
assert.equal(operatorWriteGuard(checked,{})[2].statusCode,403);
const patch=JSON.parse(fs.readFileSync(new URL('./operator-username-line-access.patch.flow.json',import.meta.url)));
assert(patch.some(n=>n.id==='486622351693fc99'),'Deployed MFA advance ID must be retained');
for(const n of patch)new Function('msg','env','global','Buffer','flow','node',n.func);
assert(!patch.some(n=>n.type==='http in'),'Patch must not add HTTP endpoints');
assert(source.includes('mfaRequired'),'MFA logic must be retained');
console.log('PASS: all nine username dashboards, header-only account flag, group account compatibility, direct-route/API/write restrictions, role mismatch, current MFA gateway checks and preserved deployed IDs.');
