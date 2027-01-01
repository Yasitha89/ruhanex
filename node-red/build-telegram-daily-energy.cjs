const fs=require('fs')
const tab='rx_midnight_energy'
const nodes=[{id:tab,type:'tab',label:'CEB daily energy • Telegram',disabled:false,info:'See node-red/telegram-daily-energy.README.md. Scheduled delivery is disabled by default.'}]
function add(id,type,name,x,y,targets,options={}){
 nodes.push({id:tab+id,z:tab,type,name,x,y,wires:targets.map(t=>[tab+t]),...options})
}
function fn(id,name,x,y,targets,body){
 const helper=['start','compose'].includes(id)?require('./telegram-group-tools.mjs').telegramGroupIds.toString()+'\n':''
 add(id,'function',name,x,y,targets,{outputs:targets.length,func:helper+'return ('+body.toString()+')(msg,env,flow);',initialize:'',finalize:'',libs:[]})
}
for(const [mode,y] of [['test',80],['clock',140]])add(mode,'inject',mode==='test'?'TEST • private only':'Check Colombo midnight',160,y,['start'],{props:[{p:'mode',v:mode,vt:'str'}],repeat:'',crontab:mode==='clock'?'* * * * *':'',once:false,onceDelay:0.1})
fn('start','Select day and destination',440,110,['read','status'],function(msg,env,flow){
 const test=msg.mode==='test'
 const local=new Date(Date.now()+330*60000)
 const enabled=env.get('ENERGY_REPORT_MODE')
 if(!test && (msg.mode!=='clock'||local.getUTCHours()!==0||local.getUTCMinutes()!==0||!['private','group'].includes(enabled)))return null
 const group=!test && enabled==='group'
 const chats=group?telegramGroupIds(env):[String(env.get('ENERGY_REPORT_PRIVATE_ID')||'').trim()]
 if(!chats.length||(!group&&!/^[1-9]\d*$/.test(chats[0]))||!env.get('TELEGRAM_BOT_TOKEN'))
   return [null,{payload:'Blocked. Check the bot token, destination and group allowlist.'}]
 const day=86400000
 const end=local.setUTCHours(0,0,0,0)-330*60000
 const date=new Date(end-day+330*60000).toISOString().slice(0,10)
 if(!test && flow.get('lastScheduled')===date)return null
 if(!test)flow.set('lastScheduled',date)
 const iso=t=>new Date(t).toISOString()
 const query=`import "date"
import "timezone"
option location = timezone.location(name:"Asia/Colombo")
from(bucket:"energy_monitoring")
 |> range(start:time(v:"${iso(end-2*day)}"),stop:time(v:"${iso(end)}"))
 |> filter(fn:(r)=>r._measurement=="energy_data" and r._field=="energy_increment_kwh" and r.panel=="ATS1" and (r.device_id=="1" or r.device_id=="3" or r.device_id=="5"))
 |> filter(fn:(r)=>r._value>=0.0)
 |> group(columns:["panel","device_id"])
 |> aggregateWindow(every:30m,fn:sum,createEmpty:false,timeSrc:"_start")
 |> map(fn:(r)=>({r with mins:date.hour(t:r._time)*60+date.minute(t:r._time)}))
 |> map(fn:(r)=>({r with reportDay:if r._time < time(v:"${iso(end-day)}") then "previous" else "selected",tariff:if r.mins>=330 and r.mins<1110 then "day" else if r.mins>=1110 and r.mins<1350 then "peak" else "offPeak"}))
 |> group(columns:["panel","device_id","reportDay","tariff"])
 |> reduce(identity:{kwh:0.0,samples:0},fn:(r,accumulator)=>({kwh:accumulator.kwh+float(v:r._value),samples:accumulator.samples+1}))
 |> group(columns:[])`
 return [{query,report:{date,chats,group,test}},null]
})
const db=require('./daily-production-report.complete.flow.json').find(n=>n.id==='rx_daily_energy')
add('read',db.type,'Two calendar days • ATS1',740,110,['format'],{org:db.org,influxdb:db.influxdb,query:'',rawOutput:false,precision:'',retentionPolicy:''})
fn('format','Check coverage and calculate kWh',210,240,['ai','compose','status'],function(msg,env){
 const r=msg.report
 const fmt=n=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
 function summarize(day){
   const totals={day:0,peak:0,offPeak:0}
   for(const id of [1,3,5]){
     for(const [tariff,count] of Object.entries({day:26,peak:8,offPeak:14})){
       const matches=msg.payload.filter(x=>x.panel==='ATS1'&&Number(x.device_id)===id&&x.reportDay===day&&x.tariff===tariff)
       const row=matches[0]
       if(matches.length!==1||row.samples!==count||!Number.isFinite(row.kwh)||row.kwh<0)return null
       totals[tariff]+=row.kwh
     }
   }
   return {...totals,total:totals.day+totals.peak+totals.offPeak}
 }
 const a=summarize('selected'), b=summarize('previous')
 if(!a)return [null,null,{payload:'Report withheld for '+r.date+'. Missing or invalid meter half-hours. Check InfluxDB and retest privately.'}]
 const diff=b?Math.round((a.total-b.total)*100)/100:0
 const direction=diff>0?'higher':diff<0?'lower':'unchanged'
 const percent=b&&b.total>0?' ('+fmt(Math.abs(diff)*100/b.total)+'%)':''
 r.change=!b?'Previous day unavailable.':!diff?'Usage was unchanged from the previous day.':
   fmt(Math.abs(diff))+' kWh'+percent+' '+direction+' than the previous day.'
 const tariffs=[
   ['day','☀️ Day','ENERGY_RATE_DAY'],
   ['peak','🔶 Peak','ENERGY_RATE_PEAK'],
   ['offPeak','🌙 Off-peak','ENERGY_RATE_OFF_PEAK']
 ]
 let cost=0
 const lines=tariffs.map(([key,label,variable])=>{
   const raw=String(env.get(variable)??'').trim()
   const rate=/^[0-9]+(?:[.][0-9]+)?$/.test(raw)?Number(raw):NaN
   cost+=a[key]*rate
   const line=label+' — <b>'+fmt(a[key])+'</b>'
   if(!b)return line
   const delta=Math.round((a[key]-b[key])*100)/100
   return line+' ('+(delta>0?'+':'')+fmt(delta)+')'
 })
 r.total=fmt(a.total)+' kWh'
 const charge=Number.isFinite(cost)?'LKR '+fmt(cost):'Unavailable (check tariff rates)'
 r.trend=!b?'🔌':diff>0?'📈':diff<0?'📉':'↔️'
 r.details=['📊 <b>Tariffs in kWh</b>'+(b?' (change vs previous day)':''),...lines,'','💰 <b>Daily energy charge: '+charge+'</b>'].join('\n')
 if(!env.get('OPENAI_API_KEY')||!env.get('OPENAI_MODEL'))return [null,{report:r},null]
 return [{report:r,url:'https://api.openai.com/v1/responses',requestTimeout:30000,
   headers:{Authorization:'Bearer '+env.get('OPENAI_API_KEY'),'Content-Type':'application/json'},
   payload:{model:env.get('OPENAI_MODEL'),store:false,
     instructions:'Write one or two short conversational English sentences for a factory electricity update. Start directly without a greeting, Team, or the phrase "day just ended". Vary the opening words and sentence structure from recent updates. Include {total} literally once (includes kWh). End with {change} literally once (includes final punctuation). No digits, markdown, causes, advice or additional claims.',
     input:JSON.stringify({total:r.total,comparison:r.change,avoidOpenings:flow.get(r.group?'groupOpenings':'privateOpenings')||[]})}},null,null]
})
function http(id,name,x,y,next){
 add(id,'http request',name,x,y,[next],{method:'POST',ret:'obj',paytoqs:'ignore',url:'',tls:'',persist:false,proxy:'',insecureHTTPParser:false,authType:'',senderr:true,headers:[]})
}
http('ai','AI introduction',520,240,'compose')
fn('compose','Insert verified numbers',780,240,['telegram','status'],function(msg,env){
 const r=msg.report
 if(!r)return [null,{payload:'Report context unavailable.'}]
 const token=env.get('TELEGRAM_BOT_TOKEN')
 const groups=telegramGroupIds(env)
 const privateId=String(env.get('ENERGY_REPORT_PRIVATE_ID')||'').trim()
 if(!token||(!r.test&&env.get('ENERGY_REPORT_MODE')!==(r.group?'group':'private'))||
   !r.chats?.length||(r.group?(r.test||!r.chats.every(id=>groups.includes(id))):
   r.chats.length!==1||r.chats[0]!==privateId||!/^[1-9]\d*$/.test(privateId)))
   return [null,{payload:'Delivery blocked by destination settings.'}]
 const intro=msg.statusCode===200&&msg.payload?.status==='completed'?
   msg.payload.output?.flatMap(x=>x.content||[]).find(x=>x.type==='output_text')?.text?.trim():''
 const key=r.group?'groupOpenings':'privateOpenings'
 const recent=flow.get(key)||[]
 const opening=s=>s.toLowerCase().replace(/[^a-z]+/g,' ').trim().split(' ').slice(0,4).join(' ')
 const ai=Boolean(intro&&intro.length<=240&&/^[^{}\d]*\{total\}[^{}\d]*\{change\}$/.test(intro)
   &&!/(^team\b|day just ended)/i.test(intro)&&!recent.includes(opening(intro)))
 const alternatives=[
   'We used {total} of electricity.',
   'Yesterday’s electricity use came to {total}.',
   'The factory used {total} over the full day.',
   'Our meters recorded {total} of electricity use.',
   'Across all meters, we used {total}.',
   'Electricity consumption reached {total} yesterday.'
 ]
 const lead=ai?intro:alternatives.find(s=>!recent.includes(opening(s)))
 flow.set(key,[opening(lead),...recent].slice(0,5))
 const template=ai?lead:lead+(/^[0-9]/.test(r.change)?' That’s ':' ')+'{change}'
 const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
 const sentence=escape(template).replace('{total}','<b>'+r.total+'</b>').replace('{change}','<b>'+r.change+'</b>')
 const text=(r.test?'[PRIVATE TEST] ':'')+'⚡ <b>CEB • '+r.date+' • Sri Lanka</b>\nMidnight to midnight\n\n'+r.trend+' '+sentence+'\n\n'+r.details
 return [r.chats.map(chat=>({url:'https://api.telegram.org/bot'+token+'/sendMessage',requestTimeout:20000,
   headers:{'Content-Type':'application/json'},payload:{chat_id:chat,text,parse_mode:'HTML'},
   summary:{date:r.date,destination:r.group?'group':'private',ai}})),null]
})
http('telegram','Telegram sendMessage',210,360,'result')
fn('result','Safe delivery status',490,360,['status'],function(msg){
 return {payload:{...msg.summary,delivered:msg.statusCode===200&&msg.payload?.ok===true}}
})
add('catchai','catch','AI unavailable • use fallback',510,300,['compose'],{scope:[tab+'ai'],uncaught:false})
add('catch','catch','Database or delivery error',210,440,['fail'],{scope:['read','format','start','compose','telegram','result'].map(id=>tab+id),uncaught:false})
fn('fail','Remove sensitive details',490,440,['status'],function(msg){
 return {payload:{failedAt:msg.error?.source?.name||'Energy report',message:'Check data and delivery before retrying.'}}
})
add('status','debug','Energy report status',810,400,[],{active:true,tosidebar:true,console:false,tostatus:false,complete:'payload',targetType:'msg'})
fs.writeFileSync(__dirname+'/telegram-daily-energy.flow.json',JSON.stringify(nodes,null,2)+'\n')


