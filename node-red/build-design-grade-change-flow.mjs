import fs from 'node:fs';
import {validateDesignGradeSlots} from '../src/utils/designGradeSlots.js';
export function designGradeChange(msg,global) {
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
    delete msg.gradeChange;return [null,null,null,msg];
  }
  return fail(500,'Unknown settings save stage.');
}
const z='rx_design_grade_change_tab';
const nodes=[{id:z,type:'tab',label:'Keda design + grade assignment API'},
{id:'rx_dgc_http',type:'http in',z,name:'POST Keda design + grades',url:'/api/production/design-grade-change',method:'post',x:200,y:120,wires:[['rx_dgc_step']]},
{id:'rx_dgc_step',type:'function',z,name:'Validate / save design and grade assignments atomically',func:`${validateDesignGradeSlots.toString()}\nreturn (${designGradeChange.toString()})(msg,global);`,outputs:4,x:600,y:120,wires:[['rx_dgc_config'],['rx_dgc_design'],['rx_dgc_save'],['rx_dgc_response']]},
...['config','design','save'].map((name,i)=>({id:'rx_dgc_'+name,type:'mongodb4',z,name:['Read line settings / grade catalogue','Validate selected design master','Save design + grades to lineSettings'][i],clientNode:'8120871193b8f276',mode:'collection',collection:i===1?'design_codes':'ruhanex_config',operation:i===2?'updateOne':'findOne',output:'toArray',maxTimeMS:'15000',handleDocId:false,x:1030,y:80+i*70,wires:[['rx_dgc_step']]})),
{id:'rx_dgc_response',type:'http response',z,name:'Return design-grade save result',x:1050,y:320,wires:[]},
{id:'rx_dgc_catch',type:'catch',z,name:'Design-grade save errors',scope:['rx_dgc_step','rx_dgc_config','rx_dgc_design','rx_dgc_save'],uncaught:false,x:250,y:340,wires:[['rx_dgc_error']]},
{id:'rx_dgc_error',type:'function',z,name:'Safe save error',func:"msg.statusCode=503;msg.payload={success:false,error:'Design grade save unavailable. Refresh settings before retrying.'};return msg;",outputs:1,x:620,y:340,wires:[['rx_dgc_response']]}];
fs.writeFileSync(new URL('./keda-design-grade-change.complete.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
console.log('Generated atomic Keda design-grade save API.');
