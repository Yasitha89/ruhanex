import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {mfaTools,mfaStep} from './mfa-runtime.mjs';

export function buildMfaFlow(source) {
  const nodes=structuredClone(source.filter(n=>!['mongodb4-client','global-config'].includes(n.type)));
  const advance=nodes.find(n=>n.name==='Advance auth state');
  const router=nodes.find(n=>n.type==='switch'&&n.property==='authDb');
  const sample=nodes.find(n=>n.type==='mongodb4');
  if(!advance||!router||!sample)throw Error('Expected current Ruhanex authentication flow.');
  if(nodes.some(n=>n.id==='rx_mfaLogin_http'))throw Error('MFA already exists in the input. Supply the pre-MFA export.');
  const insert=(text,marker,replacement)=>{
    if(!text.includes(marker))throw Error('Unsupported auth flow marker: '+marker.slice(0,100));
    return text.replace(marker,replacement);
  };
  const dispatch=phase=>`return invokeMfa(${JSON.stringify(phase)});`;
  for(const n of nodes.filter(n=>n.type==='function'&&n.func.includes('async function authStep'))){
    const start=n.func.lastIndexOf('(async function authStep');if(start<0)throw Error('Missing authStep invocation.');
    const prefix=n.func.slice(0,start);n.func=n.func.slice(start);
    n.func=insert(n.func,'const body = state.body;',`const body = state.body;
  const mfaTools=${mfaTools.toString()};
  const invokeMfa=phase=>(${mfaStep.toString()})(msg,env,crypto,Buffer,flow,{db,finish,fail,verify,publicUser,cookie},phase);
  if(state.stage.startsWith('mfa:')) {${dispatch('continue')}}`);
    n.func=insert(n.func,"if (state.action === 'bootstrap') {",`if(state.action==='mfaLogin') {
      if(!allowedOrigins.length)return fail(503,'Configure AUTH_APP_ORIGINS or AUTH_APP_ORIGIN.');
      if(msg.req?.headers?.['x-ruhanex-request']!=='1'||(msg.req?.headers?.origin&&!allowedOrigins.includes(msg.req.headers.origin)))return fail(403,'Invalid request origin.');
      ${dispatch('start')}
    }
    if(state.action.startsWith('mfa')&&state.action!=='mfaStatus'){
      if(!allowedOrigins.length)return fail(503,'Configure AUTH_APP_ORIGINS or AUTH_APP_ORIGIN.');
      if(msg.req?.headers?.['x-ruhanex-request']!=='1'||(msg.req?.headers?.origin&&!allowedOrigins.includes(msg.req.headers.origin)))return fail(403,'Invalid request origin.');
    }
    if (state.action === 'bootstrap') {`);
    n.func=insert(n.func,'state.account = publicUser(account);\n    state.token =',`if(account.mfa?.enabled===true){state.mfaUser=account;${dispatch('passwordAccepted')}}\n    state.account = publicUser(account);\n    state.token =`);
    n.func=insert(n.func,'state.user = account;',`if(account.mfa?.enabled===true&&(state.session.mfaVerified!==true||state.session.mfaVersion!==account.mfa.version))return fail(401,'Authenticator verification required. Sign in again.');
    state.user = account;
    if(state.action.startsWith('mfa')) {${dispatch('authenticated')}}`);
    n.func=insert(n.func,'createdAt: u.createdAt });','createdAt: u.createdAt, mfaEnabled: u.mfa?.enabled === true });');
    n.func=insert(n.func,'mustChangePassword: 1, createdAt: 1 }','mustChangePassword: 1, createdAt: 1, "mfa.enabled": 1 }');
    n.func=insert(n.func,'msg.authDb = kind; msg.payload = payload;','msg.authDb = kind; delete msg.statusCode; msg.payload = payload;');
    n.func=prefix+n.func;
  }
  const tab=advance.z;
  for(const [i,[action,method,path]] of [
    ['mfaStatus','get','status'],['mfaSetup','post','setup'],['mfaConfirm','post','confirm'],['mfaLogin','post','login'],
  ].entries()){
    const id='rx_'+action;
    nodes.push({id:id+'_http',type:'http in',z:tab,name:method.toUpperCase()+' /api/auth/mfa/'+path,url:'/api/auth/mfa/'+path,method,upload:false,swaggerDoc:'',x:220,y:1800+i*85,wires:[[id]]});
    nodes.push({...structuredClone(advance),id,name:action,func:`msg.authAction='${action}';\n${advance.func}`,x:540,y:1800+i*85});
  }
  for(const [i,op] of ['findOne','insertOne','updateOne'].entries()){
    const id='rx_mfa_db_'+op;
    router.rules.push({t:'eq',v:'challenges.'+op,vt:'str'});router.wires.push([id]);router.outputs++;
    nodes.push({...structuredClone(sample),id,name:'challenges.'+op,collection:'ruhanex_auth_challenges',operation:op,x:1040,y:1800+i*85,wires:[[advance.id]]});
  }
  nodes.push({id:'rx_mfa_ttl_tick',type:'inject',z:tab,name:'Create MFA expiry index on startup',props:[],once:true,onceDelay:5,repeat:'',x:250,y:2200,wires:[['rx_mfa_ttl_args']]});
  nodes.push({id:'rx_mfa_ttl_args',type:'function',z:tab,name:'MFA TTL index arguments',outputs:1,func:"msg.payload=[{expiresAt:1},{expireAfterSeconds:0,name:'expire_auth_challenges'}];return msg;",x:550,y:2200,wires:[['rx_mfa_ttl_db']]});
  nodes.push({...structuredClone(sample),id:'rx_mfa_ttl_db',name:'Create challenge collection / TTL index',collection:'ruhanex_auth_challenges',operation:'createIndex',x:970,y:2200,wires:[['rx_mfa_ttl_ok']]});
  nodes.push({id:'rx_mfa_ttl_ok',type:'function',z:tab,name:'MFA index ready',outputs:1,func:"return {payload:{success:true,message:'MFA challenge expiry index ready.'}};",x:1280,y:2200,wires:[['rx_mfa_ttl_debug']]});
  nodes.push({id:'rx_mfa_ttl_debug',type:'debug',z:tab,name:'MFA index setup result',active:true,tosidebar:true,console:false,complete:'payload',targetType:'msg',x:1500,y:2200,wires:[]});
  nodes.push({id:'rx_mfa_ttl_catch',type:'catch',z:tab,name:'MFA index creation failed',scope:['rx_mfa_ttl_db','rx_mfa_ttl_args'],uncaught:false,x:300,y:2280,wires:[['rx_mfa_ttl_error']]});
  nodes.push({id:'rx_mfa_ttl_error',type:'function',z:tab,name:'Safe index setup error',outputs:1,func:"return {payload:{success:false,message:'Cannot create MFA challenge expiry index. Check MongoDB createIndex permissions or existing index options.'}};",x:700,y:2280,wires:[['rx_mfa_ttl_debug']]});
  const catcher=nodes.find(n=>n.type==='catch'&&n.name==='Auth errors');if(!catcher)throw Error('Missing auth error handler.');
  catcher.scope=nodes.filter(n=>n.z===tab&&['function','mongodb4'].includes(n.type)&&!n.id.startsWith('rx_mfa_ttl')&&n.name!=='Safe auth error').map(n=>n.id);
  const seen=new Set();for(const n of nodes){if(seen.has(n.id))throw Error('Duplicate ID '+n.id);seen.add(n.id);if(n.type==='function')new Function('msg','env','global','Buffer','flow','node',n.func);}
  return nodes;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw Error('Pass the current pre-MFA authentication flow export.');
  const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),nodes=buildMfaFlow(source),before=new Map(source.map(n=>[n.id,n]));
  fs.writeFileSync(new URL('./user-auth-mfa.complete.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
  fs.writeFileSync(new URL('./user-auth-mfa.patch.flow.json',import.meta.url),JSON.stringify(nodes.filter(n=>!before.has(n.id)||JSON.stringify(before.get(n.id))!==JSON.stringify(n)),null,2)+'\n');
  console.log(`Generated ${nodes.length} MFA/auth nodes from the supplied export. Existing IDs and operator scope retained; no MongoDB credentials exported.`);
}
