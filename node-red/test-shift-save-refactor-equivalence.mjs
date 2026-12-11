import fs from 'node:fs';
import assert from 'node:assert/strict';
const original=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const updated=JSON.parse(fs.readFileSync(new URL('./shift-save-refactored.complete.flow.json',import.meta.url)));
const now=Date.UTC(2026,11,11,12);
class FixedDate extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
function run(nodes,id,msg,registry){return new Function('msg','global','node','Date',nodes.find(n=>n.id===id).func)(structuredClone(msg),{get:k=>registry[k]},{error:e=>{throw Error(e);}},FixedDate);}
const request=line=>({summaryRequest:{device:'RX-CNT-1001',line,shift:'06-14',shiftDate:'2026-12-10',fromTime:'2026-12-10T06:00:00+05:30',toTime:'2026-12-10T14:00:00+05:30',tileCount:100},payload:[{stopStart_ts:Date.parse('2026-12-10T07:00:00+05:30'),stopStop_ts:Date.parse('2026-12-10T07:15:00+05:30'),downtimeType:'planned',plannedCategory:'standard'}]});
const config={counterConfig:{'RX-CNT-1001':{lineSpeed:20,tileSize:'60x30',plannedDowntime:10}},lineSettings:{}};
for(const line of ['Glaze Line 1','Kiln 1','Keda 2'])for(const sensors of [null,{}, {'RX-QLT-A':{enabled:true,line}}, {'RX-QLT-A':{enabled:true,line},'RX-QLT-B':{enabled:true,line}}]){
 const registry={...config,devices:sensors,devicesReady:sensors!==null};
 const old=run(original,'59831fd7fa66eb11',request(line),registry),next=run(updated,'59831fd7fa66eb11',request(line),registry);
 if(line.startsWith('Keda')||sensors&&Object.keys(sensors).length===0)assert.deepEqual(next,old,'Initial statistics and Keda initialization preserved');
 else {
   assert.equal(next.payload.lineStats.quality,100);assert.equal(next.payload.lineStats.qualityAssumed,true);
   for(const field of ['tileCount','production','availability','performance','totalDowntimeMinutes','plannedDowntimeMinutes','unplannedDowntimeMinutes'])assert.equal(next.payload.lineStats[field],old.payload.lineStats[field]);
 }
}
// Quality query text and grade/category/run attachment must be identical after unused helper removal.
const target={line:'Keda 2',sensor:'RX-QLT-A',status:'pending',from:'2026-12-10T00:30:00Z',to:'2026-12-10T08:30:00Z',availability:80,performance:90};
const grades=[{grade:'FIRST',category:'1'},{grade:'ND',category:'2'},{grade:'CD',category:'3'}];
const queryMsg={payload:{grades},directQualityTarget:target};
assert.deepEqual(run(updated,'1c61e71c78593d2b',queryMsg,{}),run(original,'1c61e71c78593d2b',queryMsg,{}));
const row={device:'RX-QLT-A',design_code:'A',tile_size:'80x80',tiles_per_box:3,production_run_id:'run-a',design_grades_json:JSON.stringify({1:'FIRST',2:'ND',3:'CD'}),...Object.fromEntries(Array.from({length:16},(_,i)=>['grade_'+i+'_delta',i===1?20:i===2?2:i===3?1:0]))};
for(const rows of [[],[row]]){
 const msg={payload:rows,directQualityTarget:target,directQualityGrades:grades,directQualityOriginalUpdate:[{_id:'test'},{$set:{'lineStats.codeWiseProduction':[{designCode:'A',tileSize:'80x80',productionRunId:'run-a'}]}}]};
 assert.deepEqual(run(updated,'697030eed578f594',msg,{}),run(original,'697030eed578f594',msg,{}));
}
// The one-second state machine and all existing Mongo/Influx wiring are retained.
assert.equal(updated.find(n=>n.id==='0b9cb763aab46693').func,original.find(n=>n.id==='0b9cb763aab46693').func);
for(const n of original.filter(n=>['mongodb4','influxdb in','inject','link out'].includes(n.type)))assert.deepEqual(updated.find(v=>v.id===n.id),n);
console.log('PASS: initial KPI equivalence, Keda sensor states, Glaze/Kiln independent assumption, identical quality query and measured/category/run attachment, unchanged timer and database nodes.');
