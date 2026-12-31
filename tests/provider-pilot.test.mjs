import test from 'node:test';
import assert from 'node:assert/strict';
import { pilot } from '../scripts/provider-pilot.mjs';
import { normalizeSearchResult } from '../js/services/research.js';
const env={MM_PILOT_FREE_CONFIRMED:'yes',MM_PILOT_TAVILY_KEY:'test-search',MM_PILOT_GROQ_KEY:'test-model'};
const raw={url:'https://coffee.example.org/report',title:'Cold brew survey',content:'Students in Bengaluru reported buying cold brew from campus cafés during the summer.'};
const id=normalizeSearchResult(raw,{}).id;
test('pilot cannot inherit production keys or use dedicated keys without confirmation',async()=>{
 for(const settings of [{AI_API_KEY:'x',SEARCH_API_KEY:'y',MM_PILOT_FREE_CONFIRMED:'yes'},{...env,MM_PILOT_FREE_CONFIRMED:''}]){
  assert.equal((await pilot(settings,()=>assert.fail())).status,'offline');
 }
});
for(const scenario of ['supported','fabricated','throttled','empty','failed']){
 test('pilot enforces call ceilings and evidence checks: '+scenario, async()=>{
  const requests=[];
  const result=await pilot(env,async(url,init)=>{
   requests.push({url,...init});
   if(url==='https://api.tavily.com/search'){
    if(scenario==='failed')return new Response('',{status:429});
    return Response.json({results:scenario==='empty'?[]:[raw]});
   }
   if(scenario==='throttled')return new Response('',{status:429});
   const evidence=[{sourceId:id,quote:scenario==='fabricated'?'An invented quote.':raw.content}];
   const content=JSON.stringify({marketSignals:[{title:'Cold brew',summary:raw.content,evidence}]});
   return Response.json({choices:[{message:{content}}]});
  });
  assert.equal(result.status,({supported:'needs-human-review',fabricated:'no-supported-claims',throttled:'rate-limited',empty:'no-excerpts',failed:'search-failed'})[scenario]);
  assert.equal(requests.length,scenario==='failed'?1:scenario==='empty'?3:4);
  requests.forEach(({url,headers,body,redirect},i)=>{
   assert.equal(redirect,'error');
   assert.equal(headers.Authorization,i<3?'Bearer test-search':'Bearer test-model');
   assert.doesNotMatch(body,/test-search|test-model/);
   if(i<3)assert.equal(JSON.parse(body).search_depth,'basic');
   else assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  });
 });
}

test('review pairs every accepted draft with its exact excerpt and source, never credentials',async()=>{
 const result=await pilot(env,async url=>{
  if(url.includes('tavily'))return Response.json({results:[raw]});
  const content=JSON.stringify({marketSignals:[{summary:raw.content,evidence:[{sourceId:id,quote:raw.content}]}]});
  return Response.json({choices:[{message:{content}}]});
 });
 assert.deepEqual(result.review.map(({summary,evidence})=>({summary,evidence})),[{summary:raw.content,evidence:[{url:raw.url,quote:raw.content}]}]);
 assert.doesNotMatch(JSON.stringify(result),/test-model|test-search/);
});

test('simulated search excerpts never trigger a model call',async()=>{
 const result=await pilot(env,async()=>Response.json({results:[{...raw,title:'Fictional coffee survey'}]}));
 assert.equal(result.calls,0);
 assert.equal(result.status,'no-excerpts');
});

test('pilot distinguishes matching quotes from unsupported product and location claims',async()=>{
 const quote='Office campuses now offer decaf taps as part of wellness programs.';
 const result=await pilot(env,async(url,init)=>{
  if(url.includes('tavily'))return Response.json({results:[{...raw,content:quote}]});
  const content=JSON.stringify({marketSignals:[{summary:'Bengaluru offices offer cold brew taps.',evidence:[{sourceId:id,quote}]}]});
  return Response.json({choices:[{message:{content}}]});
 });
 assert.equal(result.audienceEvidence,'insufficient');
 assert.match(result.review[0].checks.join(' '),/cold brew.*city.*publication date/);
});

test('pilot rejects even valid-looking JSON when generation ended at token limit',async()=>{
 const result=await pilot(env,async(url,init)=>{
  if(url.includes('tavily'))return Response.json({results:[raw]});
  const content=JSON.stringify({marketSignals:[{summary:raw.content,evidence:[{sourceId:id,quote:raw.content}]}]});
  return Response.json({choices:[{finish_reason:'length',message:{content}}]});
 });
 assert.equal(result.status,'invalid-response');
 assert.equal(result.calls,1);
});

import {researchMarket} from '../js/services/research.js';
import {analyzeAudience} from '../js/services/audience.js';
import {identifyOpportunities} from '../js/services/opportunity.js';
import {generateCampaignStrategy} from '../js/services/campaign.js';
import {compactResearchNeedsAudienceEvidence} from '../js/research-readiness.js';

test('compact research cannot spend on further stages without a cited audience signal',async()=>{
 const ai={apiKey:'fixture',compactResearch:true};
 const context={strategy:{idea:'Launch cold brew',market:'Bengaluru',audience:'Students'}};
 const item={summary:raw.content,evidence:[{sourceId:id,quote:raw.content}]};
 const research=await researchMarket(context,{ai,search:{provider:'Tavily',apiKey:'fixture'}},{
  fetchImpl:async url=>url.includes('tavily')?Response.json({results:[raw]}):
    Response.json({choices:[{message:{content:JSON.stringify({marketSignals:[item]})}}]})
 });
 assert.equal(research.meta.synthesisScope,'compact-research');
 assert.equal(research.marketSignals.length,1);
 let calls=0;
 for(const stage of [analyzeAudience,identifyOpportunities,generateCampaignStrategy]){
  await assert.rejects(stage({...context,research,opportunity:{id:'stale'}},{ai},{fetchImpl:async()=>{calls++;}}),{code:'research-needs-review'});
 }
 assert.equal(calls,0);
 const packet=[{id,role:'reported-behavior-context',evidenceSpans:[raw.content]}];
 const draft={...research,evidenceAudit:{packet},audienceSignals:[item]};
 assert.equal(compactResearchNeedsAudienceEvidence(draft),false);
 assert.equal(compactResearchNeedsAudienceEvidence({...draft,audienceSignals:[{evidence:[{sourceId:id,quote:'invented'}]}]}),true);
});
