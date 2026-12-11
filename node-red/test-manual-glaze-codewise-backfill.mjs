import assert from 'node:assert/strict';
import fs from 'node:fs';
import {backfillLookup,backfillQuery,finishBackfillCalculation,backfillSaved,validateBackfillRows} from './manual-glaze-codewise-backfill.mjs';
const nodes=JSON.parse(fs.readFileSync(new URL('./manual-glaze1-codewise-backfill.flow.json',import.meta.url)));
const ids=new Set(nodes.map(n=>n.id));for(const n of nodes)for(const wires of n.wires||[])for(const id of wires)assert(ids.has(id));
assert(!nodes.some(n=>n.type==='mongodb4-client'||n.type==='link out'||n.operation==='insertOne'));
assert(nodes.filter(n=>n.type==='inject').every(n=>n.once===false&&n.repeat===''));
const doc={_id:'test-id',lineStats:{device:'RX-CNT-1001',lineName:'Glaze Line 1',shift:'14-22',shiftDate:'2026-12-10',shiftStart:'2026-12-10T14:00:00+05:30',shiftEnd:'2026-12-10T22:00:00+05:30',tileCount:8500,production:1530,updatedAt:'2026-12-10T16:34:20.889Z',quality:100}};
const rows=[{_time:'2026-12-10T10:00:00Z',_value:1000,designCode:'A',tileSize:'60×30'},{_time:'2026-12-10T16:29:59Z',_value:8500,designCode:'B',tileSize:'60x30'}];
const calculate=new Function('msg','node','global',nodes.find(n=>n.id==='rx_gbf_calculate').func);
const node={error:m=>{throw Error(m);},status(){},warn(){}},global={get:()=>({})};
function prepared(apply=false){const msg=backfillLookup({backfillApply:apply});msg.payload=[structuredClone(doc)];backfillQuery(msg);msg.payload=structuredClone(rows);return msg;}
let msg=calculate(prepared(),node,global);let result=finishBackfillCalculation(msg);
assert.equal(result[0],null);assert.equal(result[1].payload.saved,false);assert.equal(result[1].payload.tileCount,8500);assert.equal(result[1].payload.productionSqm,1530);
assert.equal(result[1].payload.codeWiseProduction.length,2);assert.equal(result[1].payload.codeWiseProduction[0].production,180);
msg=calculate(prepared(true),node,global);result=finishBackfillCalculation(msg);assert.equal(result[1],null);
assert.equal(result[0].payload[0]._id,'test-id');assert.equal(result[0].payload.length,2);
assert(!('lineStats.quality' in result[0].payload[1].$set));assert(!('lineStats.production' in result[0].payload[1].$set));
assert(!('lineStats.updatedAt' in result[0].payload[1].$set));
msg.payload={acknowledged:true,matchedCount:1};assert.equal(backfillSaved(msg).payload.saved,true);
msg.payload={acknowledged:true,matchedCount:0};assert.throws(()=>backfillSaved(msg));
for(const change of [m=>{m.payload=[];},m=>{m.payload[1]._value=8499;},m=>{m.payload[1]._value=999;},m=>{m.payload[1].tileSize='';},m=>{m.payload[1].designCode='';}]){
 const bad=prepared();change(bad);assert.throws(()=>validateBackfillRows(bad));
}
const exists=backfillLookup({});exists.payload=[structuredClone(doc)];exists.payload[0].lineStats.codeWiseProduction=[{designCode:'existing'}];assert.throws(()=>backfillQuery(exists));
const duplicate=backfillLookup({});duplicate.payload=[doc,doc];assert.throws(()=>backfillQuery(duplicate));
const stale=prepared();stale.payload.splice(1,0,{...rows[0],_time:'2026-12-10T10:01:00Z',_value:999});
assert.throws(()=>validateBackfillRows(stale),/1000 -> 999/);
assert.equal(stale.backfillDiagnostics.rollbackExamples[0].receivedCount,999);
stale.backfillIgnoreRollbacks=true;
const repaired=calculate(stale,node,global);const preview=finishBackfillCalculation(repaired);
assert.equal(preview[1].payload.tileCount,8500);assert.equal(preview[1].payload.diagnostics.ignoredRollbacks,1);assert(preview[1].payload.warning);
const tail=prepared();tail.backfillIgnoreRollbacks=true;tail.payload.push({...rows[1],_time:'2026-12-10T16:29:59.500Z',_value:0});
assert.throws(()=>validateBackfillRows(tail),/do not agree/);
const invalid=prepared();invalid.payload[0]._time='bad';assert.throws(()=>validateBackfillRows(invalid),/timestamp/);
console.log('PASS: preview without writing, guarded exact-ID apply, 8500/1530 totals, normalized sizes, preserved quality/base statistics, no upsert/automatic run, missing metadata/count mismatch/rollback/duplicates/existing-data rejection and acknowledgement checks. Mocked only.');
