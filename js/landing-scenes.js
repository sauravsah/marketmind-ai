// Landing "How MarketMind works" sequence. Each stage is a small product
// scene drawn from the fixed Stride example workspace (js/onboarding.js), so
// the landing never shows invented metrics or live-looking research. The
// scenes are plain markup; js/landing-motion.js scrubs them with scroll by
// setting --t (0..1) on each scene, and the CSS reads it. With reduced motion
// or no JS, every scene renders in its finished state.
import { SAMPLE_BRIEF, SAMPLE_CAMPAIGN, SAMPLE_CLAIMS, SAMPLE_OPPORTUNITIES, SAMPLE_SIGNALS } from './onboarding.js';

const esc = (value = '') => String(value).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]);
const check = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';

export const HOW_STAGES = [
  { id: 'strategy', number: '01', title: 'Strategy', lead: 'Frame the decision.', detail: 'Start with the question, the audience, the market and the objective. That brief becomes the context every later stage works from.' },
  { id: 'market', number: '02', title: 'Market Intelligence', lead: 'Signals stream in, sourced.', detail: 'Current signals arrive with their source, freshness and an evidence label, so you can see what is observed before anyone draws a conclusion.' },
  { id: 'audience', number: '03', title: 'Audience Intelligence', lead: 'You approve what is true.', detail: 'Audience claims are drafted from the evidence, then you approve or validate them. Only reviewed, source-backed claims move forward.' },
  { id: 'radar', number: '04', title: 'Opportunity Radar', lead: 'The radar sweeps for openings.', detail: 'Market evidence, audience context, brand fit and timing are connected into a shortlist of opportunities you can compare and choose from.' },
  { id: 'campaign', number: '05', title: 'Campaign Strategy', lead: 'A direction assembles.', detail: 'The chosen opportunity takes a strategic shape: the idea, the core message, channel roles and the questions you will measure.' },
];

function strategyScene() {
  const words = SAMPLE_BRIEF.question.split(' ');
  return `<div class="lx-scene lx-scene-strategy" data-scene="0">
    <div class="lx-sc-kicker">STRATEGY BRIEF</div>
    <div class="lx-brief-field lx-brief-question"><span>Strategy question</span><p>${words.map((word, i) => `<b style="--i:${(i / words.length).toFixed(3)}">${esc(word)}</b>`).join(' ')}</p></div>
    <div class="lx-brief-row">
      <div class="lx-brief-field lx-step" style="--s:.55"><span>Audience</span><p>${esc(SAMPLE_BRIEF.audience)}</p></div>
      <div class="lx-brief-field lx-step" style="--s:.68"><span>Market</span><p>${esc(SAMPLE_BRIEF.market)}</p></div>
      <div class="lx-brief-field lx-step" style="--s:.76"><span>Objective</span><p>${esc(SAMPLE_BRIEF.objective)}</p></div>
    </div>
    <div class="lx-stamp lx-step" style="--s:.88">${check} Brief saved · context ready for research</div>
  </div>`;
}

