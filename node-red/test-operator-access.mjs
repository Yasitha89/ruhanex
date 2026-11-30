import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {operatorLines,authorizeOperator,operatorWriteGuard} from './operator-access.mjs';
import {authStep} from './build-user-auth-flow.mjs';
import {canAccessPage,canExportProduction,canEditProduction} from '../src/utils/permissions.js';
import {operatorGroup,operatorPath,homePage} from '../src/utils/operatorAccess.js';
for(const role of ['Glaze Operator','Kiln Operator','Keda Operator']){
 const lines=operatorLines(role),group=operatorGroup(role);
 assert.equal(canAccessPage(role,'/dashboard'),false);assert.equal(canAccessPage(role,'/keda2'),false);
 assert.equal(canExportProduction(role),false);assert.equal(canEditProduction(role),true);assert.equal(canAccessPage(role,homePage(role)),true);
 for(const[id,line]of group.lines){
  assert(canAccessPage(role,operatorPath(group.key,id)));
  for(const endpoint of ['/api/production/live-summary','/api/production/shift-summary','/api/production/shift-stoppages'])assert(authorizeOperator(role,endpoint+'?line='+encodeURIComponent(line),'GET'));
  assert(authorizeOperator(role,'/api/api/line-tile-size?line='+encodeURIComponent(line),'POST'));
 }
 const other=['Keda 1','Kiln 1','Glaze Line 1'].find(line=>!lines.includes(line));
 for(const path of ['/api/production/monthly-summary','/api/production/monthly-quality','/api/getDashboardStats','/api/getEnergyMeterData','/api/auth/users'])assert(!authorizeOperator(role,path+'?line='+encodeURIComponent(lines[0]),'GET'));
 assert(!authorizeOperator(role,'/api/production/live-summary?line='+encodeURIComponent(other),'GET'));
 assert(!authorizeOperator(role,'/api/production/live-summary?line='+encodeURIComponent(lines[0])+'&line='+encodeURIComponent(other),'GET'));
 assert(!authorizeOperator(role,'/api/production/live-summary?line='+encodeURIComponent(lines[0])+'&device=RX-CNT-1','GET'));
 const msg={req:{headers:{'x-ruhanex-role':role,'x-ruhanex-user':'operator'},query:{line:lines[0]},body:{line:other}}};assert.equal(operatorWriteGuard(msg,{})[2].statusCode,403);
 const auth={auth:{action:'authorize',stage:'authenticated',body:{},session:{authVersion:1}},payload:{_id:'operator',role,enabled:true,authVersion:1},req:{headers:{'x-original-uri':'/api/production/live-summary?line='+encodeURIComponent(lines[0]),'x-original-method':'GET'}}};
 assert.equal((await authStep(auth,{get:()=>''},crypto,Buffer,{get:()=>({})}))[1].statusCode,204);
}
const msg={req:{url:'/api/update-downtime-reason',headers:{'x-ruhanex-user':'kiln','x-ruhanex-role':'Kiln Operator'},query:{line:'Kiln 1'},body:{line:'Kiln 1',id:'abc'}},payload:{line:'Kiln 1',id:'abc'}};
assert.equal(operatorWriteGuard(msg,{})[1],msg);
msg.payload={line:'Glaze Line 1'};assert.equal(operatorWriteGuard(msg,{})[2].statusCode,403);
console.log('PASS: group pages and redirects, all assigned lines, edits allowed, overview/monthly/export blocked, cross-group/query ambiguity/device/body/record-owner restrictions, authenticated gateway scope.');
