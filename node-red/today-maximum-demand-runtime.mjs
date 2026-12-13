export function prepareTodayDemand(msg, now = Date.now(), internal = false) {
  const headers=msg.req?.headers||{};
  const fail=(status,error)=>{msg.statusCode=status;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error};return [null,msg];};
  if(!internal&&!headers['x-ruhanex-user'])return fail(401,'Sign in to view energy demand.');
  if(!internal&&!['Admin','Manager','Engineer'].includes(headers['x-ruhanex-role']))return fail(403,'Energy overview access required.');
  const offset=330*60000,minute=60000,quarter=15*minute;
  const date=new Date(now+offset).toISOString().slice(0,10),period=internal?'month':msg.req?.query?.period||'today';
  if(!['today','month'].includes(period))return fail(400,'period must be today or month.');
  const from=Date.parse((period==='month'?date.slice(0,7)+'-01':date)+'T00:00:00+05:30');
  if(msg.req?.query?.date!=null&&msg.req.query.date!==date)return fail(400,'This endpoint calculates today only in Asia/Colombo.');
  const completedTo=from+Math.floor((now-from)/quarter)*quarter;
  msg.demandToday={date,period,from,now,completedTo};
  if(completedTo===from){msg.payload=[];return [null,msg];}
  // Mean P/Q for each one-minute interval, timestamped at interval START.
  msg.query=`from(bucket:"energy_monitoring")
 |> range(start:time(v:${JSON.stringify(new Date(from).toISOString())}),stop:time(v:${JSON.stringify(new Date(completedTo).toISOString())}))
 |> filter(fn:(r)=>r._measurement=="energy_data" and r.panel=="ATS1" and (r.device_id=="1" or r.device_id=="3" or r.device_id=="5") and (r._field=="active_power_kw" or r._field=="reactive_power_kvar"))
 |> group(columns:["panel","device_id","_field"])
 |> aggregateWindow(every:1m,fn:mean,createEmpty:false,timeSrc:"_start")
 |> group(columns:["panel","device_id"])
 |> pivot(rowKey:["_time"],columnKey:["_field"],valueColumn:"_value")
 |> keep(columns:["_time","panel","device_id","active_power_kw","reactive_power_kvar"])
 |> group(columns:[])
 |> sort(columns:["_time","device_id"])`;
  if(period==='month'){
    // Reduce inside Influx: return <=31*96 quarter-hour rows, not 130k meter/minutes.
    const boundary=msg.query.indexOf(' |> keep(columns:');
    msg.query='import "math"\n'+msg.query.slice(0,boundary)+`
 |> filter(fn:(r)=>exists r.active_power_kw and exists r.reactive_power_kvar)
 |> group(columns:["_time"])
 |> reduce(identity:{meters:0,kw:0.0,kvar:0.0},fn:(r,accumulator)=>({meters:accumulator.meters+1,kw:accumulator.kw+float(v:r.active_power_kw),kvar:accumulator.kvar+float(v:r.reactive_power_kvar)}))
 |> filter(fn:(r)=>r.meters==3)
 |> map(fn:(r)=>({_time:r._time,kva:math.sqrt(x:r.kw*r.kw+r.kvar*r.kvar),kw:r.kw,kvar:r.kvar}))
 |> group(columns:[])
 |> window(every:15m,createEmpty:false)
 |> reduce(identity:{validMinutes:0,kvaSum:0.0,kwSum:0.0,kvarSum:0.0},fn:(r,accumulator)=>({validMinutes:accumulator.validMinutes+1,kvaSum:accumulator.kvaSum+r.kva,kwSum:accumulator.kwSum+r.kw,kvarSum:accumulator.kvarSum+r.kvar}))
 |> map(fn:(r)=>({intervalStart:r._start,intervalEnd:r._stop,validMinutes:r.validMinutes,averageKva:r.kvaSum/float(v:r.validMinutes),averageKw:r.kwSum/float(v:r.validMinutes),averageKvar:r.kvarSum/float(v:r.validMinutes)}))
 |> group(columns:[])
 |> sort(columns:["intervalStart"])`;
  }
  delete msg.payload;return [msg,null];
}

