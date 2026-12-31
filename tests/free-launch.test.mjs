import test from 'node:test';
import assert from 'node:assert/strict';
import {getInternalProviderConfig} from '../server/config.mjs';
import {publicAccessSummary,checkGenerationAccess,publicLimits} from '../server/usage-limits.mjs';
import {researchMarket,normalizeSearchResult} from '../js/services/research.js';
import {analyzeAudience} from '../js/services/audience.js';
import {applyAudienceClaimReview} from '../js/audience-review.js';
import {identifyOpportunities} from '../js/services/opportunity.js';
import {generateCampaignStrategy} from '../js/services/campaign.js';
const env={MM_FREE_PROFILE:'groq-tavily',MM_GROQ_KEY:'gsk_fixture',MM_TAVILY_KEY:'tvly-fixture',BETA_ACCESS_MODE:'public',PUBLIC_GENERATION_ENABLED:'true',KV_REST_API_URL:'https://test.invalid',KV_REST_API_TOKEN:'fixture',PUBLIC_DAILY_USER_LIMIT:'12',PUBLIC_DAILY_GLOBAL_LIMIT:'150'};
test('free profile caps, activation, credentials and pause behavior',()=>{
 assert.deepEqual(publicLimits(env),{perUser:4,global:8});
 assert.equal(publicAccessSummary(env).generationEnabled,true);
 for(const flags of [{GENERATION_DISABLED:'true'},{VERCEL_ENV:'preview'},{MM_GROQ_KEY:'',AI_API_KEY:'other'},{MM_TAVILY_KEY:'',SEARCH_API_KEY:'other'},{KV_REST_API_TOKEN:''},{PUBLIC_GENERATION_ENABLED:''},{MM_FREE_PROFILE:'typo'}]){
   const settings={...env,...flags};
   assert.equal(publicAccessSummary(settings).generationEnabled,false);
   assert.equal(checkGenerationAccess({env:settings,email:'qa@example.invalid'}).allowed,false);
 }
});
for(const [name,industry,audience,market,goal] of [
 ['Nila','Cold brew coffee','Students','Bengaluru','Test campus tastings'],
 ['Unquit','Subscription recovery','SaaS founders','India','Find the first 100 customers'],
 ['Offcuff','Voice drafting','X creators','India','Test voice drafts']
])test(name+' controlled workflow from brief to campaign',async()=>{
 const config=getInternalProviderConfig(env);
 const context={strategy:{id:name,idea:goal,audience,market,competitors:[],platforms:['Instagram'],researchDepth:'deep'},brand:{industry,name}};
 const quote='Survey participants reported using '+industry+' in '+market+'.';
 const raw={title:audience+' survey',url:'https://example.org/'+name,content:quote};
 const id=normalizeSearchResult(raw,{}).id;
 const claim={statement:quote,evidenceType:'observed',sourceIds:[id],confidence:'low'};
 const signal={title:industry,summary:quote,evidence:[{sourceId:id,quote}]};
 const replies=[{marketSignals:[signal],audienceSignals:[signal]},{summary:quote,observedBehaviors:[claim]},
 {opportunities:[{title:'Unsupported 71%',strategicThesis:'Unsupported combined percentage',marketSignalId:'mkt-1',audienceClaimId:'aud-1'},{title:goal,strategicThesis:'Test the audience response to '+industry,marketSignalId:'mkt-1',audienceClaimId:'aud-1'}]},
 {name:goal,campaignThesis:{statement:goal,evidenceType:'hypothesis',sourceIds:[id]}}];
 const searches=[];
 const options={fetchImpl:async(url,init)=>{
   const body=JSON.parse(init.body);
   if(url==='https://api.tavily.com/search'){
     searches.push(body.query);assert.equal(body.search_depth,'basic');return Response.json({results:[raw]});
   }
   assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
   return Response.json({choices:[{message:{content:JSON.stringify(replies.shift())}}]});
 }};
 context.research=await researchMarket(context,config,options);
 assert.equal(searches.length,3);
 assert.equal(searches.filter(q=>q.includes(audience)&&q.includes(market)).length,2);
 const profile=await analyzeAudience(context,config,options);
 assert.equal(profile.observedBehaviors[0].reviewStatus,'pending');
 context.audience=applyAudienceClaimReview(profile,profile.observedBehaviors[0].id,'approve');
 const radar=await identifyOpportunities(context,config,options);
 assert.equal(radar.meta.status,'ready',JSON.stringify(radar.meta));
 assert.equal(radar.opportunities.length,1);context.opportunity=radar.opportunities[0];
 const campaign=await generateCampaignStrategy(context,config,options);
 assert.equal(campaign.meta.status,'ready',JSON.stringify(campaign.meta));
 assert.equal(campaign.campaignThesis.statement,goal);
 assert.equal(replies.length,0);
});

import {selectResearchEvidence} from '../js/research-evidence.js';
test('direct responses survive a short packet budget',()=>{
 const report='Survey respondents reported buying coffee on campus.';
 const source={id:'survey',title:'Coffee',snippet:'This is an introduction to the history of coffee. '+report};
 assert.deepEqual(selectResearchEvidence([source],{maxSnippetChars:60}).packet[0].evidenceSpans,[report]);
});
test('production never falls back to legacy providers when free profile is missing',()=>{
 const settings={...env,VERCEL_ENV:'production',MM_FREE_PROFILE:'',AI_API_KEY:'fixture',AI_MODEL:'fixture',SEARCH_API_KEY:'fixture',SEARCH_PROVIDER:'Serper'};
 assert.equal(publicAccessSummary(settings).generationEnabled,false);
});
