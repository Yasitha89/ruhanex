import fs from 'node:fs';
import { telegramGroupIds } from './telegram-group-tools.mjs';

const tab='rx_design_alert';
const input=tab+'_in';
function prepare(msg,env,flow) {
  const draft=msg.alertDraft;
  const test=draft?draft.test:msg.topic==='private-sample';
  const mode=test?'private':String(env.get('DESIGN_ALERT_MODE')||'off').trim();
  if(!['private','group'].includes(mode))return null;
  const e=draft?draft.event:test?{line:'Keda 1',before:'DEMO-A',after:'DEMO-B',size:'600x600',source:'Sample',at:Date.now()}:msg.designChange;
  if(!e?.line||!e.after||e.before===e.after||!Number.isFinite(e.at))return null;
  const token=env.get('TELEGRAM_BOT_TOKEN');
  const group=mode==='group';
  const ids=group?telegramGroupIds(env):[String(env.get('DESIGN_ALERT_PRIVATE_ID')||env.get('ENERGY_REPORT_PRIVATE_ID')||'').trim()];
  if(!token||!ids.length||(!group&&!/^[1-9]\d*$/.test(ids[0])))
    return [null,{payload:'Design alert blocked. Check bot token and destination settings.'}];
  const safe=value=>String(value||'').replace(/[\x00-\x1f]/g,' ').trim().slice(0,120)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  if(draft && (mode!==draft.mode||JSON.stringify(ids)!==JSON.stringify(draft.ids)))return null;
  const key=group?'designGroupHistory':'designPrivateHistory';
  const recent=(flow.get(key)||[]).filter(t=>!t.includes('{actor}'));
  const fields=['line','change','time'];
  if(!draft && env.get('OPENAI_API_KEY') && env.get('OPENAI_MODEL')){
    return [null,null,{
      alertDraft:{event:{line:e.line,before:e.before,after:e.after,at:e.at},test,mode,ids},
      url:'https://api.openai.com/v1/responses',requestTimeout:8000,
      headers:{Authorization:'Bearer '+env.get('OPENAI_API_KEY'),'Content-Type':'application/json'},
      payload:{model:env.get('OPENAI_MODEL'),store:false,
        instructions:'Write a single natural English sentence for a colleague reporting a confirmed design code change on a factory line. Return only the sentence template. Include each listed placeholder exactly once. {line} is the line name, {change} expands to "from OLD to NEW" or "to NEW", {time} is a clock time. Do not mention any person, user, or operator. Use the words "changed" and "design code". Never use "updated" or announcement language. Vary the opening and structure from recent templates. No greetings, extra facts, names, digits, emoji or formatting.',
        input:JSON.stringify({placeholders:fields.map(k=>'{'+k+'}'),avoid:recent})}
    }];
  }
  const candidate=msg.statusCode===200 && msg.payload?.status==='completed' && Array.isArray(msg.payload.output)
    ? msg.payload.output.flatMap(x=>x?.content||[]).find(x=>x?.type==='output_text')?.text : '';
  const template=typeof candidate==='string'?candidate.trim():'';
  const tokens=template.match(/[{][a-z]+[}]/g)||[];
  const ai=Boolean(draft && template.length<=180 && tokens.length===fields.length &&
    fields.every(k=>tokens.includes('{'+k+'}')) && /\bdesign code\b/i.test(template) && /\bchanged\b/i.test(template) && !/\bupdat(?:e[ds]?|ing)\b/i.test(template) &&
    /^[a-zA-Z ,.'-]+$/.test(template.replace(/[{][a-z]+[}]/g,' ')) && !recent.includes(template));
  const choices=[
    'The design code on {line} was changed {change} at {time}.',
    'At {time}, the design code on {line} changed {change}.',
    'On {line}, the design code changed {change} at {time}.',
    'At {time}, {line}’s design code was changed {change}.',
    'The design code for {line} changed at {time} {change}.'
  ];
  const selected=ai?template:choices.find(t=>!recent.includes(t));
  flow.set(key,[selected,...recent].slice(0,4));
  const design=(value,current=false)=>{
    const code=safe(value);
    if(code.includes('.'))return '<code>'+code+'</code>';
    return current?'<b>'+code+'</b>':code;
  };
  const values={
    line:'<b>'+safe(e.line)+'</b>',
    change:(e.before?'from '+design(e.before)+' ':'')+'to '+design(e.after,true),
    time:new Date(e.at).toLocaleTimeString('en-GB',{timeZone:'Asia/Colombo',hour:'2-digit',minute:'2-digit',hour12:false})
  };
  const text='🟢 '+(test?'[PRIVATE TEST] ':'')+selected.replace(/[{]([a-z]+)[}]/g,(_,k)=>values[k]);
  return [ids.map(chat_id=>({
    url:'https://api.telegram.org/bot'+token+'/sendMessage',requestTimeout:15000,
    headers:{'Content-Type':'application/json'},payload:{chat_id,text,parse_mode:'HTML'},
    destination:group?'group':'private',test,ai
  })),null];
}
const id=s=>tab+'_'+s;
const node=(key,type,name,x,y,targets,extra={})=>({id:id(key),z:tab,type,name,x,y,wires:targets.map(t=>[id(t)]),...extra});
const nodes=[
  {id:tab,type:'tab',label:'Design changes • Telegram',info:'See telegram-design-change.README.md. Automatic alerts default to off.'},
  node('in','link in','Confirmed line design changes',130,100,['prepare'],{links:[]}),
  node('test','inject','TEST • private sample only',170,180,['prepare'],{props:[{p:'topic',vt:'str',v:'private-sample'}],topic:'private-sample',repeat:'',crontab:'',once:false}),
  node('prepare','function','Validate recipient and format alert',440,100,['post','debug','ai'],{outputs:3,func:telegramGroupIds.toString()+'\nreturn ('+prepare.toString()+' )(msg,env,flow);'}),
  node('ai','http request','Write design update',430,360,['prepare'],{method:'POST',ret:'obj',url:'',paytoqs:'ignore',headers:[],senderr:true,persist:false}),
  node('fallback','catch','AI unavailable • use local wording',170,360,['prepare'],{scope:[id('ai')],uncaught:false}),
  node('post','http request','Send design alert',750,100,['status'],{method:'POST',ret:'obj',url:'',paytoqs:'ignore',headers:[],senderr:true,persist:false}),
  node('catch','catch','Delivery error',740,180,['status'],{scope:[id('post'),id('prepare')],uncaught:false}),
  node('status','function','Safe delivery status',740,260,['debug'],{outputs:1,func:"return {payload:{destination:msg.destination,ai:msg.ai,test:msg.test,delivered:!msg.error && msg.statusCode===200 && msg.payload?.ok===true}};"}),
  node('debug','debug','Design alert status',440,260,[],{active:true,tosidebar:true,complete:'payload',targetType:'msg'})
];
const write=(name,data)=>fs.writeFileSync(new URL(name,import.meta.url),JSON.stringify(data,null,2)+'\n');
write('telegram-design-change.flow.json',nodes);

// Patch only the confirmed-save functions from an exported Node-RED flow.
function event(msg,before,source){
  const {line,settings}=msg.payload;
  const after=String(settings.designCode||'').trim();
  before=String(before||'').trim();
  if(!after||before===after)return null;
  return {designChange:{line,before,after,size:settings.tileSize||msg.payload.tileSize,
    at:Date.now(),source}};
}
const hooks=[
  ['rx_fn_line_design_sync','Dashboard',1],
  ['668e483f813a1605','Line Settings',1],
  ['rx_dgc_step','Dashboard • Keda',4]
];
function patch(n,source,count){
  if(n.outputs!==count||n.wires.length!==count)throw Error('Unexpected output count '+n.id);
  let body=n.func;
  if(count===4){
    const end='delete msg.gradeChange;return [null,null,null,msg];';
    if(!body.includes(end))throw Error('Unexpected Keda response');
    body=body.replace(end,"const notification=event(msg,s.current.designCode,'"+source+"');\n    delete msg.gradeChange;return [null,null,null,msg,notification];");
  }else{
    const key=n.id==='rx_fn_line_design_sync'?'msg.designUpdate.line':'msg.savedLine';
    const marker='const all=global.get("lineSettings")||{};';
    if(!body.includes(marker)||!body.trimEnd().endsWith('return msg;'))throw Error('Unexpected response '+n.id);
    body=body.replace(marker,marker+'\nconst key='+key+';\nconst before=(all[key]||all[key.toLowerCase()])?.designCode;');
    body=body.trimEnd().slice(0,-'return msg;'.length)+"return [msg,event(msg,before,'"+source+"')];";
    if(n.id==='rx_fn_line_design_sync')body=`const result=Array.isArray(msg.payload)?msg.payload[0]:msg.payload;
if(result?.acknowledged!==true||result.matchedCount!==1){
  msg.statusCode=500;
  msg.headers={'Content-Type':'application/json'};
  msg.payload={success:false,error:'MongoDB did not confirm the line design update'};
  return [msg,null];
}
`+body;
  }
  n.func=event.toString()+'\n'+body;
  n.outputs++;
  const link=id('out_'+n.id);
  n.wires.push([link]);
  return {id:link,z:n.z,type:'link out',mode:'link',name:'Design changed • '+source,links:[input],x:n.x+220,y:n.y+110,wires:[]};
}
if(process.argv[2]){
  const read=path=>JSON.parse(fs.readFileSync(path,'utf8').replace(/^\uFEFF/,''));
  const exported=read(process.argv[2]);
  const grades=read(new URL('./keda-design-grade-change.complete.flow.json',import.meta.url));
  const patchNodes=[];
  for(const [key,source,count] of hooks){
    const n=exported.find(x=>x.id===key)||grades.find(x=>x.id===key);
    if(!n)throw Error('Missing function '+key);
    const link=patch(n,source,count);
    patchNodes.push(n,link);
    nodes.find(x=>x.id===input).links.push(link.id);
  }
  write('telegram-design-change.patch.flow.json',[...nodes,...patchNodes]);
  const instructions=patchNodes.filter(n=>n.type==='function').map(n=>
    '## '+n.name+' ('+n.id+')\n\nSet outputs to '+n.outputs+'. Keep existing wires and connect the final output to a Link Out targeting Confirmed line design changes.\n\n```js\n'+n.func+'\n```');
  fs.writeFileSync(new URL('telegram-design-change.functions.md',import.meta.url),instructions.join('\n\n')+'\n');
}

