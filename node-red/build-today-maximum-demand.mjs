import fs from 'node:fs';
import assert from 'node:assert/strict';
import {prepareTodayDemand,formatTodayDemand,formatMonthlyDemand} from './today-maximum-demand-runtime.mjs';
import {readMonthlyDemandCache,claimMonthlyDemandJob,saveMonthlyDemandCache,failMonthlyDemandJob} from './monthly-demand-cache-runtime.mjs';
const z='rx_today_demand_tab';
const nodes=[{id:z,type:'tab',label:'Today maximum 15-minute demand',info:'Read-only ATS1 meters 1,3,5. Calendar midnight to now, completed 15-minute intervals only. See today-maximum-demand.README.md.'},
 {id:'rx_tmd_http',type:'http in',z,name:'GET today maximum kVA demand',url:'/api/production/today-maximum-demand',method:'get',upload:false,x:210,y:160,wires:[['rx_tmd_prepare']]},
 {id:'rx_tmd_prepare',type:'function',z,name:'Authorize / today / completed quarter-hours',func:`return (${prepareTodayDemand.toString()})(msg);`,outputs:2,x:560,y:160,wires:[['rx_tmd_influx'],['rx_tmd_format']]},
 {id:'rx_tmd_influx',type:'influxdb in',z,name:'Read 1-minute mean kW / kVAr for CEB meters',influxdb:'eef122fda5340dac',org:'Ruhanex',query:'',rawOutput:false,precision:'',retentionPolicy:'',x:990,y:140,wires:[['rx_tmd_format']]},
 {id:'rx_tmd_format',type:'function',z,name:'Maximum complete 15-minute combined kVA',func:`if(!msg.demandToday)return msg;\nif(msg.demandToday.period==='month')return (${formatMonthlyDemand.toString()})(msg);\nreturn (${formatTodayDemand.toString()})(msg);`,outputs:1,x:980,y:260,wires:[['rx_tmd_response']]},
 {id:'rx_tmd_response',type:'http response',z,name:'Return today demand',statusCode:'',headers:{},x:1340,y:220,wires:[]},
 {id:'rx_tmd_catch',type:'catch',z,name:'Today demand request errors',scope:['rx_tmd_prepare','rx_tmd_influx','rx_tmd_format'],uncaught:false,x:350,y:380,wires:[['rx_tmd_error']]},
 {id:'rx_tmd_error',type:'function',z,name:'Safe demand unavailable response',func:"node.warn('Today maximum demand failed at '+String(msg.error?.source?.name||'unknown'));msg.statusCode=503;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error:'Today maximum demand is temporarily unavailable.'};delete msg.demandToday;return msg;",outputs:1,x:790,y:380,wires:[['rx_tmd_response']]}];
const ids=new Set(nodes.map(n=>n.id));for(const n of nodes){if(n.func)new Function('msg','node',n.func);for(const w of n.wires||[])for(const id of w)assert(ids.has(id));}
const prepare=nodes.find(n=>n.id==='rx_tmd_prepare');
prepare.func=`const outputs=(${prepareTodayDemand.toString()})(msg);\nconst candidate=outputs[0]||outputs[1];\nif(candidate?.demandToday?.period==='month')return [null,(${readMonthlyDemandCache.toString()})(candidate,flow)];\nreturn outputs;`;
nodes.push(
 {id:'rx_md_tick',type:'inject',z,name:'Refresh monthly demand every 15 minutes',props:[],repeat:'900',once:true,onceDelay:20,x:240,y:520,wires:[['rx_md_begin']]},
 {id:'rx_md_begin',type:'function',z,name:'One background monthly job / no overlapping queries',initialize:"flow.set('cebMonthlyDemandJob',null);",func:`const claimed=(${claimMonthlyDemandJob.toString()})(msg,flow);\nif(!claimed[0])return [null,null,claimed[1]];\nconst prepared=(${prepareTodayDemand.toString()})(claimed[0],Date.now(),true);\nreturn [prepared[0],prepared[1],null];`,outputs:3,x:670,y:520,wires:[['rx_md_influx'],['rx_md_save'],['rx_md_debug']]},
 {id:'rx_md_influx',type:'influxdb in',z,name:'Background monthly combined 15-minute demand',influxdb:'eef122fda5340dac',org:'Ruhanex',query:'',rawOutput:false,precision:'',retentionPolicy:'',x:1100,y:520,wires:[['rx_md_save']]},
 {id:'rx_md_save',type:'function',z,name:'Save monthly maximum to flow context',func:`msg=(${formatMonthlyDemand.toString()})(msg);\nreturn (${saveMonthlyDemandCache.toString()})(msg,flow);`,outputs:1,x:1060,y:640,wires:[['rx_md_debug']]},
 {id:'rx_md_catch',type:'catch',z,name:'Monthly background refresh failed',scope:['rx_md_begin','rx_md_influx','rx_md_save'],uncaught:false,x:300,y:740,wires:[['rx_md_error']]},
 {id:'rx_md_error',type:'function',z,name:'Release job / retain previous cached monthly result',func:`return (${failMonthlyDemandJob.toString()})(msg,flow);`,outputs:1,x:760,y:740,wires:[['rx_md_debug']]},
 {id:'rx_md_debug',type:'debug',z,name:'Monthly demand cache refresh status',active:true,tosidebar:true,console:false,complete:'payload',targetType:'msg',x:1330,y:720,wires:[]}
);
const allIds=new Set(nodes.map(n=>n.id));for(const n of nodes){if(n.func)new Function('msg','node','flow',n.func);for(const w of n.wires||[])for(const id of w)assert(allIds.has(id));}
fs.writeFileSync(new URL('./today-maximum-demand.complete.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
const patch=nodes.filter(n=>n.id==='rx_tmd_prepare'||n.id.startsWith('rx_md_'));
fs.writeFileSync(new URL('./maximum-demand.today-month.patch.flow.json',import.meta.url),JSON.stringify([...patch,nodes.find(n=>n.id==='rx_tmd_format')],null,2)+'\n');
fs.writeFileSync(new URL('./maximum-demand.monthly-cache.patch.flow.json',import.meta.url),JSON.stringify(patch,null,2)+'\n');
console.log('Generated read-only today maximum demand API; no credentials or writes included.');
