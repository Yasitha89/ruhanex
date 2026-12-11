import fs from 'node:fs';
import assert from 'node:assert/strict';
const nodes=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const calculate=new Function('msg','node','global',nodes.find(n=>n.id==='85a523bda9c0fac9').func);
const attach=new Function('msg',nodes.find(n=>n.id==='5c7d2ed7ab32e198').func);
const target={device:'TEST-COUNTER',line:'Glaze Line 1',shift:'14-22',shiftDate:'2026-12-10'};
const qualityTarget={...target,status:'assumed',availability:80,performance:90};
const row={_value:10,_time:'2026-12-10T10:00:00Z',designCode:'TEST',tileSize:'60x30'};
const globals={get:()=>({})};
function run(payload,quality=qualityTarget){const errors=[];const node={error:m=>errors.push(m),warn(){},status(){}};
  try{return {result:calculate({payload,codeWiseTarget:structuredClone(target),...(quality?{directQualityTarget:structuredClone(quality)}:{})},node,globals),errors};}
  catch(error){return {exception:error.message,errors};}
}
const missing=run([row],null);assert.equal(missing.exception,'Missing direct quality target / code-wise update.');
const bad=run([{...row,tileSize:undefined}]);assert.equal(bad.result,null);assert(bad.errors.some(m=>m.includes('invalid tile size/count')));
const normal=run([row]);assert(normal.result[1]);const saved=attach(normal.result[1]);assert.equal(saved.payload[1].$set['lineStats.codeWiseProduction'][0].tileCount,10);
assert.equal(saved.payload[1].$set['lineStats.production'],1.8);assert.equal(saved.payload.length,2,'No upsert option is supplied');
const empty=run([]);const emptyUpdate=attach(empty.result[1]);assert.deepEqual(emptyUpdate.payload[1].$set['lineStats.codeWiseProduction'],[]);assert.equal(emptyUpdate.payload[1].$set['lineStats.production'],0);
const caught=nodes.find(n=>n.type==='catch').scope;assert(!caught.includes('85a523bda9c0fac9'));assert(!caught.includes('ba29ac1848fbe345'));
console.log(JSON.stringify({
  validGlazeInput:'Reaches Mongo update with 10 tiles and 1.8 m²',
  missingQualityTarget:missing.exception,
  missingTileSize:bad.errors,
  emptyInfluxResult:'Would write empty code-wise arrays and production=0',
  upsert:false,
  calculationCoveredByCatch:false,mongoWriteCoveredByCatch:false,
  actualLastShiftCause:'Not established without runtime messages and upstream query/initial-save flow',
},null,2));
