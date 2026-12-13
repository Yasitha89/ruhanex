import assert from 'node:assert/strict';
import axios from 'axios';
let response, request;
axios.defaults.adapter = async config => { request = config; return { data: response, status: 200, statusText: 'OK', headers: {}, config }; };
const { getTodayMaximumDemand, getMonthlyMaximumDemand } = await import('../src/api/energyApi.js');
response = { success: true, date: '2026-12-13', available: true, maximumAverageKva: 0,
  maximumInterval: { from: '2026-12-13T00:00:00+05:30', to: '2026-12-13T00:15:00+05:30' } };
assert.equal((await getTodayMaximumDemand()).maximumAverageKva, 0);
assert.equal(request.url, '/api/production/today-maximum-demand');assert.equal(request.baseURL, '/api');assert.equal(request.withCredentials, true);assert.equal(request.timeout, 30000);
response = { ...response, maximumAverageKva: null };await assert.rejects(() => getTodayMaximumDemand(), /Invalid/);
response = { ...response, available: false };assert.equal((await getTodayMaximumDemand()).available, false);
response = { ...response, available: true, maximumAverageKva: 300, maximumInterval: { from: '2026-12-13T00:00:00+05:30', to: '2026-12-13T00:20:00+05:30' } };await assert.rejects(() => getTodayMaximumDemand(), /interval/);
response = { success: false };await assert.rejects(() => getTodayMaximumDemand(), /Invalid/);
response = { success: true, period: 'month', month: '2026-12', date: '2026-12-12', available: true, maximumAverageKva: 750,
  maximumInterval: { from: '2026-12-05T12:00:00+05:30', to: '2026-12-05T12:15:00+05:30' }, cache: { cached: true } };
assert.equal((await getMonthlyMaximumDemand()).maximumAverageKva,750);assert.deepEqual(request.params,{period:'month'});assert.equal(request.withCredentials,true);
response = {...response,period:'today'};await assert.rejects(()=>getMonthlyMaximumDemand(),/monthly/);
response = {success:true,period:'month',month:'2026-12',date:'2026-12-13',available:false};assert.equal((await getMonthlyMaximumDemand()).available,false);
console.log('PASS: authenticated demand API request, valid zero, unavailable state and invalid value/interval rejection. No network calls.');
