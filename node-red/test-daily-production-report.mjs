import assert from 'node:assert/strict';
import fs from 'node:fs';
import {dailyReportTools} from './daily-production-report-runtime.mjs';
const api=dailyReportTools(),now=Date.parse('2026-12-03T08:00:00+05:30');
const req=(date='2026-12-02',role='Manager')=>({req:{headers:{'x-ruhanex-user':'test','x-ruhanex-role':role},query:{date}}});
assert.equal(api.prepare(req(undefined,'Engineer'),now)[1].statusCode,403);
assert.equal(api.prepare(req('2026-02-30'),now)[1].statusCode,400);
assert.equal(api.prepare(req('2026-12-03'),now)[1].statusCode,409);
assert.equal(api.prepare(req('2026-12-02','Admin'),now)[0].collection,'shifts');
const q={totalTiles:100,firstTiles:90,normalDamageTiles:5,cutDamageTiles:3,undetectedTiles:1,unclassifiedTiles:1};
const docs=[];
for(const date of ['2026-12-01','2026-12-02'])for(const line of ['Glaze Line 1','Glaze Line 2','Glaze Line 3','Kiln 1','Kiln 2','Kiln 3','Keda 1','Keda 2','Keda 3'])for(const shift of ['06-14','14-22','22-06']){
 const quality=date==='2026-12-01'?{...q,firstTiles:80,normalDamageTiles:15}:q;
 docs.push({_id:date+line+shift,lineStats:{lineName:line,shiftDate:date,shift,production:64,targetProduction:80,plannedProductionMinutes:450,ratedLineSpeed:1,tileSize:'80x80',totalDowntimeMinutes:10,codeWiseStatus:'complete',qualityAvailable:true,qualityAssumed:false,totalOutputProductionSqm:64,qualitySummary:quality,
   codeWiseProduction:[{designCode:'A',tileSize:'80x80',tileCount:100,production:64,qualityAvailable:true,qualityAssumed:false,qualityDetails:quality}]}});
}
const rows=[];for(const reportDay of ['selected','previous'])for(const device_id of ['1','3','5'])for(const tariff of ['day','peak','offPeak'])rows.push({panel:'ATS1',device_id,reportDay,tariff,kwh:reportDay==='selected'?10:5,samples:20});
function setup(documents=docs){let msg=api.prepare(req(),now)[0];msg.payload=structuredClone(documents);msg=api.stopsQuery(msg);assert.equal(msg.payload[0].date,'2026-12-02');assert(!msg.payload[0].$or);msg.payload=Array.from({length:7},(_,i)=>({_id:i,line:'Kiln 1',date:'2026-12-02',shift:'06-14',stopStart_ts:Date.parse('2026-12-02T08:00:00+05:30'),stopStop_ts:Date.parse('2026-12-02T08:00:00+05:30')+(i+1)*60000,reason:i?'test':null}));return api.energyQuery(msg);}
let msg=setup();assert(msg.query.includes('energy_increment_kwh'));assert(msg.query.includes('r.device_id=="5"'));assert(msg.query.includes('>=330'));assert(msg.query.includes('<1110'));assert(msg.query.includes('<1350'));
msg.payload=structuredClone(rows);let report=api.finish(msg).payload;
assert(msg.payload.timings);assert(setup().query.includes('aggregateWindow(every:30m'));
const projected=api.prepare(req(),now)[0].payload[1].projection;
assert.equal(projected['lineStats.qualitySummary.firstTiles'],1);assert.equal(projected.lineStats,undefined);
// All tariff and production-day boundaries fall on 30-minute UTC boundaries.
// Windowing first must preserve both day attribution and tariff totals.
const classify=t=>{const local=new Date(t+330*60000),minute=local.getUTCHours()*60+local.getUTCMinutes();return `${t<Date.parse('2026-12-02T06:00:00+05:30')?'previous':'selected'}:${minute>=330&&minute<1110?'day':minute>=1110&&minute<1350?'peak':'offPeak'}`;};
for(const text of ['2026-12-01T18:29:59+05:30','2026-12-01T18:30:00+05:30','2026-12-01T22:29:59+05:30','2026-12-01T22:30:00+05:30','2026-12-02T05:29:59+05:30','2026-12-02T05:30:00+05:30','2026-12-02T05:59:59+05:30','2026-12-02T06:00:00+05:30']){
 const t=Date.parse(text);assert.equal(classify(t),classify(Math.floor(t/1800000)*1800000));
}
assert.equal(report.totals.greenProductionSqm,576);assert.equal(report.totals.sortedOutputSqm,576);assert.equal(report.totals.sortedInputProductionSqm,576);assert.equal(report.totals.firstQualityOutputSqm,518.4);
assert.equal(report.totals.firstQualityPercent,90);assert.equal(report.quality.mtdBeforePercent,80);assert.equal(report.quality.mtdIncludingDayPercent,85);assert.equal(report.comparisons.qualityImpactPercentagePoints,5);
assert.equal(report.quality.mtdFirstQualityOutputSqm,979.2);assert.equal(report.shifts[0].firstQualityPercent,90);
assert.equal(api.prepare(req(),now)[0].payload[0]['lineStats.shiftDate'].$gte,'2026-11-26');
assert.equal(report.trend.days.length,7);assert.equal(report.trend.from,'2026-11-26');assert.equal(report.trend.to,'2026-12-02');
assert.equal(report.trend.days[0].greenProductionSqm,null);assert.equal(report.trend.days[5].greenProductionSqm,576);assert.equal(report.trend.days[6].firstQualityPercent,90);
const history=[...docs];
for(const date of ['2026-11-26','2026-11-27','2026-11-28','2026-11-29','2026-11-30'])for(const original of docs.filter(d=>d.lineStats.shiftDate==='2026-12-01')){const old=structuredClone(original);old._id=date+old._id;old.lineStats.shiftDate=date;history.push(old);}
msg=setup(history);msg.payload=rows;const historyReport=api.finish(msg).payload;
assert(historyReport.trend.days.every(d=>d.greenProductionSqm===576&&d.sortedOutputSqm===576));
assert.equal(historyReport.quality.mtdFirstQualityOutputSqm,979.2,'Prior-month trend history must not change month-to-date area');
assert.equal(report.energy.totalKwh,90);assert.equal(report.energy.dayKwh,30);assert.equal(report.energy.changePercent,100);assert.equal(report.coverage.complete,true);
assert.equal(report.energy.differenceKwh,45);assert.equal(report.energy.dayDifferenceKwh,15);assert.equal(report.energy.peakDifferenceKwh,15);assert.equal(report.energy.offPeakDifferenceKwh,15);
assert.equal(projected['lineStats.plannedProductionMinutes'],1);assert.equal(projected['lineStats.ratedLineSpeed'],1);
assert.equal(report.lines.glaze[0].targetProductionSqm,864);assert.equal(report.lines.glaze[0].targetTiles,1350);assert.equal(report.lines.glaze[0].targetAchievementPercent,22.22);
assert.deepEqual(report.lines.glaze[0].shifts.map(s=>s.shift),['06-14','14-22','22-06']);
for(const shift of report.lines.glaze[0].shifts){assert.equal(shift.outputProductionSqm,64);assert.equal(shift.targetProductionSqm,288);assert.equal(shift.targetAchievementPercent,22.22);assert.equal(shift.designs[0].designCode,'A');assert.equal(shift.shifts,undefined);}
assert.equal(report.lines.keda[0].shifts[0].firstQualityPercent,90);
assert.equal(report.lines.keda[0].shifts[0].outputProductionSqm,64);
assert.equal(report.lines.kilns[0].shifts[0].longestDowntimes.length,5);
assert.equal(report.lines.kilns[0].shifts[1].longestDowntimes.length,0);
const shiftDesigns=structuredClone(docs);
const changedShift=shiftDesigns.find(d=>d.lineStats.lineName==='Glaze Line 1'&&d.lineStats.shiftDate==='2026-12-02'&&d.lineStats.shift==='14-22');
changedShift.lineStats.codeWiseProduction=[{designCode:'B',tileSize:'60x30',tileCount:200,production:36},{designCode:'C',tileSize:'80x80',tileCount:100,production:64}];changedShift.lineStats.production=100;changedShift.lineStats.multipleTileSizes=true;
let byShift=setup(shiftDesigns);byShift.payload=rows;const byShiftReport=api.finish(byShift).payload;
assert.deepEqual(byShiftReport.lines.glaze[0].shifts[1].designs.map(d=>d.designCode),['B','C']);
assert.equal(byShiftReport.lines.glaze[0].shifts[1].targetProductionSqm,null);
assert.equal(byShiftReport.lines.glaze[0].shifts[0].designs[0].designCode,'A');
const missingShift=setup(docs.filter(d=>!(d.lineStats.lineName==='Glaze Line 1'&&d.lineStats.shiftDate==='2026-12-02'&&d.lineStats.shift==='14-22')));
missingShift.payload=rows;const missingShiftRow=api.finish(missingShift).payload.lines.glaze[0].shifts[1];
assert.equal(missingShiftRow.outputProductionSqm,null);assert.equal(missingShiftRow.targetProductionSqm,null);assert.deepEqual(missingShiftRow.designs,[]);
const mixed=structuredClone(docs);mixed.find(d=>d.lineStats.lineName==='Glaze Line 1'&&d.lineStats.shiftDate==='2026-12-02').lineStats.multipleTileSizes=true;
msg=setup(mixed);msg.payload=rows;const mixedReport=api.finish(msg).payload;assert.equal(mixedReport.lines.glaze[0].targetProductionSqm,null);assert.equal(mixedReport.lines.glaze[0].targetTiles,1350);assert.equal(mixedReport.totals.greenProductionSqm,576);
assert.deepEqual(report.lines.kilns[0].longestDowntimes.map(s=>s.durationMinutes),[7,6,5,4,3]);assert.equal(report.lines.kilns[0].topFiveMinutes,25);
const typedStops=setup();typedStops.daily.stops=[];
for(const [type, durations] of [['planned',[10,9,8,7,6,5,4]],['unplanned',[30,29,28,27,26,25,24]],[null,[200]]]){
  for(const minutes of durations)typedStops.daily.stops.push({_id:`${type}:${minutes}`,line:'Kiln 1',date:'2026-12-02',shift:'06-14',stopStart_ts:Date.parse('2026-12-02T08:00:00+05:30'),stopStop_ts:Date.parse('2026-12-02T08:00:00+05:30')+minutes*60000,downtimeType:type});
}
typedStops.payload=rows;const typedLine=api.finish(typedStops).payload.lines.kilns[0];
assert.deepEqual(typedLine.longestDowntimes.map(s=>s.durationMinutes),[200,30,29,28,27]);
assert.deepEqual(typedLine.downtimesByType.planned.longestDowntimes.map(s=>s.durationMinutes),[10,9,8,7,6]);
assert.equal(typedLine.downtimesByType.planned.totalDowntimeMinutes,49);assert.equal(typedLine.downtimesByType.planned.topFiveMinutes,40);
assert.equal(typedLine.downtimesByType.planned.stopCount,7);
assert.deepEqual(typedLine.downtimesByType.unplanned.longestDowntimes.map(s=>s.durationMinutes),[30,29,28,27,26]);
assert.equal(typedLine.shifts[0].downtimesByType.planned.stopCount,7);assert.equal(typedLine.shifts[1].downtimesByType.planned.stopCount,0);
assert.equal(typedLine.downtimesByType.planned.longestDowntimes[0].line,'Kiln 1');
// Old unclosed records and same-day unclosed records must not become 1,440min stops.
msg=setup();msg.daily.stops.push(
 {_id:'old-open',line:'Kiln 1',date:'2026-11-01',stopStart_ts:Date.parse('2026-11-01T06:00:00+05:30'),stopStop_ts:null},
 {_id:'same-day-open',line:'Kiln 1',date:'2026-12-02',stopStart_ts:Date.parse('2026-12-02T06:00:00+05:30'),stopStop_ts:null},
 {_id:'old-closed',line:'Kiln 1',date:'2026-11-01',stopStart_ts:Date.parse('2026-11-01T06:00:00+05:30'),stopStop_ts:Date.parse('2026-12-03T06:00:00+05:30')});
