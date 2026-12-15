import fs from 'node:fs';
import assert from 'node:assert/strict';
import {designsReportTools} from './designs-report-runtime.mjs';
const z='rx_designs_report_tab';
const fn=(id,name,func,wires,x,y)=>({id,type:'function',z,name,func,outputs:wires.length,wires,x,y});
const nodes=[{id:z,type:'tab',label:'Monthly Designs Report',info:'Read-only saved completed shifts. Admin/Manager. See designs-report.README.md.'},
  {id:'rx_designs_http',type:'http in',z,name:'GET monthly designs report',method:'get',url:'/api/reports/designs',x:200,y:140,wires:[['rx_designs_prepare']]},
  fn('rx_designs_prepare','Authorize / validate month',`return (${designsReportTools.toString()})().prepare(msg);`,[['rx_designs_read'],['rx_designs_response']],480,140),
  {id:'rx_designs_read',type:'mongodb4',z,name:'Read saved monthly shift designs / quality',clientNode:'8120871193b8f276',mode:'collection',collection:'shifts',operation:'find',output:'toArray',maxTimeMS:'15000',handleDocId:false,x:850,y:140,wires:[['rx_designs_format']]},
  fn('rx_designs_format','Group size/design production / weighted quality',`return (${designsReportTools.toString()})().format(msg);`,[['rx_designs_response']],1220,140),
  {id:'rx_designs_response',type:'http response',z,name:'Return Designs Report',statusCode:'',headers:{},x:1560,y:140,wires:[]},
  {id:'rx_designs_catch',type:'catch',z,name:'Designs Report errors',scope:['rx_designs_prepare','rx_designs_read','rx_designs_format'],uncaught:false,x:440,y:280,wires:[['rx_designs_error']]},
  fn('rx_designs_error','Safe report unavailable response',"node.warn('Designs Report failed at '+String(msg.error?.source?.name||'unknown'));msg.statusCode=503;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error:'Designs Report is temporarily unavailable.'};delete msg.designsReport;return msg;",[['rx_designs_response']],920,280)];
const ids=new Set(nodes.map(n=>n.id));for(const n of nodes){if(n.func)new Function('msg','node',n.func);for(const output of n.wires||[])for(const id of output)assert(ids.has(id));}
fs.writeFileSync(new URL('./designs-report.complete.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
console.log('Generated read-only GET /api/reports/designs. One Mongo read; existing client reused.');
