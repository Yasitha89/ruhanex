import fs from 'node:fs';
import assert from 'node:assert/strict';
import {timedDowntimePolicy,timedDowntimeHumanText,timedDowntimeSuppressed} from './telegram-downtime-timed.mjs';

if(!process.argv[2])throw Error('Supply the attached sender Function text.');
let source=fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const originals=JSON.parse(fs.readFileSync(new URL('./telegram-ai-downtime-group.attached.patch.flow.json',import.meta.url),'utf8'));
const original=originals.find(n=>n.id==='6e21f2fc94fce42a');assert(original?.outputs===4);
const replace=(before,after)=>{assert(source.includes(before),'Missing source block: '+before.slice(0,90));assert.equal(source.indexOf(before),source.lastIndexOf(before),'Ambiguous source block');source=source.replace(before,after);};
const section=(start,end,replacement)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a,'Missing section boundaries');source=source.slice(0,a)+replacement+source.slice(b);};

replace('const tools =',timedDowntimePolicy.toString()+'\n'+timedDowntimeHumanText.toString()+'\n'+timedDowntimeSuppressed.toString()+'\nconst tools =');
replace('        if (s.device.pending) continue;',`        if (s.device.pending) continue;
        if (!timedDowntimePolicy(env,s.device.line).enabled) {trace('kiln-alerts-disabled');continue;}`);
replace('      return latest && now - snapshot.at <= 60000 && !latest.pending &&',`      return String(env.get('DOWNTIME_ALERT_ENABLED')).toLowerCase()==='true' &&
        timedDowntimePolicy(env,s.device.line).enabled && latest && now - snapshot.at <= 60000 && !latest.pending &&`);
replace("      reason: read(env.get('AI_DOWNTIME_REASON_FIELDS'), row),", "      reason: read(env.get('AI_DOWNTIME_REASON_FIELDS')||'reason,downtimeReason', row),\n      code: read(env.get('AI_DOWNTIME_CODE_FIELDS')||'downtimeCode', row),");
replace("      code: read(env.get('AI_DOWNTIME_CODE_FIELDS')||'downtimeCode', row),", "      code: read(env.get('AI_DOWNTIME_CODE_FIELDS')||'downtimeCode', row),\n      codeLabel: read(env.get('AI_DOWNTIME_CODE_LABEL_FIELDS')||'downtimeCodeDescription,downtimeDescription', row),");
replace("      type: read(env.get('AI_DOWNTIME_TYPE_FIELDS'), row),", "      type: read(env.get('AI_DOWNTIME_TYPE_FIELDS')||'downtimeType', row),");
replace("      machine: read(env.get('AI_DOWNTIME_MACHINE_FIELDS'), row),", "      machine: read(env.get('AI_DOWNTIME_MACHINE_FIELDS')||'machine,machineCode', row),");
replace('      const saved = msg.payload;',`      const saved = msg.payload;
      s.savedEpisode=saved;
      const policy=timedDowntimePolicy(env,s.device.line);
      if(!policy.enabled)return next();`);
replace('        if (!saved?.alertSent) {',`        const closedMinutes=(s.episode.end-s.episode.start)/60000;
        if (!saved?.alertSent && closedMinutes<policy.thresholdMinutes) {`);
replace('        const closedMinutes=(s.episode.end-s.episode.start)/60000;',`        const latestReason=readStoppage(s.episode.newest).reason||saved?.aiEvidence?.reason||'';
        if(timedDowntimeSuppressed(env,latestReason)){
          trace('closure-suppressed-by-configured-reason');
          return db('episodes.updateOne',[{_id:s.episodeKey},{$set:{recovered:true,recoveryTime:s.episode.end,aiPending:null,nextReviewAt:null,aiDecision:'suppress',suppressionActive:true,updatedAt:new Date(now)},$setOnInsert:{device:s.device.device,start:s.episode.start}},{upsert:true}],'recorded');
        }
        const closedMinutes=(s.episode.end-s.episode.start)/60000;`);
