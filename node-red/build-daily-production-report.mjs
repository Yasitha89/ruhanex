import fs from 'node:fs';
import assert from 'node:assert/strict';
import {dailyReportTools} from './daily-production-report-runtime.mjs';
const z='rx_daily_report_tab';
const fn=(id,name,body,x,y,wires)=>({id,type:'function',z,name,func:body,outputs:wires.length,timeout:0,noerr:0,initialize:'',finalize:'',libs:[],x,y,wires});
const run=method=>`node.warn('Daily report '+String(msg._msgid||'')+': ${method} reached');\nconst result=(${dailyReportTools.toString()})().${method}(msg);\nnode.warn('Daily report '+String(msg._msgid||'')+': ${method} finished');\nreturn result;`;
const mongo=(id,name,collection,x,y,target)=>({id,type:'mongodb4',z,name,clientNode:'8120871193b8f276',mode:'collection',collection,operation:'find',output:'toArray',maxTimeMS:'15000',handleDocId:false,x,y,wires:[[target]]});
const nodes=[{id:z,type:'tab',label:'Daily production meeting report',info:'Completed production days only, 06:00–06:00 Asia/Colombo. Admin/Manager. See daily-production-report.README.md.'},
 {id:'rx_daily_http',type:'http in',z,name:'GET daily production report',url:'/api/reports/daily-production',method:'get',upload:false,swaggerDoc:'',x:200,y:120,wires:[['rx_daily_prepare']]},
 fn('rx_daily_prepare','Authorize Admin/Manager / completed day',run('prepare'),520,120,[['rx_daily_shifts'],['rx_daily_response']]),
 mongo('rx_daily_shifts','Read MTD + previous-day shift summaries','shifts',880,120,'rx_daily_stops_query'),
 fn('rx_daily_stops_query','Retain shifts / read overlapping stops',run('stopsQuery'),400,240,[['rx_daily_stops']]),
 mongo('rx_daily_stops','Read selected-day stoppage details','stoppages',800,240,'rx_daily_energy_query'),
 fn('rx_daily_energy_query','Sum ATS1 meters 1 / 3 / 5 by tariff',run('energyQuery'),400,360,[['rx_daily_energy']]),
 {id:'rx_daily_energy',type:'influxdb in',z,influxdb:'eef122fda5340dac',name:'Read accepted daily energy increments',query:'',rawOutput:false,precision:'',retentionPolicy:'',org:'Ruhanex',x:820,y:360,wires:[['rx_daily_format']]},
 fn('rx_daily_format','Build daily/design/quality/energy/top-five response',run('finish'),630,500,[['rx_daily_response']]),
 {id:'rx_daily_response',type:'http response',z,name:'Return daily report',statusCode:'',headers:{},x:1130,y:500,wires:[]},
 {id:'rx_daily_energy_catch',type:'catch',z,name:'Energy outage: retain production report',scope:['rx_daily_energy'],uncaught:false,x:280,y:620,wires:[['rx_daily_energy_error']]},
 fn('rx_daily_energy_error','Mark energy unavailable',"msg.daily.energyFailed=true;msg.payload=[];delete msg.error;return msg;",650,620,[['rx_daily_format']]),
 {id:'rx_daily_catch',type:'catch',z,name:'Daily report query/validation error',scope:['rx_daily_prepare','rx_daily_shifts','rx_daily_stops_query','rx_daily_stops','rx_daily_energy_query','rx_daily_format','rx_daily_energy_error'],uncaught:false,x:290,y:730,wires:[['rx_daily_error']]},
 fn('rx_daily_error','Safe report failure response',`const source=String(msg.error?.source?.id||'');
const own=['rx_daily_prepare','rx_daily_stops_query','rx_daily_energy_query','rx_daily_format'].includes(source);
const detail=own?String(msg.error?.message||'Calculation failed.').slice(0,240):'Database request failed; inspect the database node status and server logs.';
node.warn({requestId:String(msg._msgid||''),stage:String(msg.error?.source?.name||'unknown'),detail});
msg.statusCode=503;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error:'Daily production report is temporarily unavailable.',stage:String(msg.error?.source?.name||'unknown')};delete msg.daily;return msg;`,730,730,[['rx_daily_response']])];
const ids=new Set(nodes.map(n=>n.id));for(const n of nodes){if(n.func)new Function('msg','global','node',n.func);for(const w of n.wires||[])for(const id of w)assert(ids.has(id));}
fs.writeFileSync(new URL('./daily-production-report.complete.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.performance.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>['rx_daily_prepare','rx_daily_stops_query','rx_daily_energy_query','rx_daily_format'].includes(n.id)),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.diagnostics.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>['rx_daily_stops_query','rx_daily_error'].includes(n.id)),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.optional-lines.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.available-quality.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.cumulative.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.completed-stops.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>['rx_daily_stops_query','rx_daily_format'].includes(n.id)),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.sorted-comparison.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.energy-difference.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.planned-target.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>['rx_daily_prepare','rx_daily_format'].includes(n.id)),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.seven-day-trend.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>['rx_daily_prepare','rx_daily_format'].includes(n.id)),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.shift-breakdown.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
fs.writeFileSync(new URL('./daily-production-report.downtime-types.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>n.id==='rx_daily_format'),null,2)+'\n');
console.log('Generated new GET /api/reports/daily-production flow; existing authentication/energy endpoints unchanged. No credentials included.');
