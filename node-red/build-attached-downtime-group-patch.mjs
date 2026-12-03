import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {telegramGroupIds} from './telegram-group-tools.mjs';
import {nodes as shiftNodes} from './build-telegram-shift-summary-flow.mjs';
const source=process.argv[2];
if(!source)throw Error('Pass the attached downtime flow JSON path.');
const original=JSON.parse(readFileSync(source,'utf8')).find(n=>n.id==='6e21f2fc94fce42a');
if(!original||original.type!=='function')throw Error('Expected attached alert function not found.');
const node=structuredClone(original);
const replace=(from,to)=>{
  if(!node.func.includes(from)||node.func.indexOf(from)!==node.func.lastIndexOf(from))throw Error('Expected one matching block: '+from.slice(0,70));
  node.func=node.func.replace(from,to);
};
replace('const tools =',telegramGroupIds.toString()+'\nconst tools =');
replace("return db('telegram.findOne', [{\n          _id: s.target._id, approved: true, ruhanexUsername: s.target.ruhanexUsername,\n          approvalRevision: s.target.approvalRevision\n        }], 'approval');","return db('telegram.findOne', [s.target.group === true ? { _id: s.target._id } : {\n          _id: s.target._id, approved: true, ruhanexUsername: s.target.ruhanexUsername,\n          approvalRevision: s.target.approvalRevision\n        }], 'approval');");
replace("      return db('events.updateOne', [{ _id: s.eventKey }, {\n", "      recipients.push(...telegramGroupIds(env).map(_id => ({ _id, group: true })));\n      return db('events.updateOne', [{ _id: s.eventKey }, {\n");
replace("    if (s.stage === 'approval') {\n",`    const sendGroupAlert = () => {
      if (!active()) return finish(false, 'Runtime status changed during delivery.');
      msg.method = 'POST'; msg.url = \`https://api.telegram.org/bot\${token}/sendMessage\`;
      msg.headers = { 'Content-Type': 'application/json' }; msg.requestTimeout = 15000;
      msg.payload = JSON.stringify({ chat_id: s.target._id, text: s.delivery.text });
      s.stage = 'sent'; return [null, msg, null];
    };
    if (s.stage === 'approval') {
      if (s.target.group !== true && String(env.get('TELEGRAM_GROUP_ONLY')).toLowerCase() === 'true') return checkpoint();
      if (s.target.group === true) {
        if (!telegramGroupIds(env).includes(s.target._id)) return checkpoint();
        return sendGroupAlert();
      }
`);
const execute=new Function('msg','env','flow','global','node',node.func);
const now=Date.now(),values=new Map([['telegramDowntimeAlertLock',{id:'test',until:now+60000}],['aiLatestDowntimeSnapshot',{at:now,devices:[{device:'counter',status:'Stopped',event:1}]}]]);
const flow={get:k=>values.get(k),set:(k,v)=>values.set(k,v)};
const vars={TELEGRAM_BOT_TOKEN:'123:test',TELEGRAM_APPROVED_GROUP_IDS:'-100999'};
const env={get:k=>vars[k]},stub={send(){},status(){},error(){throw Error('Unexpected function exception');}};
const message=stage=>({dt:{id:'test',stage,eventKey:'event',device:{device:'counter',status:'Stopped',event:1},episode:{start:now-1800000},bucket:1,target:{_id:'-100999',group:true},delivery:{text:'Existing AI alert',recipients:[{_id:'-100999',group:true}],processed:{}},recipientIndex:0},payload:stage==='recipients'?[]:null});
let result=execute(message('recipients'),env,flow,{},stub);
assert.deepEqual(result[0].payload[1].$setOnInsert.recipients,[{_id:'-100999',group:true}]);
result=execute(message('approval'),env,flow,{},stub);
assert.equal(JSON.parse(result[1].payload).chat_id,'-100999');
assert.equal(JSON.parse(result[1].payload).text,'Existing AI alert');
vars.TELEGRAM_GROUP_ONLY='true';
const privateMessage=message('approval');privateMessage.dt.target={_id:'42',ruhanexUsername:'admin'};
result=execute(privateMessage,env,flow,{},stub);assert.equal(result[1],null);assert.equal(result[0].dt.stage,'checkpoint');
result=execute(message('approval'),env,flow,{},stub);assert.equal(JSON.parse(result[1].payload).chat_id,'-100999');
vars.TELEGRAM_APPROVED_GROUP_IDS='';
result=execute(message('approval'),env,flow,{},stub);
assert.equal(result[1],null);assert.equal(result[0].dt.stage,'checkpoint');
vars.TELEGRAM_APPROVED_GROUP_IDS='-100999';
values.set('aiLatestDowntimeSnapshot',{at:now,devices:[{device:'counter',status:'Running',event:2}]});
result=execute(message('approval'),env,flow,{},stub);assert.equal(result[1],null);
assert(node.func.includes("!['Admin'].includes(user.role)"),'Existing private recipient restriction changed');
assert.deepEqual(node.wires,original.wires);
writeFileSync(new URL('./telegram-ai-downtime-group.attached.patch.flow.json',import.meta.url),JSON.stringify([node],null,2)+'\n');
writeFileSync(new URL('./telegram-group-only-notifications.patch.flow.json',import.meta.url),JSON.stringify([node,shiftNodes.find(n=>n.id==='rx_shift_report_step')],null,2)+'\n');
writeFileSync(new URL('./telegram-group-only-shift-summary.patch.flow.json',import.meta.url),JSON.stringify([shiftNodes.find(n=>n.id==='rx_shift_report_step')],null,2)+'\n');
console.log('PASS: group recipients, approved delivery, revoked approval, runtime-change guard, original private role rule and wiring preserved. Exported one function; no credentials or live messages.');
