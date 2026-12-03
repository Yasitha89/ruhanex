import { writeFileSync } from 'node:fs';
import { nodes as bridge } from './build-telegram-ruhana-flow.mjs';
import { nodes as reports } from './build-telegram-shift-summary-flow.mjs';
import { nodes as alerts } from './build-telegram-downtime-alerts-flow.mjs';
const ids=['rx_tgra_step','rx_tgra_typing_start','rx_shift_report_step','rx_dt_step'];
const nodes=ids.map(id=>{
  const node=[...bridge,...reports,...alerts].find(n=>n.id===id);
  if(!node||node.type!=='function')throw Error('Missing patch function '+id);
  new Function('msg','env','flow','node',node.func);
  return node;
});
writeFileSync(new URL('./telegram-group-support.patch.flow.json',import.meta.url),JSON.stringify(nodes,null,2)+'\n');
console.log('Generated four existing function replacements for Telegram group support.');
