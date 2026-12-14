export function codewiseAfterSave(msg) {
  const result=msg.payload;
  if(result?.acknowledged!==true)throw Error('Initial shift save was not acknowledged. Reconciliation will retry saved documents.');
  const id=result.insertedId||result.upsertedId;
  const r=msg.summaryRequest;
  if(!id&&(!r?.device||!r.shiftDate||!r.shift))throw Error('Saved shift identity missing. Reconciliation will scan for it.');
  msg.codeWiseLookup='saved';
  msg.collection='shifts';msg.operation='find';
  msg.payload=[id?{_id:id}:{'lineStats.device':r.device,'lineStats.shiftDate':r.shiftDate,'lineStats.shift':r.shift},{limit:2}];
  return msg;
}

export function codewiseRetryScan(msg,now=Date.now()) {
  const date={$convert:{input:'$lineStats.shiftEnd',to:'date',onError:null,onNull:null}};
  msg.codeWiseLookup='scan';
  msg.collection='shifts';msg.operation='find';
  msg.payload=[{'lineStats.lineName':{$in:['Glaze Line 1','Glaze Line 2','Glaze Line 3','Kiln 1','Kiln 2','Kiln 3','Keda 1','Keda 2','Keda 3']},
    $and:[
      {$or:[{'lineStats.codeWiseStatus':{$in:['pending','retry']}},{'lineStats.codeWiseProduction':{$exists:false}},{$and:[{'lineStats.codeWiseProduction':{$size:0}},{'lineStats.tileCount':{$gt:0}}]}]},
      {$or:[{'lineStats.codeWiseNextRetryAt':{$exists:false}},{'lineStats.codeWiseNextRetryAt':{$lte:new Date(now)}}]},
      {$or:[{'lineStats.codeWiseLeaseUntil':{$exists:false}},{'lineStats.codeWiseLeaseUntil':{$lte:new Date(now)}}]},
    ],$expr:{$and:[{$ne:[date,null]},{$lte:[date,new Date(now-90000)]}]}},
    {sort:{'lineStats.codeWiseNextRetryAt':1,'lineStats.shiftEnd':-1},limit:10}];
  return msg;
}

export function codewiseClaim(msg,now=Date.now()) {
  const docs=msg.payload;
  if(!Array.isArray(docs))throw Error('Saved-shift lookup did not return an array.');
  if(msg.codeWiseLookup!=='scan'&&docs.length!==1)throw Error('Expected exactly one saved shift; no arbitrary document will be updated.');
  const messages=[];
  for(const doc of docs){
    const s=doc?.lineStats;
    if(!doc?._id||!s?.device||!s.lineName||!s.shiftDate||!s.shift)continue;
    const token=String(msg._msgid||now)+'-'+Math.random().toString(16).slice(2);
    const attempts=Math.max(0,Number(s.codeWiseAttempts)||0)+1;
    messages.push({collection:'shifts',operation:'updateOne',codeWiseJob:{doc,token,attempts,claimed:false},payload:[{_id:doc._id,
      'lineStats.updatedAt':s.updatedAt,'lineStats.tileCount':s.tileCount,
      $and:[{$or:[{'lineStats.codeWiseLeaseUntil':{$exists:false}},{'lineStats.codeWiseLeaseUntil':{$lte:new Date(now)}}]},
        {$or:[{'lineStats.codeWiseStatus':{$ne:'complete'}},{'lineStats.codeWiseProduction':{$exists:false}},{$and:[{'lineStats.codeWiseProduction':{$size:0}},{'lineStats.tileCount':{$gt:0}}]}]}]},
      {$set:{'lineStats.codeWiseStatus':'pending','lineStats.codeWiseLeaseToken':token,'lineStats.codeWiseLeaseUntil':new Date(now+300000),'lineStats.codeWiseAttempts':attempts,'lineStats.codeWiseLastAttemptAt':new Date(now)}}]});
  }
  return messages.length?[messages]:null;
}

