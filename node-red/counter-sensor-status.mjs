export function parseCounterStatus(value) {
  if(Buffer.isBuffer(value))value=value.toString();
  if(typeof value==='string'){const raw=value.trim();try{value=JSON.parse(raw);}catch{value=raw;}}
  if(value&&typeof value==='object')value=value.status??value.state??value.sensorStatus;
  const text=String(value??'').trim().toLowerCase();
  if(['online','connected','1','true'].includes(text))return 'Online';
  if(['offline','disconnected','0','false'].includes(text))return 'Offline';
  return null;
}

export function counterStatusStep(msg,flow,global,node,now=Date.now()) {
  const pending=flow.get('pendingCounterStatus')||{};
  if(msg.counterStatusAction!=='tick'){
    const match=/^RX-CNT\/([A-Za-z0-9_-]+)\/status$/.exec(String(msg.topic||''));
    if(!match)return null;
    const id='RX-CNT-'+match[1],status=parseCounterStatus(msg.payload);
    if(!status){node.warn('Invalid counter sensor status for '+id);return null;}
    if(!pending[id]&&Object.keys(pending).length>=1000){node.warn('Counter status startup buffer is full.');return null;}
    pending[id]={device:id,sensorStatus:status,observedAt:now,retained:msg.retain===true,topic:msg.topic};
    flow.set('pendingCounterStatus',pending);
  }
  // Retained MQTT messages can arrive before either Mongo config query finishes.
  if(global.get('counterConfigReady')!==true)return null;
  const config=global.get('counterConfig')||{},counters=flow.get('counters')||{},outputs=[];
  for(const [id,event]of Object.entries(pending)){
    delete pending[id];
    const cfg=config[id];
    if(!cfg){node.warn('Unknown counter status device: '+id);continue;}
    if(cfg.enabled!==true)continue;
    const state=counters[id]||{shiftCount:0,deviceCount:0,previousRaw:null,previousBootId:null,lastSignal:null,lastSeen:null,sensorStatus:'Unknown',shiftName:null,shiftDate:null};
    // Do not overwrite newer live telemetry with an older buffered observation.
    if(Number(state.lastTelemetrySeen||0)>event.observedAt)continue;
    state.sensorStatus=event.sensorStatus;
    state.statusObservedAt=event.observedAt;
    state.statusRetained=event.retained;
    // A replayed broker status is not a fresh production/telemetry timestamp.
    if(event.sensorStatus==='Online'&&!event.retained)state.lastSeen=Math.max(Number(state.lastSeen)||0,event.observedAt);
    counters[id]=state;
    outputs.push({topic:event.topic,retain:event.retained,statusReceivedAt:event.observedAt,payload:{device:id,receivedStatus:event.sensorStatus.toLowerCase(),sensorStatus:event.sensorStatus,lastSeen:state.lastSeen??null,statusObservedAt:event.observedAt,retained:event.retained}});
  }
  flow.set('counters',counters);flow.set('pendingCounterStatus',pending);
  if(outputs.length){const last=outputs.at(-1).payload;node.status({fill:last.sensorStatus==='Online'?'green':'red',shape:'dot',text:last.device+' '+last.sensorStatus});}
  return outputs.length?[outputs]:null;
}
