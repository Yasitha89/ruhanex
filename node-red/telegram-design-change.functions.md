## Sync lineSettings design (rx_fn_line_design_sync)

Set outputs to 2. Keep existing wires and connect the final output to a Link Out targeting Confirmed line design changes.

```js
function event(msg,before,source){
  const {line,settings}=msg.payload;
  const after=String(settings.designCode||'').trim();
  before=String(before||'').trim();
  if(!after||before===after)return null;
  return {designChange:{line,before,after,size:settings.tileSize||msg.payload.tileSize,
    at:Date.now(),source}};
}
const result=Array.isArray(msg.payload)?msg.payload[0]:msg.payload;
if(result?.acknowledged!==true||result.matchedCount!==1){
  msg.statusCode=500;
  msg.headers={'Content-Type':'application/json'};
  msg.payload={success:false,error:'MongoDB did not confirm the line design update'};
  return [msg,null];
}
const all=global.get("lineSettings")||{};
const key=msg.designUpdate.line;
const before=(all[key]||all[key.toLowerCase()])?.designCode;
const line=msg.designUpdate.line;
const now=new Date().toISOString();
all[line]={...(all[line]||{}),designCode:msg.designUpdate.designCode,updatedAt:now};
global.set("lineSettings",all);
global.set("settingsReady",true);
msg.statusCode=200;
msg.headers={"Content-Type":"application/json"};
msg.payload={success:true,line,tileSize:msg.designUpdate.tileSize,designCode:msg.designUpdate.designCode,settings:all[line]};
return [msg,event(msg,before,'Dashboard')];
```

## Save line response + global (668e483f813a1605)

Set outputs to 2. Keep existing wires and connect the final output to a Link Out targeting Confirmed line design changes.

```js
function event(msg,before,source){
  const {line,settings}=msg.payload;
  const after=String(settings.designCode||'').trim();
  before=String(before||'').trim();
  if(!after||before===after)return null;
  return {designChange:{line,before,after,size:settings.tileSize||msg.payload.tileSize,
    at:Date.now(),source}};
}
const r=msg.payload;
msg.headers={"Content-Type":"application/json"};
if(!r || r.acknowledged!==true || Number(r.matchedCount||0)+Number(r.upsertedCount||0)<1){
  msg.statusCode=500;
  msg.payload={success:false,error:"MongoDB did not confirm a saved line setting"};
  return msg;
}
const all=global.get("lineSettings")||{};
const key=msg.savedLine;
const before=(all[key]||all[key.toLowerCase()])?.designCode;
all[msg.savedLine]=msg.savedSettings;
global.set("lineSettings",all);
global.set("settingsReady",true);
msg.statusCode=200;
msg.payload={success:true,line:msg.savedLine,settings:msg.savedSettings,tileSizeChanged:msg.tileSizeChanged,previousTileSize:msg.previousTileSize,productionRunId:msg.savedSettings.productionRunId,productionRunStartTime:msg.savedSettings.productionRunStartTime};
return [msg,event(msg,before,'Line Settings')];
```

## Validate / save design and grade assignments atomically (rx_dgc_step)

Set outputs to 5. Keep existing wires and connect the final output to a Link Out targeting Confirmed line design changes.