export function codewiseQuery(msg,now=Date.now()) {
  if(msg.payload?.acknowledged!==true)throw Error('Cannot claim code-wise reconciliation.');
  if(msg.payload.matchedCount!==1)return null; // Another worker owns/completed it.
  const job=msg.codeWiseJob,s=job.doc.lineStats;job.claimed=true;
  const from=Date.parse(s.shiftStart),to=Date.parse(s.shiftEnd);
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to>now)throw Error('Saved shift interval is invalid or unfinished.');
  if(!Number.isSafeInteger(s.tileCount)||s.tileCount<0)throw Error('Saved shift tile count is invalid.');
  msg.codeWiseTarget={device:s.device,line:s.lineName,shift:s.shift,shiftDate:s.shiftDate,fromTime:s.shiftStart,toTime:s.shiftEnd};
  const q=v=>JSON.stringify(String(v));
  msg.query=`from(bucket:"RCLH") |> range(start:time(v:${q(s.shiftStart)}),stop:time(v:${q(s.shiftEnd)})) |> filter(fn:(r)=>r._measurement=="tile_events" and r._field=="shift_count" and r.device==${q(s.device)} and r.shift==${q(s.shift)} and r.shiftDate==${q(s.shiftDate)}) |> group(columns:["device","shift","shiftDate"]) |> sort(columns:["_time"]) |> keep(columns:["_time","_value","designCode","tileSize","productionRunId","productionRunStartTime"])`;
  delete msg.payload;return msg;
}

