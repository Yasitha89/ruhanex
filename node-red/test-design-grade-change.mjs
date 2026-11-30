import assert from 'node:assert/strict';
import {designGradeChange} from './build-design-grade-change-flow.mjs';
const slots={1:'First',2:'Normal'};
const old={tileSize:'80x80',designCode:'OLD',designGrades:slots,lineSpeed:20,stopDelayMs:60000,updatedAt:'version-1'};
for(const role of ['Admin','Manager','Line Supervisor','JE']){
 const store={lineSettings:{'Keda 2':structuredClone(old)}};
 const global={get:k=>store[k],set:(k,v)=>store[k]=v};
 const msg={_msgid:'test',req:{headers:{'x-ruhanex-user':'test','x-ruhanex-role':role}},payload:{line:'Keda 2',tileSize:'80x80',designCode:'NEW',designGrades:{1:'Normal',2:'First'},expectedDesignCode:'OLD',expectedDesignGrades:slots}};
 assert.equal(designGradeChange(msg,global)[0],msg);
 msg.payload={settings:{'Keda 2':old}};assert.equal(designGradeChange(msg,global)[0],msg);
 msg.payload={grades:[{grade:'First'},{grade:'Normal'}]};assert.equal(designGradeChange(msg,global)[1],msg);
 msg.payload={designCode:'NEW'};assert.equal(designGradeChange(msg,global)[2],msg);
 assert.equal(msg.payload[1].$set['settings.Keda 2.designGrades'][1],'Normal');
 assert.equal(msg.payload[1].$set['settings.Keda 2.stopDelayMs'],undefined);
 assert.equal(store.lineSettings['Keda 2'].designCode,'OLD');
 msg.payload={acknowledged:true,matchedCount:1};assert.equal(designGradeChange(msg,global)[3].payload.success,true);
 assert.equal(store.lineSettings['Keda 2'].designCode,'NEW');assert.equal(store.lineSettings['Keda 2'].lineSpeed,20);
}
const denied=designGradeChange({req:{headers:{'x-ruhanex-user':'test','x-ruhanex-role':'Engineer'}},payload:{}},{get:()=>null});assert.equal(denied[3].statusCode,403);
const conflict={gradeChange:{stage:'saved'},payload:{acknowledged:true,matchedCount:0}};assert.equal(designGradeChange(conflict,{} )[3].statusCode,409);
console.log('PASS: authorized roles, Engineer denied, atomic design/grade patch, unchanged detection settings, acknowledgement before runtime update, conflict rejection.');
