// Only announce public HTML that matches the currently published production version.
import {readFileSync,readdirSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const host='marketmindai.site';
const root='https://'+host+'/';
const read=file=>readFileSync(file,'utf8');
const file=readdirSync('.').find(n=>/^[a-f0-9]{32}\.txt$/.test(n));
const key=read(file).trim();
if(file!==key+'.txt')throw Error('IndexNow key file mismatch');
const changed=new Set(process.argv.slice(2));
const pairs=Array.from(read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g),m=>m[1])
 .filter(url=>url.startsWith(root)&&/^(?:[a-z-]+\.html)?$/.test(url.slice(root.length)))
 .map(url=>[url,url.slice(root.length)||'index.html'])
 .filter(([,path])=>changed.has(path));
if(!pairs.length){console.log('No public document changes');process.exit(0)}
async function matches(url,expected){
 try{
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(9000)});
  return res.ok&&(await res.text()).trim()===expected.trim();
 }catch{return false}
}
for(let attempt=0;;attempt++){
 if(await matches(root+file,key) && (await Promise.all(pairs.map(([url,path])=>matches(url,read(path))))).every(Boolean))break;
 if(attempt>=10)throw Error('Production has not published this version. No submission made.');
 await wait(12000);
}
const urlList=pairs.map(([url])=>url);
const result=await fetch('https://api.indexnow.org/indexnow',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({host,key,keyLocation:root+file,urlList}),signal:AbortSignal.timeout(20000)});
console.log('IndexNow',result.status,urlList);
if(![200,202].includes(result.status))throw Error('Submission rejected');
