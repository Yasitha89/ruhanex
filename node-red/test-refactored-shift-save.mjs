import assert from 'node:assert/strict';
import fs from 'node:fs';
import {codewiseRetryScan,codewiseClaim,codewiseQuery} from './reliable-codewise-runtime.mjs';
const nodes=JSON.parse(fs.readFileSync(new URL('./shift-save-refactored.complete.flow.json',import.meta.url))),byId=new Map(nodes.map(n=>[n.id,n]));
let now=Date.UTC(2026,11,11,0),docs=[],events={},qualityFailure=false,qualityReads=0,reports=0,beforeWrite=null;
class ClockDate extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
const functions=new Map(nodes.filter(n=>n.type==='function').map(n=>[n.id,new Function('msg','global','node','Date',n.func)]));
const get=(o,k)=>k.split('.').reduce((p,v)=>p?.[v],o);
const equal=(a,b)=>a instanceof Date||b instanceof Date?+a===+b:JSON.stringify(a)===JSON.stringify(b);
function matches(doc,q){return Object.entries(q).every(([k,v])=>{
 if(k==='$or')return v.some(part=>matches(doc,part));if(k==='$and')return v.every(part=>matches(doc,part));
 if(k==='$expr')return +new Date(doc.lineStats.shiftEnd)<=now-90000;
 const value=get(doc,k);
 if(v&&typeof v==='object'&&!Array.isArray(v)&&!(v instanceof Date))return Object.entries(v).every(([op,x])=>{
  if(op==='$exists')return (value!==undefined)===x;if(op==='$lte')return value<=x;if(op==='$gt')return value>x;if(op==='$ne')return !equal(value,x);if(op==='$in')return x.includes(value);if(op==='$size')return Array.isArray(value)&&value.length===x;throw Error('Unknown query '+op);
 });return v===null?value==null:equal(value,v);
});}
function set(doc,k,v){const path=k.split('.'),last=path.pop();let o=doc;for(const p of path)o=o[p]??(o[p]={});o[last]=structuredClone(v);}
function unset(doc,k){const path=k.split('.'),last=path.pop();let o=doc;for(const p of path)o=o?.[p];if(o)delete o[last];}
function database(node,msg){
 if(msg.collection)assert.equal(msg.collection,node.collection,'Dynamic collection must agree with configured collection');
 if(msg.operation)assert.equal(msg.operation,node.operation,'Dynamic operation must agree with configured operation');
 if(node.collection==='ruhanex_config'){qualityReads++;if(qualityFailure)throw Error('Mock quality catalogue unavailable');return {grades:[{grade:'FIRST',category:'1'},{grade:'ND',category:'2'},{grade:'CD',category:'3'}]};}
 const [q,u]=msg.payload;
 if(node.operation==='find')return structuredClone(docs.filter(doc=>matches(doc,q)).slice(0,u?.limit||100));
 assert.equal(node.operation,'updateOne');if(node.id==='76c918e392f043c6'&&beforeWrite){const fn=beforeWrite;beforeWrite=null;fn();}
 const doc=docs.find(doc=>matches(doc,q));
 if(doc){for(const[k,v]of Object.entries(u.$set||{}))set(doc,k,v);for(const k of Object.keys(u.$unset||{}))unset(doc,k);}
 return {acknowledged:true,matchedCount:doc?1:0,modifiedCount:doc?1:0};
}
const registry={get:key=>({devicesReady:true,devices:{'RX-QLT-TEST':{enabled:true,line:'Keda 2'}}})[key]};
async function drive(start,msg,global=registry){const queue=[[start,msg]],output=[];for(let count=0;queue.length;count++){
 assert(count<250,'Unexpected loop');const[id,current]=queue.shift(),n=byId.get(id);assert(n,id);
 try{
  if(n.type==='debug'){output.push(current.payload);continue;}
  if(n.type==='link out'){reports++;continue;}
  let out;
  if(n.type==='function')out=functions.get(id)(current,global,{warn(){},status(){},error:m=>{throw Error(m);}},ClockDate);
  else if(n.type==='mongodb4'){current.payload=database(n,current);out=current;}
  else if(n.type==='influxdb in'){
    if(n.id==='5b58a0354c058fb8'){qualityReads++;current.payload=[];}else current.payload=structuredClone(events[current.codeWiseJob.doc._id]||[]);out=current;
  }else throw Error('Unexpected node type '+n.type);
  if(out==null)continue;
  const outputs=Array.isArray(out)?out:[out];
  outputs.forEach((value,index)=>{for(const message of Array.isArray(value)?value:[value])if(message)for(const target of n.wires?.[index]||[])queue.push([target,message]);});
 }catch(error){
  current.error={message:error.message,source:{id,name:n.name}};
  const catcher=nodes.find(node=>node.type==='catch'&&node.scope.includes(id));assert(catcher,'Uncaught test error '+error.message);
  for(const target of catcher.wires[0])queue.push([target,current]);
 }
 }return output;}
