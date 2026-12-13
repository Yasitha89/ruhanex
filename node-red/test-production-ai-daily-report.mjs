import fs from 'node:fs';
import assert from 'node:assert/strict';
const nodes=JSON.parse(fs.readFileSync(new URL('./production-ai-chat.daily-report.complete.flow.json',import.meta.url)));
const find=id=>nodes.find(n=>n.id===id);
const toolName='get_daily_production_report',now=Date.parse('2026-12-13T12:00:00+05:30');
class ClockDate extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
const execute=(id,msg,values={})=>new Function('msg','env','Date',find(id).func)(msg,{get:k=>values[k]},ClockDate);
function toolkit(n){const index=n.func.indexOf('\nreturn (function');assert(index>0);return new Function('Date',n.func.slice(0,index)+'\nreturn kit;')(ClockDate);}
const kits=['4729824a10a95881','a4aa3b199eae51cc','7c5046e63d5db398'].map(id=>toolkit(find(id)));
const lines=['Keda 1','Keda 2','Keda 3','Glaze Line 1','Glaze Line 2','Glaze Line 3','Kiln 1','Kiln 2','Kiln 3'];
for(const kit of kits){
 assert(kit.tools(lines).some(t=>t.name===toolName));
 assert.deepEqual(kit.plan(toolName,{date:'2026-12-12'},lines),{path:'/api/reports/daily-production',query:{date:'2026-12-12'}});
 assert.throws(()=>kit.plan(toolName,{date:'2026-12-13'},lines),/completed/);
 assert.throws(()=>kit.plan(toolName,{date:'2026-02-30'},lines),/date/);
 assert.throws(()=>kit.plan(toolName,{date:'2026-12-12',role:'Admin'},lines),/Unexpected/);
}
const settings={AI_CHAT_BEARER_TOKEN:'test-chat-secret',OPENAI_API_KEY:'test-openai-secret',OPENAI_MODEL:'test-model',PRODUCTION_API_BASE_URL:'http://localhost:1880'};
for(const role of ['Admin','Manager','Engineer','Line Supervisor','JE']){
 const msg={req:{headers:{authorization:'Bearer test-chat-secret','x-ruhanex-user':'tester','x-ruhanex-role':role}},payload:{message:'Daily report for yesterday',history:[]}};
 const result=execute('4729824a10a95881',msg,settings);assert(result[0]);
 assert.equal(result[0].aiChat.tools.some(t=>t.name===toolName),['Admin','Manager'].includes(role));
}
const spec=kits[0].tools(lines).find(t=>t.name===toolName);
const message=role=>({req:{headers:{'x-ruhanex-user':'tester','x-ruhanex-role':role,authorization:'Bearer test-chat-secret'}},headers:{Authorization:'Bearer test-openai-secret'},aiChat:{started:now,lines,tools:[spec],queue:[{name:toolName,call_id:'daily-test',arguments:JSON.stringify({date:'2026-12-12'})}],cache:{},input:[],base:'http://localhost:1880'}});
let result=execute('a4aa3b199eae51cc',message('Manager'),{});
assert.equal(result[0].url,'http://localhost:1880/api/reports/daily-production?date=2026-12-12');assert.equal(result[0].method,'GET');assert.equal(result[0].requestTimeout,60000);
assert.equal(result[0].headers['x-ruhanex-role'],'Manager');assert.equal(result[0].headers['x-ruhanex-user'],'tester');assert.equal(result[0].headers.Authorization,undefined);
result=execute('a4aa3b199eae51cc',message('Engineer'),{});assert.equal(result[0],null);assert.match(result[1].aiChat.input[0].output,/Admin or Manager/);
const missingUser=message('Admin');delete missingUser.req.headers['x-ruhanex-user'];result=execute('a4aa3b199eae51cc',missingUser,{});assert.equal(result[0],null);
const data={success:true,date:'2026-12-12',totals:{sortedOutputSqm:9936,firstQualityOutputSqm:8753.28},lines:{glaze:[],kilns:[],keda:[]},quality:{partial:true,mtdComplete:false},comparisons:{sortedComparisonComplete:false},coverage:{warnings:['Missing old quality measurements']},energy:{totalKwh:25000},trend:{days:[]}};
const normalized=kits[2].normalise(toolName,data,{date:'2026-12-12'});assert.equal(normalized.totals.sortedOutputSqm,9936);assert.equal(normalized.energy.totalKwh,25000);assert(normalized.warnings.some(w=>w.includes('coverage changes')));
assert.equal(kits[2].normalise(toolName,{...data,date:'2026-12-11'},{date:'2026-12-12'}).success,false);
const collected=execute('7c5046e63d5db398',{payload:data,statusCode:200,aiChat:{current:{call:{name:toolName,call_id:'daily-test'},args:{date:'2026-12-12'},path:'/api/reports/daily-production',cacheKey:'daily'},cache:{},input:[],sources:[]}});
assert.equal(collected.aiChat.sources[0].endpoint,'/api/reports/daily-production');assert.equal(JSON.parse(collected.aiChat.input[0].output).totals.firstQualityOutputSqm,8753.28);
if(process.argv[2]){const original=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const before=toolkit(original.find(n=>n.id==='a4aa3b199eae51cc')).specs(lines),after=kits[1].specs(lines);for(const [name,spec] of Object.entries(before))assert.deepEqual(after[name],spec,'Existing tool changed: '+name);}
console.log('PASS: three toolkit copies, completed-date/argument validation, Admin/Manager discovery and execution guard, identity forwarding, credential isolation, report normalization, coverage warnings, source attribution and unchanged existing tool specifications. No HTTP/OpenAI calls.');
