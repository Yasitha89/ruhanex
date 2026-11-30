import fs from 'node:fs';
import assert from 'node:assert/strict';
import {designGradesStep} from './build-design-grades-flow.mjs';
const file=new URL('./user-auth-vapid.flow.json',import.meta.url);
const nodes=JSON.parse(fs.readFileSync(file,'utf8'));
const patch=[];
for(const n of nodes.filter(n=>n.type==='function'&&n.func.includes('async function authStep'))){
 if(!n.func.includes("'/api/production/design-grade-change'"))n.func=n.func.replace("'/api/line-tile-size'].includes(path)","'/api/line-tile-size', '/api/production/design-grade-change'].includes(path)");
 if(!n.func.includes("'/api/line-setting', '/api/design-grades'].includes(path)"))n.func=n.func.replace("'/api/line-setting'].includes(path)","'/api/line-setting', '/api/design-grades'].includes(path)");
 assert(n.func.includes("'/api/production/design-grade-change'"),n.id);
 assert(n.func.includes("'/api/line-setting', '/api/design-grades'].includes(path)"),n.id);
 new Function('msg','global','env','flow','Buffer','node',n.func);patch.push(n);
}
fs.writeFileSync(file,JSON.stringify(nodes,null,2)+'\n');
const catalogue=JSON.parse(fs.readFileSync(new URL('./design-grades.flow.json',import.meta.url),'utf8'));
patch.push(...catalogue.filter(n=>n.type==='function'&&n.func.includes('designGradesStep')));
fs.writeFileSync(new URL('./keda-design-grade-permissions.patch.flow.json',import.meta.url),JSON.stringify(patch,null,2)+'\n');
console.log('Generated auth and catalogue read-permission replacements.');