export function codewiseCalculate(msg,global,now=Date.now()) {
  const job=msg.codeWiseJob,s=job.doc.lineStats;
  if(!Array.isArray(msg.payload))throw Error('Influx did not return tile-event rows.');
  if(!msg.payload.length&&s.tileCount>0)throw Error('No tile events for a non-zero shift; valid totals will not be replaced with zero.');
  const from=Date.parse(s.shiftStart),to=Date.parse(s.shiftEnd),rows=[...msg.payload].sort((a,b)=>Date.parse(a._time)-Date.parse(b._time));
  let previous=0,lastCount=0,ignored=0,lastProduced=null;const examples=[],map=new Map(),timeline=[];
  const iso=v=>Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
  for(const row of rows){
    const ts=Date.parse(row._time),count=Number(row._value);
    if(!Number.isFinite(ts)||ts<from||ts>=to)throw Error('Invalid/out-of-shift tile-event timestamp.');
    if(row._value==null||row._value===''||!Number.isSafeInteger(count)||count<0)throw Error('Invalid tile-event counter.');
    lastCount=count;
    if(count<previous){
      if(count!==previous-1)throw Error(`Counter reset/decrease ${previous} -> ${count}; requires review, not guessed production.`);
      ignored++;if(examples.length<10)examples.push({time:new Date(ts).toISOString(),previousCount:previous,receivedCount:count});continue;
    }
    const delta=count-previous;previous=count;if(!delta)continue;
    const code=String(row.designCode||'').trim(),size=String(row.tileSize||'').toLowerCase().replace(/×/g,'x').replace(/\s+/g,'');
    const dims=/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(size);
    if(!code||code.toLowerCase()==='unknown')throw Error('Design metadata missing on produced tiles.');
    if(!dims||Number(dims[1])<=0||Number(dims[2])<=0)throw Error('Tile-size metadata missing on produced tiles.');
    const area=Number(dims[1])*Number(dims[2])/10000,production=delta*area;
    if(!Number.isFinite(production))throw Error('Invalid calculated production area.');
    const productionRunId=String(row.productionRunId||'').trim()||null,productionRunStartTime=iso(row.productionRunStartTime);
    const key=JSON.stringify([code,size,productionRunId,productionRunStartTime]),time=new Date(ts).toISOString();
    if(!map.has(key))map.set(key,{sequence:map.size+1,designCode:code,tileSize:size,productionRunId,productionRunStartTime,runIdSource:productionRunId?'influx-event':'unresolved',firstProducedAt:time,lastProducedAt:time,tileCount:0,production:0});
    const aggregate=map.get(key);aggregate.tileCount+=delta;aggregate.production+=production;aggregate.lastProducedAt=time;
    if(!timeline.length||timeline.at(-1).key!==key)timeline.push({key,sequence:timeline.length+1,designCode:code,tileSize:size,productionRunId,productionRunStartTime,runIdSource:aggregate.runIdSource,startTime:time,endTime:time,tileCount:0,production:0});
    const run=timeline.at(-1);run.tileCount+=delta;run.production+=production;run.endTime=time;
    lastProduced={key,area,code,size};
  }
  const influxMaximum=previous,countAdjustment=s.tileCount-previous;
  if(Math.abs(countAdjustment)>1)throw Error(`Tile events do not match saved count: maximum ${previous}, last ${lastCount}, expected ${s.tileCount}; gap exceeds one-tile reconciliation limit.`);
  if(lastCount!==previous)throw Error('Final Influx reading is below the maximum; resolve the counter rollback before reconciliation.');
  let adjustmentBasis=null;
  if(countAdjustment){
    if(!lastProduced)throw Error('No recorded production design available for the one-tile adjustment.');
    const aggregate=map.get(lastProduced.key),run=timeline.at(-1);
    aggregate.tileCount+=countAdjustment;aggregate.production+=countAdjustment*lastProduced.area;
    run.tileCount+=countAdjustment;run.production+=countAdjustment*lastProduced.area;
    if(!aggregate.tileCount)map.delete(lastProduced.key);
    if(!run.tileCount)timeline.pop();
    adjustmentBasis=countAdjustment>0?'one-missing-tile-assigned-to-last-recorded-production-design':'final-influx-tile-clipped-to-mongodb-count';
    previous=s.tileCount;
  }
  const round=n=>Math.round((n+Number.EPSILON)*100)/100;
  const codes=[...map.values()].map(r=>({...r,production:round(r.production)}));
  const runs=timeline.map(({key,...r})=>({...r,production:round(r.production)}));
  const sizes=new Map();for(const r of map.values()){
    if(!sizes.has(r.tileSize))sizes.set(r.tileSize,{tileSize:r.tileSize,tileCount:0,production:0,productionUnit:'m²'});
    const size=sizes.get(r.tileSize);size.tileCount+=r.tileCount;size.production+=r.production;
  }
  const production=round([...sizes.values()].reduce((n,r)=>n+r.production,0));
  if(countAdjustment&&(typeof s.production!=='number'||!Number.isFinite(s.production)||s.production<0||Math.abs(production-s.production)>0.011))throw Error('Reconciled code-wise production does not match saved MongoDB square metres.');
  const set={'lineStats.codeWiseProduction':codes,'lineStats.codeWiseProductionTimeline':runs,
    'lineStats.sizeWiseProduction':[...sizes.values()].map(r=>({...r,production:round(r.production)})),
    'lineStats.tileSizes':[...sizes.keys()],'lineStats.multipleTileSizes':sizes.size>1,'lineStats.production':countAdjustment?s.production:production,'lineStats.productionUnit':'m²',
    'lineStats.codeWiseStatus':'complete','lineStats.codeWiseUpdatedAt':new Date(now).toISOString(),
    'lineStats.codeWiseDiagnostics':{rows:rows.length,ignoredRollbacks:ignored,rollbackExamples:examples,expectedTileCount:s.tileCount,calculatedTileCount:previous,previousProduction:s.production??null,calculatedProduction:production,
      countSource:'mongodb-shift-summary',influxMaximum,lastRecordedCount:lastCount,countAdjustment,adjustmentBasis,
      adjustedDesignCode:countAdjustment?lastProduced.code:null,adjustedTileSize:countAdjustment?lastProduced.size:null}};
  msg.payload=[{_id:job.doc._id,'lineStats.codeWiseLeaseToken':job.token,'lineStats.updatedAt':s.updatedAt,
    'lineStats.tileCount':s.tileCount,'lineStats.production':s.production,'lineStats.availability':s.availability,'lineStats.performance':s.performance},
    {$set:set,$unset:{'lineStats.codeWiseLeaseToken':'','lineStats.codeWiseLeaseUntil':'','lineStats.codeWiseNextRetryAt':'','lineStats.codeWiseLastError':''}}];
  msg.collection='shifts';msg.operation='updateOne';
  msg.directQualityOriginalUpdate=msg.payload;
  if(!/^Keda [123]$/.test(s.lineName))return [msg,null,null]; // Glaze/kiln never depend on quality setup.
  const t={line:s.lineName,device:s.device,shift:s.shift,shiftDate:s.shiftDate,from:s.shiftStart,to:s.shiftEnd,availability:s.availability,performance:s.performance,status:'pending'};
  if(s.qualitySensorDevice)t.sensor=s.qualitySensorDevice;
  else {
    const registry=global.get('devices');
    if(global.get('devicesReady')===true&&registry){
      const sensors=Object.entries(registry).filter(([id,d])=>id.startsWith('RX-QLT-')&&d?.enabled===true&&d.line===s.lineName);
      if(sensors.length===1)t.sensor=sensors[0][0];else t.status=sensors.length?'configuration-error':'assumed';
    }
  }
  msg.directQualityTarget=t;
  // Existing quality recheck can settle the saved code-wise entries afterwards.
  set['lineStats.directQualitySettled']=false;
  if(t.sensor){msg.collection='ruhanex_config';msg.operation='findOne';msg.payload=[{_id:'designGrades'}];return [null,msg,null];}
  return [null,null,msg];
}

