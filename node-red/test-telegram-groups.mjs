import assert from 'node:assert/strict';
import {bridgeStep} from './build-telegram-ruhana-flow.mjs';
import {shiftReportStep,shiftReportTools} from './build-telegram-shift-summary-flow.mjs';
import {downtimeAlertStep,downtimeAlertTools} from './build-telegram-downtime-alerts-flow.mjs';
import {telegramGroupIds,telegramGroupQuestion} from './telegram-group-tools.mjs';
const vars={TELEGRAM_BOT_TOKEN:'123456:TEST_TOKEN',AI_CHAT_BEARER_TOKEN:'test-ai-secret',TELEGRAM_RUHANA_ENABLED:'true',TELEGRAM_BOT_USERNAME:'Ruhana_bot',TELEGRAM_APPROVED_GROUP_IDS:'-100999',SHIFT_REPORT_ENABLED:'true',DOWNTIME_ALERT_ENABLED:'true'};
const checkContextKey=k=>{assert(!/\.[^a-zA-Z0-9_$]/.test(k),'Invalid Node-RED property path: '+k);};
assert.throws(()=>checkContextKey('tgRuhana.last.group.-100999.9.42'));
const env={get:k=>vars[k]},values=new Map(),flow={get:k=>{checkContextKey(k);return values.get(k);},set:(k,v)=>{checkContextKey(k);return values.set(k,v);}};
const users={manager:{_id:'manager',role:'Manager',enabled:true,authVersion:1,accountGeneration:'generation'},supervisor:{_id:'supervisor',role:'Line Supervisor',enabled:true,authVersion:1,accountGeneration:'generation'}};
const registrations=new Map([['42',{_id:'42',approved:true,ruhanexUsername:'manager',ruhanexAccountGeneration:'generation',approvalRevision:'r1'}],['43',{_id:'43',approved:true,ruhanexUsername:'supervisor',ruhanexAccountGeneration:'generation',approvalRevision:'r2'}]]);
let now=1800000000000,index=1;
const group=(sender=42,text='@Ruhana_bot How is Keda 2?',chat=-100999)=>({update_id:index++,message:{message_id:index,chat:{id:chat,type:'supergroup'},from:{id:sender,is_bot:false,first_name:'Test'},text,entities:[{type:'mention',offset:0,length:11}],date:now/1000,is_topic_message:true,message_thread_id:9}});
let mutateDuringAnswer=null;
function runBatch(updates){
 const sent=[],ai=[];
 let out=bridgeStep({_msgid:'batch-'+index++},env,flow,now);
 for(let count=0;count<200;count++){
  if(!out)return {sent,ai};
  const [telegram,model,db,done]=out;
  if(done)return {sent,ai,done};
  const msg=telegram||model||db;
  if(telegram){
   if(msg.tg.stage==='polled')msg.payload={ok:true,result:updates};
   else {sent.push(JSON.parse(msg.payload));msg.payload={ok:true,result:{message_id:100}};}
   msg.statusCode=200;
  }else if(model){ai.push({body:JSON.parse(msg.payload),headers:{...msg.headers}});if(mutateDuringAnswer)mutateDuringAnswer();msg.payload={success:true,answer:'Saved production totals are available.'};msg.statusCode=200;
  }else{
   const args=msg.payload;
   if(msg.tgDb==='telegram.updateOne'){
    const id=args[0]._id;registrations.set(id,{...args[1].$setOnInsert,...registrations.get(id),...args[1].$set,_id:id});msg.payload={acknowledged:true};
   }else if(msg.tgDb==='telegram.findOne')msg.payload=registrations.get(args[0]._id)||null;
   else if(msg.tgDb==='users.findOne')msg.payload=users[args[0]._id]||null;
   else throw Error(msg.tgDb);
  }
  out=bridgeStep(msg,env,flow,now);
 }
 throw Error('State loop');
}
// No private conversation content may be forwarded into a group question.
values.set('tgRuhana.history.user_42',{until:now+100000,account:{username:'manager',role:'Manager',generation:'generation',version:1,approvalRevision:'r1'},messages:[{role:'user',content:'PRIVATE DATA'}]});
let result=runBatch([group()]);
assert.equal(result.ai.length,1);assert.deepEqual(result.ai[0].body.history,[]);
assert.equal(result.ai[0].headers['X-Ruhanex-Role'],'Manager');
assert.equal(result.sent[0].chat_id,'-100999');assert.equal(result.sent[0].message_thread_id,9);assert.equal(result.sent[0].reply_parameters.allow_sending_without_reply,false);
assert(values.has('tgRuhana.history.group_gn100999_topic_9_user_42'));
now+=11000;result=runBatch([group()]);assert.equal(result.ai[0].body.history.length,2);
now+=11000;result=runBatch([group(43)]);assert.equal(result.ai.length,0);assert.equal(result.sent.length,0);
result=runBatch([group(44)]);assert.equal(result.ai.length,0);assert.equal(result.sent.length,0);assert.equal(registrations.get('44').approved,false);
result=runBatch([group(42,'Normal group discussion')]);assert.equal(result.ai.length,0);assert.equal(result.sent.length,0);
result=runBatch([group(42,'@Ruhana_bot question',-100888)]);assert.equal(result.ai.length,0);
const anonymous=group();anonymous.message.sender_chat={id:-100999};result=runBatch([anonymous]);assert.equal(result.ai.length,0);
const bot=group();bot.message.from.is_bot=true;result=runBatch([bot]);assert.equal(result.ai.length,0);
const otherMention=group(42,'@AnotherBot question');assert.equal(telegramGroupQuestion(otherMention.message,env),null);
const command=group(42,'/help@Ruhana_bot');command.message.entities=[{type:'bot_command',offset:0,length:16}];assert.equal(telegramGroupQuestion(command.message,env).question,'/help');
now+=11000;mutateDuringAnswer=()=>{registrations.get('42').approved=false;};result=runBatch([group()]);assert.equal(result.ai.length,1);assert.equal(result.sent.length,0);registrations.get('42').approved=true;
now+=11000;mutateDuringAnswer=()=>{vars.TELEGRAM_APPROVED_GROUP_IDS='';};result=runBatch([group()]);assert.equal(result.ai.length,1);assert.equal(result.sent.length,0);mutateDuringAnswer=null;vars.TELEGRAM_APPROVED_GROUP_IDS='-100999';
const report={shiftReport:{stage:'recipients',key:'test',parts:['summary'],shiftDate:'2026-11-21',shift:'06-14'},payload:[]};
let out=shiftReportStep(report,env,flow,shiftReportTools(),now);assert.deepEqual(out[0].payload[1].$setOnInsert.recipients,[{_id:'-100999',group:true}]);
const reportSend=()=>({shiftReport:{stage:'approval',key:'test',target:{_id:'-100999',group:true},report:{parts:['Summary']},part:0},payload:null});
out=shiftReportStep(reportSend(),env,flow,shiftReportTools(),now);assert.equal(JSON.parse(out[1].payload).chat_id,'-100999');
vars.TELEGRAM_GROUP_ONLY='true';
const privateReport=reportSend();privateReport.shiftReport.target={_id:'42'};
out=shiftReportStep(privateReport,env,flow,shiftReportTools(),now);assert.equal(out[1],null);assert.equal(out[0].shiftReport.stage,'checkpoint');
out=shiftReportStep(reportSend(),env,flow,shiftReportTools(),now);assert.equal(JSON.parse(out[1].payload).chat_id,'-100999');
const downtime={dt:{id:'test',stage:'recipients',eventKey:'test',text:'Downtime',device:{device:'RX-CNT-1'},episode:{start:now-1800000},bucket:1},payload:[]};
out=downtimeAlertStep(downtime,env,flow,downtimeAlertTools(),now);assert.deepEqual(out[0].payload[1].$setOnInsert.recipients,[{_id:'-100999',group:true}]);
const downtimeSend=()=>({dt:{id:'test',stage:'approval',eventKey:'test',target:{_id:'-100999',group:true},delivery:{text:'Downtime'}},payload:null});
out=downtimeAlertStep(downtimeSend(),env,flow,downtimeAlertTools(),now);assert.equal(JSON.parse(out[1].payload).chat_id,'-100999');
vars.TELEGRAM_APPROVED_GROUP_IDS='';assert.equal(shiftReportStep(reportSend(),env,flow,shiftReportTools(),now)[1],null);assert.equal(downtimeAlertStep(downtimeSend(),env,flow,downtimeAlertTools(),now)[1],null);
vars.TELEGRAM_APPROVED_GROUP_IDS='-100999,invalid';assert.deepEqual(telegramGroupIds(env),[]);
console.log('PASS: approved groups, exact mentions/commands, Admin/Manager identity, supervisor/unapproved/anonymous/bot silence, private/group history isolation, topic/reply routing, user/group revocation, alert/report recipients and send-time approval. No live messages sent.');
