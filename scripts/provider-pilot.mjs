// Offline by default. This is a standalone check, never a public API route.
import { pathToFileURL } from 'node:url';
import { compactQueries, createSearchProvider, normalizeSearchResult, deduplicateSources, validateResearchOutput } from '../js/services/research.js';
import { compactResearchNeedsAudienceEvidence } from '../js/research-readiness.js';
import { synthesizeResearch } from '../js/services/ai.js';
import { selectResearchEvidence, RESEARCH_SIGNAL_KEYS } from '../js/research-evidence.js';

const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const context = {
  brand: { name: 'Fictional Nila', industry: 'Cold brew coffee' },
  strategy: { idea: 'How can a new cold brew reach its first customers?', market: 'Bengaluru, India', audience: 'University students' }
};

export async function pilot(env = {}, transport = fetch) {
  const queries = compactQueries(context);
  if (queries.length !== 3) throw Error('Unexpected query plan');
  const plan = { searches: queries.length, modelCalls: 1, model: 'openai/gpt-oss-120b' };
  if (env.MM_PILOT_FREE_CONFIRMED !== 'yes' || !env.MM_PILOT_TAVILY_KEY || !env.MM_PILOT_GROQ_KEY)
    return { status:'offline', plan };
  let searches = 0, calls = 0;
  const fetchImpl = (url, init) => {
    if (url === 'https://api.tavily.com/search' && searches < 3 && JSON.parse(init.body).search_depth === 'basic') searches++;
    else if (url === endpoint && calls === 0) calls++;
    else throw Error('Outside pilot limits');
    return transport(url, { ...init, redirect:'error' });
  };
  const search = createSearchProvider({provider:'Tavily',apiKey:env.MM_PILOT_TAVILY_KEY}, {fetchImpl});
  const results = [];
  for (const q of queries) {
    try {
      for (const raw of await search.search(q)) results.push(normalizeSearchResult(raw,q));
    } catch { return {status:'search-failed',searches,calls}; }
  }
  const sources = deduplicateSources(results.filter(s=>s?.snippet));
  if (!selectResearchEvidence(sources).packet.length) return {status:'no-excerpts',searches,calls};
  const ai = await synthesizeResearch(context, sources, {
    endpoint, compactResearch:true, model:plan.model, apiKey:env.MM_PILOT_GROQ_KEY, reasoningEffort:'low',
    promptTokenBudget:7600, maxTokens:2200, retryBudgetMs:1
  }, {fetchImpl});
  if (!ai.candidate) return {status:ai.reason || 'model-failed',searches,calls};
  const output = validateResearchOutput(ai.candidate,sources,ai.evidenceContract);
  output.meta.synthesisScope = ai.scope;
  const signals = RESEARCH_SIGNAL_KEYS.flatMap(k=>output[k] || []);
  const accepted = signals.length;
  // Exact source matches establish provenance only. Surface checks separately.
  const review = signals.map(({summary,evidence})=>({
    checks: reviewChecks(summary,evidence,sources),
    summary, evidence:evidence.map(({sourceId,quote})=>({
      url:sources.find(s=>s.id===sourceId)?.url, quote
    }))
  }));
  return {status:accepted ? 'needs-human-review' : 'no-supported-claims',searches,calls,sources:sources.length,accepted,
    audienceEvidence:output.evidenceAudit.audienceEvidence,
    blockedForAudienceEvidence:compactResearchNeedsAudienceEvidence(output),review};
}

function reviewChecks(summary,evidence,sources) {
  const quoted = evidence.map(ref=>ref.quote).join(' ');
  const flags = [];
  if (/\bcold[ -]brew\b/i.test(summary) && !/\bcold[ -]brew\b/i.test(quoted))
    flags.push('Confirm cold brew is actually named by the source.');
  if (/\bBengaluru\b/i.test(summary) && !/\b(Bengaluru|Bangalore)\b/i.test(quoted))
    flags.push('Check the city against the original article.');
  if (/\b(first|pioneer\w*|only|largest)\b/i.test(summary) && !/\b(first|pioneer\w*|only|largest)\b/i.test(quoted))
    flags.push('Check the claimed market position.');
  if (evidence.some(ref=>!sources.find(s=>s.id===ref.sourceId)?.publishedAt))
    flags.push('Check the publication date before describing current conditions.');
  return flags;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await pilot(process.argv.includes('--live') ? process.env : {});
  console.log(JSON.stringify(result));
  if (process.argv.includes('--live') && result.status !== 'needs-human-review') process.exitCode=1;
}
