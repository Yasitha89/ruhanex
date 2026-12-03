// Self-contained Node-RED runtime. Requires built-in crypto; secrets remain on the server.
export function mfaTools(crypto, Buffer, env) {
  const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
  const key=()=>{
    const value=String(env.get('AUTH_MFA_ENCRYPTION_KEY')||'');
    if(!/^[a-fA-F0-9]{64}$/.test(value))throw Error('MFA encryption key is not configured.');
    return Buffer.from(value,'hex');
  };
  const base32=bytes=>{
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0,out='';
    for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(value>>>bits)&31];}}
    if(bits)out+=alphabet[(value<<(5-bits))&31];return out;
  };
  const decode=s=>{
    if(typeof s!=='string'||!s.length||!/^[A-Z2-7]+$/.test(s))throw Error('Invalid TOTP secret.');
    let bits=0,value=0;const out=[];
    for(const c of s){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bits-=8;out.push((value>>>bits)&255);}}
    return Buffer.from(out);
  };
  const encrypt=(secret,username)=>{
    const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);
    cipher.setAAD(Buffer.from('ruhanex-totp-v1:'+username));
    const data=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
    return ['v1',iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join('.');
  };
  const decrypt=(value,username)=>{
    const parts=String(value||'').split('.');
    if(parts.length!==4||parts[0]!=='v1'||!/^[a-f0-9]{24}$/.test(parts[1])||!/^[a-f0-9]{32}$/.test(parts[2])||!/^[a-f0-9]+$/.test(parts[3]))throw Error('Invalid encrypted TOTP secret.');
    const cipher=crypto.createDecipheriv('aes-256-gcm',key(),Buffer.from(parts[1],'hex'));
    cipher.setAAD(Buffer.from('ruhanex-totp-v1:'+username));cipher.setAuthTag(Buffer.from(parts[2],'hex'));
    return Buffer.concat([cipher.update(Buffer.from(parts[3],'hex')),cipher.final()]).toString('utf8');
  };
  const code=(secret,step,digits=6)=>{
    const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
    const h=crypto.createHmac('sha1',decode(secret)).update(counter).digest(),offset=h[h.length-1]&15;
    return String((h.readUInt32BE(offset)&0x7fffffff)%10**digits).padStart(digits,'0');
  };
  const verify=(secret,input,lastStep=-1,now=Date.now())=>{
    if(typeof input!=='string'||!/^\d{6}$/.test(input))return null;
    const step=Math.floor(now/30000);let matched=null;
    for(const candidate of [step,step-1,step+1]){
      const same=crypto.timingSafeEqual(Buffer.from(code(secret,candidate)),Buffer.from(input));
      if(same&&candidate>lastStep)matched=candidate;
    }
    return matched;
  };
  const recoveryHash=(username,value)=>digest('ruhanex-recovery-v1:'+username+':'+String(value).replace(/-/g,'').toLowerCase());
  const recoveryCodes=()=>Array.from({length:10},()=>crypto.randomBytes(12).toString('hex').match(/.{1,6}/g).join('-'));
  return {digest,key,base32,encrypt,decrypt,code,verify,recoveryHash,recoveryCodes};
}