export function formatMonthlyDemand(msg) {
  const meta=msg.demandToday,quarter=900000,round=v=>Math.round((v+Number.EPSILON)*100)/100;
  if(!meta||meta.period!=='month'||!Array.isArray(msg.payload)||msg.payload.length>2976)throw Error('Invalid monthly demand result.');
  const byStart=new Map();let invalidRows=0;
  for(const row of msg.payload){
    const from=Date.parse(row.intervalStart),to=Date.parse(row.intervalEnd);
    if(!Number.isFinite(from)||to-from!==quarter||from<meta.from||to>meta.completedTo||(from-meta.from)%quarter!==0)throw Error('Invalid monthly demand interval.');
    if(byStart.has(from))throw Error('Duplicate monthly demand interval.');
    if(!Number.isInteger(row.validMinutes)||row.validMinutes<1||row.validMinutes>15)throw Error('Invalid monthly demand coverage.');
    byStart.set(from,row);
  }
  const intervals=[];let maximum=null;
  for(let start=meta.from;start<meta.completedTo;start+=quarter){
    const row=byStart.get(start);
    const finite=row&&['averageKva','averageKw','averageKvar'].every(k=>typeof row[k]==='number'&&Number.isFinite(row[k]))&&row.averageKva>=0;
    if(row&&!finite)invalidRows++;
    const complete=Boolean(row&&row.validMinutes===15&&finite);
    const item={from:new Date(start).toISOString(),to:new Date(start+quarter).toISOString(),
      averageKva:complete?round(row.averageKva):null,averageKw:complete?round(row.averageKw):null,averageKvar:complete?round(row.averageKvar):null,
      validMinutes:row?.validMinutes||0,complete};
    intervals.push(item);
    if(complete&&(!maximum||row.averageKva>maximum.raw))maximum={raw:row.averageKva,item};
  }
  const valid=intervals.filter(i=>i.complete).length;
  msg.statusCode=200;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
  msg.payload={success:true,period:'month',date:meta.date,month:meta.date.slice(0,7),timezone:'Asia/Colombo',panel:'ATS1',deviceIds:[1,3,5],unit:'kVA',
    requestedPeriod:{from:new Date(meta.from).toISOString(),to:new Date(meta.now).toISOString()},evaluatedThrough:new Date(meta.completedTo).toISOString(),intervalMinutes:15,
    available:maximum!==null,maximumAverageKva:maximum?maximum.item.averageKva:null,maximumInterval:maximum?{from:maximum.item.from,to:maximum.item.to}:null,
    label:'Monitored monthly 15-minute maximum demand',
    method:'Mean of 15 aligned minute-level combined kVA estimates derived from summed one-minute mean kW/kVAr on ATS1 meters 1,3,5. Same method as today; maximum over the month, not sum of daily maxima.',
    coverage:{completedIntervals:intervals.length,validIntervals:valid,excludedIntervals:intervals.length-valid,invalidRows,complete:intervals.length>0&&valid===intervals.length},
    ongoingIntervalExcluded:{from:new Date(meta.completedTo).toISOString(),to:new Date(meta.now).toISOString()},
    warnings:['Only complete 15-minute intervals with P/Q from all three meters in each minute are eligible. Missing telemetry is not zero.',
      'This is a monitored estimate based on one-minute averages, not verified continuous sampling or confirmed CEB billing demand.'],intervals,asOf:new Date(meta.now).toISOString()};
  delete msg.demandToday;return msg;
}

