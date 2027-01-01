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
 assert.deepEqual(s,{remaining:2,sharedRemaining:0,sharedAvailable:false,resetAt:86400000});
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

import {consumeGenerationQuota,createMemoryQuotaStore} from '../server/usage-limits.mjs';
import {nextBriefStep} from '../js/client/launch.js';
test('a rejected retry cannot swallow a refund from an overlapping failure',async()=>{
 const store=createMemoryQuotaStore(), now=0;
 const reserve=()=>consumeGenerationQuota({store,now,uidKey:'qa',env:{PUBLIC_DAILY_USER_LIMIT:1,PUBLIC_DAILY_GLOBAL_LIMIT:2}});
 assert.equal((await reserve()).allowed,true);
 assert.equal((await reserve()).code,'daily-user-limit');
 await runMetered(()=>({meta:{failureReason:'timeout'}}),store,'qa',now);
 assert.equal((await reserve()).allowed,true);
 await runMetered(()=>({meta:{failureReason:'timeout'}}),store,'qa',now);
 assert.equal((await reserve()).code,'daily-global-limit');
});
test('shared store failure returns the personal slot and fails closed',async()=>{
 const store=createMemoryQuotaStore(),inc=store.increment;
 store.increment=async(key,n)=>{if(key.endsWith(':global'))throw Error();return inc(key,n)};
 const res=await consumeGenerationQuota({store,uidKey:'qa',now:0});
 assert.equal(res.status,503);assert.equal(await inc('mm:usage:1970-01-01:user:qa',0),0);
});
test('dashboard sends users back to evidence and claim review before campaign work',()=>{
 const active={idea:'coffee',market:'India',selectedOpportunityId:'a'};
 const flags={researchReady:true,approved:true,audienceReady:true,radarReady:true,campaignReady:true};
 assert.equal(nextBriefStep(active,flags).route,'campaigns');
 assert.equal(nextBriefStep(active,{...flags,approved:false}).route,'audience');
 assert.equal(nextBriefStep(active,{...flags,needsReview:true}).route,'research');
 assert.equal(nextBriefStep({...active,selectedOpportunityId:null},flags).route,'radar');
});
test('exports include the actual channel roles, measures and risk mitigations',()=>{
 const s=briefText({}, {platformStrategy:[{platform:'Email',role:'Retention'}],risks:[{category:'Stock',statement:'Low supply',mitigation:'Waitlist'}],kpis:[{name:'Sales',statement:'Paid orders'}]},null,[{url:'https://user:pw@example.org'}]);
 for(const token of ['Email — Retention','Stock — Low supply — Waitlist','Sales — Paid orders'])assert.ok(s.includes(token));
 assert.doesNotMatch(s,/user:pw/);
});

test('shared capacity stays visible before zero and the meter resets',()=>{
 const base={remaining:4,sharedAvailable:true,resetAt:Date.now()+60000};
 assert.match(usageLabel({...base,sharedRemaining:2},4),/2 left sitewide · Limited capacity/);
 assert.doesNotMatch(usageLabel({...base,sharedRemaining:8},4),/Limited capacity/);
 assert.match(usageLabel({...base,resetAt:1},4),/Daily limit/);
});
