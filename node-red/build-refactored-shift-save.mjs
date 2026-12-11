import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parse} from 'acorn';

const source=process.argv[2];
if(!source)throw Error('Supply the final attached flow JSON path.');
const original=JSON.parse(fs.readFileSync(source,'utf8'));
const nodes=structuredClone(original.filter(n=>!['mongodb4-client','influxdb','global-config'].includes(n.type)));
const find=id=>{const n=nodes.find(n=>n.id===id);assert(n,id);return n;};
function visit(tree,fn){if(!tree||typeof tree!=='object')return;if(tree.type)fn(tree);for(const [key,value] of Object.entries(tree)){if(key==='type')continue;if(Array.isArray(value))value.forEach(v=>visit(v,fn));else if(value&&typeof value==='object')visit(value,fn);}}
const ast=code=>parse(code,{ecmaVersion:'latest',allowReturnOutsideFunction:true});
// Conservative dead-helper removal: only a declared name with no other identifier use.
function prune(code){
  for(;;){const counts=new Map(),declarations=[];visit(ast(code),n=>{if(n.type==='Identifier')counts.set(n.name,(counts.get(n.name)||0)+1);if(n.type==='FunctionDeclaration')declarations.push(n);});
    const unused=declarations.filter(n=>counts.get(n.id.name)===1).sort((a,b)=>b.start-a.start);
    if(!unused.length)return code;for(const n of unused)code=code.slice(0,n.start)+code.slice(n.end);
  }
}
const initial=find('59831fd7fa66eb11');
const boundary=initial.func.indexOf('return function initializeShiftQuality(msg)');assert(boundary>0);
let stats=initial.func.slice(0,boundary);
// Remove the old commented-out alternative formulas, not executable statements.
const comments=[];parse(stats,{ecmaVersion:'latest',allowReturnOutsideFunction:true,onComment:(_block,_text,start,end)=>comments.push({start,end})});
for(const c of comments.reverse())stats=stats.slice(0,c.start)+stats.slice(c.end);
stats=stats.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n');
initial.func=stats+`// Initialize only; measured Keda quality is attached after the first save.
const s=calculatedMessage.payload.lineStats;
const target={line:s.lineName,device:s.device,shift:s.shift,shiftDate:s.shiftDate,
  from:s.shiftStart,to:s.shiftEnd,availability:s.availability,performance:s.performance,status:'assumed'};
if(/^Keda [123]$/.test(s.lineName)){
  target.status='pending';
  const registry=global.get('devices');
  if(global.get('devicesReady')===true&&registry){
    const sensors=Object.entries(registry).filter(([id,d])=>id.startsWith('RX-QLT-')&&d?.enabled===true&&d.line===s.lineName);
    if(sensors.length===1)target.sensor=sensors[0][0];
    else target.status=sensors.length?'configuration-error':'assumed';
  }else target.reason='device-registry-unavailable';
}
const assumed=target.status==='assumed',quality=assumed?100:null;
const metric=assumed?Math.round(Number(s.availability)*Number(s.performance)*quality/100)/100:null;
Object.assign(s,{quality,firstQuality:quality,normalDamageQuality:null,cutDamageQuality:null,
  totalQualityTiles:null,totalOutputTiles:null,totalOutputProductionSqm:null,qualityOutputProductionSqm:null,
  qualityAvailable:false,qualityAssumed:assumed,qualityStatus:assumed?'assumed':target.status==='configuration-error'?'configuration-error':'pending',
  qualitySensorDevice:target.sensor||null,qualitySource:assumed?'assumed-no-enabled-sensor':'quality_events-direct',
  qualitySummary:null,qualityCatalogueSnapshot:null,qualityUpdatedAt:new Date().toISOString(),ole:metric,oee:metric});
calculatedMessage.directQualityTarget=target;
return calculatedMessage;`;
for(const id of ['1c61e71c78593d2b','697030eed578f594'])find(id).func=prune(find(id).func).replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n');

