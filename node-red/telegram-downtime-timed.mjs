export function timedDowntimePolicy(env, line) {
  const minutes=(name,fallback)=>{
    const raw=String(env.get(name)??'').trim();
    if(!raw)return fallback;
    const value=Number(raw);
    if(!Number.isInteger(value)||value<1||value>10080)throw Error(`${name} must be a whole number between 1 and 10080 minutes.`);
    return value;
  };
  const kiln=/^kiln\b/i.test(String(line||'').trim());
  const enabled=String(env.get('DOWNTIME_ALERT_KILN_ENABLED')??'false').trim().toLowerCase();
  if(!['true','false',''].includes(enabled))throw Error('DOWNTIME_ALERT_KILN_ENABLED must be true or false.');
  return {kiln,enabled:!kiln||enabled==='true',
    thresholdMinutes:kiln?minutes('DOWNTIME_ALERT_KILN_MINUTES',90):minutes('DOWNTIME_ALERT_MINUTES',45),
    repeatMinutes:minutes('DOWNTIME_ALERT_REPEAT_MINUTES',30)};
}

export function timedDowntimeSuppressed(env, reason) {
  const normalize=value=>String(value||'').trim().toLowerCase().replace(/[_-]+/g,' ').replace(/[.!;:]+$/g,'').replace(/\s+/g,' ').trim();
  const configured=env.get('AI_DOWNTIME_SUPPRESS_REASONS');
  const reasons=String(configured==null?'No Tiles':configured).split(',').map(normalize).filter(Boolean);
  const value=normalize(reason);
  return Boolean(value&&reasons.includes(value));
}

export function timedDowntimeHumanText(facts) {
  if(!facts)return '';
  const clean=value=>String(value||'').replace(/[_\r\n]+/g,' ').replace(/\s+/g,' ').trim().replace(/[.!;]+$/,'');
  const acronyms=['PLC','VFD','UPS','AC','DC','CEB','MCB','MCCB'];
  const natural=value=>clean(value).replace(/\b[A-Z]{2,}\b/g,word=>acronyms.includes(word)?word:word.toLowerCase()).replace(/\btightning\b/gi,'tightening');
  const line=clean(facts.line),minutes=Math.max(0,Number(facts.downtimeMinutes)||0);
  const recovered=facts.notificationKind==='recovery';
  const reason=natural(facts.reason).replace(/^(?:due to|because of|for)\s+/i,'');
  const initial=acronyms.includes(reason.split(' ')[0])?reason:reason.charAt(0).toLowerCase()+reason.slice(1);
  const detail=reason?` for ${initial}`:'';
  let text=recovered?`${line} is running again after a ${minutes}-minute stop${detail}. It restarted at ${clean(facts.runningAgainAt)}.`
    :facts.notificationKind==='follow-up'?`${line} is still stopped${detail}. Current downtime is ${minutes} minutes.`
    :`${line} has stopped${detail}. Current downtime is ${minutes} minutes.`;
  if(!reason&&!recovered)text+=' The reason has not been confirmed yet.';
  return text.slice(0,1200);
}
