import assert from 'node:assert/strict';
import axios from 'axios';
import {readLoginResult,mfaProof,readMfaChallenge,recoveryCodeText} from '../src/utils/mfa.js';

const challenge={challengeToken:'a'.repeat(64),expiresAt:new Date(Date.now()+300000).toISOString()};
const user={username:'kiln1',role:'Kiln Operator',mfaEnabled:false};
assert.deepEqual(readLoginResult({success:true,user}),user);
assert.deepEqual(readLoginResult({success:true,mfaRequired:true,...challenge,user}),{mfaRequired:true,...challenge},'MFA challenge must not expose an authenticated account');
assert.throws(()=>readLoginResult({success:true}));assert.throws(()=>readMfaChallenge({challengeToken:'wrong',expiresAt:'bad'}));
assert.deepEqual(mfaProof({code:'012345'}),{code:'012345'},'Keep leading zero');
assert.deepEqual(mfaProof({code:'123 456',recoveryCode:'ignored'}),{code:'123456'});
assert.throws(()=>mfaProof({code:'12345'}));assert.throws(()=>mfaProof({code:'abcdef'}));
const recovery='ABCDEF-123456-ABCDEF-123456';
assert.deepEqual(mfaProof({code:'ignored',recoveryCode:recovery},true),{recoveryCode:recovery});
assert.throws(()=>mfaProof({recoveryCode:'incomplete'},true));
assert(recoveryCodeText('kiln1',[recovery]).includes('Account: kiln1'));assert(recoveryCodeText('kiln1',[recovery]).includes(recovery));

// Exercise the actual Axios API adapter without network traffic.
const requests=[];let response;
axios.defaults.adapter=async config=>{requests.push(config);return {data:response,status:200,statusText:'OK',headers:{},config};};
const api=await import('../src/api/authApi.js');
response={success:true,mfaRequired:true,...challenge};
assert.equal(readLoginResult(await api.loginUser('kiln1','test-password')).mfaRequired,true);
response={success:true,user:{...user,mfaEnabled:true}};
assert.equal(readLoginResult(await api.verifyMfaLogin({...challenge,...mfaProof({code:'012345'})})).username,'kiln1');
await api.verifyMfaLogin({challengeToken:challenge.challengeToken,...mfaProof({recoveryCode:recovery},true)});
response={success:true,mfa:{enabled:false}};await api.getMfaStatus();
response={success:true,...challenge,manualKey:'TEST',otpauthUri:'otpauth://totp/test'};await api.beginMfaSetup({currentPassword:'test-password'});
response={success:true,mfaEnabled:true,recoveryCodes:[recovery]};await api.confirmMfaSetup({challengeToken:challenge.challengeToken,code:'012345'});
assert.deepEqual(requests.map(r=>[r.method,r.url]),[
  ['post','/api/auth/login'],['post','/api/auth/mfa/login'],['post','/api/auth/mfa/login'],['get','/api/auth/mfa/status'],['post','/api/auth/mfa/setup'],['post','/api/auth/mfa/confirm'],
]);
for(const req of requests){assert.equal(req.baseURL,'/api');assert.equal(req.withCredentials,true);assert.equal(req.headers['X-Ruhanex-Request'],'1');}
assert.deepEqual(Object.keys(JSON.parse(requests[2].data)).sort(),['challengeToken','recoveryCode']);
assert.equal(JSON.parse(requests[1].data).code,'012345');assert(!requests.some(r=>r.url.includes('disable')));
response={success:false,error:'Invalid verification.'};await assert.rejects(api.verifyMfaLogin({}),/Invalid verification/);
console.log('PASS: legacy login, pending-MFA separation, leading-zero TOTP/recovery validation, actual API paths and credential/CSRF settings, safe recovery export and failed-response handling. No network requests.');