msg.payload=rows;const completedStopsReport=api.finish(msg).payload;
assert.deepEqual(completedStopsReport.lines.kilns[0].longestDowntimes.map(s=>s.durationMinutes),[7,6,5,4,3]);
assert(completedStopsReport.lines.kilns[0].longestDowntimes.every(s=>!s.openInSource));
// Uninstalled optional lines are omitted; installation is detected from actual summaries.
const operational=docs.filter(d=>!['Glaze Line 2','Kiln 3'].includes(d.lineStats.lineName));
msg=setup(operational);msg.payload=rows;let operationalReport=api.finish(msg).payload;
assert.equal(operationalReport.coverage.complete,true);assert.equal(operationalReport.lines.glaze.length,2);assert.equal(operationalReport.lines.kilns.length,2);
assert.equal(operationalReport.totals.greenProductionSqm,384);assert.equal(operationalReport.totals.kilnOutputSqm,384);
assert.equal(operationalReport.shifts[0].greenProductionSqm,128);assert.equal(operationalReport.shifts[0].kilnOutputSqm,128);
assert.equal(operationalReport.coverage.missingShifts.length,0);
const installed=[...operational,...docs.filter(d=>d.lineStats.lineName==='Glaze Line 2'&&d.lineStats.shiftDate==='2026-12-02')];
msg=setup(installed);msg.payload=rows;operationalReport=api.finish(msg).payload;assert.equal(operationalReport.lines.glaze.length,3);assert.equal(operationalReport.totals.greenProductionSqm,576);assert.equal(operationalReport.shifts[0].greenProductionSqm,192);
// Missing shifts cannot silently become zero totals or full-day comparisons.
msg=setup(docs.slice(1));msg.payload=rows;report=api.finish(msg).payload;assert.equal(report.comparisons.greenChangePercent,null);
msg=setup(docs.filter(d=>!(d.lineStats.lineName==='Keda 1'&&d.lineStats.shiftDate==='2026-12-02')));msg.payload=rows;report=api.finish(msg).payload;assert.equal(report.totals.sortedOutputSqm,384);assert.equal(report.totals.firstQualityOutputSqm,345.6);assert.equal(report.quality.partial,true);
// Incomplete energy is not a falsely low factory total; unaffected production remains available.
msg=setup();msg.payload=rows.filter(r=>!(r.reportDay==='selected'&&r.device_id==='5'&&r.tariff==='day'));report=api.finish(msg).payload;assert.equal(report.energy.totalKwh,null);assert.equal(report.energy.dayKwh,null);assert.equal(report.energy.peakKwh,30);assert.equal(report.energy.changePercent,null);
msg=setup();msg.daily.energyFailed=true;msg.payload=[];report=api.finish(msg).payload;assert.equal(report.energy.totalKwh,null);assert.equal(report.totals.greenProductionSqm,576);
msg=setup([...docs,docs[0]]);msg.payload=rows;assert.throws(()=>api.finish(msg),/Duplicate/);
// Quality denominator includes unknown categories and weights tile counts, never averages percentages.
const different=structuredClone(docs);const d=different.find(d=>d.lineStats.lineName==='Keda 1'&&d.lineStats.shiftDate==='2026-12-02');d.lineStats.codeWiseProduction[0].qualityAvailable=false;
msg=setup(different);msg.payload=rows;report=api.finish(msg).payload;assert.equal(report.totals.firstQualityOutputSqm,460.8);
// Sensor installed after the first shift: retain the other shifts, including the
// same design appearing before/after installation; do not fabricate measurements.
const newlyInstalled=structuredClone(docs);
const beforeInstall=newlyInstalled.find(d=>d.lineStats.lineName==='Keda 1'&&d.lineStats.shiftDate==='2026-12-02');
beforeInstall.lineStats.qualityAvailable=false;beforeInstall.lineStats.qualityAssumed=true;
beforeInstall.lineStats.totalOutputProductionSqm=null;
beforeInstall.lineStats.codeWiseProduction[0].qualityAvailable=false;
msg=setup(newlyInstalled);msg.payload=rows;report=api.finish(msg).payload;
assert.equal(report.totals.sortedOutputSqm,512);assert.equal(report.totals.firstQualityOutputSqm,460.8);assert.equal(report.totals.firstQualityPercent,90);
assert.equal(report.lines.keda[0].designs[0].outputProductionSqm,128);assert.equal(report.lines.keda[0].designs[0].firstQualityPercent,90);
assert.equal(report.lines.keda[0].qualityComplete,false);assert.equal(report.lines.keda[0].measuredShifts,2);
assert.equal(report.lines.keda[0].shifts[0].outputProductionSqm,null);assert.equal(report.lines.keda[0].shifts[0].firstQualityPercent,null);
assert.equal(report.lines.keda[0].shifts[1].outputProductionSqm,64);assert.equal(report.lines.keda[0].shifts[1].firstQualityPercent,90);
assert.equal(report.quality.mtdComplete,false);assert.equal(report.quality.mtdIncludingDayPercent,84.71);assert.equal(report.comparisons.qualityImpactPercentagePoints,4.71);assert.equal(report.comparisons.sortedChangePercent,-11.11);assert.equal(report.comparisons.sortedComparisonComplete,false);
assert.equal(report.shifts[0].sortedOutputSqm,128);
const noQuality=structuredClone(docs);for(const d of noQuality.filter(d=>d.lineStats.lineName.startsWith('Keda'))){d.lineStats.qualityAvailable=false;d.lineStats.codeWiseProduction[0].qualityAvailable=false;}
msg=setup(noQuality);msg.payload=rows;report=api.finish(msg).payload;assert.equal(report.totals.sortedOutputSqm,null);assert.equal(report.totals.firstQualityPercent,null);assert.equal(report.totals.firstQualityOutputSqm,null);
const exported=JSON.parse(fs.readFileSync(new URL('./daily-production-report.complete.flow.json',import.meta.url)));assert.equal(exported.filter(n=>n.type==='http in').length,1);assert(!exported.some(n=>n.type==='mongodb4-client'||n.type==='influxdb'));for(const n of exported.filter(n=>n.type==='function'))new Function('msg','global','node',n.func);
console.log('PASS: role/date checks, production-day range, full-day totals, design quality area, weighted MTD impact, top-five ordering, tariff query boundaries, meter totals/comparisons, missing-data nulls, duplicate rejection and energy-outage fallback. No live writes.');