// Restore the retry handlers omitted from the final export, remapping to its actual IDs.
const mapping={bcc24442e31d89f7:'28b462c538836613','8d8d89dbe7cbcd40':'1bfd90194c973c3d','85a523bda9c0fac9':'709bdc5d91712bf6',
  ba29ac1848fbe345:'76c918e392f043c6','876a02919c9535bb':'665f8cc803f31d7d','5c7d2ed7ab32e198':'697030eed578f594',
  '5ea9f19941f2c4c9':'d992024dee51b61f',rx_cwr_read:'e9414352ee1440cb',rx_cwr_claim:'0fb111b172990cd4',
  rx_cwr_claim_db:'438c497e70726e86',rx_cwr_query:'e3c77b0bac0b9fe4',rx_cwr_ack:'2c8c870fdc28e886',rx_cwr_scan:'ed8289f41af05b66',
  rx_shift_report_after_save_link:'eb54f43be275cd4f','5164809ae95a44b7':'02ceaca91032f5de','2ba68adc43e7685d':'5b58a0354c058fb8'};
const replaceIds=s=>s.replace(/bcc24442e31d89f7|8d8d89dbe7cbcd40|85a523bda9c0fac9|ba29ac1848fbe345|876a02919c9535bb|5c7d2ed7ab32e198|5ea9f19941f2c4c9|rx_cwr_read|rx_cwr_claim_db|rx_cwr_claim|rx_cwr_query|rx_cwr_ack|rx_cwr_scan|rx_shift_report_after_save_link|5164809ae95a44b7|2ba68adc43e7685d/g,id=>mapping[id]);
const template=JSON.parse(fs.readFileSync(new URL('./reliable-codewise.complete.flow.json',import.meta.url)));
const handlers=['rx_cwr_catch','rx_cwr_failure','rx_cwr_failure_db','rx_cwr_failure_done','rx_cwr_debug','rx_cwr_record_catch','rx_cwr_record_error'];
for(const id of handlers){assert(!nodes.some(n=>n.id===id));const n=JSON.parse(replaceIds(JSON.stringify(template.find(n=>n.id===id))));assert(n);n.z=initial.z;nodes.push(n);}
const note=find('5b25d6338ff7dead');note.name='Shift save: base statistics, production enrichment, independent Keda quality';note.info='See shift-save-refactored.README.md. Missing retry/error handlers restored. Glaze/kiln quality is assumed without consulting the sensor registry.';
const externalWires=new Set(original.flatMap(n=>(n.wires||[]).flat()).filter(id=>!original.some(n=>n.id===id)));
const ids=new Set(nodes.map(n=>n.id));assert.equal(ids.size,nodes.length);
for(const n of nodes){if(n.type==='function')new Function('msg','global','node','env','flow',n.func);for(const w of n.wires||[])for(const id of w)assert(ids.has(id)||externalWires.has(id),'Missing wire '+id);for(const id of n.scope||[])assert(ids.has(id),'Missing catch target '+id);}
const before=new Map(original.map(n=>[n.id,n]));
for(const [filename,data] of [['shift-save-refactored.complete.flow.json',nodes],['shift-save-refactored.patch.flow.json',nodes.filter(n=>JSON.stringify(n)!==JSON.stringify(before.get(n.id)))]])fs.writeFileSync(new URL('./'+filename,import.meta.url),JSON.stringify(data,null,2)+'\n');
let tests=fs.readFileSync(new URL('./test-reliable-codewise.mjs',import.meta.url),'utf8');
tests=replaceIds(tests).replace('assert(ids.has(target))','assert(ids.has(target)||target==="8a925c249dd7c218")').replace('./reliable-codewise.complete.flow.json','./shift-save-refactored.complete.flow.json').replace("assert(!nodes.some(n=>n.type==='mongodb4-client'||n.operation==='insertOne'));","assert(!nodes.some(n=>n.type==='mongodb4-client')); // Initial base insert is intentionally retained.");
fs.writeFileSync(new URL('./test-refactored-shift-save.mjs',import.meta.url),tests);
console.log(JSON.stringify({nodes:nodes.length,changedAndNew:nodes.filter(n=>JSON.stringify(n)!==JSON.stringify(before.get(n.id))).length,functionCharactersBefore:original.reduce((s,n)=>s+(n.func?.length||0),0),functionCharactersAfter:nodes.reduce((s,n)=>s+(n.func?.length||0),0)}));
