// Serialized into the Node-RED report formatter; no external modules needed there.
export function designsReportTools() {
  const lines=['Glaze Line 1','Glaze Line 2','Glaze Line 3','Kiln 1','Kiln 2','Kiln 3','Keda 1','Keda 2','Keda 3'];
  const shifts=['06-14','14-22','22-06'];
  const fields=['totalTiles','firstTiles','normalDamageTiles','cutDamageTiles','undetectedTiles','unclassifiedTiles'];
  const zero=()=>Object.fromEntries(fields.map(key=>[key,0]));
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  const round=n=>Math.round((n+Number.EPSILON)*100)/100;
  const percent=(n,d)=>d>0?round(n/d*100):null;
  const size=v=>{
    const match=/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(String(v||'').trim().toLowerCase().replace(/×/g,'x').replace(/\s+/g,''));
    return match&&+match[1]>0&&+match[2]>0?[+match[1],+match[2]].join('x'):null;
  };
  const code=v=>typeof v==='string'&&v.trim()&&!/^(unknown|not assigned)$/i.test(v.trim())?v.trim():null;
  const area=v=>v.split('x').map(Number).reduce((a,b)=>a*b)/10000;
  const validQuality=q=>q&&fields.every(f=>count(q[f]))&&q.firstTiles+q.normalDamageTiles+q.cutDamageTiles+q.undetectedTiles+q.unclassifiedTiles===q.totalTiles;
  function prepare(msg,now=Date.now()) {
    const fail=(status,error)=>{msg.statusCode=status;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};msg.payload={success:false,error};return [null,msg];};
    const headers=msg.req?.headers||{};
    if(!headers['x-ruhanex-user'])return fail(401,'Sign in to view designs.');
    if(!['Admin','Manager'].includes(headers['x-ruhanex-role']))return fail(403,'Admin or Manager access required.');
    const currentMonth=new Date(now+330*60000).toISOString().slice(0,7),month=msg.req?.query?.month||currentMonth;
    if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000)return fail(400,'month must be YYYY-MM, year 2000 or later.');
    if(month>currentMonth)return fail(400,'Future months are not available.');
    const next=new Date(month+'-01T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);
    msg.designsReport={month,nextDate:next.toISOString().slice(0,10),at:now};
    const projection={_id:1};
    for(const key of ['lineName','shiftDate','shift','shiftStart','shiftEnd','codeWiseStatus','qualityAvailable','qualityAssumed','qualitySummary.gradeSegments','qualityCatalogueSnapshot'])projection['lineStats.'+key]=1;
    for(const key of ['designCode','tileSize','tileCount','production','firstProducedAt','lastProducedAt','qualityAvailable','qualityAssumed',...fields.map(f=>'qualityDetails.'+f)])projection['lineStats.codeWiseProduction.'+key]=1;
    for(const key of ['designCode','tileSize','startTime','endTime'])projection['lineStats.codeWiseProductionTimeline.'+key]=1;
    msg.payload=[{'lineStats.lineName':{$in:lines},'lineStats.shiftDate':{$gte:month+'-01',$lt:msg.designsReport.nextDate}},{limit:3001,projection}];
    return [msg,null];
  }
  function format(msg) {
    const meta=msg.designsReport;
    if(!meta||!Array.isArray(msg.payload)||msg.payload.length>3000)throw Error('Invalid or excessive designs report query result.');
    const products=new Map(),seen=new Set();let through=null,usedShifts=0,skippedEntries=0,excludedOpenShifts=0;
    function product(design,tileSize){
      const key=JSON.stringify([design,tileSize]);
      if(!products.has(key))products.set(key,{designCode:design,tileSize,greenProductionSqm:null,kilnProductionSqm:null,sortedProductionSqm:null,greenStartedAt:null,greenLastProducedAt:null,...zero(),qualityAvailable:false,grades:new Map()});
      return products.get(key);
    }
    function times(p,row,start,end){
      for(const [field,value]of [['greenStartedAt',row.startTime??row.firstProducedAt],['greenLastProducedAt',row.endTime??row.lastProducedAt]]){
        const time=Date.parse(value);
        if(!Number.isFinite(time)||time<start||time>=end)continue;
        if(!p[field]||(field==='greenStartedAt'?time<Date.parse(p[field]):time>Date.parse(p[field])))p[field]=new Date(time).toISOString();
      }
    }
    function addQuality(p,q,grades=[]){
      if(!q.totalTiles)return;
      for(const f of fields){p[f]+=q[f];if(!count(p[f]))throw Error('Design quality exceeds safe integer range.');}
      p.sortedProductionSqm=(p.sortedProductionSqm??0)+q.totalTiles*area(p.tileSize);p.qualityAvailable=true;
      for(const grade of grades){
        const key=JSON.stringify([grade.gradeNumber,grade.grade,grade.category]);
        const g=p.grades.get(key)||{...grade,tiles:0,boxes:0};g.tiles+=grade.tiles;g.boxes+=grade.boxes;p.grades.set(key,g);
      }
    }
    for(const doc of msg.payload){
      const s=doc?.lineStats;
      if(!s||!lines.includes(s.lineName)||!shifts.includes(s.shift)||typeof s.shiftDate!=='string'||s.shiftDate<meta.month+'-01'||s.shiftDate>=meta.nextDate)throw Error('Unexpected saved shift identity.');
      const identity=JSON.stringify([s.lineName,s.shiftDate,s.shift]);
      if(seen.has(identity))throw Error('Duplicate saved line/date/shift summary.');seen.add(identity);
      const start=Date.parse(s.shiftStart),end=Date.parse(s.shiftEnd);
      if(!Number.isFinite(start)||!Number.isFinite(end)||end-start!==28800000||start!==Date.parse(s.shiftDate+'T'+s.shift.slice(0,2)+':00:00+05:30'))throw Error('Invalid saved shift interval.');
      if(end>meta.at){excludedOpenShifts++;continue;}
      usedShifts++;if(!through||end>Date.parse(through))through=new Date(end).toISOString();
      const keda=s.lineName.startsWith('Keda');
      if(!keda&&s.codeWiseStatus!=='pending'&&s.codeWiseStatus!=='retry'){
        for(const r of s.codeWiseProduction||[]){
          const design=code(r.designCode),tileSize=size(r.tileSize);
          if(!design||!tileSize||!finite(r.production)||!count(r.tileCount)){skippedEntries++;continue;}
          if(!r.tileCount&&!r.production)continue;
          const p=product(design,tileSize),field=s.lineName.startsWith('Glaze')?'greenProductionSqm':'kilnProductionSqm';
          p[field]=(p[field]??0)+r.production;
          if(field==='greenProductionSqm')times(p,r,start,end);
        }
        if(s.lineName.startsWith('Glaze'))for(const run of s.codeWiseProductionTimeline||[]){
          const design=code(run.designCode),tileSize=size(run.tileSize),p=products.get(JSON.stringify([design,tileSize]));
          if(p)times(p,run,start,end);
        }
      }
      if(!keda||s.qualityAvailable!==true||s.qualityAssumed===true)continue;
      const segments=s.qualitySummary?.gradeSegments;
      if(Array.isArray(segments)&&Array.isArray(s.qualityCatalogueSnapshot)){
        const catalogue=new Map(s.qualityCatalogueSnapshot.map(g=>[String(g.grade||'').trim().toLowerCase(),g]));
        for(const segment of segments){
          const design=code(segment.designCode),tileSize=size(segment.tileSize),factor=segment.tilesPerBox;
          if(!design||!tileSize||!count(factor)||factor===0||!Array.isArray(segment.gradeBoxes)||segment.gradeBoxes.length!==16||!segment.gradeBoxes.every(count)){skippedEntries++;continue;}
          const q=zero(),grades=[];
          segment.gradeBoxes.forEach((boxes,gradeNumber)=>{
            const tiles=boxes*factor;if(!count(tiles))throw Error('Grade tiles exceed safe integer range.');
            const grade=gradeNumber===0?null:segment.designGrades?.[String(gradeNumber)]||null,definition=catalogue.get(String(grade||'').trim().toLowerCase());
            const raw=String(definition?.category??'').trim(),category=gradeNumber!==0&&['1','2','3'].includes(raw)?Number(raw):null;
            const field=gradeNumber===0?'undetectedTiles':category===1?'firstTiles':category===2?'normalDamageTiles':category===3?'cutDamageTiles':'unclassifiedTiles';
            q.totalTiles+=tiles;q[field]+=tiles;
            if(boxes)grades.push({gradeNumber,grade,category,description:definition?.description||'',boxes,tiles});
          });
          if(!validQuality(q))throw Error('Invalid saved grade segment totals.');
          if(q.totalTiles)addQuality(product(design,tileSize),q,grades);
        }
      }else{
        // Older summaries may have category totals per run but no grade snapshot.
        for(const r of s.codeWiseProduction||[]){
          if(r.qualityAvailable!==true||r.qualityAssumed===true)continue;
          const design=code(r.designCode),tileSize=size(r.tileSize),q=r.qualityDetails;
          if(!design||!tileSize||!validQuality(q)){skippedEntries++;continue;}
          if(q.totalTiles)addQuality(product(design,tileSize),q);
        }
      }
    }
    const sizes=new Map(),totals={designCount:0,designSizeCount:products.size,greenProductionSqm:null,kilnProductionSqm:null,sortedProductionSqm:null,firstQualityOutputSqm:null,...zero()};
    for(const p of products.values()){
      for(const field of ['greenProductionSqm','kilnProductionSqm','sortedProductionSqm']){
        if(p[field]!==null){if(!finite(p[field]))throw Error('Invalid production total.');totals[field]=(totals[field]??0)+p[field];p[field]=round(p[field]);}
      }
      if(p.qualityAvailable){for(const f of fields){totals[f]+=p[f];if(!count(totals[f]))throw Error('Monthly quality exceeds safe integer range.');}totals.firstQualityOutputSqm=(totals.firstQualityOutputSqm??0)+p.firstTiles*area(p.tileSize);}
      const row={...p,grades:[...p.grades.values()].sort((a,b)=>a.gradeNumber-b.gradeNumber||String(a.grade||'').localeCompare(String(b.grade||''))),firstQualityPercent:percent(p.firstTiles,p.totalTiles),normalDamagePercent:percent(p.normalDamageTiles,p.totalTiles),cutDamagePercent:percent(p.cutDamageTiles,p.totalTiles),otherQualityPercent:percent(p.undetectedTiles+p.unclassifiedTiles,p.totalTiles)};
      if(!sizes.has(p.tileSize))sizes.set(p.tileSize,{tileSize:p.tileSize,designs:[],best:null,worst:null});
      sizes.get(p.tileSize).designs.push(row);
    }
    totals.designCount=new Set([...products.values()].map(p=>p.designCode)).size;
    totals.firstQualityPercent=percent(totals.firstTiles,totals.totalTiles);
    for(const f of ['greenProductionSqm','kilnProductionSqm','sortedProductionSqm','firstQualityOutputSqm'])if(totals[f]!==null)totals[f]=round(totals[f]);
    const groups=[...sizes.values()].sort((a,b)=>a.tileSize.localeCompare(b.tileSize,undefined,{numeric:true}));
    for(const group of groups){
      group.designs.sort((a,b)=>a.designCode.localeCompare(b.designCode,undefined,{numeric:true}));
      const measured=group.designs.filter(p=>p.qualityAvailable&&p.totalTiles>0);
      const rank=direction=>[...measured].sort((a,b)=>direction*(a.firstTiles/a.totalTiles-b.firstTiles/b.totalTiles)||b.totalTiles-a.totalTiles||a.designCode.localeCompare(b.designCode))[0];
      const summary=p=>p?{designCode:p.designCode,tileSize:p.tileSize,firstQualityPercent:p.firstQualityPercent,totalTiles:p.totalTiles}:null;
      group.best=summary(rank(-1));group.worst=summary(rank(1));
    }
    msg.statusCode=200;msg.headers={'Content-Type':'application/json','Cache-Control':'no-store'};
    msg.payload={success:true,month:meta.month,timezone:'Asia/Colombo',source:'shifts',coverage:'saved-completed-shifts',through,asOf:new Date(meta.at).toISOString(),totals,sizes:groups,diagnostics:{usedShifts,excludedOpenShifts,skippedEntries}};
    delete msg.designsReport;return msg;
  }
  return {prepare,format};
}