const make=(id='glaze',line='Glaze Line 1')=>({_id:id,lineStats:{device:'RX-CNT-1001',lineName:line,shift:'06-14',shiftDate:'2026-12-06',shiftStart:'2026-12-06T06:00:00+05:30',shiftEnd:'2026-12-06T14:00:00+05:30',tileCount:9555,production:1719.9,quality:100,availability:80,performance:90,updatedAt:'2026-12-06T08:30:05Z'}});
const raw=[{_time:'2026-12-06T03:46:20Z',_value:4345,designCode:'8JE.GL',tileSize:'60x30'},
 {_time:'2026-12-06T03:46:21.109Z',_value:4344,designCode:'8JE.GL',tileSize:'60x30'},
 {_time:'2026-12-06T06:02:10.402Z',_value:7286,designCode:'8JE.GL',tileSize:'60x30'},
 {_time:'2026-12-06T08:29:59.513Z',_value:9555,designCode:'16SL.GL',tileSize:'60x30'}];
docs=[make()];events.glaze=raw;qualityReads=reports=0;
await drive('28b462c538836613',{_msgid:'initial',collection:'shifts',operation:'insertOne',payload:{acknowledged:true,insertedId:'glaze'}},{get(){throw Error('Glaze must not read quality registry');}});
assert.equal(docs[0].lineStats.codeWiseStatus,'complete');assert.equal(docs[0].lineStats.codeWiseProduction[0].tileCount,7286);
assert.equal(docs[0].lineStats.codeWiseProduction[1].production,408.42);assert.equal(docs[0].lineStats.codeWiseDiagnostics.ignoredRollbacks,1);
assert.equal(docs[0].lineStats.quality,100);assert.equal(qualityReads,0);assert.equal(reports,1);assert(!docs[0].lineStats.codeWiseLeaseToken);
await drive('28b462c538836613',{payload:{acknowledged:true,insertedId:'glaze'}});assert.equal(reports,1,'Completed job must not trigger another report');
// Missing enrichment from an older shift is found even without an after-save event.
docs=[make()];events.glaze=[];await drive('ed8289f41af05b66',{});assert.equal(docs[0].lineStats.codeWiseStatus,'retry');assert.equal(reports,1);
assert.equal(docs[0].lineStats.production,1719.9);assert(!docs[0].lineStats.codeWiseProduction);assert(docs[0].lineStats.codeWiseLastError.includes('No tile events'));
events.glaze=raw;await drive('ed8289f41af05b66',{});assert.equal(docs[0].lineStats.codeWiseStatus,'retry','Respect backoff');
now+=61000;await drive('ed8289f41af05b66',{});assert.equal(docs[0].lineStats.codeWiseStatus,'complete');
// Large resets and missing event tags remain pending; never guess metadata.
for(const change of [r=>{r[1]._value=0;},r=>{r[2].tileSize='';},r=>{r[3]._value=9554;}]){
 docs=[make()];events.glaze=structuredClone(raw);change(events.glaze);await drive('ed8289f41af05b66',{});
 assert.equal(docs[0].lineStats.codeWiseStatus,'retry');assert(!docs[0].lineStats.codeWiseProduction);
}
// Quality catalogue failure cannot prevent a Keda production save.
docs=[make('keda','Keda 2')];events.keda=raw;qualityFailure=true;await drive('ed8289f41af05b66',{});
assert.equal(docs[0].lineStats.codeWiseStatus,'complete');assert.equal(docs[0].lineStats.qualityStatus,'pending');assert.equal(docs[0].lineStats.codeWiseProduction.length,2);
qualityFailure=false;
docs=[make('keda','Keda 2')];events.keda=raw;const priorQualityReads=qualityReads;
await drive('ed8289f41af05b66',{});assert.equal(docs[0].lineStats.codeWiseStatus,'complete');assert(qualityReads>priorQualityReads);
// A concurrent base correction rejects the stale final update and schedules a fresh read.
docs=[make()];events.glaze=raw;beforeWrite=()=>{docs[0].lineStats.tileCount=9556;};await drive('ed8289f41af05b66',{});
assert.equal(docs[0].lineStats.codeWiseStatus,'retry');assert(!docs[0].lineStats.codeWiseProduction);
// Crashed workers become eligible after lease expiry; stale tokens cannot claim completion.
docs=[make()];const claim=codewiseClaim({payload:structuredClone(docs),codeWiseLookup:'scan',_msgid:'crash'},now)[0][0];
claim.payload=database({collection:'shifts',operation:'updateOne',id:'claim'},claim);codewiseQuery(claim,now);
assert.equal(docs[0].lineStats.codeWiseStatus,'pending');await drive('ed8289f41af05b66',{});assert(!docs[0].lineStats.codeWiseProduction);
now+=300001;events.glaze=raw;await drive('ed8289f41af05b66',{});assert.equal(docs[0].lineStats.codeWiseStatus,'complete');
const scan=codewiseRetryScan({},now);assert.equal(scan.payload[1].limit,10);
const ids=new Set(nodes.map(n=>n.id));for(const n of nodes)for(const wire of n.wires||[])for(const target of wire)assert(ids.has(target)||target==="8a925c249dd7c218");
assert(!nodes.some(n=>n.type==='mongodb4-client')); // Initial base insert is intentionally retained.
console.log('PASS: exact-ID updates, Glaze quality independence, stale one-tile readings, no duplicate completion, persistent retry/backoff, old missing-shift recovery, no empty/invalid overwrite, Keda quality-failure fallback, concurrent correction guard, crash/lease recovery and wiring. Mocked database only; no live writes or Telegram messages.');
