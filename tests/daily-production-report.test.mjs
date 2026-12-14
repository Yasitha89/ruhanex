import assert from 'node:assert/strict';
import axios from 'axios';
import { latestCompletedProductionDate, reportChange, reportNumber, dailyLineRows, departmentDowntimeDetails } from '../src/utils/dailyProductionReport.js';
import { canAccessPage } from '../src/utils/permissions.js';
import { getDailyProductionReport } from '../src/api/dailyProductionReportApi.js';

assert.equal(latestCompletedProductionDate(Date.parse('2026-12-13T05:59:59+05:30')), '2026-12-11');
assert.equal(latestCompletedProductionDate(Date.parse('2026-12-13T06:00:00+05:30')), '2026-12-12');
assert.equal(latestCompletedProductionDate(Date.parse('2027-01-01T05:00:00+05:30')), '2026-12-30');
assert.equal(reportNumber(null), '—');assert.equal(reportNumber(0), '0');
assert.equal(reportChange(null), null);assert.equal(reportChange(-2).tone, 'negative');
assert.equal(reportChange(-2, true).tone, 'positive');assert.equal(reportChange(2, true).symbol, '▲');
assert.equal(reportChange(0).tone, 'neutral');
for(const role of ['Admin','Manager'])assert(canAccessPage(role,'/daily_monitoring'));
for(const role of ['Engineer','Line Supervisor','JE','Glaze Operator','Kiln Operator','Keda Operator','unknown'])assert.equal(canAccessPage(role,'/daily_monitoring'),false);
const line={line:'Keda 1',outputProductionSqm:null,designs:[{designCode:'A',tileSize:'60x30',outputProductionSqm:0},{designCode:'A',tileSize:'80x80',outputProductionSqm:null}]};
const result=dailyLineRows([line]);assert.equal(result[0].children.length,2);assert.equal(result[0].children[0].outputProductionSqm,0);assert.equal(result[0].children[1].outputProductionSqm,null);assert.notEqual(result[0].children[0].key,result[0].children[1].key);assert.equal(line.isLine,undefined);
assert.equal(result[0].tileSize,'Mixed sizes');
assert.equal(dailyLineRows([{line:'Glaze Line 1',designs:[{tileSize:'60 x 30'},{tileSize:'60×30'},{tileSize:'60.0X30.0'}]}])[0].tileSize,'60×30');
assert.equal(dailyLineRows([{line:'Kiln 1',designs:[]}])[0].tileSize,null);
const nested=dailyLineRows([{line:'Keda 2',designs:[{tileSize:'80x80'}],shifts:[
  {shift:'22-06',outputProductionSqm:null,designs:[]},
  {shift:'14-22',targetProductionSqm:128,outputProductionSqm:64,targetAchievementPercent:50,designs:[{designCode:'A',tileSize:'80x80',outputProductionSqm:64,firstQualityPercent:90}]},
  {shift:'06-14',outputProductionSqm:0,designs:[{designCode:'A',tileSize:'60x30',outputProductionSqm:0}]},
]}])[0];
assert.deepEqual(nested.children.map(r=>r.shift),['06-14','14-22','22-06']);
assert(nested.children.every(r=>r.isShift&&!r.isLine));assert.equal(nested.children[1].tileSize,'80×80');
assert.equal(nested.children[1].targetAchievementPercent,50);assert.equal(nested.children[0].outputProductionSqm,0);
assert.equal(nested.children[2].outputProductionSqm,null);assert.equal(nested.children[2].children,undefined);
assert.equal(nested.children[1].children[0].firstQualityPercent,90);
assert.notEqual(nested.children[0].children[0].key,nested.children[1].children[0].key);
let response={success:true,date:'2026-12-12',totals:{},lines:{glaze:[],kilns:[],keda:[]}},request;
const stops = (line, minutes) => minutes.map((durationMinutes, i) => ({id:`${line}:${i}`,line,durationMinutes,from:`2026-12-12T0${i}:00:00Z`}));
const department=departmentDowntimeDetails('Kilns',[
  {totalDowntimeMinutes:100,longestDowntimes:stops('Kiln 1',[30,25,20,15,10]),downtimesByType:{planned:{longestDowntimes:stops('Kiln 1',[5,4,3,2,1]),totalDowntimeMinutes:15},unplanned:{longestDowntimes:stops('Kiln 1',[30,25,20,15,10]),totalDowntimeMinutes:100}}},
  {totalDowntimeMinutes:110,longestDowntimes:stops('Kiln 2',[40,30,20,10,5]),downtimesByType:{planned:{longestDowntimes:stops('Kiln 2',[10,9,8,7,6]),totalDowntimeMinutes:40},unplanned:{longestDowntimes:stops('Kiln 2',[40,30,20]),totalDowntimeMinutes:70}}},
]);
assert.equal(department.totalDowntimeMinutes,210);assert.equal(department.isDepartment,true);
assert.deepEqual(department.longestDowntimes.map(s=>s.durationMinutes),[40,30,30,25,20]);
assert.deepEqual(department.downtimesByType.planned.longestDowntimes.map(s=>s.durationMinutes),[10,9,8,7,6]);
assert.equal(department.downtimesByType.planned.totalDowntimeMinutes,55);
assert.equal(departmentDowntimeDetails('Glaze',[{totalDowntimeMinutes:null}]).totalDowntimeMinutes,null);
assert.equal(departmentDowntimeDetails('Glaze',[{}]).downtimesByType.planned,null);
axios.defaults.adapter=async config=>{request=config;return {data:response,status:200,statusText:'OK',headers:{},config};};
await getDailyProductionReport('2026-12-12');assert.equal(request.url,'/api/api/reports/daily-production');assert.equal(request.params.date,'2026-12-12');assert.equal(request.withCredentials,true);
response={...response,date:'2026-12-11'};await assert.rejects(()=>getDailyProductionReport('2026-12-12'),/Invalid/);
response={success:false,error:'Unavailable'};await assert.rejects(()=>getDailyProductionReport('2026-12-12'),/Unavailable/);
console.log('PASS: Colombo 06:00 date boundaries, permissions, missing/zero display, change colors, line/design grouping, authenticated API request and stale/invalid response rejection. No network requests.');
