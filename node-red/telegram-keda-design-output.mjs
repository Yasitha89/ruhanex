// Embedded into the existing Telegram report function; no runtime imports needed.
export function kedaDesignOutputRows(entries) {
  const number=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
  const escape=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const codes=new Map();
  // Aggregate saved production runs only; never add codeWiseProductionTimeline.
  for(const row of Array.isArray(entries)?entries:[]){
    if(!row)continue;
    const code=String(row.designCode||'Unassigned').trim();
    if(!codes.has(code))codes.set(code,{area:0,totalTiles:0,firstTiles:0,areaComplete:true,qualityComplete:true});
    const total=codes.get(code),details=row.qualityDetails||{};
    const count=number(row.qualityTotalTiles??details.totalTiles);
    const size=/^\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*$/i.exec(String(row.tileSize||''));
    const area=count!==null&&Number.isSafeInteger(count)&&size&&Number(size[1])>0&&Number(size[2])>0?count*Number(size[1])*Number(size[2])/10000:null;
    if(area===null||!Number.isFinite(area))total.areaComplete=false;else total.area+=area;
    if(count===null||!Number.isSafeInteger(count)){total.qualityComplete=false;continue;}
    total.totalTiles+=count;
    if(!count)continue;
    if(row.qualityAssumed===true){total.qualityComplete=false;continue;}
    const first=number(row.firstQualityTiles??details.firstTiles);
    const percent=number(row.firstQuality??details.firstQuality??row.quality);
    if(first!==null&&Number.isSafeInteger(first)&&first<=count)total.firstTiles+=first;
    else if(first===null&&percent!==null&&percent<=100)total.firstTiles+=count*percent/100;
    else total.qualityComplete=false;
  }
  if(!codes.size)return ['  Code breakdown unavailable'];
  return [...codes].map(([code,total])=>{
    const area=total.areaComplete&&Number.isFinite(total.area)?total.area.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'N/A';
    const first=total.qualityComplete&&Number.isSafeInteger(total.totalTiles)&&total.totalTiles>0?(total.firstTiles/total.totalTiles*100).toFixed(2)+'%':'N/A';
    return `  • ${escape(code.slice(0,200))} — ${area} m² (${first})`;
  });
}
