import test from 'node:test';
import assert from 'node:assert/strict';
import {usageSnapshot,runMetered} from '../server/usage-limits.mjs';
import {briefText,usageLabel} from '../js/client/launch.js';
const env={MM_FREE_PROFILE:'groq-tavily',KV_REST_API_URL:'https://example.invalid',KV_REST_API_TOKEN:'test'};
test('read both caps without reserving a run',async()=>{
 const s=await usageSnapshot(env,'qa',123,async (url,i)=>{
  assert.deepEqual(JSON.parse(i.body),['MGET','mm:usage:1970-01-01:user:qa','mm:usage:1970-01-01:global']);
  return Response.json({result:['2','8']});
 });
 assert.deepEqual(s,{remaining:2,sharedAvailable:false,resetAt:86400000});
 assert.match(usageLabel({...s,resetAt:Date.now()+10000},4),/Shared limit/);
 await assert.rejects(usageSnapshot(env,'qa',0,async()=>Response.json({result:[null,'invalid']})));
});
test('failed runs restore only the personal counter for the original day',async()=>{
 const calls=[];const run=fn=>runMetered(fn,{increment:async(...args)=>calls.push(args)},'qa',0);
 await run(()=>({meta:{aiStatus:'verified'}}));assert.equal(calls.length,0);
 await run(()=>({meta:{failureReason:'timeout'}}));
 await assert.rejects(run(()=>{throw Error()}));
 assert.deepEqual(calls,Array(2).fill(['mm:usage:1970-01-01:user:qa',-1]));
});
test('brief export is plain text with attribution and no account metadata',()=>{
 const text=briefText({idea:'Launch',email:'secret'}, {name:'Coffee',campaignThesis:{statement:'Test a sampler'}},{title:'First purchase'},[{url:'https://example.org'},{url:'javascript:alert()'}]);
 assert.match(text,/Test a sampler/);assert.match(text,/https:\/\/example.org/);assert.doesNotMatch(text,/secret|javascript/);
});
