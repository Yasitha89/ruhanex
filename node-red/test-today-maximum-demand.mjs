import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareTodayDemand,formatTodayDemand,formatMonthlyDemand} from './today-maximum-demand-runtime.mjs';
const start=Date.parse('2026-12-13T00:00:00+05:30'),now=start+37*60000;
const request=role=>({req:{headers:{'x-ruhanex-user':'test','x-ruhanex-role':role},query:{}}});
assert.equal(prepareTodayDemand(request('Line Supervisor'),now)[1].statusCode,403);
assert.equal(prepareTodayDemand({req:{headers:{}}},now)[1].statusCode,401);
const init=()=>prepareTodayDemand(request('Manager'),now)[0];
const rows=()=>Array.from({length:30},(_,minute)=>[1,3,5].map(device_id=>({_time:new Date(start+minute*60000).toISOString(),panel:'ATS1',device_id:String(device_id),active_power_kw:minute<15?100:200,reactive_power_kvar:minute<15?75:150}))).flat();
let msg=init();assert.equal(msg.demandToday.date,'2026-12-13');assert.equal(msg.demandToday.completedTo,start+30*60000);assert(msg.query.includes('aggregateWindow(every:1m'));assert(msg.query.includes('reactive_power_kvar'));assert(msg.query.includes(new Date(start).toISOString()));
msg.payload=rows();let result=formatTodayDemand(msg).payload;
assert.equal(result.maximumAverageKva,750);assert.equal(result.maximumInterval.from,new Date(start+15*60000).toISOString());assert.equal(result.maximumInterval.to,new Date(start+30*60000).toISOString());assert.equal(result.intervals[0].averageKva,375);assert.equal(result.coverage.validIntervals,2);assert.equal(result.coverage.complete,true);
// Incomplete highest interval must not win or be filled with zero.
msg=init();msg.payload=rows().filter((_,i)=>i!==60);result=formatTodayDemand(msg).payload;assert.equal(result.maximumAverageKva,375);assert.equal(result.coverage.excludedIntervals,1);assert.equal(result.intervals[1].averageKva,null);
msg=init();msg.payload=rows().map(r=>({...r,active_power_kw:0,reactive_power_kvar:0}));result=formatTodayDemand(msg).payload;assert.equal(result.available,true);assert.equal(result.maximumAverageKva,0);assert.equal(result.maximumInterval.from,new Date(start).toISOString());
msg=init();msg.payload=[];result=formatTodayDemand(msg).payload;assert.equal(result.available,false);assert.equal(result.maximumAverageKva,null);
msg=init();msg.payload=[...rows(),rows()[0]];assert.throws(()=>formatTodayDemand(msg),/Duplicate/);
msg=init();msg.payload=rows();msg.payload[1].reactive_power_kvar=null;result=formatTodayDemand(msg).payload;assert.equal(result.coverage.invalidRows,1);assert.equal(result.coverage.validIntervals,1);
// Before the first quarter ends, return no demand without querying Influx.
msg=prepareTodayDemand(request('Engineer'),start+14*60000)[1];assert(msg.demandToday);assert(!msg.query);result=formatTodayDemand(msg).payload;assert.equal(result.available,false);assert.equal(result.coverage.completedIntervals,0);
assert.equal(prepareTodayDemand({...request('Admin'),req:{...request('Admin').req,query:{date:'2026-12-12'}}},now)[1].statusCode,400);
assert.equal(prepareTodayDemand({...request('Admin'),req:{...request('Admin').req,query:{period:'year'}}},now)[1].statusCode,400);
const monthRequest=()=>prepareTodayDemand({req:{headers:request('Manager').req.headers,query:{period:'month'}}},now)[0];
msg=monthRequest();assert.equal(new Date(msg.demandToday.from).toISOString(),'2026-11-30T18:30:00.000Z');assert(msg.query.includes('window(every:15m'));assert(msg.query.includes('r.meters==3'));assert(msg.query.includes('math.sqrt'));
const monthlyRows=[{intervalStart:'2026-12-02T10:00:00+05:30',intervalEnd:'2026-12-02T10:15:00+05:30',validMinutes:15,averageKva:500,averageKw:400,averageKvar:300},
 {intervalStart:'2026-12-11T14:00:00+05:30',intervalEnd:'2026-12-11T14:15:00+05:30',validMinutes:15,averageKva:750,averageKw:600,averageKvar:450},
 {intervalStart:'2026-12-12T14:00:00+05:30',intervalEnd:'2026-12-12T14:15:00+05:30',validMinutes:14,averageKva:9999,averageKw:600,averageKvar:450}];
msg.payload=monthlyRows;let monthResult=formatMonthlyDemand(msg).payload;assert.equal(monthResult.maximumAverageKva,750);assert.equal(monthResult.period,'month');assert.equal(monthResult.maximumInterval.from,new Date(monthlyRows[1].intervalStart).toISOString());assert.equal(monthResult.coverage.validIntervals,2);assert.equal(monthResult.coverage.complete,false);
msg=monthRequest();msg.payload=[];assert.equal(formatMonthlyDemand(msg).payload.maximumAverageKva,null);
msg=monthRequest();msg.payload=[monthlyRows[0],monthlyRows[0]];assert.throws(()=>formatMonthlyDemand(msg),/Duplicate/);
// Noncoincident maxima: aggregate each minute first rather than summing meter peaks.
msg=prepareTodayDemand(request('Admin'),start+15*60000)[0];msg.payload=rows().slice(0,45).map((r,i)=>({...r,active_power_kw:i%3===Math.floor(i/3)%3?300:0,reactive_power_kvar:0}));result=formatTodayDemand(msg).payload;assert.equal(result.maximumAverageKva,300);
const flow=JSON.parse(fs.readFileSync(new URL('./today-maximum-demand.complete.flow.json',import.meta.url)));assert(!flow.some(n=>n.type==='influxdb'));for(const node of flow)if(node.func)new Function('msg','node',node.func);
console.log('PASS: roles, Colombo midnight, completed-window boundary, vector aggregation, noncoincident meter peaks, null/missing readings, zero demand, duplicate rejection, empty day and export syntax. No live queries or writes.');
