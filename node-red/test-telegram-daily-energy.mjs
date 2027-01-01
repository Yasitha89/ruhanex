import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const nodes=JSON.parse(readFileSync(new URL('./telegram-daily-energy.flow.json',import.meta.url)))
const functions={}
for(const n of nodes){
 for(const id of n.wires?.flat()||[])assert.ok(nodes.some(x=>x.id===id))
 if(n.type==='function')functions[n.id.slice('rx_midnight_energy'.length)]=new Function('msg','env','flow','Date',n.func)
}
const settings={TELEGRAM_BOT_TOKEN:'mock',ENERGY_REPORT_PRIVATE_ID:'123'}
const state=new Map()
let time=Date.parse('2027-01-01T00:00:00+05:30')
const run=(name,msg)=>functions[name](msg,{get:key=>settings[key]},state,class extends Date{static now(){return time}})
const clock=()=>run('start',{mode:'clock'})
const test=()=>run('start',{mode:'test'})
assert.equal(clock(),null)
settings.ENERGY_REPORT_MODE='group'
assert.equal(clock()[0],null)
settings.TELEGRAM_APPROVED_GROUP_IDS='-456,123'
assert.equal(clock()[0],null)
settings.TELEGRAM_APPROVED_GROUP_IDS='-456, -789,-456'
time+=60000
assert.equal(clock(),null)
time-=60000
const scheduled=clock()[0]
assert.deepEqual(scheduled.report.chats,['-456','-789'])
assert.equal(clock(),null)
settings.ENERGY_REPORT_PRIVATE_ID='-456'
assert.equal(test()[0],null)
settings.ENERGY_REPORT_PRIVATE_ID='123'
const request=test()[0]
assert.equal(request.report.date,'2026-12-31')
for(const date of [29,30,31])assert.ok(request.query.includes('2026-12-'+date+'T18:30:00.000Z'))
const rows=[]
for(const reportDay of ['selected','previous'])for(const device_id of ['1','3','5']){
 for(const [tariff,samples] of Object.entries({day:26,peak:8,offPeak:14}))
 rows.push({device_id,panel:'ATS1',reportDay,tariff,samples,kwh:samples*(reportDay==='selected'?2:1)})
}
const format=(payload,source=request)=>run('format',{...source,payload})
assert.ok(format(rows.slice(1))[2])
assert.match(format(rows.slice(0,9))[1].report.change,/unavailable/)
assert.match(format(rows)[1].report.details,/Daily energy charge: Unavailable/)
Object.assign(settings,{ENERGY_RATE_PEAK:'20',ENERGY_RATE_OFF_PEAK:'5'})
for(const invalid of ['',' ','-2','1,000','abc','Infinity']){
 settings.ENERGY_RATE_DAY=invalid
 assert.match(format(rows)[1].report.details,/Unavailable/)
}
settings.ENERGY_RATE_DAY='0'
assert.match(format(rows)[1].report.details,/LKR 1,380[.]00/)
settings.ENERGY_RATE_DAY='10.50'
const [fallback]=run('compose',format(rows)[1])[0]
assert.equal(run('compose',format(rows)[1])[0].length,1)
assert.equal(fallback.payload.chat_id,'123')
assert.match(fallback.payload.text,/288.00 kWh/)
assert.match(fallback.payload.text,/144.00 kWh \(100.00%\) higher/)
assert.deepEqual(run('compose',format(rows,scheduled)[1])[0].map(m=>m.payload.chat_id),['-456','-789'])
settings.OPENAI_MODEL='mock'
settings.OPENAI_API_KEY='mock'
const ai=format(rows)[0]
const compose=text=>run('compose',{...ai,statusCode:200,payload:{status:'completed',output:[{content:[{type:'output_text',text}]}]}})[0][0]
const sample='Yesterday we recorded {total}, which is {change}'
assert.equal(compose(sample).summary.ai,true)
assert.equal(compose(sample).summary.ai,false)
assert.equal(compose('Team, electricity use was {total}, which is {change}').summary.ai,false)
assert.ok(JSON.parse(format(rows)[0].payload.input).avoidOpenings.includes('yesterday we recorded total'))
const messages=Array.from({length:6},()=>run('compose',ai)[0][0].payload.text)
assert.equal(new Set(messages).size,6)
assert.ok(messages.every(text=>text.includes('288.00 kWh')&&text.includes('LKR 3,018.00')))
assert.equal(compose('We used 999 kWh').summary.ai,false)
assert.equal(run('compose',ai)[0][0].summary.ai,false)
settings.TELEGRAM_APPROVED_GROUP_IDS=''
assert.equal(run('compose',{report:scheduled.report})[0],null)
state.clear()
settings.ENERGY_REPORT_MODE='private'
assert.equal(clock()[0].report.chats[0],'123')
assert.equal(fallback.payload.parse_mode,'HTML')
for(const value of ['CEB • 2026-12-31 • Sri Lanka','288.00 kWh','Tariffs in kWh','156.00','48.00','84.00','Daily energy charge: LKR 3,018.00']){
 assert.ok(fallback.payload.text.includes('<b>'+value+'</b>'))
}
const escaped=compose('Usage & demand <test> reached {total}, which is {change}').payload
assert.ok(escaped.text.includes('Usage &amp; demand &lt;test&gt; reached <b>288.00 kWh</b>'))
assert.ok(escaped.text.includes('<b>144.00 kWh (100.00%) higher than the previous day.</b>'))
assert.doesNotMatch(fallback.payload.text,/[0-9]{2}:[0-9]{2}|Meters|ATS|MSB/)
for(const icon of ['📈','📊','☀️ Day','🔶 Peak','🌙 Off-peak','💰'])assert.ok(fallback.payload.text.includes(icon))
for(const [factor,icon] of [[1,'↔️'],[0.5,'📉']]){
 const data=rows.map(row=>({...row,kwh:row.samples*(row.reportDay==='selected'?factor:1)}))
 assert.equal(format(data)[0].report.trend,icon)
}
assert.equal(format(rows.slice(0,9))[0].report.trend,'🔌')
console.log(fallback.payload.text)

