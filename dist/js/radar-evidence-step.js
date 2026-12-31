import {getRadarEligibleAudienceItems} from './audience-review.js';
import {compactResearchNeedsAudienceEvidence,researchNeedsReview} from './research-readiness.js';
import {safeSourceUrl} from './safe-source-url.js';
export function radarEvidenceStep({research,audience}={}) {
  if(!research||researchNeedsReview(research)||compactResearchNeedsAudienceEvidence(research))return null;
  const sources=new Map((research.sources||[]).map(source=>[source.id,source]));
  for(const item of getRadarEligibleAudienceItems(audience,research)){
    if(!item.statement)continue;
    const references=item.sourceIds.map(id=>{
      const source=sources.get(id), url=safeSourceUrl(source?.url);
      return url?{id,url,title:source.title||'Open cited source'}:null;
    });
    if(!references.length||references.some(ref=>!ref))continue;
    return {claim:item.statement,evidenceType:item.evidenceType,references,
      action:'Ask people in the intended audience to describe a recent decision before showing them the reviewed claim. Record examples that support or contradict it. Treat the result as a hypothesis until it is independently supported.'};
  }
  return null;
}
