// Serialized into Node-RED functions by build-daily-production-report.mjs.
export function dailyReportTools() {
  const DAY=86400000,OFFSET=330*60000,SHIFTS=['06-14','14-22','22-06'];
  const lines=['Glaze Line 1','Glaze Line 2','Glaze Line 3','Kiln 1','Kiln 2','Kiln 3','Keda 1','Keda 2','Keda 3'];
  const optionalLines=['Glaze Line 2','Kiln 3'];
  const meters=[{panel:'ATS1',device_id:1,label:'ATS CEB'},{panel:'ATS1',device_id:3,label:'MSB CEB'},{panel:'ATS1',device_id:5,label:'ATS KEDA2'}];
  const round=v=>v==null?null:Math.round((v+Number.EPSILON)*100)/100;
  const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  const change=(v,p)=>v!=null&&p>0?round((v-p)/p*100):null;
  const dateOf=t=>new Date(t+OFFSET).toISOString().slice(0,10);
  const start=date=>Date.parse(date+'T06:00:00+05:30');
  const previous=date=>dateOf(start(date)-DAY);
  const area=size=>{const match=/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(String(size||'').toLowerCase().replace(/×/g,'x').replace(/\s+/g,''));return match&&+match[1]>0&&+match[2]>0?+match[1]*+match[2]/10000:null;};
  function prepare(msg,now=Date.now()) {
    const finish=(status,error)=>{msg.statusCode=status;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error};return [null,msg];};
    const headers=msg.req?.headers||{};
    if(!headers['x-ruhanex-user'])return finish(401,'Sign in to view reports.');
    if(!['Admin','Manager'].includes(headers['x-ruhanex-role']))return finish(403,'Admin or Manager access required.');
    const date=msg.req?.query?.date;
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(start(date))||dateOf(start(date))!==date)return finish(400,'date must be a valid YYYY-MM-DD.');
    if(start(date)+DAY>now)return finish(409,'This API currently supports completed production days only. Select a day whose 06:00–06:00 period has ended.');
    const month=date.slice(0,7)+'-01',prev=previous(date),trendFrom=dateOf(start(date)-6*DAY),from=month<trendFrom?month:trendFrom;
    msg.daily={date,previousDate:prev,from:new Date(start(date)).toISOString(),to:new Date(start(date)+DAY).toISOString(),at:now};
    msg.collection='shifts';msg.operation='find';
    const projection={_id:1};
    for(const field of ['lineName','shiftDate','shift','production','plannedProductionMinutes','ratedLineSpeed','tileSize','tileSizes','multipleTileSizes','totalDowntimeMinutes','codeWiseStatus','qualityAvailable','qualityAssumed','totalOutputProductionSqm','qualityOutputProductionSqm'])projection['lineStats.'+field]=1;
    for(const field of ['totalTiles','firstTiles','normalDamageTiles','cutDamageTiles','undetectedTiles','unclassifiedTiles']){
      projection['lineStats.qualitySummary.'+field]=1;
      projection['lineStats.codeWiseProduction.qualityDetails.'+field]=1;
    }
    for(const field of ['designCode','tileSize','tileCount','production','qualityAvailable','qualityAssumed'])projection['lineStats.codeWiseProduction.'+field]=1;
    msg.payload=[{'lineStats.lineName':{$in:lines},'lineStats.shiftDate':{$gte:from,$lte:date}},{limit:5001,projection}];
    return [msg,null];
  }
  function stopsQuery(msg){
    if(!msg.daily||typeof msg.daily.date!=='string')throw Error('Daily report context missing after shifts read. Verify MongoDB node retains the input message.');
    if(!Array.isArray(msg.payload)||msg.payload.length>5000)throw Error('Invalid or excessive shift summaries.');
    msg.daily.timings={shiftsMs:Date.now()-msg.daily.at};msg.daily.stageAt=Date.now();
    msg.daily.shifts=msg.payload;msg.collection='stoppages';msg.operation='find';
    // Shift-boundary saving assigns each segment to its production date.
    // Never turn historical orphan/open documents into full-day completed stops.
    msg.payload=[{line:{$in:lines},date:msg.daily.date,stopStart_ts:{$lt:Date.parse(msg.daily.to)},stopStop_ts:{$gt:Date.parse(msg.daily.from)}},
      {limit:10001,projection:{line:1,device:1,date:1,shift:1,stopStart_ts:1,stopStop_ts:1,reason:1,downtimeCode:1,downtimeType:1,machine:1,machineCode:1,plannedCategory:1}}];return msg;
  }
  function energyQuery(msg){
    if(!Array.isArray(msg.payload)||msg.payload.length>10000)throw Error('Invalid or excessive stoppage result.');
    msg.daily.timings.stopsMs=Date.now()-msg.daily.stageAt;msg.daily.stageAt=Date.now();
    msg.daily.stops=msg.payload;delete msg.collection;delete msg.operation;
    const from=new Date(start(msg.daily.previousDate)).toISOString(),to=msg.daily.to;
    msg.query=`import "date"
import "timezone"
option location = timezone.location(name:"Asia/Colombo")
from(bucket:"energy_monitoring")
 |> range(start:time(v:${JSON.stringify(from)}),stop:time(v:${JSON.stringify(to)}))
 |> filter(fn:(r)=>r._measurement=="energy_data" and r._field=="energy_increment_kwh" and r.panel=="ATS1" and (r.device_id=="1" or r.device_id=="3" or r.device_id=="5"))
 |> filter(fn:(r)=>r._value>=0.0)
 |> group(columns:["panel","device_id"])
 |> aggregateWindow(every:30m,fn:sum,createEmpty:false,timeSrc:"_start")
 |> map(fn:(r)=>({r with reportDay:if r._time < time(v:${JSON.stringify(msg.daily.from)}) then "previous" else "selected",tariff:if date.hour(t:r._time)*60+date.minute(t:r._time)>=330 and date.hour(t:r._time)*60+date.minute(t:r._time)<1110 then "day" else if date.hour(t:r._time)*60+date.minute(t:r._time)>=1110 and date.hour(t:r._time)*60+date.minute(t:r._time)<1350 then "peak" else "offPeak"}))
 |> group(columns:["panel","device_id","reportDay","tariff"])
 |> reduce(identity:{kwh:0.0,samples:0,firstMs:0,lastMs:0},fn:(r,accumulator)=>({kwh:accumulator.kwh+float(v:r._value),samples:accumulator.samples+1,firstMs:if accumulator.samples==0 then int(v:r._time)/1000000 else accumulator.firstMs,lastMs:int(v:r._time)/1000000}))
 |> group(columns:[])`;
    delete msg.payload;return msg;
  }
  const qualityFields=['totalTiles','firstTiles','normalDamageTiles','cutDamageTiles','undetectedTiles','unclassifiedTiles'];
  const emptyQuality=()=>Object.fromEntries(qualityFields.map(k=>[k,0]));
  function quality(q){if(!q||qualityFields.some(k=>count(q[k])===null)||q.firstTiles+q.normalDamageTiles+q.cutDamageTiles+q.undetectedTiles+q.unclassifiedTiles!==q.totalTiles)return null;return q;}
  function finish(msg){
    const meta=msg.daily,warnings=[],seen=new Set(),docs=meta.shifts;
    meta.timings.energyMs=Date.now()-meta.stageAt;
    const warn=text=>{if(!warnings.includes(text))warnings.push(text);};
    for(const doc of docs){const s=doc.lineStats,key=JSON.stringify([s.lineName,s.shiftDate,s.shift]);if(seen.has(key))throw Error('Duplicate line/date/shift summaries; resolve duplicates before reporting.');seen.add(key);if(!SHIFTS.includes(s.shift))throw Error('Invalid saved shift identity.');}
    function day(date,details=false,shiftFilter=null){
      const output={lines:[],greenProductionSqm:0,kilnOutputSqm:0,sortedOutputSqm:0,sortedInputProductionSqm:0,firstQualityOutputSqm:0,quality:emptyQuality(),missingShifts:[],qualityIncomplete:false,productionIncomplete:false};
      const shiftDays=details&&!shiftFilter?SHIFTS.map(shift=>({shift,report:day(date,true,shift)})):null;
      const activeLines=lines.filter(line=>!optionalLines.includes(line)||docs.some(d=>d.lineStats.lineName===line&&d.lineStats.shiftDate===date));
      for(const line of activeLines){
        const selected=docs.filter(d=>d.lineStats.lineName===line&&d.lineStats.shiftDate===date&&(!shiftFilter||d.lineStats.shift===shiftFilter)).map(d=>d.lineStats);
        const missing=(shiftFilter?[shiftFilter]:SHIFTS).filter(shift=>!selected.some(s=>s.shift===shift));output.missingShifts.push(...missing.map(shift=>({line,shift,date})));
        const keda=line.startsWith('Keda'),designs=new Map();
        let input=0,production=0,target=0,targetTiles=0,targetMissing=false,targetTilesMissing=false,downtime=0,firstArea=0,qTotals=emptyQuality(),qIncomplete=false,invalid=false,designIncomplete=false;
        let measuredShifts=0,outputShifts=0,areaEntries=0;
        for(const s of selected){
          if(number(s.production)===null||number(s.totalDowntimeMinutes)===null){invalid=true;continue;}
          input+=s.production;downtime+=s.totalDowntimeMinutes;
          const planned=number(s.plannedProductionMinutes),speed=number(s.ratedLineSpeed);
          if(planned===null||speed===null){targetMissing=true;targetTilesMissing=true;}
          else {
            const tiles=planned*speed;targetTiles+=tiles;
            const sizes=[...(s.tileSizes||[]),...(s.codeWiseProduction||[]).filter(r=>r.tileCount>0).map(r=>r.tileSize)];
            const areas=[...new Set((sizes.length?sizes:[s.tileSize]).map(area))];
            if(tiles===0)target+=0;
            else if(s.multipleTileSizes===true||areas.length!==1||areas[0]===null)targetMissing=true;
            else target+=tiles*areas[0];
          }
          const q=s.qualityAvailable===true&&s.qualityAssumed!==true?quality(s.qualitySummary):null;
          if(keda){
            if(!q){qIncomplete=true;}else {measuredShifts++;for(const f of qualityFields)qTotals[f]+=q[f];}
            const out=number(s.totalOutputProductionSqm??s.qualityOutputProductionSqm);
            if(!q||out===null)qIncomplete=true;else {production+=out;outputShifts++;}
          }else production+=s.production;
          if(!Array.isArray(s.codeWiseProduction)||s.codeWiseStatus==='retry'||s.codeWiseStatus==='pending'){designIncomplete=true;continue;}
          let allocatedInput=0,allocatedQ=emptyQuality(),shiftFirst=0;
          for(const r of s.codeWiseProduction){
            const size=String(r.tileSize||'').toLowerCase().replace(/×/g,'x').replace(/\s+/g,''),a=area(size);
            if(!r.designCode||a===null||number(r.production)===null||count(r.tileCount)===null){designIncomplete=true;continue;}
            allocatedInput+=r.production;
            const key=JSON.stringify([r.designCode,size]);
            if(!designs.has(key))designs.set(key,{designCode:r.designCode,tileSize:size,inputTiles:0,inputProductionSqm:0,outputProductionSqm:0,firstQualityOutputSqm:0,...emptyQuality(),qualityComplete:true,measuredEntries:0});
            const d=designs.get(key);d.inputTiles+=r.tileCount;d.inputProductionSqm+=r.production;
            if(!keda){d.outputProductionSqm+=r.production;continue;}
            const rq=r.qualityAvailable===true&&r.qualityAssumed!==true?quality(r.qualityDetails):null;
            if(!rq){d.qualityComplete=false;designIncomplete=true;continue;}
            d.measuredEntries++;areaEntries++;
            for(const f of qualityFields){d[f]+=rq[f];allocatedQ[f]+=rq[f];}
            d.outputProductionSqm+=rq.totalTiles*a;d.firstQualityOutputSqm+=rq.firstTiles*a;shiftFirst+=rq.firstTiles*a;
          }
          if(Math.abs(allocatedInput-s.production)>0.05)designIncomplete=true;
          if(keda){firstArea+=shiftFirst;if(!q||qualityFields.some(f=>allocatedQ[f]!==q[f])){designIncomplete=true;qIncomplete=true;}}
        }
        const complete=!missing.length&&!invalid,qualityComplete=complete&&!qIncomplete&&!designIncomplete;
        const pct=(n,d)=>d>0?round(n/d*100):null;
        const row={line,complete,missingShifts:missing,designBreakdownComplete:!designIncomplete&&complete,
          inputProductionSqm:complete?round(input):null,outputProductionSqm:keda?(outputShifts?round(production):null):complete?round(production):null,
          targetProductionSqm:complete&&!targetMissing?round(target):null,targetTiles:complete&&!targetTilesMissing?round(targetTiles):null,
          targetBasis:'plannedProductionMinutes × ratedLineSpeed × single-size tile area',
          targetAchievementPercent:complete&&!targetMissing&&(!keda||outputShifts>0)?pct(production,target):null,
          totalDowntimeMinutes:complete?round(downtime):null,qualityComplete:keda?qualityComplete:null,
          measuredShifts,outputShifts,qualityCoverageBasis:keda?'available-measured-data':null,
          firstQualityPercent:keda?pct(qTotals.firstTiles,qTotals.totalTiles):null,
          normalDamagePercent:keda?pct(qTotals.normalDamageTiles,qTotals.totalTiles):null,
          cutDamagePercent:keda?pct(qTotals.cutDamageTiles,qTotals.totalTiles):null,
          firstQualityOutputSqm:keda&&areaEntries?round(firstArea):null,
          designs:details?[...designs.values()].map(d=>({...d,inputProductionSqm:round(d.inputProductionSqm),outputProductionSqm:keda&&!d.measuredEntries?null:round(d.outputProductionSqm),firstQualityOutputSqm:keda&&d.measuredEntries?round(d.firstQualityOutputSqm):null,
            firstQualityPercent:keda&&d.measuredEntries?pct(d.firstTiles,d.totalTiles):null,normalDamagePercent:keda&&d.measuredEntries?pct(d.normalDamageTiles,d.totalTiles):null,cutDamagePercent:keda&&d.measuredEntries?pct(d.cutDamageTiles,d.totalTiles):null})):[]};
        if(details){
          if(shiftDays)row.shifts=shiftDays.map(({shift,report})=>({shift,...report.lines.find(item=>item.line===line)}));
          const stops=meta.stops.filter(s=>s.line===line&&s.date===meta.date&&(!shiftFilter||s.shift===shiftFilter)).map(s=>{
            const originalStart=number(s.stopStart_ts),originalEnd=s.stopStop_ts==null?null:number(s.stopStop_ts);
            if(originalStart===null||originalEnd===null||originalEnd<=originalStart)return null;
            const a=Math.max(originalStart,Date.parse(meta.from)),b=Math.min(originalEnd,Date.parse(meta.to));if(b<=a)return null;
            return {id:String(s._id),line:s.line,shift:s.shift,from:new Date(a).toISOString(),to:new Date(b).toISOString(),durationMinutes:round((b-a)/60000),reason:String(s.reason||'').trim()||null,downtimeType:String(s.downtimeType||'').trim().toLowerCase()||null,plannedCategory:s.plannedCategory||null,machine:s.machine||s.machineCode||null,clipped:a!==originalStart||b!==originalEnd,openInSource:originalEnd===null};
          }).filter(Boolean).sort((a,b)=>b.durationMinutes-a.durationMinutes||a.from.localeCompare(b.from));
          row.longestDowntimes=stops.slice(0,5);
          row.topFiveMinutes=round(row.longestDowntimes.reduce((n,s)=>n+s.durationMinutes,0));
          row.downtimesByType=Object.fromEntries(['planned','unplanned'].map(type=>{
            const matches=stops.filter(s=>s.downtimeType===type),longestDowntimes=matches.slice(0,5);
            return [type,{longestDowntimes,stopCount:matches.length,totalDowntimeMinutes:round(matches.reduce((n,s)=>n+s.durationMinutes,0)),topFiveMinutes:round(longestDowntimes.reduce((n,s)=>n+s.durationMinutes,0))}];
          }));
        }
        output.lines.push(row);
        if(!complete)output.productionIncomplete=true;
        if(keda){output.sortedInputProductionSqm+=input;output.sortedOutputSqm+=production;output.firstQualityOutputSqm+=firstArea;for(const f of qualityFields)output.quality[f]+=qTotals[f];if(!qualityComplete)output.qualityIncomplete=true;}
        else output[line.startsWith('Glaze')?'greenProductionSqm':'kilnOutputSqm']+=production;
      }
      for(const field of ['greenProductionSqm','kilnOutputSqm','sortedOutputSqm','sortedInputProductionSqm','firstQualityOutputSqm'])output[field]=round(output[field]);
      for(const [prefix,field]of [['Glaze','greenProductionSqm'],['Kiln','kilnOutputSqm'],['Keda','sortedInputProductionSqm']])if(output.lines.some(l=>l.line.startsWith(prefix)&&!l.complete))output[field]=null;
      if(!output.lines.some(l=>l.line.startsWith('Keda')&&l.outputShifts>0))output.sortedOutputSqm=null;
      if(!output.lines.some(l=>l.line.startsWith('Keda')&&l.firstQualityOutputSqm!==null))output.firstQualityOutputSqm=null;
      return output;
    }
    const selected=day(meta.date,true),prev=day(meta.previousDate);
    const trendDays=Array.from({length:7},(_,index)=>{
      const date=dateOf(start(meta.date)-(6-index)*DAY),summary=date===meta.date?selected:date===meta.previousDate?prev:day(date);
      return {date,greenProductionSqm:summary.greenProductionSqm,kilnOutputSqm:summary.kilnOutputSqm,
        sortedOutputSqm:summary.sortedOutputSqm,firstQualityPercent:summary.quality.totalTiles>0?round(summary.quality.firstTiles/summary.quality.totalTiles*100):null,
        qualityPartial:summary.qualityIncomplete};
    });
    const monthDocs=docs.filter(d=>d.lineStats.shiftDate>=meta.date.slice(0,7)+'-01'&&d.lineStats.shiftDate<=meta.date&&d.lineStats.lineName.startsWith('Keda'));
    function mtd(include){let first=0,total=0,valid=true,firstArea=0,areaEntries=0;const to=start(meta.date)+(include?DAY:0),from=start(meta.date.slice(0,7)+'-01');
      for(let t=from;t<to;t+=DAY)for(const line of lines.filter(l=>l.startsWith('Keda')))for(const shift of SHIFTS)if(!seen.has(JSON.stringify([line,dateOf(t),shift])))valid=false;
      for(const doc of monthDocs){const s=doc.lineStats;if(!include&&s.shiftDate===meta.date)continue;const q=s.qualityAvailable===true&&s.qualityAssumed!==true?quality(s.qualitySummary):null;if(!q){valid=false;continue;}first+=q.firstTiles;total+=q.totalTiles;
        for(const entry of s.codeWiseProduction||[]){const a=area(entry.tileSize),rq=entry.qualityAvailable===true&&entry.qualityAssumed!==true?quality(entry.qualityDetails):null;if(a!==null&&rq){firstArea+=rq.firstTiles*a;areaEntries++;}}
      }
      return {firstTiles:first,totalTiles:total,complete:valid,percent:total>0?first/total*100:null,firstQualityOutputSqm:areaEntries?round(firstArea):null};
    }
    const before=mtd(false),after=mtd(true);
    function energy(which){
      if(meta.energyFailed)return {available:false,complete:false,totalKwh:null,dayKwh:null,peakKwh:null,offPeakKwh:null,meters:[],error:'Energy query unavailable.'};
      const rows=Array.isArray(msg.payload)?msg.payload:[],result={available:false,complete:true,totalKwh:0,dayKwh:0,peakKwh:0,offPeakKwh:0,meters:[]};
      for(const meter of meters){const item={...meter,complete:true,totalKwh:0};for(const tariff of ['day','peak','offPeak']){
        const matching=rows.filter(r=>r.reportDay===which&&r.panel===meter.panel&&String(r.device_id)===String(meter.device_id)&&r.tariff===tariff);
        if(matching.length>1)throw Error('Duplicate energy aggregate.');const r=matching[0];
        const value=r&&number(r.kwh);if(value==null||!Number.isSafeInteger(r.samples)||r.samples<=0){item.complete=false;item[tariff+'Kwh']=null;result.complete=false;continue;}
        result.available=true;item[tariff+'Kwh']=round(value);item.totalKwh+=value;result[tariff+'Kwh']+=value;
      }item.totalKwh=item.complete?round(item.totalKwh):null;result.meters.push(item);}
      for(const tariff of ['day','peak','offPeak'])result[tariff+'Kwh']=result.meters.every(m=>m[tariff+'Kwh']!==null)?round(result[tariff+'Kwh']):null;
      result.totalKwh=result.complete?round(result.dayKwh+result.peakKwh+result.offPeakKwh):null;return result;
    }
    const energyNow=energy('selected'),energyPrev=energy('previous');
    const difference=(current,previous)=>current!=null&&previous!=null?round(current-previous):null;
    energyNow.changePercent=change(energyNow.totalKwh,energyPrev.totalKwh);
    energyNow.differenceKwh=difference(energyNow.totalKwh,energyPrev.totalKwh);
    for(const p of ['day','peak','offPeak']){energyNow[p+'ChangePercent']=change(energyNow[p+'Kwh'],energyPrev[p+'Kwh']);energyNow[p+'DifferenceKwh']=difference(energyNow[p+'Kwh'],energyPrev[p+'Kwh']);}
    energyNow.method='Sum accepted energy_increment_kwh samples by timestamp; no boundary proration.';
    energyNow.tariffHours={day:'05:30–18:30',peak:'18:30–22:30',offPeak:'22:30–05:30'};
    warn('Energy presence does not prove uninterrupted telemetry; missing intervals within a tariff cannot be detected from increment sums alone.');
    if(selected.missingShifts.length)warn('Selected-day shift summaries are missing; affected totals are unavailable.');
    if(selected.qualityIncomplete)warn('Quality and sorted output use available measured data only. Shifts/designs without sensor data are excluded; totals may cover only part of the day.');
    if(!before.complete||!after.complete)warn('Month-to-date quality and its impact use available measured tiles only, excluding periods before sensors were installed or without measurements.');
    if(!energyNow.complete)warn('Energy is unavailable or missing at least one meter/tariff aggregate.');
    const firstPct=selected.quality.totalTiles>0?round(selected.quality.firstTiles/selected.quality.totalTiles*100):null;
    msg.statusCode=200;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
    msg.payload={success:true,date:meta.date,previousDate:meta.previousDate,timezone:'Asia/Colombo',status:'completed',period:{from:meta.from,to:meta.to},asOf:new Date(meta.at).toISOString(),source:'shifts+stoppages+energy_increment_kwh',
      timings:{...meta.timings,totalMs:Date.now()-meta.at},totals:{greenProductionSqm:selected.greenProductionSqm,kilnOutputSqm:selected.kilnOutputSqm,sortedOutputSqm:selected.sortedOutputSqm,sortedInputProductionSqm:selected.sortedInputProductionSqm,firstQualityOutputSqm:selected.firstQualityOutputSqm,firstQualityPercent:firstPct,firstQualityOutputLabel:'A+LA+C'},
      comparisons:{greenChangePercent:change(selected.greenProductionSqm,prev.greenProductionSqm),kilnChangePercent:change(selected.kilnOutputSqm,prev.kilnOutputSqm),sortedChangePercent:change(selected.sortedOutputSqm,prev.sortedOutputSqm),sortedComparisonBasis:'available-measured-output',sortedComparisonComplete:!selected.qualityIncomplete&&!prev.qualityIncomplete,qualityImpactPercentagePoints:before.percent!=null&&after.percent!=null?round(after.percent-before.percent):null},
      quality:{...selected.quality,coverageBasis:'available-measured-data',partial:selected.qualityIncomplete,mtdBeforePercent:round(before.percent),mtdIncludingDayPercent:round(after.percent),mtdFirstQualityOutputSqm:after.firstQualityOutputSqm,mtdComplete:after.complete},
      trend:{basis:'production-day',from:trendDays[0].date,to:meta.date,days:trendDays},
      lines:{glaze:selected.lines.filter(l=>l.line.startsWith('Glaze')),kilns:selected.lines.filter(l=>l.line.startsWith('Kiln')),keda:selected.lines.filter(l=>l.line.startsWith('Keda'))},
      shifts:SHIFTS.map(shift=>{const subset=docs.filter(d=>d.lineStats.shiftDate===meta.date&&d.lineStats.shift===shift).map(d=>d.lineStats);const sum=(prefix,field)=>{const expected=selected.lines.filter(l=>l.line.startsWith(prefix));const group=subset.filter(s=>expected.some(l=>l.line===s.lineName));if(prefix==='Keda'){const measured=group.filter(s=>s.qualityAvailable===true&&s.qualityAssumed!==true&&quality(s.qualitySummary)&&number(s.totalOutputProductionSqm??s.qualityOutputProductionSqm)!==null);return measured.length?round(measured.reduce((n,s)=>n+(s.totalOutputProductionSqm??s.qualityOutputProductionSqm),0)):null;}return group.length===expected.length&&group.every(s=>number(s[field])!==null)?round(group.reduce((n,s)=>n+s[field],0)):null;};return {shift,greenProductionSqm:sum('Glaze','production'),kilnOutputSqm:sum('Kiln','production'),sortedOutputSqm:sum('Keda','totalOutputProductionSqm')};}),
      energy:energyNow,coverage:{complete:!selected.productionIncomplete&&!selected.qualityIncomplete&&selected.lines.every(l=>l.designBreakdownComplete)&&energyNow.complete,missingShifts:selected.missingShifts,warnings}};
    for(const shift of msg.payload.shifts){
      const measured=docs.filter(d=>d.lineStats.shiftDate===meta.date&&d.lineStats.shift===shift.shift&&d.lineStats.lineName.startsWith('Keda')).map(d=>d.lineStats).filter(s=>s.qualityAvailable===true&&s.qualityAssumed!==true).map(s=>quality(s.qualitySummary)).filter(Boolean);
      const total=measured.reduce((n,q)=>n+q.totalTiles,0),first=measured.reduce((n,q)=>n+q.firstTiles,0);
      shift.firstQualityPercent=total>0?round(first/total*100):null;
    }
    delete msg.daily;return msg;
  }
  return {prepare,stopsQuery,energyQuery,finish};
}
