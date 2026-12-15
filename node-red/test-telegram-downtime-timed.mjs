import fs from 'node:fs';
import assert from 'node:assert/strict';
import {timedDowntimePolicy,timedDowntimeHumanText,timedDowntimeSuppressed} from './telegram-downtime-timed.mjs';
const patch=JSON.parse(fs.readFileSync(new URL('./telegram-downtime-timed.patch.flow.json',import.meta.url)));
assert.equal(patch.length,1);assert.equal(patch[0].id,'6e21f2fc94fce42a');assert.equal(patch[0].outputs,4);
const original=JSON.parse(fs.readFileSync(new URL('./telegram-ai-downtime-group.attached.patch.flow.json',import.meta.url)))[0];
assert.deepEqual(patch[0].wires,original.wires);
assert(patch[0].func.includes("!['Admin'].includes(user.role)"));
const run=new Function('msg','env','flow','global','node','Date',patch[0].func);
const MIN=60000,start=Date.parse('2026-12-15T08:00:00+05:30');
function harness(line='Glaze Line 1',reason='GEAR_BOX motor fault'){
  let now=start,serial=0,failTelegram=false,failAi=false;
  const vars={DOWNTIME_ALERT_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123:test',TELEGRAM_APPROVED_GROUP_IDS:'-10042',TELEGRAM_GROUP_ONLY:'true',OPENAI_API_KEY:'mock-key',OPENAI_MODEL:'mock-model'};
  const context=new Map(),episodes=new Map(),events=new Map(),requests=[],delivered=[],errors=[],drafts=[];
  let stop={device:'counter',stopStart_ts:start,stopStop_ts:null,reason,downtimeCode:'MECHANICAL_FAULT',downtimeType:'unplanned'};
  let previous=[];
  const env={get:k=>vars[k]},flow={get:k=>context.get(k),set:(k,v)=>context.set(k,v)};
  class ClockDate extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  function matches(doc,query){return Object.entries(query).every(([key,value])=>{
    if(value&&typeof value==='object'&&!(value instanceof Date)){
      if('$ne' in value)return doc[key]!==value.$ne;
      if('$lte' in value)return +new Date(doc[key])<=+new Date(value.$lte);
    }
    return doc[key]===value;
  });}
  function update(collection,args){const [query,change,options]=args;let doc=collection.get(query._id),inserted=false;
    if(!doc&&options?.upsert){doc={_id:query._id};collection.set(query._id,doc);inserted=true;}
    if(!doc||!matches(doc,query))return {acknowledged:true,matchedCount:0};
    if(inserted)Object.assign(doc,structuredClone(change.$setOnInsert||{}));
    for(const [key,value] of Object.entries(change.$set||{})){
      if(key.startsWith('processed.')){doc.processed??={};doc.processed[key.slice(10)]=value;}
      else doc[key]=structuredClone(value);
    }
    return {acknowledged:true,matchedCount:1};
  }
  function poll(minutes){now=start+minutes*MIN;
    const device={device:'counter',line,status:stop.stopStop_ts==null?'Stopped':'Running',event:stop.stopStop_ts==null?stop.stopStart_ts:stop.stopStop_ts,pending:false};
    let msg={_msgid:'poll-'+(++serial),downtimeSnapshot:{at:now,devices:[device]}};
    for(let guard=0;guard<120;guard++){
      const outputs=run(msg,env,flow,{get:()=>({})},{send(){},status(){},error:(text)=>errors.push(text)},ClockDate);
      if(!outputs)return;
      if(outputs[0]){
        msg=outputs[0];requests.push(msg.dtDb);
        if(msg.dtDb==='stops.find')msg.payload=structuredClone([stop,...previous]);
        else if(msg.dtDb==='episodes.findOne')msg.payload=structuredClone(episodes.get(msg.payload[0]._id)||null);
        else if(msg.dtDb==='events.findOne')msg.payload=structuredClone(events.get(msg.payload[0]._id)||null);
        else if(msg.dtDb==='episodes.updateOne')msg.payload=update(episodes,msg.payload);
        else if(msg.dtDb==='events.updateOne')msg.payload=update(events,msg.payload);
        else if(msg.dtDb==='telegram.find')msg.payload=[];
        else if(msg.dtDb==='telegram.findOne')msg.payload=null;
        else throw Error('Unexpected mocked operation '+msg.dtDb);
      }else if(outputs[1]){
        msg=outputs[1];const body=JSON.parse(msg.payload);assert.equal(body.chat_id,'-10042');delivered.push({at:now,text:body.text,failed:failTelegram});
        msg.statusCode=failTelegram?500:200;msg.payload=failTelegram?{ok:false}:{ok:true};
      }else if(outputs[3]){
        msg=outputs[3];assert.equal(msg.dt.stage,'draft','AI must only draft, never decide eligibility');
        const facts=JSON.parse(msg.payload.input);drafts.push(facts);
        assert(msg.payload.instructions.includes('grammatical natural English'));
        msg.statusCode=failAi?503:200;msg.payload=failAi?{}:{status:'completed',output:[{content:[{type:'output_text',text:timedDowntimeHumanText(facts)}]}]};
      }else return;
    }
    throw Error('Unexpected state-machine loop');
  }
  return {vars,episodes,events,requests,delivered,errors,drafts,poll,
    close(minutes){stop.stopStop_ts=start+minutes*MIN;},reason(value){stop.reason=value;},
    split(minutes){previous.push({...stop,stopStop_ts:start+minutes*MIN});stop={...stop,stopStart_ts:start+minutes*MIN};},
    failTelegram(value){failTelegram=value;},failAi(value){failAi=value;},resetContext(){context.clear();}};
}
for(const reason of ['GEAR_BOX motor fault','']){
  const h=harness('Glaze Line 1',reason);h.vars.AI_DOWNTIME_SUPPRESS_REASONS='No tiles';
  h.poll(44);assert.equal(h.delivered.length,0);h.poll(45);assert.equal(h.delivered.length,1);assert.equal(h.drafts[0].downtimeCode,'MECHANICAL_FAULT');
  h.reason('Operator changed the reason');h.poll(50);assert.equal(h.delivered.length,1);
  h.poll(74);assert.equal(h.delivered.length,1);h.poll(75);assert.equal(h.delivered.length,2);assert.equal(h.drafts[1].notificationKind,'follow-up');
  h.close(80);h.poll(81);assert.equal(h.delivered.length,3);assert.equal(h.drafts[2].notificationKind,'recovery');assert.equal(h.drafts[2].downtimeMinutes,80);
  h.poll(82);assert.equal(h.delivered.length,3);assert.equal(h.errors.length,0);
}
const custom=harness();custom.vars.DOWNTIME_ALERT_MINUTES='60';custom.vars.DOWNTIME_ALERT_REPEAT_MINUTES='20';custom.poll(45);assert.equal(custom.delivered.length,0);custom.poll(60);custom.poll(79);assert.equal(custom.delivered.length,1);custom.poll(80);assert.equal(custom.delivered.length,2);
const kiln=harness('Kiln 1');kiln.poll(200);assert.equal(kiln.delivered.length,0);assert.equal(kiln.requests.length,0);
kiln.vars.DOWNTIME_ALERT_KILN_ENABLED='true';kiln.vars.DOWNTIME_ALERT_KILN_MINUTES='240';kiln.poll(239);assert.equal(kiln.delivered.length,0);kiln.poll(240);assert.equal(kiln.delivered.length,1);
const offline=harness();offline.vars.OPENAI_API_KEY='';offline.poll(45);assert.equal(offline.delivered.length,1);assert.equal(offline.drafts.length,0);assert(offline.delivered[0].text.includes('gear box motor fault'));
const aiError=harness();aiError.failAi(true);aiError.poll(45);assert.equal(aiError.delivered.length,1);
const retry=harness();retry.failTelegram(true);retry.poll(45);assert.equal(retry.delivered.length,1);retry.failTelegram(false);retry.poll(46);assert.equal(retry.delivered.length,1);retry.resetContext();retry.poll(51);assert.equal(retry.delivered.length,2);retry.poll(80);assert.equal(retry.delivered.length,2);retry.poll(81);assert.equal(retry.delivered.length,3);
const closed=harness();closed.close(50);closed.poll(51);assert.equal(closed.delivered.length,1);assert.equal(closed.drafts[0].notificationKind,'recovery');
const brief=harness();brief.close(20);brief.poll(21);assert.equal(brief.delivered.length,0);
const crossing=harness();crossing.poll(345);assert.equal(crossing.delivered.length,1);crossing.split(360);crossing.poll(365);assert.equal(crossing.delivered.length,1);crossing.poll(375);assert.equal(crossing.delivered.length,2);assert.equal(crossing.drafts[1].downtimeMinutes,375);
const invalid=harness();invalid.vars.DOWNTIME_ALERT_MINUTES='bad';invalid.poll(45);assert.equal(invalid.delivered.length,0);assert(invalid.errors.length>0);
for(const reason of ['No Tiles',' NO   TILES. ','no_tiles','no-tiles']){
  const suppressed=harness('Glaze Line 1',reason);suppressed.vars.AI_DOWNTIME_SUPPRESS_REASONS='No Tiles';
  suppressed.poll(45);suppressed.poll(75);assert.equal(suppressed.delivered.length,0);assert.equal(suppressed.drafts.length,0);
  suppressed.close(80);suppressed.poll(81);assert.equal(suppressed.delivered.length,0);assert.equal(suppressed.errors.length,0);
}
const initialSuppressed=harness('Keda 2','No Tiles');initialSuppressed.poll(45);initialSuppressed.reason('Motor fault');initialSuppressed.poll(50);assert.equal(initialSuppressed.delivered.length,1);assert.equal(initialSuppressed.drafts[0].reason,'Motor fault');
const newlySuppressed=harness();newlySuppressed.poll(45);newlySuppressed.reason('No Tiles');newlySuppressed.poll(75);assert.equal(newlySuppressed.delivered.length,1);newlySuppressed.close(80);newlySuppressed.poll(81);assert.equal(newlySuppressed.delivered.length,1);
const cancelled=harness();cancelled.failTelegram(true);cancelled.poll(45);cancelled.reason('No Tiles');cancelled.failTelegram(false);cancelled.poll(51);assert.equal(cancelled.delivered.length,1);cancelled.reason('Different motor fault');cancelled.poll(52);assert.equal(cancelled.delivered.length,2);assert.equal(cancelled.drafts.at(-1).reason,'Different motor fault');
const carried=harness('Glaze Line 1','No Tiles');carried.poll(345);carried.split(360);carried.reason('');carried.poll(375);carried.poll(376);assert.equal(carried.delivered.length,0);carried.close(380);carried.poll(381);assert.equal(carried.delivered.length,0);
const suppressedClosure=harness('Glaze Line 1','No Tiles');suppressedClosure.close(50);suppressedClosure.poll(51);assert.equal(suppressedClosure.delivered.length,0);
const kilnSuppressed=harness('Kiln 1','No Tiles');kilnSuppressed.vars.DOWNTIME_ALERT_KILN_ENABLED='true';kilnSuppressed.poll(100);assert.equal(kilnSuppressed.delivered.length,0);
const customSuppressed=harness('Glaze Line 1','Planned cleaning');customSuppressed.vars.AI_DOWNTIME_SUPPRESS_REASONS='No Tiles,Planned cleaning';customSuppressed.poll(45);assert.equal(customSuppressed.delivered.length,0);
const disabledSuppression=harness('Glaze Line 1','No Tiles');disabledSuppression.vars.AI_DOWNTIME_SUPPRESS_REASONS='';disabledSuppression.poll(45);assert.equal(disabledSuppression.delivered.length,1);
assert.equal(timedDowntimeSuppressed({get:()=>undefined},'No Tiles'),true);
assert.equal(timedDowntimeSuppressed({get:()=>undefined},'No Tiles because of a motor fault'),false);
const naturalMessage=timedDowntimeHumanText({line:'Glaze Line 3',notificationKind:'first alert',reason:'belt tightning and adjustments on the turner',downtimeMinutes:6,downtimeCodeLabel:'mechanical'});
assert.equal(naturalMessage,'Glaze Line 3 has stopped for belt tightening and adjustments on the turner. Current downtime is 6 minutes.');
assert(!/recorded|categorized|logged under/i.test(naturalMessage));
assert(timedDowntimeHumanText({line:'Keda 2',notificationKind:'follow-up',reason:'motor fault',downtimeMinutes:75}).startsWith('Keda 2 is still stopped for motor fault. Current downtime is 75 minutes.'));
assert(patch[0].func.includes('Never use administrative phrases'));
assert.equal(timedDowntimePolicy({get:()=>undefined},'Kiln 2').enabled,false);
assert.equal(timedDowntimePolicy({get:()=>undefined},'Glaze Line 1').thresholdMinutes,45);
console.log('PASS: classified/unclassified/suppressed reasons, configurable thresholds/repeats, kiln opt-out, closure, no early duplicates, persisted retry/resume, shift crossing, AI-only wording/fallback and original wiring. Mocked database/HTTP only; no live messages.');