```js
function event(msg,before,source){
  const {line,settings}=msg.payload;
  const after=String(settings.designCode||'').trim();
  before=String(before||'').trim();
  if(!after||before===after)return null;
  return {designChange:{line,before,after,size:settings.tileSize||msg.payload.tileSize,
    at:Date.now(),source}};
}
function validateDesignGradeSlots(values = {}, allowedGrades) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Design grades must be a slot-to-grade object.');
  if (Object.keys(values).some(key => !/^(?:[1-9]|1[0-6])$/.test(key))) throw new Error('Design grade slots must be numbered 1 to 16.');
  const result = {};
  for (let slot = 1; slot <= 16; slot++) {
    const grade = values[slot];
    if (grade == null || grade === '') { result[slot] = null; continue; }
    if (typeof grade !== 'string' || !grade.trim() || grade.length > 80) throw new Error(`Invalid grade in slot ${slot}.`);
    if (allowedGrades && !allowedGrades.includes(grade)) throw new Error(`Grade in slot ${slot} is not in the saved Design Grades catalogue.`);
    result[slot] = grade;
  }
  return result;
}
return (function designGradeChange(msg,global) {
  const fail=(status,error)=>{msg.statusCode=status;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error};return [null,null,null,msg];};
  const config=(id,stage)=>{msg.gradeChange.stage=stage;msg.payload=[{_id:id}];return [msg,null,null,null];};
  if(!msg.gradeChange){
    const h=msg.req?.headers||{},b=msg.req?.body||msg.payload;
    if(!h['x-ruhanex-user']||!['Admin','Manager','Line Supervisor','JE','Keda Operator'].includes(h['x-ruhanex-role']))return fail(403,'This account cannot change design grades.');
    if(!b||!/^Keda [123]$/.test(b.line)||typeof b.tileSize!=='string'||typeof b.designCode!=='string'||!b.designCode.trim()||b.designCode.length>100||!Object.hasOwn(b,'expectedDesignCode')||(b.expectedDesignCode!==null&&typeof b.expectedDesignCode!=='string'))return fail(400,'Valid Keda line, size, design and expected settings are required.');
    try{msg.gradeChange={line:b.line,tileSize:b.tileSize,designCode:b.designCode.trim(),expectedDesignCode:b.expectedDesignCode,grades:validateDesignGradeSlots(b.designGrades),expectedGrades:validateDesignGradeSlots(b.expectedDesignGrades),actor:h['x-ruhanex-user']};}
    catch(e){return fail(400,e.message);}
    if(!b.designGrades||!b.expectedDesignGrades)return fail(400,'Grade assignments and expected assignments are required.');
    return config('lineSettings','settings');
  }
  const s=msg.gradeChange,doc=Array.isArray(msg.payload)?msg.payload[0]:msg.payload;
  if(s.stage==='settings'){
    const current=doc?.settings?.[s.line];
    if(!current)return fail(404,'Line settings not found.');
    if(current.tileSize!==s.tileSize||(current.designCode??null)!==s.expectedDesignCode||JSON.stringify(validateDesignGradeSlots(current.designGrades||{}))!==JSON.stringify(s.expectedGrades))return fail(409,'Line settings changed. Review the assignments again.');
    s.current=current;return config('designGrades','catalogue');
  }
  if(s.stage==='catalogue'){
    if(!Array.isArray(doc?.grades))return fail(503,'Grade catalogue unavailable.');
    try{s.grades=validateDesignGradeSlots(s.grades,doc.grades.map(g=>g.grade));}catch(e){return fail(400,e.message);}
    s.stage='design';
    const escaped=s.designCode.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    msg.payload=[{tileSize:s.tileSize,designCode:{$regex:'^'+escaped+'$',$options:'i'},active:{$ne:false}}];return [null,msg,null,null];
  }
  if(s.stage==='design'){
    if(!doc||typeof doc.designCode!=='string')return fail(400,'Choose an active design registered for this tile size.');
    const path='settings.'+s.line,now=new Date().toISOString();
    s.patch={designCode:doc.designCode,designGrades:s.grades,productionRunId:`${Date.now()}-${msg._msgid||Math.random().toString(36).slice(2)}`,productionRunStartTime:now,updatedAt:now};
    const filter={_id:'lineSettings',[path+'.tileSize']:s.current.tileSize,[path+'.designCode']:s.current.designCode===undefined?{$exists:false}:s.current.designCode,
      [path+'.designGrades']:s.current.designGrades===undefined?{$exists:false}:{$eq:s.current.designGrades},
      [path+'.updatedAt']:s.current.updatedAt===undefined?{$exists:false}:s.current.updatedAt};
    const set={updatedAt:now};for(const[k,v]of Object.entries(s.patch))set[path+'.'+k]=v;
    s.stage='saved';msg.payload=[filter,{$set:set},{upsert:false}];return [null,null,msg,null];
  }
  if(s.stage==='saved'){
    if(doc?.acknowledged!==true)return fail(500,'Settings save was not acknowledged.');
    if(doc.matchedCount!==1)return fail(409,'Line settings changed. Review and retry.');
    const all=global.get('lineSettings')||{};
    all[s.line]={...(all[s.line]||s.current),...s.patch};global.set('lineSettings',all);
    msg.statusCode=200;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
    msg.payload={success:true,line:s.line,designCode:s.patch.designCode,settings:{...s.current,...s.patch}};
    const notification=event(msg,s.current.designCode,'Dashboard • Keda');
    delete msg.gradeChange;return [null,null,null,msg,notification];
  }
  return fail(500,'Unknown settings save stage.');
})(msg,global);
```
