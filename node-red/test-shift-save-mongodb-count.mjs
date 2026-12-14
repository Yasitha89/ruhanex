import assert from 'node:assert/strict';
import fs from 'node:fs';
import {codewiseCalculate} from './reliable-codewise-runtime.mjs';

const now=Date.parse('2026-12-14T18:00:00Z');
function message(line='Glaze Line 1',last=10316){
  return {codeWiseJob:{token:'test-lease',doc:{_id:'existing-shift',lineStats:{lineName:line,device:'RX-CNT-1001',shift:'06-14',shiftDate:'2026-12-13',shiftStart:'2026-12-13T06:00:00+05:30',shiftEnd:'2026-12-13T14:00:00+05:30',tileCount:10317,production:1857.06,availability:80,performance:90,updatedAt:'saved-version',quality:100}}},
    payload:[{_time:'2026-12-13T01:00:00Z',_value:5000,designCode:'A',tileSize:'60x30'},
      {_time:'2026-12-13T08:29:59Z',_value:last,designCode:'B',tileSize:'60x30',productionRunId:'B-run'}]};
}
const global={get:k=>({devicesReady:true,devices:{'RX-QLT-2':{line:'Keda 2',enabled:true}}})[k]};
const patch=JSON.parse(fs.readFileSync(new URL('./shift-save.mongodb-count.patch.flow.json',import.meta.url)));
assert.equal(patch.length,1);assert.equal(patch[0].id,'709bdc5d91712bf6');
assert.deepEqual(patch[0].wires,[['76c918e392f043c6'],['665f8cc803f31d7d'],['697030eed578f594']]);
const generated=new Function('msg','global',patch[0].func);
for(const calculate of [(msg,g)=>codewiseCalculate(msg,g,now),generated]){
  const msg=message();const outputs=calculate(msg,global);assert.equal(outputs[0],msg);
  const [filter,update]=msg.payload,set=update.$set,diagnostics=set['lineStats.codeWiseDiagnostics'];
  assert.equal(filter._id,'existing-shift');assert.equal(filter['lineStats.codeWiseLeaseToken'],'test-lease');
  assert.equal(filter['lineStats.tileCount'],10317);assert.equal(set['lineStats.production'],1857.06);
  assert.equal(set['lineStats.codeWiseProduction'].reduce((n,r)=>n+r.tileCount,0),10317);
  assert.equal(set['lineStats.codeWiseProduction'][1].tileCount,5317);
  assert.equal(set['lineStats.codeWiseProductionTimeline'][1].tileCount,5317);
  assert.equal(set['lineStats.sizeWiseProduction'][0].tileCount,10317);
  assert.equal(diagnostics.influxMaximum,10316);assert.equal(diagnostics.lastRecordedCount,10316);
  assert.equal(diagnostics.countAdjustment,1);assert.equal(diagnostics.adjustedDesignCode,'B');
  assert.equal(set['lineStats.codeWiseStatus'],'complete');assert(!('lineStats.tileCount' in set));assert(!('lineStats.quality' in set));
  const extra=message('Glaze Line 1',10318);calculate(extra,global);assert.equal(extra.payload[1].$set['lineStats.codeWiseDiagnostics'].countAdjustment,-1);
  const exact=message('Glaze Line 1',10317);calculate(exact,global);assert.equal(exact.payload[1].$set['lineStats.codeWiseDiagnostics'].countAdjustment,0);
  const gap=message('Glaze Line 1',10315);assert.throws(()=>calculate(gap,global),/one-tile/);
  const wrongArea=message();wrongArea.codeWiseJob.doc.lineStats.production=999;assert.throws(()=>calculate(wrongArea,global),/square metres/);
  const missingCode=message();missingCode.payload[1].designCode='';assert.throws(()=>calculate(missingCode,global),/Design metadata/);
  const tail=message();tail.payload.push({...tail.payload[1],_time:'2026-12-13T08:29:59.500Z',_value:10315});assert.throws(()=>calculate(tail,global),/Final Influx/);
  const duplicate=message();duplicate.payload.push({...duplicate.payload[1],_time:'2026-12-13T08:29:59.500Z',designCode:'Changed without output'});calculate(duplicate,global);assert.equal(duplicate.payload[1].$set['lineStats.codeWiseDiagnostics'].adjustedDesignCode,'B');
  const keda=message('Keda 2');assert.equal(calculate(keda,global)[1],keda);assert.equal(keda.directQualityOriginalUpdate[1].$set['lineStats.codeWiseDiagnostics'].countAdjustment,1);assert.equal(keda.directQualityTarget.sensor,'RX-QLT-2');
}
console.log('PASS: source and attached Function reconcile +/-1 tile against MongoDB, preserve saved area and guarded writes, retain Keda quality routing, reject larger gaps/invalid metadata and record allocation diagnostics. No live writes.');