export function codewiseQualityFallback(msg) {
  const original=msg.directQualityOriginalUpdate;
  if(!original?.[1]?.$set)throw Error('Original code-wise update is unavailable. Reconciliation will retry.');
  const s=msg.codeWiseJob.doc.lineStats,set=original[1].$set;
  // A quality failure must not erase already measured shift quality.
  if(s.qualityAvailable!==true)Object.assign(set,{
    'lineStats.qualityStatus':'pending','lineStats.qualitySource':'quality_events-direct','lineStats.qualityAvailable':false,
    'lineStats.qualityAssumed':false,'lineStats.qualitySensorDevice':msg.directQualityTarget?.sensor||s.qualitySensorDevice||null,
    'lineStats.quality':null,'lineStats.firstQuality':null,'lineStats.normalDamageQuality':null,'lineStats.cutDamageQuality':null,
    'lineStats.ole':null,'lineStats.oee':null,
  });
  set['lineStats.directQualitySettled']=false;
  set['lineStats.directQualityCheckedAt']=new Date(0);
  msg.payload=original;msg.collection='shifts';msg.operation='updateOne';delete msg.error;return msg;
}

export function codewiseSaved(msg) {
  if(msg.payload?.acknowledged!==true)throw Error('Code-wise update was not acknowledged.');
  if(msg.payload.matchedCount!==1)throw Error('Code-wise update lost its lease or shift inputs changed. Reconciliation will reread the document.');
  msg.codeWiseResult={saved:true,shiftId:String(msg.codeWiseJob.doc._id),line:msg.codeWiseTarget.line,
    date:msg.codeWiseTarget.shiftDate,shift:msg.codeWiseTarget.shift};
  delete msg.codeWiseJob;delete msg.directQualityOriginalUpdate;delete msg.directQualityGrades;
  return msg;
}

export function codewiseFailure(msg,now=Date.now()) {
  const job=msg.codeWiseJob;
  const id=String(msg.error?.source?.id||'');
  const validation=['85a523bda9c0fac9','rx_cwr_query','rx_cwr_claim','rx_cwr_ack','bcc24442e31d89f7'].includes(id);
  const error=validation?String(msg.error?.message||'Validation failed.').slice(0,240):'Database or Influx request failed; check connection/server logs.';
  const retryAt=new Date(now+Math.min(3600000,60000*2**Math.min(Math.max(0,(job?.attempts||1)-1),6)));
  msg.codeWiseFailure={saved:false,line:job?.doc?.lineStats?.lineName||null,shiftId:job?.doc?String(job.doc._id):null,error,nextRetryAt:retryAt};
  if(!job?.claimed)return [null,{payload:msg.codeWiseFailure}];
  msg.collection='shifts';msg.operation='updateOne';
  msg.payload=[{_id:job.doc._id,'lineStats.codeWiseLeaseToken':job.token},{$set:{'lineStats.codeWiseStatus':'retry','lineStats.codeWiseNextRetryAt':retryAt,'lineStats.codeWiseLastError':error},$unset:{'lineStats.codeWiseLeaseToken':'','lineStats.codeWiseLeaseUntil':''}}];
  return [msg,null];
}
