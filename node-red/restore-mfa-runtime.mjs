import fs from 'node:fs';
// Recover the self-contained runtime from the previously generated MFA artifact.
const nodes=JSON.parse(fs.readFileSync(new URL('./user-auth-mfa.complete.flow.json',import.meta.url),'utf8'));
const source=nodes.find(n=>n.name==='Advance auth state')?.func||'';
const first='const mfaTools=',middle=';\n  const invokeMfa=phase=>(',last=')(msg,env,crypto,Buffer,flow,{db,finish,fail,verify,publicUser,cookie},phase);';
const start=source.indexOf(first),split=source.indexOf(middle,start),end=source.indexOf(last,split);
if(start<0||split<0||end<0)throw Error('Expected embedded MFA runtime not found.');
const tools=source.slice(start+first.length,split),step=source.slice(split+middle.length,end);
new Function('return ('+tools+')');new Function('return ('+step+')');
fs.writeFileSync(new URL('./mfa-runtime.mjs',import.meta.url),'// Self-contained Node-RED runtime. Requires built-in crypto; secrets remain on the server.\nexport '+tools+'\n\nexport '+step+'\n');
console.log('Restored MFA runtime source from the existing generated flow. No credentials read or emitted.');
