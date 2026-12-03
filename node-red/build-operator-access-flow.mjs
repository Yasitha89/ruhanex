import fs from 'node:fs';
import {operatorLines,authorizeOperator,operatorWriteGuard} from './operator-access.mjs';
import {prepareDowntimeAudit,captureDowntimeBefore} from './downtime-audit.mjs';
import {patchOperatorUsername} from './operator-username-patch.mjs';
const directory=new URL('./',import.meta.url),patch=new Map();
const filename='user-auth-vapid.flow.json';
const nodes=JSON.parse(fs.readFileSync(new URL(filename,directory),'utf8'));
for(const n of nodes.filter(n=>n.type==='function'&&n.func.includes('async function authStep'))){
  n.func=n.func.replace(/const roles = \[[^\n]+\];/,"const roles = ['Admin', 'Manager', 'Engineer', 'Line Supervisor', 'Glaze Operator', 'Kiln Operator', 'Keda Operator'];");
  if(!n.func.includes('function operatorLines'))n.func=operatorLines.toString()+'\n'+authorizeOperator.toString()+'\n'+n.func;
  if(!n.func.includes('if (operatorLines(account.role))'))n.func=n.func.replace("      if (!allowed) return fail(403,", "      if (operatorLines(account.role)) allowed = authorizeOperator(account.role,String(msg.req.headers['x-original-uri']||''),method,account._id);\n      if (!allowed) return fail(403,");
  Object.assign(n,patchOperatorUsername(n));
  patch.set(n.id,n);
}
fs.writeFileSync(new URL(filename,directory),JSON.stringify(nodes,null,2)+'\n');
for(const filename of ['separated-production-apis.complete.flow.json','production-quality-api.flow.json','quality-trend-api.flow.json','design-grades.flow.json']){
 const nodes=JSON.parse(fs.readFileSync(new URL(filename,directory),'utf8'));
 for(const n of nodes.filter(n=>n.type==='function')){
  if(/Sign in to view (production quality|quality)/.test(n.func)){
   if(!n.func.includes("'Keda Operator'"))n.func=n.func.replace(/(['"]Engineer['"])(\s*,)/g,"$1,'Keda Operator'$2");
   patch.set(n.id,n);
  }
  if(n.func.includes('Administrator access required to edit the grade catalogue.')){
   n.func=n.func.replace("['Manager','Line Supervisor','JE']","['Manager','Line Supervisor','JE','Keda Operator']");patch.set(n.id,n);
  }
 }
 fs.writeFileSync(new URL(filename,directory),JSON.stringify(nodes,null,2)+'\n');
}
const sub='rx_operator_write_scope';
const guard=[{id:sub,type:'subflow',name:'Enforce operator line write scope',info:'Insert directly after each production mutation HTTP In. Output 1 to existing validator, output 2 to HTTP response. Checks trusted role, query/body line and stored downtime owner.',in:[{x:40,y:80,wires:[{id:'rx_op_guard_fn'}]}],out:[{x:780,y:50,wires:[{id:'rx_op_guard_fn',port:0}]},{x:780,y:150,wires:[{id:'rx_op_guard_fn',port:2}]}],env:[]},
 {id:'rx_op_guard_fn',z:sub,type:'function',name:'Check role group and original downtime owner',func:`${operatorLines.toString()}\nreturn (${operatorWriteGuard.toString()})(msg,global);`,outputs:3,x:300,y:80,wires:[[],['rx_op_guard_read'],[]]},
 {id:'rx_op_guard_read',z:sub,type:'mongodb4',name:'Read selected downtime owner',clientNode:'8120871193b8f276',mode:'collection',collection:'stoppages',operation:'findOne',output:'toArray',maxTimeMS:'15000',handleDocId:false,x:580,y:80,wires:[['rx_op_guard_fn']]},
 {id:'rx_op_guard_catch',z:sub,type:'catch',name:'Scope lookup failed',scope:['rx_op_guard_fn','rx_op_guard_read'],uncaught:false,x:250,y:220,wires:[['rx_op_guard_error']]},
 {id:'rx_op_guard_error',z:sub,type:'function',name:'Fail closed',func:"msg.statusCode=503;msg.payload={success:false,error:'Cannot verify operator line access.'};return msg;",outputs:1,x:560,y:220,wires:[]}];
guard[0].out[1].wires.push({id:'rx_op_guard_error',port:0});
for(const n of [...patch.values(),...guard].filter(n=>n.type==='function'))new Function('msg','global','flow','context','env','Buffer','node','RED',n.func);
fs.writeFileSync(new URL('./operator-access-permissions.patch.flow.json',directory),JSON.stringify([...patch.values()],null,2)+'\n');
fs.writeFileSync(new URL('./operator-line-write-guard.flow.json',directory),JSON.stringify(guard,null,2)+'\n');
const design=JSON.parse(fs.readFileSync(new URL('./keda-design-grade-change.complete.flow.json',directory),'utf8'));
fs.writeFileSync(new URL('./operator-design-grade-save.patch.flow.json',directory),JSON.stringify(design.filter(n=>n.id==='rx_dgc_step'),null,2)+'\n');
const audit=JSON.parse(fs.readFileSync(new URL('./downtime-audit.add-on.flow.json',directory),'utf8'));
for(const [id,fn]of [['rx_da_prepare',prepareDowntimeAudit],['rx_da_before',captureDowntimeBefore]])audit.find(n=>n.id===id).func=`return (${fn.toString()})(msg);`;
fs.writeFileSync(new URL('./operator-downtime-audit.patch.flow.json',directory),JSON.stringify(audit.filter(n=>['rx_da_prepare','rx_da_before'].includes(n.id)),null,2)+'\n');
console.log('Generated operator auth / quality permissions and mandatory production write scope guard.');
