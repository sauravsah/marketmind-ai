export function usageLabel(data, limit) {
  if (!data || data.resetAt<=Date.now()) return 'Daily limit · '+limit+' runs · resets 00:00 UTC';
  const reset=new Date(data.resetAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit',timeZoneName:'short'});
  const shared=Number.isInteger(data.sharedRemaining)?' · '+data.sharedRemaining+' left sitewide':'';
  const warning=data.sharedRemaining>0 && data.sharedRemaining<4?' · Limited capacity':'';
  return (data.sharedAvailable ? data.remaining+' of '+limit+' runs left'+shared+warning : 'Shared limit reached')+' · resets '+reset;
}

export function briefText(strategy, campaign, opportunity, sources) {
  const describe=v=>{
    if(typeof v==='string')return v;
    const fields=[v?.name || v?.platform || v?.category || v?.title, v?.statement || v?.message || v?.role || v?.summary, v?.mitigation];
    return [...new Set(fields.filter(x=>typeof x==='string' && x.trim()))].join(' — ');
  };
  const lines=['MARKETMIND AI   /   CAMPAIGN BRIEF',campaign.name,'',strategy.idea,
    [strategy.market,strategy.audience].filter(Boolean).join(' · '),'',
    'OPPORTUNITY',opportunity?.title,opportunity?.strategicThesis,'',
    'CAMPAIGN HYPOTHESIS',describe(campaign.campaignThesis),'',
    'OBJECTIVE',describe(campaign.objective)||strategy.objective];
  if(describe(campaign.coreMessage))lines.push('','CORE MESSAGE',describe(campaign.coreMessage));
  if(campaign.ctaStrategy?.primary)lines.push('','CALL TO ACTION',campaign.ctaStrategy.primary);
  for(const [name,items] of [['MESSAGES',campaign.supportingMessages],['CHANNELS',campaign.platformStrategy],['EXPERIMENTS',campaign.experiments],['MEASUREMENT',campaign.kpis],['RISKS',campaign.risks]]){
    const list=Array.isArray(items)?items.map(describe).filter(Boolean):[];
    if(list.length)lines.push('',name,...list.map(x=>'• '+x));
  }
  lines.push('','RESEARCH SOURCES');
  for(const source of sources || []){
    try{
      const url=new URL(source.url);
      if(!['http:','https:'].includes(url.protocol) || url.username || url.password)continue;
      lines.push(source.title,url.href);
    }catch{}
  }
  lines.push('','AI-assisted draft. Check sources before sharing.','marketmindai.site');
  return lines.join('\n');
}

export function attachExports(text,notify){
  const share=document.querySelector('[data-brief-share]');
  if(share && typeof navigator.share==='function'){
    share.hidden=false;
    share.addEventListener('click',async()=>{
      try{await navigator.share({title:'MarketMind AI campaign brief',text})}
      catch(error){if(error.name!=='AbortError')notify('Sharing unavailable. Download the brief instead.','error')}
    });
  }
  document.querySelector('[data-brief-download]')?.addEventListener('click',()=>{
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    link.download='MarketMind-Campaign-Brief.txt';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  });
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

export function nextBriefStep(active, flags){
  const step=(stage,route,label,section)=>({stage,route,label,section});
  if(!active?.idea?.trim() || !active.market?.trim())return step(1,'strategy','Complete your brief.','brief');
  if(flags.needsReview)return step(2,'research','Check the evidence.','research');
  if(!flags.researchReady)return step(2,'strategy','Research your market.','brief');
  if(!flags.audienceReady)return step(3,'audience','Explore your audience.','audience analysis');
  if(!flags.approved)return step(3,'audience','Review audience claims.','claim review');
  if(!flags.radarReady || !active.selectedOpportunityId)return step(4,'radar','Choose an opportunity.','to radar');
  return step(5,'campaigns',flags.campaignReady?'Review your campaign.':'Build your campaign.','to campaign');
}
