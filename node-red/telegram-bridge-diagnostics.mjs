// Return only bounded operational metadata, never URLs, headers, bodies or raw errors.
export function bridgeFailure(msg,env,flow) {
  const store=env.get('TELEGRAM_CONTEXT_STORE')||undefined;
  let contextStoreAvailable=true;
  try {
    const lock=flow.get('tgRuhana.lock',store);
    if(lock?.id===msg.tg?.id){flow.set('tgRuhana.lock',null,store);flow.set('tgRuhana.typing',null,store);}
  } catch { contextStoreAvailable=false; }
  const raw=String(msg.error?.message||'');
  const codes=['ECONNREFUSED','ETIMEDOUT','ESOCKETTIMEDOUT','ENOTFOUND','EAI_AGAIN','ECONNRESET','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT'];
  const networkCode=codes.find(code=>raw.includes(code))||null;
  const stage=String(msg.tg?.stage||'unknown').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40);
  const sourceId=String(msg.error?.source?.id||'unknown').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
  const status=Number(msg.statusCode);
  return {payload:{ok:false,description:'Telegram/Ruhana request failed. No update was acknowledged; a retry may occur.',
    sourceNodeId:sourceId,stage,httpStatus:Number.isInteger(status)&&status>=100&&status<=599?status:null,
    networkCode,contextStoreAvailable,
    hint:!contextStoreAvailable?'Check TELEGRAM_CONTEXT_STORE against configured Node-RED context stores.':
      networkCode==='ECONNREFUSED'?'Target service is not accepting connections. If stage is answered, check RUHANA_AI_URL from the Node-RED runtime.':
      ['ENOTFOUND','EAI_AGAIN'].includes(networkCode)?'DNS resolution failed.':
      ['ETIMEDOUT','ESOCKETTIMEDOUT'].includes(networkCode)?'The request timed out. Check target availability and request timeout.':
      networkCode?'Check networking or TLS for the failing HTTP node.':'Locate sourceNodeId in Node-RED; check that node and the reported stage.'}};
}
