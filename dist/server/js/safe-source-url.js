const TRACKING=/^(?:utm[_-]|gclid$|fbclid$|dclid$|msclkid$|ttclid$|igshid$|mc_eid$|_ga$)/i;
const SECRET=/token|key|auth|password|passwd|secret|signature|credential|session|verification|cookie|(?:^|[-_])sig(?:$|[-_])|^x-(?:amz|goog)-/i;
const OPAQUE=/^(?=.*[a-z])(?=.*\d)[a-z0-9_-]{30,}$/i;
const SECRET_VALUE=/^(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|Bearer\s|sk-[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]+|AQ\.[A-Za-z0-9_-]+)/i;
const PRIVATE_HOST=/(?:^localhost$|\.(?:local|localhost|internal|invalid)$)/i;
export function safeSourceUrl(value) {
 try{
  const u=new URL(String(value||''));
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||PRIVATE_HOST.test(u.hostname)||
    /^[\d.]+$/.test(u.hostname)||u.hostname.includes(':'))return '';
  let decodedPath;
  try {decodedPath=decodeURIComponent(u.pathname);} catch{return '';}
  if(decodedPath.split('/').some(segment=>SECRET_VALUE.test(segment)||/^(?:access[_-]?token|api[_-]?key|password|session[_-]?token)$/i.test(segment)))return '';
  for(const [k,v] of [...u.searchParams.entries()]){
    if(TRACKING.test(k)||SECRET.test(k)||SECRET_VALUE.test(v)||OPAQUE.test(v))u.searchParams.delete(k);
  }
  const fragment=u.hash.slice(1);
  if(fragment&&(!/^(?:page=[1-9]\d{0,5}|[a-z][a-z0-9_-]{0,63})$/i.test(fragment)||
      SECRET.test(fragment)||SECRET_VALUE.test(fragment)||OPAQUE.test(fragment)))u.hash='';
  return u.href;
 }catch{return '';}
}
