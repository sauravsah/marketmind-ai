export function usageLabel(data, limit) {
  if (!data || data.resetAt<=Date.now()) return 'Daily limit · '+limit+' runs · resets 00:00 UTC';
  const reset=new Date(data.resetAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit',timeZoneName:'short'});
  return (data.sharedAvailable ? data.remaining+' of '+limit+' runs left' : 'Shared limit reached')+' · resets '+reset;
}

export function briefText(strategy, campaign, opportunity, sources) {
  const describe=v=>typeof v==='string'?v:v?.statement||v?.title||v?.name||v?.summary||'';
  const lines=['MARKETMIND AI   /   CAMPAIGN BRIEF',campaign.name,'',strategy.idea,
    [strategy.market,strategy.audience].filter(Boolean).join(' · '),'',
    'OPPORTUNITY',opportunity.title,opportunity.strategicThesis,'',
    'CAMPAIGN HYPOTHESIS',describe(campaign.campaignThesis),'',
    'OBJECTIVE',describe(campaign.objective)||strategy.objective];
  for(const [name,items] of [['MESSAGES',campaign.supportingMessages],['CHANNELS',campaign.platformStrategy],['EXPERIMENTS',campaign.experiments],['MEASUREMENT',campaign.kpis],['RISKS',campaign.risks]]){
    const list=Array.isArray(items)?items.map(describe).filter(Boolean):[];
    if(list.length)lines.push('',name,...list.map(x=>'• '+x));
  }
  lines.push('','RESEARCH SOURCES');
  for(const source of sources)if(/^https?:\/\//i.test(source.url)) lines.push(source.title,source.url);
  lines.push('','AI-assisted draft. Check sources before sharing.','marketmindai.site');
  return lines.join('\n');
}

export function attachExports(text,notify){
  document.querySelector('[data-brief-copy]')?.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(text);notify('Brief copied. Review before sharing.','success')}
    catch{notify('Clipboard unavailable. Use Print / Save PDF instead.','error')}
  });
  document.querySelector('[data-brief-print]')?.addEventListener('click',()=>{
    const page=document.createElement('article');
    page.className='brief-print';page.textContent=text;document.body.append(page);
    try{window.print()}finally{page.remove()}
  });
}
