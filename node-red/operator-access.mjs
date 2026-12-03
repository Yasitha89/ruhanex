export function operatorLines(role,username) {
  const lines={'Glaze Operator':['Glaze Line 1','Glaze Line 2','Glaze Line 3'],'Kiln Operator':['Kiln 1','Kiln 2','Kiln 3'],'Keda Operator':['Keda 1','Keda 2','Keda 3']}[role];
  if(!lines)return undefined;
  const match=/^(glaze|kiln|keda)([1-3])$/.exec(String(username||'').trim().toLowerCase());
  if(!match)return lines;
  const line=({'glaze':'Glaze Line ','kiln':'Kiln ','keda':'Keda '})[match[1]]+match[2];
  return lines.includes(line)?[line]:[];
}
export function authorizeOperator(role,uri,method,username) {
  const lines=operatorLines(role,username);if(!lines?.length)return false;
  const [raw,query='']=uri.split('?'),path=raw.replace(/^\/api\/api\//,'/api/');
  const params={};
  try{for(const entry of query.split('&').filter(Boolean)){const i=entry.indexOf('=');const key=decodeURIComponent((i<0?entry:entry.slice(0,i)).replace(/\+/g,' '));const value=decodeURIComponent((i<0?'':entry.slice(i+1)).replace(/\+/g,' '));if(Object.hasOwn(params,key))return false;params[key]=value;}}catch{return false;}
  if(params.device!=null||params.lineName!=null)return false;
  const read=['GET','HEAD'].includes(method);
  if(read&&path==='/api/design-grades')return role==='Keda Operator';
  if(!lines.includes(params.line))return false;
  if(read)return ['/api/production/live-summary','/api/production/shift-summary','/api/production/shift-count-series','/api/production/shift-stoppages','/api/production/shift-quality','/api/production/quality-trend','/api/production/machines','/api/line-setting','/api/design-codes','/api/downtime-codes'].includes(path);
  return method==='POST'&&['/api/update-downtime-reason','/api/line-tile-size','/api/line-design-code','/api/production/design-grade-change'].includes(path);
}
export function operatorWriteGuard(msg,global) {
  const lines=operatorLines(msg.req?.headers?.['x-ruhanex-role'],msg.req?.headers?.['x-ruhanex-user']);
  if(!lines)return [msg,null,null];
  const fail=()=>{msg.statusCode=403;msg.payload={success:false,error:'This operator account cannot change this line.'};return [null,null,msg];};
  if(msg.operatorChecked){
    const row=Array.isArray(msg.payload)?msg.payload[0]:msg.payload;
    if(!row||!lines.includes(row.line))return fail();
    msg.payload=msg.operatorBody;delete msg.operatorBody;delete msg.operatorChecked;return [msg,null,null];
  }
  const b=msg.req?.body||msg.payload,q=msg.req?.query||{};
  if(!msg.req?.headers?.['x-ruhanex-user']||!b||!lines.includes(b.line)||q.line!==b.line)return fail();
  if(b.device&&!lines.includes((global.get('counterConfig')||{})[b.device]?.line))return fail();
  if(String(msg.req?.url||'').split('?')[0].endsWith('/update-downtime-reason')){
    if(typeof b.id!=='string'||!b.id)return fail();
    msg.operatorBody=msg.payload;msg.operatorChecked=true;
    msg.payload=[{line:b.line,$expr:{$eq:[{$toString:'$_id'},b.id]}}];return [null,msg,null];
  }
  return [msg,null,null];
}
