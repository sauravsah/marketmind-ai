export const GEMINI_MODEL='gemini-3.5-flash-lite';
export const GEMINI_ENDPOINT='https://generativelanguage.googleapis.com/v1beta/models/'+GEMINI_MODEL+':generateContent';
export function isGeminiApiKey(key) {
  // Treat the key as an opaque token; accept both projects' credential vintages.
  return typeof key==='string' && /^(?:AIza|AQ\.?)[A-Za-z0-9_-]{16,250}$/.test(key);
}
const text={type:'STRING'};
const evidence={type:'OBJECT',required:['sourceId','quote'],properties:{sourceId:text,quote:text}};
// Native Gemini has a smaller, tested schema. Other providers retain their full format.
const researchSchema={type:'OBJECT',required:['marketSignals'],properties:{
  marketSignals:{type:'ARRAY',maxItems:3,items:{type:'OBJECT',required:['title','summary','evidence'],properties:{
    title:text,summary:text,evidence:{type:'ARRAY',minItems:1,maxItems:2,items:evidence},
  }}}
}};
const radarSchema={type:'OBJECT',required:['opportunities'],properties:{
  opportunities:{type:'ARRAY',maxItems:3,items:{type:'OBJECT',
    required:['title','strategicThesis','recommendedNextStep','marketSignalId','audienceClaimId'],
    properties:{title:text,strategicThesis:text,recommendedNextStep:text,marketSignalId:text,audienceClaimId:text}
  }}
}};
const finishReasons=new Set(['STOP','MAX_TOKENS','SAFETY','RECITATION','OTHER','BLOCKLIST','PROHIBITED_CONTENT','SPII','MALFORMED_FUNCTION_CALL','LANGUAGE']);
function failure(reason){return Object.assign(new Error('Gemini generation could not be completed.'),{reason});}
async function readCappedJson(response) {
  const reader=response.body?.getReader();
  if(!reader)throw failure('invalid-response');
  let size=0,body='';
  const decoder=new TextDecoder();
  try {
    for(;;) {
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>96000){reader.cancel().catch(()=>{});throw failure('invalid-response');}
      body+=decoder.decode(value,{stream:true});
    }
    try{return JSON.parse(body+decoder.decode());}
    catch{throw failure('invalid-response');}
  } finally { reader.releaseLock(); }
}
export async function requestGeminiStructured(config,prompt,{schema,temperature,maxTokens,signal,diagnostics,fetchImpl=globalThis.fetch}={}){
  if(!isGeminiApiKey(config?.apiKey)||config?.model!==GEMINI_MODEL)throw failure('not-configured');
  const body=JSON.stringify({
    systemInstruction:{parts:[{text:prompt.system}]},
    contents:[{role:'user',parts:[{text:prompt.user}]}],
    generationConfig:{candidateCount:1,temperature,maxOutputTokens:Math.max(1,Math.min(4000,Number.isInteger(maxTokens)?maxTokens:3200)),
      responseMimeType:'application/json',...(schema==='research'?{responseSchema:researchSchema}:schema==='radar'?{responseSchema:radarSchema}:{})},
  });
  if(new TextEncoder().encode(body).byteLength>24000||body.includes(config.apiKey))throw failure('budget-refused');
  signal?.throwIfAborted();
  const response=await fetchImpl(GEMINI_ENDPOINT,{method:'POST',redirect:'error',signal,body,
    headers:{'Content-Type':'application/json','x-goog-api-key':config.apiKey}});
  if(response.redirected||(response.status>=300&&response.status<400))throw failure('provider-error');
  if(!response.ok)throw failure(response.status===429?'rate-limited':'provider-error');
  const data=await readCappedJson(response);
  const candidate=data?.candidates?.[0];
  const content=(Array.isArray(candidate?.content?.parts)?candidate.content.parts:[]).filter(p=>p?.thought!==true&&typeof p?.text==='string').map(p=>p.text).join('');
  if(schema==='radar'&&diagnostics){
    diagnostics.finishReason=finishReasons.has(candidate?.finishReason)?candidate.finishReason:candidate?.finishReason?'other':'missing';
    diagnostics.contentLength=content.length;
    diagnostics.jsonParsed=false;
    diagnostics.schemaMatched=false;
  }
  if(candidate?.finishReason!=='STOP')throw failure('invalid-response');
  try {
    const value=JSON.parse(content);
    if(schema==='radar'&&diagnostics)diagnostics.jsonParsed=true;
    if(schema==='radar'){
      const fields=Object.keys(radarSchema.properties.opportunities.items.properties);
      if(!Array.isArray(value?.opportunities)||value.opportunities.length>3||value.opportunities.some(item=>
        !item||typeof item!=='object'||Object.keys(item).length!==fields.length||
        fields.some(field=>typeof item[field]!=='string'||!item[field].trim()||item[field].length>450)
      ))throw failure('invalid-response');
      if(diagnostics)diagnostics.schemaMatched=true;
    }
    if(!value||typeof value!=='object'||Array.isArray(value)||(schema==='research'&&!Array.isArray(value.marketSignals)))throw failure('invalid-response');
    return schema==='research' ? {marketSignals:value.marketSignals} : value;
  } catch {throw failure('invalid-response');}
}
