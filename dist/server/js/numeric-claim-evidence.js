// Conservative provenance check, not a semantic entailment checker.
const CURRENCY = 'USD|INR|EUR|GBP|CAD|AUD|NZD|JPY|CNY|CHF|Rs\\.?|US\\$|CA\\$|AU\\$|[$€£₹¥]';
const MULT = 'trillion|billion|million|thousand|crores?|lakhs?|bn|mn|tn';
const UNIT = '%|percent(?:age points?)?|per cent|basis points?|bps|users?|customers?|units?|stores?|visits?|years?|months?|days?|hours?|minutes?|kilograms?|kg|kilomet(?:er|re)s?|km';
const TOKEN = new RegExp('(?:('+CURRENCY+')\\s*)?([+-]?\\d[\\d,]*(?:\\.\\d+)?)(?:\\s*('+MULT+')\\b)?(?:\\s*('+CURRENCY+')(?!\\p{L}))?(?:\\s*('+UNIT+')(?!\\p{L}))?','giu');
const STOP = new Set(' about above after along alongside and are before between both from had has have into its last level more most next only over per prior report reports reported says said some that their them than the then these they this those through total under until used value valuation was were what when where which while will with would year years '.trim().split(/\s+/));
const ALIAS={bn:'billion',mn:'million',tn:'trillion',crores:'crore',lakhs:'lakh','per cent':'percent','%':'percent',bps:'basis point','basis points':'basis point',rs:'inr','rs.':'inr','₹':'inr','€':'eur','£':'gbp','us$':'usd','ca$':'cad','au$':'aud'};
const normalize=v=>ALIAS[String(v||'').toLowerCase()]||String(v||'').toLowerCase().replace(/\s+/g,' ');
const qualifiers='approximately|roughly|about|nearly|around|at least|more than|over|at most|less than|under|up to|above|below|at a minimum|at a maximum';
const QUAL=new RegExp('(?:^|\\b)('+qualifiers+')\\s*$','i');
function contextWords(t) {
  return (t.toLowerCase().match(/[a-z]{3,}/g)||[]).filter(w=>!STOP.has(w)).map(w=>w.replace(/s$/,''));
}
const metricGroups = {
 revenue:/\b(?:revenue|turnover)\b/i, profit:/\b(?:profit|earnings|net income)\b/i,
 valuation:/\b(?:market size|valuation|valued at)\b/i, inventory:/\b(?:inventory|stock)\b/i,
 share:/\bshare\b/i, growth:/\b(?:growth|grew|increase|increased|rise|rose|decline|declined|fell)\b/i,
};
function metricLabels(text) {return Object.entries(metricGroups).filter(([,re])=>re.test(text)).map(([name])=>name);}
function features(t) {
  t=String(t||'');
  return [...t.matchAll(TOKEN)].map(match=>{
    const [,left,n,scale,right,unit]=match;
    const raw=n.replace(/,/g,'');
    const [whole,frac='']=raw.replace(/^\+/,'').split('.');
    const normalized=whole.replace(/^(-?)0+(?=\d)/,'$1')+(frac.replace(/0+$/,'')?'.'+frac.replace(/0+$/,''):'');
    const a=normalize(left),b=normalize(right);
    const before=t.slice(0,match.index).split(/[.!?;\n]/).at(-1)||'';
    const after=t.slice(match.index+match[0].length).split(/[.!?;\n]/)[0]||'';
    const q=before.match(QUAL)?.[1]?.toLowerCase()||'';
    return {signature:[normalized,normalize(scale),a&&b&&a!==b?'conflicting':a||b,normalize(unit),q].join('|'),
      metrics:metricLabels(before.split(/\s+/).slice(-6).join(' ')+' '+after.split(/\s+/).slice(0,6).join(' ')),
      anchors:new Set([...contextWords(before).slice(-5),...contextWords(after).slice(0,5)])};
  });
}
export function numericClaimsHaveQuotedContext(item, evidence) {
  const quotes=(Array.isArray(evidence)?evidence:[]).map(ref=>features(ref?.quote));
  // Keep checks on all user-visible claim fields, never just its summary.
  return [item?.title,item?.summary,item?.interpretation].every(text=>features(text).every(claim=>
    claim.anchors.size>0&&quotes.some(quote=>quote.some(ref=>claim.signature===ref.signature&&claim.metrics.every(metric=>ref.metrics.includes(metric))&&
      [...claim.anchors].some(anchor=>ref.anchors.has(anchor))))));
}
