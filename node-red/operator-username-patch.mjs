import {operatorLines,authorizeOperator} from './operator-access.mjs';

// Preserve existing authentication, MFA, push and Telegram code and deployed IDs.
export function patchOperatorUsername(node) {
  const n=structuredClone(node);
  if(n.type!=='function'||!n.func.includes('async function authStep'))return n;
  for(const [name,fn]of [['operatorLines',operatorLines],['authorizeOperator',authorizeOperator]]){
    const pattern=new RegExp('function '+name+'\\([^)]*\\) \\{[\\s\\S]*?\\n\\}');
    if(!pattern.test(n.func))throw Error('Missing operator helper '+name+' in '+n.id);
    n.func=n.func.replace(pattern,()=>fn.toString());
  }
  const scopeCall=/authorizeOperator\(\s*account\.role\s*,\s*String\(\s*msg\.req\.headers\['x-original-uri'\]\s*\|\|\s*''\s*\)\s*,\s*method(?:\s*,\s*account\._id)?\s*\)/g;
  n.func=n.func.replace(scopeCall,"authorizeOperator(account.role,String(msg.req.headers['x-original-uri']||''),method,account._id)");
  if(!n.func.includes("authorizeOperator(account.role,String(msg.req.headers['x-original-uri']||''),method,account._id)"))throw Error('Missing authenticated operator scope call in '+n.id);
  new Function('msg','env','global','Buffer','flow','node',n.func);
  return n;
}
