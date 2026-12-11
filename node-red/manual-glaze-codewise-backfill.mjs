export function backfillLookup(msg) {
  msg.backfillApply=msg.backfillApply===true;
  msg.backfillIdentity={device:'RX-CNT-1001',line:'Glaze Line 1',date:'2026-12-10',shift:'14-22'};
  const t=msg.backfillIdentity;
  msg.payload=[{'lineStats.device':t.device,'lineStats.lineName':t.line,'lineStats.shiftDate':t.date,'lineStats.shift':t.shift},{limit:2}];
  return msg;
}

export function backfillQuery(msg) {
  if(!Array.isArray(msg.payload)||msg.payload.length!==1)throw Error('Expected exactly one saved Glaze Line 1 shift. Nothing written.');
  const doc=msg.payload[0],s=doc.lineStats;
  const from=Date.parse(s.shiftStart),to=Date.parse(s.shiftEnd);
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to>Date.now())throw Error('Invalid or unfinished shift interval.');
  if(!Number.isSafeInteger(s.tileCount)||s.tileCount<0)throw Error('Invalid saved shift tile count.');
  if(Array.isArray(s.codeWiseProduction)&&s.codeWiseProduction.length)throw Error('Code-wise production already exists. Nothing overwritten.');
  if(s.codeWiseProduction!=null&&!Array.isArray(s.codeWiseProduction))throw Error('Unexpected existing code-wise data. Nothing overwritten.');
  msg.backfillDocument=doc;
  msg.codeWiseTarget={device:s.device,line:s.lineName,shift:s.shift,shiftDate:s.shiftDate,fromTime:s.shiftStart,toTime:s.shiftEnd};
  const q=v=>JSON.stringify(String(v));
  msg.query=`from(bucket:"RCLH") |> range(start:time(v:${q(s.shiftStart)}),stop:time(v:${q(s.shiftEnd)})) |> filter(fn:(r)=>r._measurement=="tile_events" and r._field=="shift_count" and r.device==${q(s.device)} and r.shift==${q(s.shift)} and r.shiftDate==${q(s.shiftDate)}) |> group(columns:["device","shift","shiftDate"]) |> sort(columns:["_time"]) |> keep(columns:["_time","_value","designCode","tileSize","productionRunId","productionRunStartTime"])`;
  delete msg.payload;return msg;
}

export function validateBackfillRows(msg) {
  if(!Array.isArray(msg.payload)||!msg.payload.length)throw Error('No Influx tile events returned. Nothing written.');
  const s=msg.backfillDocument.lineStats,from=Date.parse(s.shiftStart),to=Date.parse(s.shiftEnd);
  const rows=msg.payload.map(row=>({...row,tileSize:String(row.tileSize||'').toLowerCase().replace(/×/g,'x').replace(/\s+/g,'')}))
    .sort((a,b)=>Date.parse(a._time)-Date.parse(b._time));
  let previous=0,lastCount=null;
  const accepted=[];
  const diagnostics={rawRows:rows.length,usedRows:0,ignoredRollbacks:0,expectedTileCount:s.tileCount,maxCount:0,lastRecordedCount:null,rollbackExamples:[]};
  msg.backfillDiagnostics=diagnostics;
  for(const row of rows){
    const time=Date.parse(row._time),count=Number(row._value);
    if(!Number.isFinite(time)||time<from||time>=to)throw Error(`Invalid/out-of-shift timestamp ${String(row._time)}. Nothing written.`);
    if(row._value==null||row._value===''||!Number.isSafeInteger(count)||count<0)throw Error(`Invalid counter value at ${String(row._time)}. Nothing written.`);
    lastCount=count;diagnostics.lastRecordedCount=count;
    if(count<previous){
      diagnostics.ignoredRollbacks++;
      if(diagnostics.rollbackExamples.length<10)diagnostics.rollbackExamples.push({time:new Date(time).toISOString(),previousCount:previous,receivedCount:count});
      if(msg.backfillIgnoreRollbacks!==true)throw Error(`Counter moved backwards at ${String(row._time)}: ${previous} -> ${count}. Nothing written. See diagnostics; a reset cannot be assumed stale.`);
      continue;
    }
    if(count>previous){
      if(typeof row.designCode!=='string'||!row.designCode.trim()||row.designCode.trim().toLowerCase()==='unknown')throw Error('Design metadata missing on produced tiles. Nothing guessed.');
      const size=/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(row.tileSize);
      if(!size||Number(size[1])<=0||Number(size[2])<=0)throw Error('Tile-size metadata missing on produced tiles. Nothing guessed.');
    }
    previous=count;
    diagnostics.maxCount=previous;accepted.push(row);diagnostics.usedRows=accepted.length;
  }
  if(previous!==s.tileCount||lastCount!==s.tileCount)throw Error(`Influx maximum ${previous}, last reading ${lastCount}, saved shift count ${s.tileCount} do not agree. Nothing written.`);
  msg.backfillRowCount=rows.length;msg.payload=accepted;return msg;
}

export function finishBackfillCalculation(msg) {
  const doc=msg.backfillDocument,s=doc.lineStats,set=msg.payload?.[1]?.$set;
  if(!set)throw Error('Code-wise calculation did not produce an update.');
  const codes=set['lineStats.codeWiseProduction'],timeline=set['lineStats.codeWiseProductionTimeline'];
  if(!Array.isArray(codes)||!codes.length)throw Error('No code-wise production calculated. Nothing written.');
  const count=codes.reduce((n,r)=>n+r.tileCount,0),production=Number(set['lineStats.production']);
  if(count!==s.tileCount||!Number.isFinite(production)||s.production==null||!Number.isFinite(Number(s.production))||Math.abs(production-Number(s.production))>0.011)throw Error('Calculated totals do not match the saved shift. Nothing written.');
  const fields={};
  for(const key of ['codeWiseProduction','codeWiseProductionTimeline','sizeWiseProduction','tileSizes','multipleTileSizes','codeWiseUpdatedAt'])fields['lineStats.'+key]=set['lineStats.'+key];
  fields['lineStats.codeWiseBackfill']={at:new Date().toISOString(),source:'manual-tile-events-backfill',rows:msg.backfillRowCount,ignoredRollbacks:msg.backfillDiagnostics?.ignoredRollbacks||0};
  msg.backfillPreview={saved:false,mode:msg.backfillApply?'apply':'preview',shiftId:String(doc._id),...msg.backfillIdentity,
    influxRows:msg.backfillRowCount,tileCount:count,productionSqm:production,codeWiseProduction:codes,timelineRuns:timeline.length,
    diagnostics:msg.backfillDiagnostics,warning:msg.backfillDiagnostics?.ignoredRollbacks?'Lower counter readings were explicitly ignored. Verify they are stale readings, not a real counter reset, before applying.':null};
  if(!msg.backfillApply)return [null,{payload:msg.backfillPreview}];
  msg.payload=[{_id:doc._id,'lineStats.device':s.device,'lineStats.shiftDate':s.shiftDate,'lineStats.shift':s.shift,
    'lineStats.tileCount':s.tileCount,'lineStats.production':s.production,'lineStats.updatedAt':s.updatedAt,
    $or:[{'lineStats.codeWiseProduction':{$exists:false}},{'lineStats.codeWiseProduction':{$size:0}}]},{$set:fields}];
  return [msg,null];
}

export function backfillSaved(msg) {
  if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)throw Error('Shift changed or no longer needs backfill. No matching document updated. Preview again.');
  return {payload:{...msg.backfillPreview,saved:true,message:'Existing shift code-wise production repaired. No new shift document or Telegram report created.'}};
}
