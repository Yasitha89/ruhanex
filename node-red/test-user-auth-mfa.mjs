import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {mfaTools} from './mfa-runtime.mjs';
import {operatorLines,authorizeOperator} from './operator-access.mjs';
const config={AUTH_APP_ORIGIN:'https://app.ruhanex.com',AUTH_MFA_ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex')};
const env={get:k=>config[k]},tools=mfaTools(crypto,Buffer,env),values=new Map(),flow={get:k=>values.get(k),set:(k,v)=>values.set(k,v)};
const nodes=JSON.parse(fs.readFileSync(new URL('./user-auth-mfa.complete.flow.json',import.meta.url)));
const ids=new Set(nodes.map(n=>n.id));assert.equal(ids.size,nodes.length);
for(const n of nodes)for(const wires of n.wires||[])for(const id of wires)assert(ids.has(id),'Missing wire '+id);
assert(!nodes.some(n=>n.type==='mongodb4-client'));assert(!JSON.stringify(nodes).includes('mongodb://'));
const code=nodes.find(n=>n.name==='Advance auth state').func,source=code.slice(code.lastIndexOf('(async function authStep'));
const expression=source.slice(0,source.lastIndexOf(")(msg, env, global.get('crypto')")+1);
const step=new Function('global','operatorLines','authorizeOperator',`return ${expression}`)({get:k=>k==='crypto'?crypto:undefined},operatorLines,authorizeOperator);
const tables={users:[],sessions:[],challenges:[],push:[],telegram:[]};
const prop=(o,k)=>k.split('.').reduce((p,v)=>p?.[v],o),equal=(a,b)=>a instanceof Date||b instanceof Date?+a===+b:JSON.stringify(a)===JSON.stringify(b);
function matches(row,q){return Object.entries(q).every(([k,v])=>{
  if(k==='$or')return v.some(part=>matches(row,part));const actual=prop(row,k);
  if(v&&typeof v==='object'&&!Array.isArray(v)&&!(v instanceof Date))return Object.entries(v).every(([op,w])=>{
    if(op==='$exists')return (actual!==undefined)===w;if(op==='$gt')return actual>w;if(op==='$lt')return actual<w;if(op==='$gte')return actual>=w;if(op==='$lte')return actual<=w;
    if(op==='$ne')return !equal(actual,w);throw Error('Unsupported '+op);
  });return Array.isArray(actual)?actual.some(x=>equal(x,v)):v===null?actual==null:equal(actual,v);
});}
function set(row,key,value){const parts=key.split('.'),last=parts.pop();let p=row;for(const k of parts)p=p[k]??(p[k]={});p[last]=structuredClone(value);}
function db(kind,args){const [table,op]=kind.split('.'),[q,u]=args,rows=tables[table],row=rows.find(r=>matches(r,q));
  if(op==='findOne')return structuredClone(row||null);
  if(op==='insertOne'){assert(!rows.some(r=>r._id===q._id));rows.push(structuredClone(q));return {acknowledged:true};}
  if(op==='updateOne'){if(row){for(const[k,v]of Object.entries(u.$set||{}))set(row,k,v);for(const[k,v]of Object.entries(u.$inc||{}))set(row,k,(prop(row,k)||0)+v);for(const[k,v]of Object.entries(u.$pull||{}))set(row,k,prop(row,k).filter(x=>!equal(x,v)));}return {acknowledged:true,matchedCount:row?1:0};}
  throw Error('Unexpected operation '+kind);
}
async function drive(msg){for(let i=0;i<35;i++){const out=await step(msg,env,crypto,Buffer,flow);if(out[1])return out[1];msg=out[0];assert(msg);msg.payload=db(msg.authDb,msg.payload);}throw Error('State loop');}
const request=(action,body={},session)=>({authAction:action,req:{headers:{'x-ruhanex-request':'1',origin:config.AUTH_APP_ORIGIN,...(session?{cookie:'ruhanex_session='+session}:{})},ip:'127.0.0.1',body},payload:body});
const salt=crypto.randomBytes(16).toString('hex'),password='Test-password-123';
const user={_id:'manager',role:'Manager',displayName:'Manager',enabled:true,mustChangePassword:false,accountGeneration:'generation',authVersion:1,passwordSalt:salt,passwordHash:crypto.scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')};tables.users.push(user);
const secret=tools.base32(Buffer.from('12345678901234567890'));
for(const [seconds,expected]of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(tools.code(secret,Math.floor(seconds/30),8),expected);
const encrypted=tools.encrypt(secret,'manager');assert.equal(tools.decrypt(encrypted,'manager'),secret);assert.throws(()=>tools.decrypt(encrypted,'other'));
const sessionToken=r=>r.headers['Set-Cookie'].match(/ruhanex_session=([a-f0-9]+)/)[1];
let r=await drive(request('login',{username:'manager',password}));assert.equal(r.statusCode,200);assert(r.payload.user);assert.equal(r.payload.user.mfaEnabled,false);const cookie=sessionToken(r);
// Existing sessions and non-enrolled users work even without an MFA encryption key.
const key=config.AUTH_MFA_ENCRYPTION_KEY;delete config.AUTH_MFA_ENCRYPTION_KEY;
r=await drive(request('me',{},cookie));assert.equal(r.statusCode,200);
r=await drive(request('login',{username:'manager',password}));assert.equal(r.statusCode,200);assert(r.payload.user);config.AUTH_MFA_ENCRYPTION_KEY=key;
r=await drive(request('mfaStatus',{},cookie));assert.equal(r.payload.mfa.enabled,false);
r=await drive(request('mfaSetup',{currentPassword:'wrong'},cookie));assert.equal(r.statusCode,400);
r=await drive(request('mfaSetup',{currentPassword:password},cookie));assert.equal(r.statusCode,200);const enrollment=r.payload;
assert(enrollment.otpauthUri.startsWith('otpauth://totp/Ruhanex'));assert.equal(user.mfa,undefined);
assert(!JSON.stringify(tables.challenges).includes(enrollment.manualKey));assert(tables.challenges[0].expiresAt instanceof Date);
r=await drive(request('mfaConfirm',{challengeToken:enrollment.challengeToken,code:'bad'},cookie));assert.equal(r.statusCode,400);assert(!r.headers['Set-Cookie']);assert.equal(user.mfa,undefined);
r=await drive(request('mfaConfirm',{challengeToken:enrollment.challengeToken,code:tools.code(enrollment.manualKey,Math.floor(Date.now()/30000))},cookie));
assert.equal(r.statusCode,200);assert.equal(user.mfa.enabled,true);assert.equal(user.authVersion,2);const recovery=r.payload.recoveryCodes;assert.equal(recovery.length,10);
assert(!JSON.stringify(user).includes(recovery[0]));assert(!JSON.stringify(user).includes(enrollment.manualKey));
r=await drive(request('me',{},cookie));assert.equal(r.statusCode,401);
const sessions=tables.sessions.length;r=await drive(request('login',{username:'manager',password}));assert.equal(r.payload.mfaRequired,true);assert(!r.headers['Set-Cookie']);assert.equal(tables.sessions.length,sessions);let login=r.payload.challengeToken;
r=await drive(request('mfaLogin',{challengeToken:login,code:tools.code(enrollment.manualKey,user.mfa.lastAcceptedStep)}));assert.equal(r.statusCode,401);
r=await drive(request('mfaLogin',{challengeToken:login,recoveryCode:recovery[0]}));assert.equal(r.statusCode,200);assert.equal(user.mfa.recoveryCodeHashes.length,9);const mfaCookie=sessionToken(r);
r=await drive(request('mfaLogin',{challengeToken:login,recoveryCode:recovery[1]}));assert.equal(r.statusCode,401);
r=await drive(request('mfaStatus',{},mfaCookie));assert.equal(r.payload.mfa.canDisable,false);assert.equal(r.payload.mfa.recoveryCodesRemaining,9);
r=await drive(request('mfaDisable',{enabled:false},mfaCookie));assert.equal(r.statusCode,404);assert.equal(user.mfa.enabled,true);
r=await drive(request('login',{username:'manager',password}));login=r.payload.challengeToken;
r=await drive(request('mfaLogin',{challengeToken:login,recoveryCode:recovery[0]}));assert.equal(r.statusCode,401);
const freshStep=Math.max(Math.floor(Date.now()/30000),user.mfa.lastAcceptedStep+1);
r=await drive(request('mfaLogin',{challengeToken:login,code:tools.code(enrollment.manualKey,freshStep)}));assert.equal(r.statusCode,200);
user.mfaRate=undefined;
r=await drive(request('mfaSetup',{currentPassword:password},mfaCookie));assert.equal(r.statusCode,400);assert(!r.headers['Set-Cookie']);
r=await drive(request('mfaSetup',{currentPassword:password,recoveryCode:recovery[1]},mfaCookie));assert.equal(r.statusCode,200);const replacement=r.payload;
r=await drive(request('mfaConfirm',{challengeToken:replacement.challengeToken,code:tools.code(replacement.manualKey,Math.floor(Date.now()/30000))},mfaCookie));assert.equal(r.statusCode,200);assert.equal(user.mfa.enabled,true);assert.equal(user.authVersion,3);
r=await drive(request('login',{username:'manager',password}));login=r.payload.challengeToken;const c=tables.challenges.find(c=>c._id===tools.digest(login));c.expiresAt=new Date(0);
r=await drive(request('mfaLogin',{challengeToken:login,code:'000000'}));assert.equal(r.statusCode,401);c.expiresAt=new Date(Date.now()+60000);c.attempts=5;
r=await drive(request('mfaLogin',{challengeToken:login,code:'000000'}));assert.equal(r.statusCode,401);c.attempts=0;user.mfaRate={version:'locked',count:10,expiresAt:new Date(Date.now()+300000)};
r=await drive(request('mfaLogin',{challengeToken:login,code:'000000'}));assert.equal(r.statusCode,429);
const csrf=request('mfaLogin',{challengeToken:login});csrf.req.headers.origin='https://evil.example';r=await drive(csrf);assert.equal(r.statusCode,403);
const fake=crypto.randomBytes(32).toString('hex');tables.sessions.push({_id:tools.digest(fake),username:user._id,accountGeneration:user.accountGeneration,authVersion:user.authVersion,expiresAt:new Date(Date.now()+60000)});
r=await drive(request('me',{},fake));assert.equal(r.statusCode,401);
for(const line of ['Kiln 1','Kiln 2']){
  const auth={auth:{action:'authorize',stage:'authenticated',body:{},session:{authVersion:1}},payload:{_id:'kiln1',role:'Kiln Operator',enabled:true,authVersion:1},req:{headers:{'x-original-uri':'/api/production/live-summary?line='+encodeURIComponent(line),'x-original-method':'GET'}}};
  r=await drive(auth);assert.equal(r.statusCode,line==='Kiln 1'?204:403);
}
const router=nodes.find(n=>n.property==='authDb');assert.equal(router.outputs,router.wires.length);assert.equal(router.outputs,router.rules.length);
assert(nodes.some(n=>n.operation==='createIndex'&&n.collection==='ruhanex_auth_challenges'));
if(process.argv[2]){
  const before=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  for(const old of before.filter(n=>!['mongodb4-client','global-config'].includes(n.type))){const n=nodes.find(n=>n.id===old.id);assert(n,'Missing original node '+old.id);if(n.type==='http in')assert.deepEqual(n,old);if(n.type==='function'){assert.deepEqual(n.wires,old.wires);assert.equal(n.z,old.z);}}
}
console.log('PASS: RFC vectors, unchanged non-enrolled login/sessions, enrollment, encryption, challenge/recovery single use, code replay, session revocation, replacement without disable, expiry/rate/CSRF checks, current operator scope, original IDs/routes/wiring and index node. Mocked DB only.');