function marketScene() {
  return `<div class="lx-scene lx-scene-market" data-scene="1">
    <div class="lx-sc-kicker">MARKET INTELLIGENCE · SOURCED SIGNALS</div>
    <div class="lx-stream" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--k:${i}"></i>`).join('')}</div>
    <ul class="lx-signals">${SAMPLE_SIGNALS.map((signal, i) => {
      const label = /Inferred/.test(signal.evidence) ? 'inferred' : 'observed';
      return `<li class="lx-signal lx-step" style="--s:${(0.08 + i * 0.2).toFixed(2)}"><div class="lx-signal-top"><span class="lx-label lx-${label}">${label === 'observed' ? 'Observed' : 'Inferred'} · example</span><span class="lx-fresh">${i < 2 ? 'Recent' : 'Date unknown'}</span></div><p>${esc(signal.name)}</p><small>${esc(signal.evidence.split(' · ').slice(0, 2).join(' · '))}</small></li>`;
    }).join('')}</ul>
  </div>`;
}

function audienceScene() {
  return `<div class="lx-scene lx-scene-audience" data-scene="2">
    <div class="lx-sc-kicker">AUDIENCE INTELLIGENCE · CLAIM REVIEW</div>
    <ul class="lx-claims">${SAMPLE_CLAIMS.map((claim, i) => `<li class="lx-claim lx-step" style="--s:${(0.06 + i * 0.12).toFixed(2)};--a2:${(0.42 + i * 0.16).toFixed(2)}"><p>${esc(claim.name)}</p><div class="lx-claim-foot"><small>${esc(claim.evidence)}</small><span class="lx-review"><em>Needs review</em><strong>${check} Approved</strong></span></div></li>`).join('')}</ul>
    <div class="lx-gate lx-step" style="--s:.86"><span class="lx-gate-bar"><i></i></span><span>Radar unlocks once a source-backed claim is approved</span></div>
  </div>`;
}

function radarScene() {
  const blips = [
    { x: 64, y: 30, s: 0.28, name: SAMPLE_OPPORTUNITIES[0].name, tone: 'lime' },
    { x: 30, y: 62, s: 0.5, name: SAMPLE_OPPORTUNITIES[1].name, tone: 'aqua' },
    { x: 72, y: 70, s: 0.7, name: '', tone: 'iris' },
    { x: 38, y: 26, s: 0.82, name: '', tone: 'iris' },
  ];
  return `<div class="lx-scene lx-scene-radar" data-scene="3">
    <div class="lx-sc-kicker">OPPORTUNITY RADAR</div>
    <div class="lx-radar-wrap">
      <div class="lx-radar" aria-hidden="true"><span class="lx-ring r1"></span><span class="lx-ring r2"></span><span class="lx-ring r3"></span><span class="lx-axis ax1"></span><span class="lx-axis ax2"></span><span class="lx-sweep"></span>${blips.map((b) => `<span class="lx-blip lx-${b.tone}" style="--x:${b.x}%;--y:${b.y}%;--s:${b.s}"></span>`).join('')}</div>
      <ol class="lx-shortlist">${SAMPLE_OPPORTUNITIES.map((o, i) => `<li class="lx-step" style="--s:${(0.38 + i * 0.22).toFixed(2)}"><span class="lx-rank">0${i + 1}</span><div><strong>${esc(o.name)}</strong><small>${esc(o.scores)}</small></div></li>`).join('')}</ol>
    </div>
  </div>`;
}

function campaignScene() {
  const [direction, message, channels] = SAMPLE_CAMPAIGN;
  return `<div class="lx-scene lx-scene-campaign" data-scene="4">
    <div class="lx-sc-kicker">CAMPAIGN STRATEGY</div>
    <div class="lx-assemble">
      <div class="lx-piece lx-piece-a" style="--s:.05"><span>${esc(direction.tag)}</span><strong>${esc(direction.name)}</strong></div>
      <div class="lx-piece lx-piece-b" style="--s:.3"><span>${esc(message.tag)}</span><strong>${esc(message.name)}</strong></div>
      <div class="lx-piece lx-piece-c" style="--s:.5"><span>${esc(channels.tag)}</span><strong>${esc(channels.name)}</strong></div>
      <div class="lx-piece lx-piece-d" style="--s:.68"><span>Measurement questions (example)</span><strong>${esc(channels.detail.replace(/^Measurement questions:\s*/, ''))}</strong></div>
    </div>
    <div class="lx-stamp lx-step" style="--s:.88">${check} Direction ready to share with your team</div>
  </div>`;
}

export function howItWorksMarkup() {
  return `<section class="lx-how" id="how-it-works" aria-labelledby="lx-how-title">
    <div class="lx-section-head" data-reveal><div class="lx-eyebrow"><i></i>How MarketMind works</div><h2 id="lx-how-title">One question.<br><span class="lx-grad">Five connected moves.</span></h2><p>Scroll through a run of the example workspace. Each stage hands richer context to the next, and evidence labels travel with every claim.</p></div>
    <div class="lx-how-track" data-how-track>
      <div class="lx-how-sticky" data-how-sticky data-stage="0">
        <ol class="lx-steps">${HOW_STAGES.map((stage, i) => `<li class="lx-step-item" data-step="${i}"><button type="button" data-step-jump="${i}" aria-label="Show stage ${stage.number}: ${stage.title}"><span class="lx-step-num">${stage.number}</span><span class="lx-step-copy"><strong>${stage.title}</strong><em>${stage.lead}</em><span class="lx-step-detail">${stage.detail}</span></span><span class="lx-step-bar" aria-hidden="true"><i></i></span></button></li>`).join('')}</ol>
        <div class="lx-device-wrap">
          <div class="lx-device" data-tilt>
            <div class="lx-device-top"><span class="lx-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>MARKETMIND / EXAMPLE WORKSPACE</span><span class="lx-sample-tag">Fixed example data · not live research</span></div>
            <div class="lx-device-rail" aria-hidden="true">${HOW_STAGES.map((stage, i) => `<span data-rail="${i}"><b>${stage.number}</b>${stage.title.split(' ')[0]}</span>`).join('')}</div>
            <div class="lx-device-body">${strategyScene()}${marketScene()}${audienceScene()}${radarScene()}${campaignScene()}</div>
          </div>
          <div class="lx-device-glow" aria-hidden="true"></div>
        </div>
      </div>
    </div>
  </section>`;
}