export async function mfaStep(msg,env,crypto,Buffer,flow,helpers,phase,now=Date.now()) {
  const {db,finish,fail,verify,publicUser,cookie}=helpers;
  const state=msg.auth,body=state.body,tools=mfaTools(crypto,Buffer,env);
  const next=(kind,args,stage)=>db(kind,args,'mfa:'+stage);
  // Invalid factor input is not a failed session: keep authenticated setup retryable.
  const invalid=()=>fail(state.action==='mfaLogin'?401:400,'Invalid, expired or already used verification. Start again if necessary.');
  const compatible=u=>u&&u.enabled===true&&['Admin','Manager','Engineer','Line Supervisor','JE','Glaze Operator','Kiln Operator','Keda Operator'].includes(u.role);
  const versionFilter=(u)=>({_id:u._id,enabled:true,authVersion:u.authVersion,accountGeneration:u.accountGeneration??null});
  const sameAccount=(u,c)=>compatible(u)&&u.authVersion===c.authVersion&&(u.accountGeneration??null)===(c.accountGeneration??null);
  const newChallenge=(user,type,extra={})=>{
    state.mfaToken=crypto.randomBytes(32).toString('hex');
    state.mfaChallenge={_id:tools.digest(state.mfaToken),type,username:user._id,accountGeneration:user.accountGeneration??null,
      authVersion:user.authVersion,mfaVersion:user.mfa?.version??null,attempts:0,used:false,createdAt:new Date(now),expiresAt:new Date(now+(type==='mfa-login'?300000:600000)),...extra};
    return next('challenges.insertOne',[state.mfaChallenge],'created');
  };
  const proof=user=>{
    if(typeof body.recoveryCode==='string'&&/^[a-fA-F0-9-]{24,27}$/.test(body.recoveryCode)){
      const hash=tools.recoveryHash(user._id,body.recoveryCode);
      if(user.mfa?.recoveryCodeHashes?.includes(hash))return {filter:{'mfa.recoveryCodeHashes':hash},update:{$pull:{'mfa.recoveryCodeHashes':hash}}};
    }
    const step=tools.verify(tools.decrypt(user.mfa.secretEncrypted,user._id),body.code,user.mfa.lastAcceptedStep??-1,now);
    if(step===null)return null;
    return {filter:{$or:[{'mfa.lastAcceptedStep':{$lt:step}},{'mfa.lastAcceptedStep':{$exists:false}}]},update:{$set:{'mfa.lastAcceptedStep':step}}};
  };
  const createEnrollment=user=>{
    state.mfaSetupSecret=tools.base32(crypto.randomBytes(20));
    return newChallenge(user,'mfa-enrollment',{sessionHash:state.sessionHash,secretEncrypted:tools.encrypt(state.mfaSetupSecret,user._id)});
  };
  const throttle=user=>{
    const rate=user.mfaRate||{},fresh=!(rate.expiresAt instanceof Date)||+rate.expiresAt<=now;
    if(!fresh&&rate.count>=10)return fail(429,'Too many authenticator attempts. Wait five minutes.');
    return next('users.updateOne',[{...versionFilter(user),'mfaRate.version':rate.version??{$exists:false}},{$set:{mfaRate:{version:crypto.randomBytes(16).toString('hex'),count:fresh?1:rate.count+1,expiresAt:fresh?new Date(now+300000):rate.expiresAt}}}],'rateClaimed');
  };
  if(phase==='passwordAccepted'){
    tools.key();
    return newChallenge(state.mfaUser,'mfa-login');
  }
  if(phase==='start'){
    if(typeof body.challengeToken!=='string'||!/^[a-f0-9]{64}$/.test(body.challengeToken))return invalid();
    state.mfaHash=tools.digest(body.challengeToken);delete body.challengeToken;
    return next('challenges.findOne',[{_id:state.mfaHash,type:'mfa-login',used:false,expiresAt:{$gt:new Date(now)}}],'challenge');
  }
  if(phase==='authenticated'){
    const user=state.user;
    if(user.mustChangePassword===true)return fail(403,'Change your initial password before enrolling an authenticator.');
    if(state.action==='mfaStatus')return finish(200,{success:true,mfa:{enabled:user.mfa?.enabled===true,canDisable:false,
      enabledAt:user.mfa?.enabledAt??null,recoveryCodesRemaining:user.mfa?.recoveryCodeHashes?.length||0}});
    tools.key();
    if(state.action==='mfaSetup'){
      if(typeof body.currentPassword!=='string'||body.currentPassword.length>128||!await verify(body.currentPassword,user))return fail(400,'Current password is incorrect.');
      delete body.currentPassword;
      if(user.mfa?.enabled===true){state.mfaUser=user;state.mfaPurpose='replace';return throttle(user);}
      return createEnrollment(user);
    }
    if(state.action==='mfaConfirm'){
      if(typeof body.challengeToken!=='string'||!/^[a-f0-9]{64}$/.test(body.challengeToken))return invalid();
      state.mfaHash=tools.digest(body.challengeToken);delete body.challengeToken;
      return next('challenges.findOne',[{_id:state.mfaHash,type:'mfa-enrollment',username:user._id,sessionHash:state.sessionHash,used:false,expiresAt:{$gt:new Date(now)}}],'challenge');
    }
    return fail(404,'Unknown MFA operation. MFA cannot be disabled.');
  }
  const stage=state.stage.slice(4);
  if(stage==='created'){
    if(msg.payload?.acknowledged!==true)return fail(500,'Unable to create verification challenge.');
    if(state.mfaChallenge.type==='mfa-login')return finish(200,{success:true,mfaRequired:true,challengeToken:state.mfaToken,expiresAt:state.mfaChallenge.expiresAt});
    const issuer='Ruhanex',label=encodeURIComponent(issuer+':'+state.mfaChallenge.username);
    return finish(200,{success:true,challengeToken:state.mfaToken,expiresAt:state.mfaChallenge.expiresAt,manualKey:state.mfaSetupSecret,
      otpauthUri:`otpauth://totp/${label}?secret=${state.mfaSetupSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`});
  }
  if(stage==='challenge'){
    const c=msg.payload;if(!c||c.attempts>=5||c.used!==false||!(c.expiresAt instanceof Date)||+c.expiresAt<=now)return invalid();
    state.mfaChallenge=c;
    return next('challenges.updateOne',[{_id:c._id,used:false,attempts:c.attempts,expiresAt:{$gt:new Date(now)}},{$inc:{attempts:1}}],'attemptClaimed');
  }
  if(stage==='attemptClaimed'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return invalid();
    return next('users.findOne',[{_id:state.mfaChallenge.username}],'account');
  }
  if(stage==='account'){
    const user=msg.payload,c=state.mfaChallenge;
    if(!sameAccount(user,c)||(user.mfa?.version??null)!==c.mfaVersion)return invalid();
    if(c.type==='mfa-login'&&user.mfa?.enabled!==true)return invalid();
    state.mfaUser=user;return throttle(user);
  }
  if(stage==='rateClaimed'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return fail(409,'Another verification is in progress. Try again.');
    const user=state.mfaUser,c=state.mfaChallenge;
    tools.key();
    if(state.mfaPurpose==='replace'){
      const verified=proof(user);if(!verified)return invalid();
      return next('users.updateOne',[{...versionFilter(user),'mfa.version':user.mfa.version,...verified.filter},verified.update],'replaceVerified');
    }
    if(c.type==='mfa-enrollment'){
      const step=tools.verify(tools.decrypt(c.secretEncrypted,user._id),body.code,-1,now);
      if(step===null)return invalid();state.mfaStep=step;
    } else {state.mfaProof=proof(user);if(!state.mfaProof)return invalid();}
    delete body.code;delete body.recoveryCode;
    return next('challenges.updateOne',[{_id:c._id,used:false,attempts:c.attempts+1,expiresAt:{$gt:new Date(now)}},{$set:{used:true,usedAt:new Date(now)}}],'consumed');
  }
  if(stage==='replaceVerified'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return invalid();
    delete body.code;delete body.recoveryCode;return createEnrollment(state.mfaUser);
  }
  if(stage==='consumed'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return invalid();
    const user=state.mfaUser,c=state.mfaChallenge;
    const query={...versionFilter(user),'mfa.version':c.mfaVersion??{$exists:false}};
    if(c.type==='mfa-enrollment'){
      state.mfaRecoveryCodes=tools.recoveryCodes();
      const mfa={enabled:true,type:'totp',version:crypto.randomBytes(16).toString('hex'),secretEncrypted:c.secretEncrypted,
        recoveryCodeHashes:state.mfaRecoveryCodes.map(v=>tools.recoveryHash(user._id,v)),lastAcceptedStep:state.mfaStep,
        enabledAt:user.mfa?.enabledAt||new Date(now),updatedAt:new Date(now)};
      return next('users.updateOne',[query,{$set:{mfa,updatedAt:new Date(now).toISOString()},$inc:{authVersion:1}}],'enrolled');
    }
    return next('users.updateOne',[{...query,'mfa.enabled':true,...state.mfaProof.filter},state.mfaProof.update],'loginVerified');
  }
  if(stage==='enrolled'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return invalid();
    return finish(200,{success:true,mfaEnabled:true,recoveryCodes:state.mfaRecoveryCodes,reauthenticationRequired:true,
      message:'Authenticator enabled. Save these recovery codes; they are shown once. Sign in again. MFA cannot be disabled.'},{'Set-Cookie':cookie('',0)});
  }
  if(stage==='loginVerified'){
    if(msg.payload?.acknowledged!==true||msg.payload.matchedCount!==1)return invalid();
    return next('users.findOne',[{_id:state.mfaUser._id}],'sessionAccount');
  }
  if(stage==='sessionAccount'){
    const user=msg.payload,c=state.mfaChallenge;
    if(!sameAccount(user,c)||user.mfa?.enabled!==true||user.mfa.version!==c.mfaVersion)return invalid();
    state.account=publicUser(user);state.token=crypto.randomBytes(32).toString('hex');
    return next('sessions.insertOne',[{_id:tools.digest(state.token),username:user._id,accountGeneration:user.accountGeneration??null,authVersion:user.authVersion,
      mfaVerified:true,mfaVersion:user.mfa.version,createdAt:new Date(now),expiresAt:new Date(now+28800000)}],'sessionSaved');
  }
  if(stage==='sessionSaved')return msg.payload?.acknowledged===true?finish(200,{success:true,user:state.account},{'Set-Cookie':cookie(state.token)}):fail(500,'Unable to create session.');
  return fail(500,'Invalid MFA verification state.');
}
