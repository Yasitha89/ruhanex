import assert from 'node:assert/strict';
import { MONTHLY_ENERGY_TARIFFS, monthlyTariffRequest, readMonthlyTariffTotal, readMonthlyTariffSeries, tariffDayHasStarted } from '../src/utils/monthlyEnergyTariffs.js';
const reference='2026-12-13T14:00:00+05:30';
for(const tariff of MONTHLY_ENERGY_TARIFFS){const request=monthlyTariffRequest(tariff,reference);assert.equal(request.fromTime,'2026-11-30T18:30:00.000Z');assert.equal(request.toTime,'2026-12-13T08:30:00.000Z');assert.deepEqual(request.deviceIds,[1,3,5]);assert.equal(request.panel,'ATS1');assert.equal(request.dailyStart,tariff.start);assert.equal(request.dailyEnd,tariff.end);assert.equal(request.interval,'1d');}
assert.equal(MONTHLY_ENERGY_TARIFFS.find(t=>t.key==='offPeak').start,'22:30');
assert.equal(MONTHLY_ENERGY_TARIFFS.find(t=>t.key==='offPeak').end,'05:30');
const response={success:true,dailyWindow:{start:'05:30',end:'18:30'},totalEnergyUsageKwh:123.4,byMeter:[1,3,5].map(device_id=>({panel:'ATS1',device_id,hasData:true}))};
assert.equal(readMonthlyTariffTotal(response),123.4);assert.equal(readMonthlyTariffTotal({...response,totalEnergyUsageKwh:0}),0);
assert.throws(()=>readMonthlyTariffTotal({...response,byMeter:response.byMeter.slice(1)}),/meters/);
assert.throws(()=>readMonthlyTariffTotal({...response,dailyWindow:undefined}),/daily_start/);
assert.throws(()=>readMonthlyTariffTotal({...response,totalEnergyUsageKwh:null}),/unavailable/);
assert.throws(()=>readMonthlyTariffTotal({success:false,error:'Query failed'}),/Query failed/);
const data=[1,3,5].flatMap(device_id=>[
 {panel:'ATS1',device_id,intervalStart:'2026-12-01T00:00:00+05:30',intervalEnd:'2026-12-01T05:30:00+05:30',energyUsageKwh:3},
 {panel:'ATS1',device_id,intervalStart:'2026-12-01T22:30:00+05:30',intervalEnd:'2026-12-02T00:00:00+05:30',energyUsageKwh:5},
 {panel:'ATS1',device_id,intervalStart:'2026-12-02T00:00:00+05:30',intervalEnd:'2026-12-02T05:30:00+05:30',energyUsageKwh:0},
]);
const series=readMonthlyTariffSeries({...response,data},reference);
assert.equal(series.length,13);assert.equal(series[0].date,'2026-12-01');assert.equal(series[0].value,24);assert.equal(series[1].value,0);assert.equal(series[2].value,null);
assert.equal(readMonthlyTariffSeries({...response,data:data.filter(r=>r.device_id!==5)},reference)[0].value,null);
assert.throws(()=>readMonthlyTariffSeries({...response,data:[...data,data[0]]},reference),/Duplicate/);
const peak=MONTHLY_ENERGY_TARIFFS.find(t=>t.key==='peak');
assert.equal(tariffDayHasStarted('2026-12-13',peak,reference),false);
assert.equal(tariffDayHasStarted('2026-12-12',peak,reference),true);
assert.equal(tariffDayHasStarted('2026-12-13',peak,'2026-12-13T18:30:00+05:30'),true);
assert.equal(tariffDayHasStarted('2026-12-13',MONTHLY_ENERGY_TARIFFS[2],reference),true);
console.log('PASS: Colombo month-to-date boundaries, confirmed factory meters/tariff hours, overnight period, missing-meter rejection, tariff-filter support and valid zero consumption.');
