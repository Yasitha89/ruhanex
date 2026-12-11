import fs from 'node:fs';
import assert from 'node:assert/strict';
const nodes=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const logs=[];
const node={error:m=>logs.push(m),warn:m=>logs.push(m),status(){}};
const config={'RX-CNT-1001':{line:'Glaze Line 1',tileSize:'60x30',lineSpeed:26.8,plannedDowntime:30}};
const settings={'Glaze Line 1':{tileSize:'60x30',lineSpeed:26.8,plannedDowntime:30}};
const global={get:key=>({counterConfig:config,lineSettings:settings,devices:{},devicesReady:true})[key]};
const run=(id,msg)=>new Function('msg','node','global',nodes.find(n=>n.id===id).func)(msg,node,global);
const msg={summaryRequest:{device:'RX-CNT-1001',line:'Glaze Line 1',shift:'14-22',shiftDate:'2026-12-10',fromTime:'2026-12-10T14:00:00+05:30',toTime:'2026-12-10T22:00:00+05:30',tileCount:8500,shiftStatus:'Stopped'},payload:[]};
const initial=run('59831fd7fa66eb11',msg);assert(initial?.payload?.lineStats);
const base=structuredClone(initial.payload);
const baseSaveOperation=initial.operation;
assert.equal(initial.operation,'insertOne');assert(initial.directQualityTarget);
assert.equal(base.lineStats.qualityStatus,'assumed');assert('firstQuality' in base.lineStats);
// Mock only the return value of the insert; carry the actual original message forward.
initial.payload={acknowledged:true,insertedId:'new-document'};
const query=run('bcc24442e31d89f7',initial);assert(query.query.includes('RX-CNT-1001'));
query.payload=[{_time:'2026-12-10T16:29:59Z',_value:8500,designCode:'TEST',tileSize:'60x30'}];
const outputs=run('85a523bda9c0fac9',query);assert(outputs[1]);
const update=run('5c7d2ed7ab32e198',outputs[1]);
assert.equal(update.payload[1].$set['lineStats.codeWiseProduction'][0].tileCount,8500);
assert.equal(update.payload[1].$set['lineStats.production'],1530);
assert(!('_id' in update.payload[0]));
// An older duplicate can match the current non-ID update before the new insert.
const records=[{_id:'older-document',lineStats:{device:'RX-CNT-1001',shift:'14-22',shiftDate:'2026-12-10'}},{_id:'new-document',...structuredClone(base)}];
const matching=records.filter(doc=>Object.entries(update.payload[0]).every(([field,value])=>field.split('.').reduce((o,k)=>o?.[k],doc)===value));
assert.equal(matching.length,2);
const suspicious=nodes.filter(n=>n.type==='function'&&n.func.includes('msg.operation')&&n.func.includes('insertOne')).map(n=>({id:n.id,name:n.name}));
console.log(JSON.stringify({
  connectedRoute:'Works with valid Glaze input: produces a code-wise update with 8500 tiles / 1530 m²',
  initializedFieldsAlwaysAdded:['firstQuality','qualityStatus','qualitySource','qualityUpdatedAt','qualityAssumed'],
  initialDocumentHasQualityStatus:base.lineStats.qualityStatus,
  updateUsesInsertedId:false,
  duplicateIdentityRecordsMatchingOneUpdate:matching.length,
  baseSaveOperation,
  insertCapableFunctions:suspicious,
  note:'A supplied base-only document cannot be the unmodified output of the connected combined initializer. Check duplicate shift documents and other writers/deployed versions; live records are not accessible here.',
},null,2));
