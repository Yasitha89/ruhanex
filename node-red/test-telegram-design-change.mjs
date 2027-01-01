import assert from 'node:assert/strict';
import fs from 'node:fs';
const load=name=>JSON.parse(fs.readFileSync(new URL('./telegram-design-change.'+name+'.json',import.meta.url)));
const nodes=load('patch.flow');
const find=id=>nodes.find(n=>n.id===id);
const settings={TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_APPROVED_GROUP_IDS:'-234,-234,-567',ENERGY_REPORT_PRIVATE_ID:'123'};
const state=new Map();
const run=(id,msg)=>new Function('msg','global','env','flow',find(id).func)(msg,state,{get:key=>settings[key]},state);
const prepare=msg=>run('rx_design_alert_prepare',msg);
for(const n of load('flow'))if(n.func)assert.equal(n.func,find(n.id).func);
for(const key of ['rx_fn_line_design_sync','668e483f813a1605','rx_dgc_step']){
  const node=find(key), link=find(node.wires.at(-1)[0]);
  assert.ok(find('rx_design_alert_in').links.includes(link.id));
  const line='Keda 1';
  function save(code,matchedCount=1,acknowledged=true){
    const current={designCode:'OLD',tileSize:'600x600'};
    state.set('lineSettings',{[line]:current});
    const msg={payload:{matchedCount,acknowledged},req:{headers:{'x-ruhanex-user':'A&B'}}};
    if(key==='rx_dgc_step')msg.gradeChange={stage:'saved',current,line,patch:{designCode:code}};
    else if(key==='668e483f813a1605')Object.assign(msg,{savedLine:line,savedSettings:{...current,designCode:code}});
    else msg.designUpdate={line,designCode:code,tileSize:current.tileSize};
    const output=run(key,msg);
    assert.equal(msg.payload.success,matchedCount===1&&acknowledged);
    assert.equal(Array.isArray(output)?output[node.outputs-2]:output,msg);
    return output[node.outputs-1];
  }
  assert.ok(!save('OLD'));
  assert.ok(!save('NEW',0));
  assert.ok(!save('NEW',1,false));
  assert.equal(state.get('lineSettings')[line].designCode,'OLD');
  const event=save('NEW<1>');
  assert.deepEqual(Object.keys(event),['designChange']);
  assert.equal(event.designChange.before,'OLD');
  settings.DESIGN_ALERT_MODE='off';
  assert.equal(prepare(event),null);
  settings.DESIGN_ALERT_MODE='private';
  assert.deepEqual(prepare(event)[0].map(m=>m.payload.chat_id),['123']);
  settings.DESIGN_ALERT_MODE='group';
  const sends=prepare(event)[0];
  assert.deepEqual(sends.map(m=>m.payload.chat_id),['-234','-567']);
  assert.match(sends[0].payload.text,/from OLD to <b>NEW&lt;1&gt;<\/b>/);
  assert.doesNotMatch(sends[0].payload.text,/A&amp;B|A&B/);
  assert.ok(sends[0].payload.text.startsWith('🟢 '));
  const legacy=prepare({designChange:{...event.designChange,actor:line}})[0][0];
  assert.equal(legacy.payload.text.split(line).length,2);
  assert.equal(run('rx_design_alert_status',{...sends[0],statusCode:200,payload:{ok:true}}).payload.delivered,true);
}
const sample=()=>prepare({topic:'private-sample'});
assert.deepEqual(sample()[0].map(m=>m.payload.chat_id),['123']);
settings.DESIGN_ALERT_PRIVATE_ID='-234';
assert.equal(sample()[0],null);
settings.DESIGN_ALERT_PRIVATE_ID='777';
assert.equal(sample()[0][0].payload.chat_id,'777');
settings.TELEGRAM_APPROVED_GROUP_IDS='123,-234';
assert.equal(prepare({designChange:{before:'A',after:'B',line:'Keda 1',at:Date.now()}})[0],null);
console.log('All three save paths, response routing, filtering and Telegram destinations passed.');

settings.OPENAI_API_KEY='mock';
settings.OPENAI_MODEL='mock';
state.delete('designPrivateHistory');
const request=sample()[2];
assert.ok(!JSON.stringify(request.payload).includes('DEMO-A'));
const answer=text=>prepare({...request,statusCode:200,payload:{status:'completed',output:[{content:[{type:'output_text',text}]}]}})[0][0];
const sentence='The design code on {line} changed {change} at {time}.';
const reply=answer(sentence);
assert.equal(reply.ai,true);
assert.equal(reply.payload.chat_id,'777');
assert.ok(reply.payload.text.includes('The design code on <b>Keda 1</b> changed from DEMO-A to <b>DEMO-B</b>'));
settings.DESIGN_ALERT_MODE='private';
const dotted=prepare({designChange:{line:'Keda 1',before:'RX.A',after:'RX.B',at:Date.now()}})[2];
const text=prepare(dotted)[0][0].payload.text;
assert.ok(text.includes('<b>Keda 1</b>'));
assert.ok(text.includes('from <code>RX.A</code> to <code>RX.B</code>'));
assert.equal(answer(sentence).ai,false);
assert.equal(answer('{actor} changed the design code on {line} {change} at {time}.').ai,false);
for(let i=0;i<6;i++){
  const rejected=answer('The design code on {line} was updated {change} at {time}.');
  assert.equal(rejected.ai,false);
  assert.match(rejected.payload.text,/changed/);
  assert.doesNotMatch(rejected.payload.text,/updated/i);
}
assert.equal(answer('Wrong design').ai,false);
assert.equal(prepare({...request,error:{}})[0][0].ai,false);
settings.DESIGN_ALERT_MODE='private';
const first=prepare({designChange:{line:'Kiln 1',after:'D2',at:Date.parse('2027-01-01T09:05:00Z')}})[2];
const fallback=prepare(first)[0][0].payload.text;
assert.ok(fallback.includes('14:35')&&fallback.includes('to <b>D2</b>')&&!fallback.includes('from '));
settings.DESIGN_ALERT_MODE='group';
settings.TELEGRAM_APPROVED_GROUP_IDS='-234';
assert.equal(prepare(first),null);
console.log('AI wording, duplicate and error fallback, first assignment and private routing passed.');



