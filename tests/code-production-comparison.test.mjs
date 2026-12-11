import assert from 'node:assert/strict';
import { codeActivityKey, codeProductionActivity, compareCodeProduction } from '../src/utils/codeProductionComparison.js';
const groups=[{key:'green',lines:['Glaze Line 1','Glaze Line 3']},{key:'sorted',lines:['Keda 1','Keda 2','Keda 3']}];
const monthly={
  'Glaze Line 1':{codeWiseProduction:[{designCode:'ABC',tileSize:'80x80',totalProduction:100},{designCode:'ABC',tileSize:'120x80',totalProduction:40}]},
  'Glaze Line 3':{codeWiseProduction:[{designCode:' abc ',tileSize:'80 × 80',totalProduction:50},{designCode:'GREEN',tileSize:'80x80',totalProduction:20}]},
  'Keda 2':{codeWiseProduction:[{designCode:'ABC',tileSize:'80.0X80',totalProduction:120},{designCode:'SORTED',tileSize:'80x80',totalProduction:30},{designCode:'bad',tileSize:'80x80',totalProduction:-1}]},
  'Kiln 1':{codeWiseProduction:[{designCode:'ABC',tileSize:'80x80',totalProduction:999}]},
};
const rows=compareCodeProduction(monthly,groups);
assert.equal(rows.length,4);
assert.deepEqual(rows[0],{designCode:'ABC',tileSize:'80x80',values:{green:150,sorted:120},total:270});
assert.deepEqual(rows.find(r=>r.designCode==='ABC'&&r.tileSize==='120x80').values,{green:40,sorted:null});
assert.deepEqual(rows.find(r=>r.designCode==='SORTED').values,{green:null,sorted:30});
assert.deepEqual(compareCodeProduction({},groups),[]);
const chronological = compareCodeProduction({
  'Glaze Line 1': { codeWiseProduction: [
    { designCode: 'OLD-HIGH-VOLUME', tileSize: '80x80', totalProduction: 10000, firstProducedAt: '2026-12-01T02:00:00Z', lastProducedAt: '2026-12-01T05:00:00Z' },
    { designCode: 'REPEATED', tileSize: '80x80', totalProduction: 20, firstProducedAt: '2026-12-01T02:00:00Z', lastProducedAt: '2026-12-10T05:00:00Z' },
  ] },
  'Keda 2': { currentShift: { shiftDate: '2026-12-10', shift: '14-22' }, codeWiseProduction: [
    { designCode: 'CURRENT', tileSize: '80x80', totalProduction: 1, currentShiftProduction: 1, firstShiftDate: '2026-12-02', firstShift: '06-14' },
    { designCode: 'REPEATED', tileSize: '80x80', totalProduction: 30, lastProducedAt: '2026-12-03T05:00:00Z' },
  ] },
}, groups);
assert.deepEqual(chronological.map(row => row.designCode), ['CURRENT', 'REPEATED', 'OLD-HIGH-VOLUME']);
assert.deepEqual(chronological[1].values, { green: 20, sorted: 30 });
const currentShift={shiftDate:'2026-12-10',shift:'14-22'};
const activityMonthly={
  'Glaze Line 1':{currentShift,codeWiseProduction:[
    {designCode:'NEW',tileSize:'80x80',sequence:5,currentShiftTileCount:10,lastProducedAt:'2026-12-10T12:00:00Z'},
    {designCode:'OLD',tileSize:'80x80',sequence:1,currentShiftTileCount:20,lastProducedAt:'2026-12-10T11:00:00Z'},
  ]},
  'Keda 2':{currentShift,codeWiseProduction:[{designCode:'OLD',tileSize:'80x80',sequence:1,currentShiftProduction:5}]},
};
let states=codeProductionActivity(activityMonthly,groups,{
  'Glaze Line 1':{designCode:'new',tileSize:'80 × 80',shiftStatus:'Running'},
  'Keda 2':{designCode:'OLD',tileSize:'80x80',shiftStatus:'Stopped'},
});
const key=(group,code)=>codeActivityKey(group,{designCode:code,tileSize:'80x80'});
assert.equal(states.get(key('green','NEW')).kind,'running');
assert.equal(states.get(key('sorted','OLD')).kind,'selected');
assert(!states.has(key('green','OLD')),'Earlier-in-shift production is not a current live design');
assert(!states.has(key('sorted','NEW')),'No invented matching sorted activity');
states=codeProductionActivity(activityMonthly,groups);
assert.equal(states.get(key('green','NEW')).kind,'current-shift');
assert(!states.has(key('green','OLD')));
// A previously introduced design can resume; its later event beats sequence.
activityMonthly['Glaze Line 1'].codeWiseProduction[1].lastProducedAt='2026-12-10T13:00:00Z';
states=codeProductionActivity(activityMonthly,groups);assert(states.has(key('green','OLD')));
assert.equal(codeProductionActivity({'Glaze Line 1':{currentShift:null}},groups,{'Glaze Line 1':{designCode:'NEW',tileSize:'80x80',status:'Running'}}).size,0);
console.log('PASS: matched design/size pairs, size/code normalization, cross-line sums, separate sizes, missing counterparts, excluded kilns and invalid quantities.');