export function formatTodayDemand(msg) {
  const meta=msg.demandToday,MINUTE=60000,QUARTER=15*MINUTE,ids=[1,3,5];
  if(!meta||!Array.isArray(msg.payload)||msg.payload.length>4320)throw Error('Invalid demand query response.');
  const minutes=new Map();let invalidRows=0;
  for(const row of msg.payload){
    const time=Date.parse(row._time),id=Number(row.device_id),p=row.active_power_kw,q=row.reactive_power_kvar;
    if(row.panel!=='ATS1'||!ids.includes(id))throw Error('Unexpected demand meter identity.');
    if(!Number.isFinite(time)||time<meta.from||time>=meta.completedTo||(time-meta.from)%MINUTE!==0)throw Error('Invalid demand minute timestamp.');
    const meters=minutes.get(time)||new Map();
    if(meters.has(id))throw Error('Duplicate demand meter/minute.');
    meters.set(id,null);minutes.set(time,meters);
    if(typeof p!=='number'||typeof q!=='number'||!Number.isFinite(p)||!Number.isFinite(q)){invalidRows++;continue;}
    meters.set(id,{p,q});
  }
  const windows=[],round=v=>Math.round((v+Number.EPSILON)*100)/100;
  let maximum=null;
  for(let start=meta.from;start<meta.completedTo;start+=QUARTER){
    let kva=0,kw=0,kvar=0,validMinutes=0;
    for(let i=0;i<15;i++){
      const meters=minutes.get(start+i*MINUTE);
      if(!meters||ids.some(id=>!meters.get(id)))continue;
      const p=ids.reduce((sum,id)=>sum+meters.get(id).p,0),q=ids.reduce((sum,id)=>sum+meters.get(id).q,0);
      const apparent=Math.hypot(p,q);if(!Number.isFinite(apparent))throw Error('Demand exceeds numeric range.');
      kw+=p;kvar+=q;kva+=apparent;validMinutes++;
    }
    const complete=validMinutes===15,value=complete?kva/15:null;
    const row={from:new Date(start).toISOString(),to:new Date(start+QUARTER).toISOString(),averageKva:value===null?null:round(value),
      averageKw:complete?round(kw/15):null,averageKvar:complete?round(kvar/15):null,validMinutes,complete};
    windows.push(row);
    // Compare unrounded values; keep the earliest interval when tied.
    if(value!==null&&(!maximum||value>maximum.raw))maximum={raw:value,row};
  }
  const covered=windows.filter(w=>w.complete).length;
  msg.statusCode=200;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
  msg.payload={success:true,date:meta.date,timezone:'Asia/Colombo',panel:'ATS1',deviceIds:ids,unit:'kVA',
    requestedPeriod:{from:new Date(meta.from).toISOString(),to:new Date(meta.now).toISOString()},
    evaluatedThrough:new Date(meta.completedTo).toISOString(),intervalMinutes:15,
    available:maximum!==null,maximumAverageKva:maximum?maximum.row.averageKva:null,
    maximumInterval:maximum?{from:maximum.row.from,to:maximum.row.to}:null,
    label:'Monitored 15-minute maximum demand',
    method:'For each minute: sum the three meters\' one-minute mean kW and kVAr, then calculate sqrt(total kW² + total kVAr²). Average these 15 minute-level kVA estimates per fixed quarter-hour. This is an estimate from one-minute means, not raw time-integrated apparent energy.',
    coverage:{completedIntervals:windows.length,validIntervals:covered,excludedIntervals:windows.length-covered,invalidRows,
      complete:windows.length>0&&covered===windows.length},
    ongoingIntervalExcluded:{from:new Date(meta.completedTo).toISOString(),to:new Date(meta.now).toISOString()},
    warnings:['Only completed quarter-hours with all three meters in every minute are eligible. Missing readings are not zero.',
      'A one-minute mean can be based on sparse telemetry; this does not certify continuous sampling or CEB billing demand.'],
    intervals:windows,asOf:new Date(meta.now).toISOString()};
  delete msg.demandToday;return msg;
}
