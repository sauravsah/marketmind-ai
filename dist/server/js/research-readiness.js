import { normalizeEvidenceText } from './research-evidence.js';
import { numericClaimsHaveQuotedContext } from './numeric-claim-evidence.js';
import { applyResearchConsistency } from './services/claim-consistency.js';

// Readiness is a safety floor, not verification of semantic claim support.
// Never mutate stored synthesis or sources: rejected output remains auditable.
const SIGNAL_KEYS = ['marketSignals', 'audienceSignals', 'industryDevelopments', 'culturalSignals', 'competitorSignals', 'events', 'technologySignals'];
const REDACTED_FIGURE = /(?:\*{2,}|\[redacted\]|\b(?:xxx|n\/a)\b)\s*(?:million|billion|crore|lakh|usd|inr|%)/i;
export function researchSourceOnly(research) {
  const status = research?.meta?.aiStatus;
  return !!(research?.sources?.length &&
    !SIGNAL_KEYS.some(key => research?.[key]?.length) &&
    (['failed', 'not-configured', 'not-attempted'].includes(status) ||
      research?.evidenceAudit?.acceptedSignalCount === 0));
}
export function compactResearchNeedsAudienceEvidence(research) {
  if (research?.meta?.synthesisScope === 'compact-research') {
    const packet = research.evidenceAudit?.packet;
    return !Array.isArray(packet) || !Array.isArray(research.audienceSignals) ||
      !research.audienceSignals.some(item => Array.isArray(item?.evidence) &&
        item.evidence.some(ref => normalizeEvidenceText(ref?.quote) && packet.some(source =>
          source?.role === 'reported-behavior-context' && source.id === ref.sourceId &&
          Array.isArray(source.evidenceSpans) && source.evidenceSpans.includes(normalizeEvidenceText(ref.quote)))));
  }
  return research?.meta?.synthesisScope === 'market-signals-only' &&
    !(research?.evidenceAudit?.packet || []).some(source => source?.role === 'reported-behavior-context');
}
export function researchReadinessIssues(research) {
  if (!research || typeof research !== 'object') return [];
  // Recheck legacy saved summaries too, without changing their stored text/meta.
  const reviewed = applyResearchConsistency({ ...research, meta: { ...research.meta } }, research.sources || []);
  const flags = [...(research.meta?.claimFlags || []).filter(flag => flag.reason !== 'past-date-framed-as-upcoming'), ...(reviewed.meta?.claimFlags || [])];
  const uniqueFlags = flags.filter((flag, index) => flags.findIndex(other => other.field === flag.field && other.reason === flag.reason) === index);
  const issues = uniqueFlags.map(flag => ({ field: flag.field || 'research', reason: flag.reason || 'claim-consistency', detail: flag.detail || '' }));
  if (researchSourceOnly(research) && !research.evidenceAudit) issues.push({ field: 'research', reason: 'synthesis-unavailable', detail: 'Sources were saved, but AI synthesis did not produce usable signals.' });
  if (research.evidenceAudit && !research.evidenceAudit.acceptedSignalCount) issues.push({ field: 'research', reason: 'insufficient-packet-evidence', detail: 'No candidate met the packet provenance contract; review the sources.' });
  if (research.meta?.synthesisScope === 'compact-research' && compactResearchNeedsAudienceEvidence(research)) {
    issues.push({field:'audienceSignals',reason:'missing-audience-evidence',detail:'Review the sources. This draft lacks a cited audience behavior needed for further analysis.'});
  }
  const inspect = (field, text) => {
    if (REDACTED_FIGURE.test(String(text || ''))) issues.push({ field, reason: 'redacted-numeric-placeholder', detail: 'A redacted number is not a usable factual figure.' });
  };
  if (research.evidenceAudit) {
    for (const key of [...SIGNAL_KEYS, 'emergingThemes', 'contradictions']) {
      for (const item of Array.isArray(research[key]) ? research[key] : []) {
        const refs = Array.isArray(item?.evidence) ? item.evidence.filter(ref =>
          research.evidenceAudit.packet?.some(source => source.id === ref?.sourceId && source.evidenceSpans?.includes(normalizeEvidenceText(ref.quote)))) : [];
        if (!numericClaimsHaveQuotedContext(item, refs)) issues.push({
          field: key, reason: 'unsupported-numeric-context', detail: 'A numerical claim needs the same figure, unit and context in a quoted source.',
        });
      }
    }
  }
  inspect('researchSummary', research.researchSummary);
  for (const key of [...SIGNAL_KEYS, 'emergingThemes', 'contradictions']) (Array.isArray(research[key]) ? research[key] : []).forEach((item, index) => inspect(`${key}[${index}]`, typeof item === 'string' ? item : `${item?.title || ''} ${item?.summary || ''} ${item?.interpretation || ''}`));
  return issues;
}
export function researchNeedsReview(research) { return researchReadinessIssues(research).length > 0; }
export function assertResearchReadyForAnalysis(research) {
  if (!researchNeedsReview(research)) return;
  const error = new Error('Research needs review. Downstream analysis is paused; review the sources and flagged synthesis first.');
  error.code = 'research-needs-review';
  throw error;
}
