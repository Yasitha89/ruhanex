import assert from 'node:assert/strict';
import { completedHourlyAverage } from '../src/utils/energyHourlyAverage.js';
const rows=[
 {intervalStart:'2026-12-13T08:00:00+05:30',intervalEnd:'2026-12-13T09:00:00+05:30',energyUsageKwh:100},
 {intervalStart:'2026-12-13T09:00:00+05:30',intervalEnd:'2026-12-13T10:00:00+05:30',energyUsageKwh:200},
 {intervalStart:'2026-12-13T10:00:00+05:30',intervalEnd:'2026-12-13T10:20:00+05:30',energyUsageKwh:20},
];
assert.equal(completedHourlyAverage(rows,'2026-12-13T10:20:00+05:30'),150);
assert.equal(completedHourlyAverage(rows,'2026-12-13T11:20:00+05:30'),150,'A clamped partial-hour reading must not become complete merely because time has passed');
assert.equal(completedHourlyAverage([rows[2]],'2026-12-13T10:20:00+05:30'),null);
assert.equal(completedHourlyAverage([{...rows[0],energyUsageKwh:0}],rows[0].intervalEnd),0);
assert.equal(completedHourlyAverage([{...rows[0],energyUsageKwh:null}],rows[0].intervalEnd),null);
assert.equal(completedHourlyAverage(rows,'invalid'),null);
assert.equal(completedHourlyAverage([rows[0]],'2026-12-13T08:59:59+05:30'),null);
console.log('PASS: completed hours only, partial/current hour exclusion, sample cutoff, null handling and measured zero.');