replace('        type: carried ? prior.type : recorded.type,','        type: carried ? prior.type : recorded.type,\n        code: carried ? prior.code||\'\' : recorded.code,');
replace("        code: carried ? prior.code||'' : recorded.code,", "        code: carried ? prior.code||'' : recorded.code,\n        codeLabel: carried ? prior.codeLabel||'' : recorded.codeLabel,");
section('      const fingerprint = JSON.stringify(evidence);','    function recordDecision',`      const fingerprint=JSON.stringify(evidence);
      const inheritedSuppression=!evidence.reason&&carry&&saved?.suppressionActive&&(!recorded.code||recorded.code===prior.code);
      if(inheritedSuppression){evidence.reason=prior.reason;evidence.carried=true;}
      const evidenceFingerprint=inheritedSuppression?JSON.stringify(evidence):fingerprint;
      if(timedDowntimeSuppressed(env,evidence.reason)){
        trace('suppressed-by-configured-reason');
        if(saved?.suppressionActive&&saved.aiFingerprint===evidenceFingerprint&&!saved.aiPending)return next();
        return db('episodes.updateOne',[{_id:s.episodeKey},{$set:{aiEvidence:evidence,aiFingerprint:evidenceFingerprint,aiPending:null,nextReviewAt:null,aiDecision:'suppress',suppressionActive:true,
          suppressionRevision:(Number(saved?.suppressionRevision)||0)+(saved?.suppressionActive?0:1),updatedAt:new Date(now)},$setOnInsert:{device:s.device.device,start:s.episode.start}},{upsert:true}],'recorded');
      }
      const revision=saved?.suppressionRevision?'-r'+saved.suppressionRevision:'';
      const elapsedMinutes=Math.max(0,Math.floor((s.at-s.episode.start)/60000));
      if(elapsedMinutes<policy.thresholdMinutes){trace('below-duration-threshold',{elapsedMinutes,thresholdMinutes:policy.thresholdMinutes});return next();}
      const lastAt=typeof saved?.aiLastAlertAt==='number'?saved.aiLastAlertAt:Date.parse(saved?.aiLastAlertAt);
      s.assessment={evidence,fingerprint,elapsedMinutes,checkpoint:Math.floor(elapsedMinutes/policy.repeatMinutes),
        kiln:policy.kiln,firstAlertRequired:!saved?.alertSent,previouslyAlerted:saved?.alertSent===true,
        trigger:saved?.alertSent?'scheduled follow-up':'duration threshold reached',lastAlertAt:saved?.aiLastAlertAt||null};
      s.episode.reason=evidence.reason||'Reason not assigned yet';
      // Preserve the existing delivery key and checkpoints on partial/retried sends.
      if(saved?.aiPending){s.bucket=saved.aiPending.bucket;s.assessment.severity=saved.aiPending.severity;return routeAlert();}
      if(saved?.alertSent){
        const fallbackAt=Number(saved?.nextReviewAt)-policy.repeatMinutes*60000;
        const sentAt=Number.isFinite(lastAt)?lastAt:Number.isFinite(fallbackAt)?fallbackAt:s.at;
        if(s.at<sentAt+policy.repeatMinutes*60000){trace('follow-up-not-due',{repeatMinutes:policy.repeatMinutes});return next();}
        s.bucket='timed-followup-'+sentAt+revision;
      }else s.bucket='timed-first'+revision;
      return recordDecision('send',policy.kiln?'high':'moderate',policy.repeatMinutes);
    }

`);
replace('      s.bucket = `ai-${s.id}-${s.device.device}`;',"      if(!s.bucket)s.bucket='timed-first';");
replace('          aiCheckpoint: assessment.checkpoint, aiDecision: decision, aiPending: pending,',
  '          aiCheckpoint: assessment.checkpoint, aiDecision: decision, aiPending: pending, suppressionActive: false,');
section('    function fallback() {',"    if (s.stage === 'aiRecorded') {",`    // Ignore an old classifier callback after deploying this duration-only policy.
    if(s.stage==='ai')return next();
`);
section('    const draftRetry = () => {','    const recipient = () => {',`    const draftRetry = () => {
      // Keep scheduled notifications working if AI drafting is unavailable.
      s.text=timedDowntimeHumanText(s.draftFacts);
      if(!s.text){trace('draft-facts-unavailable');return next();}
      node.status({fill:'yellow',shape:'ring',text:'Using recorded-facts message'});
      return db('telegram.find', [{ approved: true }, { limit: 501 }], 'recipients');
    };
`);
replace("      if ((flow.get('aiDowntimeDraftRetryAt') || 0) > now) return next();\n",'');
replace('      if (!apiKey || !model) return draftRetry();\n','');
replace('      const evidence = recovered ? readStoppage(s.episode.newest) : s.assessment?.evidence;',`      const recordedEvidence=recovered?readStoppage(s.episode.newest):null;
      const priorEvidence=s.savedEpisode?.aiEvidence||{};
      const evidence=recovered?Object.fromEntries(['reason','type','machine','code','codeLabel'].map(key=>[key,recordedEvidence[key]||priorEvidence[key]||null])):s.assessment?.evidence;`);
replace('        downtimeType: evidence?.type || null,',`        downtimeType: evidence?.type || null,
        downtimeCode: evidence?.code || null,
        downtimeCodeLabel: evidence?.codeLabel||(evidence?.code?String(evidence.code).replace(/[_-]+/g,' ').trim():null),`);
replace("      msg.url = 'https://api.openai.com/v1/responses';",`      s.draftFacts=facts;
      if(!apiKey||!model)return draftRetry();
      msg.url = 'https://api.openai.com/v1/responses';`);
replace("          'If a stoppage reason is provided, always include it in the message as the recorded reason.',",`          'Rewrite the recorded reason into clear, grammatical natural English; do not just paste the operator wording or display raw code identifiers.',
          'For an open stop with a supplied reason, lead with the line and reason, then give the duration in a short second sentence: Line has stopped for the work or because of the issue. Current downtime is N minutes.',
          'For example, belt tightening and adjustments on the turner should read naturally as has stopped for belt tightening and adjustments on the turner. Use the actual line and duration from the facts.',
          'Never use administrative phrases such as the recorded reason is, the recorded issue is, categorized as, classified as, or logged under.',
          'Use the downtime code only to clarify the wording when its meaning is clear. If the reason already explains the stop, omit a redundant category. Never append a category label or invent a cause from an ambiguous code.',
          'Keep all factual details of the recorded reason, without inventing repairs, responsible people or explanations.',`);
replace("$set: { alertSent: true, updatedAt: new Date(now) },","$set: { alertSent: true, aiLastAlertAt: new Date(now), updatedAt: new Date(now) },");
replace('      recipients.push(...telegramGroupIds(env).map(_id => ({ _id, group: true })));',`      if(String(env.get('TELEGRAM_GROUP_ONLY')).toLowerCase()==='true')recipients.length=0;
      recipients.push(...telegramGroupIds(env).map(_id => ({ _id, group: true })));
      if(!recipients.length){trace('no-approved-alert-recipients');return next();}`);
new Function('msg','env','flow','global','node',source);
const node={...original,func:source};
fs.writeFileSync(new URL('./telegram-downtime-timed.patch.flow.json',import.meta.url),JSON.stringify([node],null,2)+'\n');
fs.writeFileSync(new URL('./telegram-downtime-timed.function.txt',import.meta.url),source+'\n');
console.log('Generated timed sender Function and one-node patch. Existing four outputs and recipient approval logic preserved; no messages sent.');
