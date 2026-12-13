export function readMonthlyDemandCache(msg, flow, now = Date.now()) {
  const month=new Date(now+330*60000).toISOString().slice(0,7);
  const cached=flow.get('cebMonthlyMaximumDemand'),busy=flow.get('cebMonthlyDemandJob');
  delete msg.query;delete msg.demandToday;
  msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
  if(!cached||cached.month!==month||cached.version!==1){
    msg.statusCode=503;msg.headers['Retry-After']='30';
    msg.payload={success:false,error:'Monthly maximum demand is being prepared. Retry shortly.',refreshing:Boolean(busy),period:'month',month};return msg;
  }
  const age=Math.max(0,now-cached.calculatedAt);
  msg.statusCode=200;msg.payload={...cached.result,cache:{cached:true,calculatedAt:new Date(cached.calculatedAt).toISOString(),ageSeconds:Math.floor(age/1000),stale:age>1200000,refreshing:Boolean(busy),refreshIntervalMinutes:15,lastRefreshFailed:Boolean(flow.get('cebMonthlyDemandLastError'))}};
  return msg;
}

export function claimMonthlyDemandJob(msg, flow, now = Date.now()) {
  if(flow.get('cebMonthlyDemandJob'))return [null,{payload:{updated:false,reason:'A monthly demand calculation is already running.'}}];
  const token=`${now}:${msg._msgid||Math.random().toString(36).slice(2)}`;
  flow.set('cebMonthlyDemandJob',{token,startedAt:now});
  msg.monthlyDemandJobToken=token;return [msg,null];
}

export function saveMonthlyDemandCache(msg, flow, now = Date.now()) {
  const job=flow.get('cebMonthlyDemandJob');
  if(!job||job.token!==msg.monthlyDemandJobToken)return null;
  if(msg.payload?.success!==true||msg.payload.period!=='month')throw Error('Invalid monthly demand snapshot.');
  // Save only the calculated JSON result; never store HTTP request objects or credentials.
  const {intervals,...summary}=msg.payload;
  flow.set('cebMonthlyMaximumDemand',{version:1,month:msg.payload.month,calculatedAt:now,result:JSON.parse(JSON.stringify({...summary,intervalCount:intervals?.length||0}))});
  flow.set('cebMonthlyDemandLastError',null);flow.set('cebMonthlyDemandJob',null);
  return {payload:{updated:true,month:msg.payload.month,maximumAverageKva:msg.payload.maximumAverageKva,calculatedAt:new Date(now).toISOString()}};
}

export function failMonthlyDemandJob(msg, flow, now = Date.now()) {
  const job=flow.get('cebMonthlyDemandJob');
  if(job?.token===msg.monthlyDemandJobToken){flow.set('cebMonthlyDemandJob',null);flow.set('cebMonthlyDemandLastError',{at:now,stage:String(msg.error?.source?.name||'unknown')});}
  return {payload:{updated:false,error:'Monthly demand refresh failed; previous cached result retained.',stage:String(msg.error?.source?.name||'unknown')}};
}
