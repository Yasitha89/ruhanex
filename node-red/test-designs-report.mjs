import fs from 'node:fs';
import assert from 'node:assert/strict';
import {designsReportTools} from './designs-report-runtime.mjs';
const api=designsReportTools(),now=Date.parse('2026-12-15T12:00:00+05:30');
const request=(month='2026-12',role='Manager')=>({req:{headers:{'x-ruhanex-user':'test','x-ruhanex-role':role},query:{month}}});
const quality=(totalTiles,firstTiles,normalDamageTiles=0,cutDamageTiles=0,undetectedTiles=0,unclassifiedTiles=0)=>({totalTiles,firstTiles,normalDamageTiles,cutDamageTiles,undetectedTiles,unclassifiedTiles});
const entry=(designCode,tileSize,tileCount,production,extra={})=>({designCode,tileSize,tileCount,production,...extra});
const document=(line,entries,extra={})=>({_id:line,lineStats:{lineName:line,shiftDate:'2026-12-12',shift:'06-14',shiftStart:'2026-12-12T06:00:00+05:30',shiftEnd:'2026-12-12T14:00:00+05:30',codeWiseStatus:'complete',codeWiseProduction:entries,...extra}});
const grades=[{grade:'A',category:'1'},{grade:'B',category:'2'},{grade:'C',category:'3'}];
const segment=(counts,factor=1)=>({designCode:'X',tileSize:'60x30',tilesPerBox:factor,designGrades:{1:'A',2:'B',3:'C'},gradeBoxes:Array.from({length:16},(_,i)=>counts[i]||0)});
const docs=[
  document('Glaze Line 1',[entry('X','60 x 30',100,18,{firstProducedAt:'2026-12-12T01:00:00Z',lastProducedAt:'2026-12-12T02:00:00Z'}),entry('Y','80x80',10,6.4)]),
  document('Glaze Line 3',[entry('X','60×30',50,9),entry('Z','60x30',10,1.8)],{codeWiseProductionTimeline:[{designCode:'X',tileSize:'60x30',startTime:'2026-12-12T00:45:00Z',endTime:'2026-12-12T08:20:00Z'}]}),
  document('Kiln 1',[entry('X','60x30',90,16.2)]),
  document('Keda 2',[entry('X','60x30',100,18,{qualityAvailable:true,qualityDetails:quality(1000,1000)})],{qualityAvailable:true,qualityAssumed:false,qualitySummary:{gradeSegments:[segment([2,80,10,5,3])]},qualityCatalogueSnapshot:grades}),
  document('Keda 1',[],{qualityAvailable:true,qualityAssumed:false,qualitySummary:{gradeSegments:[segment([0,10,5],2)]},qualityCatalogueSnapshot:grades}),
  document('Keda 3',[entry('Y','80x80',100,64,{qualityAvailable:true,qualityDetails:quality(100,90,5,5)}),entry('Z','60x30',10,1.8,{qualityAvailable:true,qualityDetails:quality(10,10)})],{qualityAvailable:true}),
];
function report(documents=docs){const msg=api.prepare(request(),now)[0];msg.payload=structuredClone(documents);return api.format(msg).payload;}
const result=report(),small=result.sizes.find(s=>s.tileSize==='60x30'),x=small.designs.find(d=>d.designCode==='X');
assert.equal(result.totals.designCount,3);assert.equal(result.totals.designSizeCount,3);assert.equal(result.totals.greenProductionSqm,35.2);
assert.equal(x.greenProductionSqm,27);assert.equal(x.kilnProductionSqm,16.2);assert.equal(x.sortedProductionSqm,23.4);
assert.equal(x.greenStartedAt,'2026-12-12T00:45:00.000Z');assert.equal(x.greenLastProducedAt,'2026-12-12T08:20:00.000Z');
assert.equal(x.totalTiles,130);assert.equal(x.firstQualityPercent,76.92);assert.equal(x.normalDamagePercent,15.38);
assert.equal(x.grades.find(g=>g.gradeNumber===1).tiles,100);assert.equal(x.grades.find(g=>g.gradeNumber===0).tiles,2);
assert.equal(x.grades.find(g=>g.gradeNumber===4).category,null);
assert.equal(result.totals.sortedProductionSqm,89.2);assert.equal(result.totals.firstQualityOutputSqm,77.4);
assert.equal(result.totals.firstQualityPercent,83.33);assert.equal(small.best.designCode,'Z');assert.equal(small.worst.designCode,'X');
assert.equal(result.sizes[1].best.designCode,'Y');assert.equal(result.sizes[1].worst.designCode,'Y');
assert.equal(small.designs.find(d=>d.designCode==='Z').kilnProductionSqm,null);
const absent=report(docs.slice(0,3));assert.equal(absent.totals.firstQualityPercent,null);assert.equal(absent.totals.sortedProductionSqm,null);assert.equal(absent.sizes[0].best,null);
const assumed=structuredClone(docs);assumed.filter(d=>d.lineStats.lineName.startsWith('Keda')).forEach(d=>d.lineStats.qualityAssumed=true);assert.equal(report(assumed).totals.sortedProductionSqm,null);
const open=document('Kiln 2',[entry('LIVE','60x30',1,0.18)],{shiftDate:'2026-12-15',shiftStart:'2026-12-15T06:00:00+05:30',shiftEnd:'2026-12-15T14:00:00+05:30'});
assert.equal(report([...docs,open]).totals.designCount,3);assert.equal(report([...docs,open]).diagnostics.excludedOpenShifts,1);
const missing=structuredClone(docs);missing[0].lineStats.codeWiseStatus='retry';assert.equal(report(missing).sizes[0].designs.find(d=>d.designCode==='X').greenProductionSqm,9);
assert.throws(()=>report([...docs,docs[0]]),/Duplicate/);
assert.equal(api.prepare(request('2026-13'),now)[1].statusCode,400);assert.equal(api.prepare(request('2027-01'),now)[1].statusCode,400);
assert.equal(api.prepare(request('2026-12','Engineer'),now)[1].statusCode,403);assert.equal(api.prepare({req:{headers:{}}},now)[1].statusCode,401);
const january=api.prepare(request('2026-12'),Date.parse('2027-01-02T06:00:00+05:30'))[0];assert.equal(january.payload[0]['lineStats.shiftDate'].$lt,'2027-01-01');
const empty=report([]);assert.equal(empty.totals.designCount,0);assert.deepEqual(empty.sizes,[]);assert.equal(empty.through,null);
const nodes=JSON.parse(fs.readFileSync(new URL('./designs-report.complete.flow.json',import.meta.url)));
assert.equal(nodes.filter(n=>n.type==='mongodb4').length,1);assert(!nodes.some(n=>n.type==='influxdb in'||n.operation==='updateOne'));
const generated=new Function('msg',nodes.find(n=>n.id==='rx_designs_format').func);
const msg=api.prepare(request(),now)[0];msg.payload=docs;assert.deepEqual(generated(msg).payload,result);
console.log('PASS: saved monthly grouping, size normalization, first/last event times, independent outputs, snapshot/fallback quality without double counting, weighted rankings, grade zero/unclassified, null coverage, auth, future/current boundaries, duplicates and generated flow. No database writes.');
