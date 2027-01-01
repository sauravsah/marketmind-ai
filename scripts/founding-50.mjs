// Private operator tool. Pipe a reviewed JSON array of {uid,createdAt} from
// Firebase Auth into stdin. Include only genuine registrations, excluding
// owner, QA and disabled accounts. Use epoch milliseconds and an explicit
// ISO cutoff with timezone. Never use password exports or commit the output.
// Set the previous MM_FOUNDING_50 privately for subsequent batches.
// node scripts/founding-50.mjs 2027-01-01T00:00:00+05:30 < /private/reviewed.json
import {memberKey,roster} from '../server/founding.mjs';
import {pathToFileURL} from 'node:url';

export async function prepare(rows,cutoff,previous='') {
  const start=Date.parse(cutoff);
  if(!Array.isArray(rows)||!Number.isFinite(start)||!/(Z|[+-]\d\d:\d\d)$/.test(cutoff))throw Error('Expected a dated batch and explicit timezone');
  const keys=roster(previous);
  const seen=new Set();
  for(const row of rows){
    if(!row || Object.keys(row).some(k=>!['uid','createdAt'].includes(k)) ||
      typeof row.uid!=='string'||!row.uid.trim()||row.uid.trim()!==row.uid||seen.has(row.uid)||
      !/^\d{13}$/.test(String(row.createdAt))||Number(row.createdAt)>Date.now())throw Error('Invalid or duplicate registration');
    seen.add(row.uid);
  }
  const valid=rows.filter(r=>Number(r.createdAt)>=start).sort((a,b)=>a.createdAt-b.createdAt || (a.uid<b.uid?-1:1));
  const ordered=await Promise.all(valid.map(r=>memberKey(r.uid)));
  const existing=ordered.filter(k=>keys.includes(k));
  if(existing.length!==keys.length || existing.some((k,i)=>keys.indexOf(k)!==i) || ordered.slice(0,existing.length).some((k,i)=>k!==existing[i]))throw Error('Resolve earlier or missing registrations before adding members');
  for(const key of ordered)if(keys.length<50&&!keys.includes(key))keys.push(key);
  return keys.join(',');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  let input='';
  for await(const chunk of process.stdin) input+=chunk;
  let rows;
  try{rows=JSON.parse(input)}catch{throw Error('Invalid JSON input')}
  console.log(await prepare(rows,process.argv[2],process.env.MM_FOUNDING_50));
}
