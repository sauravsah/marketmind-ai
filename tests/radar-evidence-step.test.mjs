import {applyAudienceClaimReview,getAudienceClaims,getRadarEligibleAudienceItems} from '../js/audience-review.js';
import {normalizeSearchResult} from '../js/services/research.js';
import {GEMINI_ENDPOINT,GEMINI_MODEL,isGeminiApiKey} from '../js/services/gemini-native.js';
const SOURCE='https://example.com/club-survey';
const QUOTE='A fictional trail club surveyed trekkers about footwear preferences.';
const CLAIM='A fictional trail club surveyed trekkers about footwear preferences.';
function fixture(now){
 const at=now.toISOString(), source=normalizeSearchResult({title:'Fictional trail club survey',link:SOURCE,snippet:QUOTE,publishedAt:'2025-03-15'},{sourceType:'audience'},at);
 source.id='source-1'; // Explicit synthetic fixture ID; hosted source ID was not captured.
 const item={statement:CLAIM,evidenceType:'observed',sourceIds:[source.id],confidence:'medium',evidence:[{sourceId:source.id,quote:QUOTE}]};
 const draft={createdAt:at,researchVersion:at,observedBehaviors:[item],meta:{mode:'research-backed'}};
 const audience=applyAudienceClaimReview(draft,getAudienceClaims(draft)[0].item.id,'approve');
 const research={sources:[source], marketSignals:[{title:'Fictional trail club surveyed trekkers',summary:CLAIM,sourceIds:[source.id],evidence:item.evidence}],meta:{researchedAt:at,aiStatus:'verified'}};
 return {strategy:{id:'fictional-one-shot',idea:'Evaluate public market evidence for a fictional entry-level trail footwear brand in India.',audience:'Adults exploring entry-level trail footwear',market:'India',objective:'Awareness',platforms:['Instagram'],competitors:[],researchDepth:'quick'},brand:{name:'Fictional trail footwear fixture',industry:'Outdoor footwear',description:'Synthetic test data; no measured results.'},research,audience};
}
import assert from 'node:assert/strict';
import test from 'node:test';

import {radarEvidenceStep} from '../js/radar-evidence-step.js';
import {identifyOpportunities} from '../js/services/opportunity.js';
const native={ai:{apiKey:'AQ.synthetic-safe-sample-key',model:'gemini-3.5-flash-lite',provider:'gemini-native'}};
test('explicit no-AI uses only current reviewed public evidence',async()=>{
  const ctx=fixture(new Date()), step=radarEvidenceStep(ctx);
  assert.match(step.claim,/fictional trail club/);
  assert.equal(step.references[0].url,'https://example.com/club-survey');
  const result=await identifyOpportunities(ctx,native,{evidenceOnly:true,fetchImpl:()=>assert.fail('no egress')});
  assert.equal(result.meta.status,'evidence-step');assert.deepEqual(result.opportunities,[]);
});
test('native 503, malformed, empty and unknown IDs use an unranked fallback',async()=>{
  const unknown=JSON.stringify({opportunities:[{title:'Testing',strategicThesis:'Test a guide',recommendedNextStep:'Interview',marketSignalId:'mkt-99',audienceClaimId:'aud-1'}]});
  for(const payload of [null,'not JSON','{"opportunities":[]}',unknown]){
    let n=0;
    const result=await identifyOpportunities(fixture(new Date()),native,{fetchImpl:()=>{n++;return payload===null?new Response('private',{status:503}):Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:payload}]}}]});}});
    assert.equal(n,1);assert.equal(result.meta.status,'evidence-step');assert.deepEqual(result.opportunities,[]);
  }
});
test('unreviewed, stale, unready and unsafe evidence cannot unlock fallback',async()=>{
  const ctx=fixture(new Date());ctx.audience.observedBehaviors[0].reviewStatus='pending';
  assert.equal(radarEvidenceStep(ctx),null);
  assert.equal((await identifyOpportunities(ctx,native,{fetchImpl:()=>assert.fail()})).meta.status,'blocked');
  for (const edit of [x=>x.audience.researchVersion='old',x=>x.research.meta.synthesisScope='market-signals-only',x=>x.research.sources[0].url='https://user:secret@example.com/']){
    const ctx=fixture(new Date());edit(ctx);assert.equal(radarEvidenceStep(ctx),null);
  }
  const safe=fixture(new Date());safe.research.sources[0].url='https://example.com/public?id=42&access_token=secret';
  assert.equal(radarEvidenceStep(safe).references[0].url,'https://example.com/public?id=42');
});
test('other model failure contract unchanged',async()=>{
  const result=await identifyOpportunities(fixture(new Date()),{ai:{apiKey:'fixture',endpoint:'https://example.invalid'}},{fetchImpl:()=>new Response('',{status:503})});
  assert.equal(result.meta.status,'failed');
});
