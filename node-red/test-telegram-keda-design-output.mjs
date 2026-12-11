import fs from 'node:fs';
import assert from 'node:assert/strict';
import JSON5 from 'json5';
import {kedaDesignOutputRows} from './telegram-keda-design-output.mjs';
const raw=fs.readFileSync(process.argv[2],'utf8');
// Parse the Mongo shell display as data, without eval or running document text.
const safe=raw.replace(/\bObjectId\(\s*'([a-f0-9]+)'\s*\)/gi,(_,id)=>JSON.stringify(id))
  .replace(/\bISODate\(\s*'([0-9T:Z.+-]+)'\s*\)/g,(_,date)=>JSON.stringify(date))
  .replace(/\b(?:Double|NumberInt|NumberLong)\(\s*'(-?\d+(?:\.\d+)?)'\s*\)/g,(_,value)=>value);
const doc=JSON5.parse(safe);
const lines=kedaDesignOutputRows(doc.lineStats.codeWiseProduction);
for(const expected of ['1FP.PL — 176.64 m² (73.91%)','2FQ.PL — 483.84 m² (69.84%)','1FQ.PL — 704.64 m² (87.19%)','6FG.PL — 293.76 m² (52.29%)'])assert(lines.some(line=>line.includes(expected)),expected);
assert.equal(doc.lineStats.codeWiseProduction.reduce((n,row)=>n+row.qualityTotalTiles*.96,0).toFixed(2),'1658.88');
const repeated=kedaDesignOutputRows([
  {designCode:'same',tileSize:'80×80',qualityTotalTiles:10,firstQualityTiles:8,production:999},
  {designCode:'same',tileSize:'120 x 80',qualityTotalTiles:30,firstQualityTiles:15,production:999},
]);assert.equal(repeated.length,1);assert(repeated[0].includes('35.20 m² (57.50%)'));
assert(kedaDesignOutputRows([{designCode:'unknown',tileSize:'80x80',production:999}])[0].includes('N/A m² (N/A)'));
assert(kedaDesignOutputRows([{designCode:'zero',tileSize:'80x80',qualityTotalTiles:0}])[0].includes('0.00 m² (N/A)'));
assert(kedaDesignOutputRows([{designCode:'<A&B>',tileSize:'80x80',qualityTotalTiles:10,firstQuality:70}])[0].includes('&lt;A&amp;B&gt; — 6.40 m² (70.00%)'));
const original=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const patch=JSON.parse(fs.readFileSync(new URL('./telegram-shift-summary-keda-output.patch.flow.json',import.meta.url)));
assert.equal(patch.length,1);
const old=original.find(n=>n.id===patch[0].id);assert(old);assert.deepEqual(patch[0].wires,old.wires);assert.equal(patch[0].z,old.z);
const boundary='try { return (function shiftReportStep';
assert.equal(patch[0].func.slice(patch[0].func.indexOf(boundary)),old.func.slice(old.func.indexOf(boundary)),'Delivery state machine must be unchanged');
const tools=new Function(patch[0].func.slice(0,patch[0].func.indexOf(boundary))+'\nreturn tools;')();
const oldTools=new Function(old.func.slice(0,old.func.indexOf(boundary))+'\nreturn tools;')();
const chosen=new Map(tools.lines.map(line=>[line,{stats:{production:6.4,ole:75,totalDowntimeMinutes:20,codeWiseProduction:[{designCode:'DEFAULT',tileSize:'80x80',tileCount:10,production:6.4,qualityTotalTiles:10,firstQualityTiles:8}]}}]));
chosen.set('Keda 2',{stats:doc.lineStats});
const report=tools.format('2026-12-08','14-22',chosen).join('\n');
assert(report.includes('1FP.PL — 176.64 m² (73.91%)'));
const oldReport=oldTools.format('2026-12-08','14-22',chosen).join('\n');
const nonKeda=text=>text.slice(text.indexOf('<b>Glaze Line 1</b>'),text.indexOf('<b>Keda 1</b>'));
assert.equal(nonKeda(report),nonKeda(oldReport));
assert(!report.includes('168.96 m² (73.91%)'));
console.log('PASS: supplied MongoDB example, output-tile areas, exact and weighted first quality, repeated sizes/designs, missing/zero data, HTML escaping, unchanged non-Keda formatting and delivery wiring. No Telegram messages sent.');
