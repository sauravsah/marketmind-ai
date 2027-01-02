// Landing v4 markup: a vibrant stage with a live iridescent orb, a product
// window that plays the five MarketMind stages, a scroll-lit manifesto and
// visual feature rows. Every product-like value comes from the fixed Stride
// example workspace (js/onboarding.js) and is labelled as example data.
import { SAMPLE_BRIEF, SAMPLE_CAMPAIGN, SAMPLE_CLAIMS, SAMPLE_OPPORTUNITIES, SAMPLE_SIGNALS } from './onboarding.js';
import { radar, streamChart } from './landing-visuals.js';

const esc = (value = '') => String(value).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]);

const label = (kind, text) => `<span class="v4-chip v4-${kind}"><i></i>${esc(text)}</span>`;
const bar = (score, max = 5) => `<span class="v4-bar" style="--n:${score}" aria-label="${score} of ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < score ? 'on' : ''}"></i>`).join('')}<b>${score}/${max}</b></span>`;
const source = (evidence) => (evidence.split('·')[1] || '').replace(/^\s*example\s*/i, '').trim();
const scores = (text) => (text.match(/(\d)\/5/g) || []).map((s) => Number(s[0]));

// The five stages the hero window plays. Text is the Stride example only.
export const V4_TABS = [
  {
    key: 'brief', name: 'Brief', cols: ['Field', 'Value', 'Status'],
    rows: [
      ['Strategy question', `<strong>${esc(SAMPLE_BRIEF.question)}</strong>`, label('ok', 'Saved')],
      ['Audience', esc(SAMPLE_BRIEF.audience), label('ok', 'Saved')],
      ['Market', esc(SAMPLE_BRIEF.market), label('ok', 'Saved')],
      ['Objective', esc(SAMPLE_BRIEF.objective), label('ok', 'Saved')],
    ],
    agent: 'Framed the decision. Context is ready for research.', next: 'Pull market signals',
  },
  {
    key: 'market', name: 'Market', cols: ['Signal', 'Source', 'Evidence', 'Support'],
    rows: SAMPLE_SIGNALS.map((signal) => {
      const observed = /Observed/.test(signal.evidence);
      return [esc(signal.name), esc(source(signal.evidence)), label(observed ? 'observed' : 'inferred', observed ? 'Observed' : 'Inferred'), bar(observed ? 5 : 3)];
    }),
    agent: 'Pulled 4 sourced signals: 2 observed, 2 inferred.', next: 'Review audience claims',
  },
  {
    key: 'audience', name: 'Audience', cols: ['Claim', 'Evidence', 'Review'],
    rows: SAMPLE_CLAIMS.map((claim, i) => [esc(claim.name), 'Example claim', i < 2 ? label('ok', 'Approved') : label('wait', 'Needs review')]),
    agent: '3 audience claims. You approved 2, 1 is waiting.', next: 'Open the radar',
  },
  {
    key: 'radar', name: 'Radar', cols: ['Opening', 'Audience', 'Brand fit', 'Timing'],
    rows: SAMPLE_OPPORTUNITIES.map((opportunity) => { const [a, b, c] = scores(opportunity.scores); return [`<strong>${esc(opportunity.name)}</strong>`, bar(a), bar(b), bar(c)]; }),
    agent: 'Ranked 2 openings. Campus run-club challenges leads.', next: 'Shape the campaign',
  },
  {
    key: 'campaign', name: 'Campaign', cols: ['Piece', 'Direction'],
    rows: SAMPLE_CAMPAIGN.map((piece) => [esc(piece.tag.replace(/\s*\(example\)/i, '')), `<strong>${esc(piece.name)}</strong>`]),
    agent: 'Direction assembled. Ready to share with your team.', next: 'Share the brief',
  },
];

export function v4TableMarkup(index) {
  const tab = V4_TABS[index];
  return `<div class="v4-table" style="--cols:${tab.cols.length}" data-v4-table="${tab.key}">
    <div class="v4-tr v4-th">${tab.cols.map((col) => `<span>${col}</span>`).join('')}</div>
    ${tab.rows.map((row, i) => `<div class="v4-tr" style="--r:${i}">${row.map((cell) => `<span>${cell}</span>`).join('')}</div>`).join('')}
  </div>`;
}

function heroMarkup(icon, access) {
  const signal = SAMPLE_SIGNALS[0];
  const top = SAMPLE_OPPORTUNITIES[0];
  return `<section class="v4-hero" data-lx-hero>
  <div class="v4-stage" data-v4-stage>
    <canvas class="v4-dots" data-v4-dots aria-hidden="true"></canvas>
    <div class="v4-mesh" aria-hidden="true"><i class="m1"></i><i class="m2"></i><i class="m3"></i><i class="m4"></i></div>
    <div class="v4-hero-copy">
      <div class="v4-news">${access?.generationEnabled === false ? '<span>Preview</span>Live AI is paused. Explore the sample or save a brief.' : access?.compact ? '<span>Beta</span>Live research · Limited daily runs' : '<span>New</span>Marketing intelligence, evidence first'}</div>
      <h1 class="v4-title"><span class="v4-w">Know</span> <span class="v4-w">what’s</span> <span class="v4-w">changing.</span><br><span class="v4-grad"><span class="v4-w">Decide</span> <span class="v4-w">what’s</span> <span class="v4-w">next.</span></span></h1>
      <p class="v4-sub">${access?.compact && access?.generationEnabled ? 'Research your market, review what customers say, and turn the evidence into a campaign you can test.' : 'See how public evidence becomes a strategy hypothesis worth testing. This sample does not run live AI.'}</p>
      <div class="v4-actions"><button type="button" class="button v4-btn-dark" data-demo>Explore a campaign</button><button class="button v4-btn-light" type="button" data-route="sign-up">${access?.compact && access?.generationEnabled ? 'Start live research' : 'Create a workspace'}</button></div>
      <div class="demo-links"><span>Interactive demo · No sign-up or AI runs</span><button type="button" data-scroll-to="pricing">See pricing</button></div>
      <div class="sample-link"><button class="evidence-link" type="button" data-scroll-to="sample-strategy" data-magnetic>Try a sample strategy ${icon('arrow', 16)}</button></div>
      ${access?.compact && access?.generationEnabled && Number.isInteger(access.dailyLimit) ? `<p class="v4-limit-note"><small>Free public beta · No card required. Up to ${access.dailyLimit} runs per account each day, subject to shared capacity${access.sharedLimit ? ' ('+Number(access.sharedLimit)+' runs per day across the site)' : ''}. Each AI stage uses one run. Resets at 00:00 UTC. The sample is free.</small></p>` : ''}
    </div>
    <div class="v4-orb-wrap" aria-hidden="true">
      <div class="v4-orb-fallback"></div>
      <canvas class="v4-orb" data-v4-orb></canvas>
      <div class="v4-orbit" data-v4-orbit>${['megaphone', 'chart', 'target', 'magnifier', 'chat', 'bulb'].map((name, i) => `<img class="v4-sat" src="img/3d-${name}.webp" alt="" width="140" height="140" decoding="async" style="--k:${i}">`).join('')}</div>
      <div class="v4-orb-shadow"></div>
    </div>
    <div class="v4-toast v4-toast-a" aria-hidden="true"><span class="v4-toast-icon v4-observed"></span><div><strong>${esc(signal.name.split(' ').slice(0, 6).join(' '))}…</strong><small><i></i>New signal · example</small></div></div>
    <div class="v4-toast v4-toast-b" aria-hidden="true"><span class="v4-toast-icon v4-iris"></span><div><strong>${esc(top.name)}</strong><small><i></i>Top opening · 5/5 audience · example</small></div></div>
    <div class="v4-tabs" role="tablist" aria-label="MarketMind stages">${V4_TABS.map((tab, i) => `<button type="button" role="tab" class="v4-tab${i === 0 ? ' is-active' : ''}" data-v4-tab="${i}" aria-selected="${i === 0}"><em>0${i + 1}</em>${tab.name}<span class="v4-tab-fill"></span></button>`).join('')}</div>
  </div>
  <div class="v4-window" id="how-it-works" data-v4-window>
    <div class="v4-window-bar"><span class="v4-dots3"><i></i><i></i><i></i></span><span class="v4-crumb">Stride · <b data-v4-crumb>${V4_TABS[0].name}</b></span><span class="v4-sample">Fixed example data · not live research</span></div>
    <div class="v4-window-body">
      <div class="v4-table-wrap" data-v4-table-wrap>${v4TableMarkup(0)}</div>
      <aside class="v4-agent">
        <div class="v4-bubble">${esc(SAMPLE_BRIEF.question)}</div>
        <div class="v4-thought"><span class="v4-spin"></span>Example stage <b data-v4-stage-num>1</b> of 5</div>
        <p class="v4-agent-line" data-v4-agent>${esc(V4_TABS[0].agent)}</p>
        <button type="button" class="v4-next" data-v4-next-btn><span class="v4-next-icon"></span><span><strong data-v4-next>${esc(V4_TABS[0].next)}</strong><small>Next step</small></span><em aria-hidden="true">→</em></button>
        <div class="v4-reply" data-v4-reply hidden></div>
        <small>Public questions only. Continue to sign up in this tab.</small><form class="v4-ask" data-v4-ask><label class="sr-only" for="v4-ask-input">Start your own brief</label><input id="v4-ask-input" type="text" maxlength="600" placeholder="Start your own brief" autocomplete="off"><button type="submit" aria-label="Take this question to sign-up">↑</button></form>
      </aside>
    </div>
  </div>
</section>`;
}

function publicSampleStrategyMarkup() {
  return `<section class="v4-fixed-demo" id="sample-strategy" aria-labelledby="sample-strategy-title">
    <div class="v4-fixed-demo-title">
      <span class="v4-pill">Fixed public sample · no live generation</span>
      <h2 class="v4-h2" id="sample-strategy-title">From survey evidence to a testable strategy</h2>
      <p>For a fictional trekking-footwear brand: what would help beginners shortlist their first pair?</p>
    </div>
    <div class="v4-fixed-demo-grid">
      <article class="v4-ev-card">
        <h3>Observed in the survey sample</h3>
        <p>Indiahikes reported that 105 of 199 trekkers surveyed used Decathlon shoes. Its two most common price bands were ₹6,000–8,000 (25.63%) and ₹4,000–6,000 (23.62%).</p>
        <p>These sample figures do not establish market share or demand.</p>
        <a href="https://indiahikes.com/blog/best-trekking-shoes-india-2025">Read the Indiahikes survey</a>
      </article>
      <article class="v4-ev-card">
        <h3>Hypothesis, not a finding</h3>
        <p>A beginner’s terrain-first comparison for ₹4,000–8,000 shoes might help people shortlist faster than a price-only list.</p>
        <p>Use grip, fit and water resistance as comparison criteria. They come from the buying guide, not the survey results.</p>
        <a href="https://indiahikes.com/blog/choosing-trekking-shoes">Read the separate buying guide</a>
      </article>
    </div>
    <details class="v4-fixed-demo-plan">
      <summary>Show the test plan</summary>
      <div class="v4-fixed-demo-reveal">
        <p>Ask beginners about their last shoe purchase and intended terrain before showing either guide. Then let different participants use each version.</p>
        <p>Compare time to shortlist and whether participants can explain their choice. If the terrain-first version doesn’t help, revise it rather than treating it as a proven direction.</p>
      </div>
    </details>
    <p class="v4-fixed-demo-note">No account required. This sample does not run AI, search, collect answers, or offer payments. Live generation and paid actions are not available in this sample.</p>
  </section>`;
}

function sourcesMarkup() {
  const items = ['News', 'Category reports', 'Culture', 'Competitors', 'Technology', 'Events', 'Communities'];
  return `<div class="v4-sources" data-reveal><p>Reads the signals that move markets</p><div class="v4-marquee"><div class="v4-sources-row">${[...items, ...items].map((item, i) => `<span style="--i:${i % items.length}"${i >= items.length ? ' aria-hidden="true"' : ''}><i></i>${item}</span>`).join('')}</div></div></div>`;
}

function manifestoMarkup() {
  const lines = [
    [['Most', 0], ['marketing', 0], ['calls', 0], ['start', 0], ['with', 0], ['a', 0], ['hunch.', 0]],
    [['A', 1], ['trend', 1], ['thread.', 1], ['A', 1], ['rival’s', 1], ['post.', 1], ['A', 1], ['gut', 1], ['feel.', 1]],
    [['MarketMind', 0], ['starts', 0], ['with', 0], ['evidence,', 2], ['and', 0], ['says', 0], ['how', 0], ['sure', 2], ['it', 2], ['is.', 2]],
  ];
  return `<section class="v4-manifesto" aria-label="Why MarketMind" data-v4-manifesto><div class="v4-man-glow" aria-hidden="true"></div><p class="v4-lit" data-lit>${lines.map((line) => line.map(([word, tone]) => `<span class="t${tone}">${word}</span>`).join(' ')).join('<br>')}</p></section>`;
}

function featureRow({ key, pill, title, sub, visual, flip }) {
  return `<article class="v4-feature${flip ? ' is-flip' : ''}" data-reveal>
    <div class="v4-feature-copy"><span class="v4-pill">${pill}</span><h3>${title}</h3><p>${sub}</p></div>
    <div class="v4-panel v4-panel-${key}" data-tilt>${visual}</div>
  </article>`;
}

function featuresMarkup() {
  const nodes = [
    { x: 18, y: 24, label: 'Motivation', tone: 'observed' }, { x: 82, y: 20, label: 'Friction', tone: 'inferred' },
    { x: 86, y: 76, label: 'Moment', tone: 'hypothesis' }, { x: 20, y: 80, label: 'Unknown', tone: 'unknown' },
  ];
  const rows = [
    {
      key: 'market', pill: 'Explore Market', title: 'See what’s moving.<br>Know where it came from.', sub: 'Every signal arrives with its source and a label.',
      visual: `<div class="v4-card"><small>Signal stream · example</small>${streamChart('v4m', 560, 190)}<div class="v4-mini-list">${SAMPLE_SIGNALS.slice(0, 2).map((s, i) => `<div style="--i:${i}">${label(i < 2 ? 'observed' : 'inferred', 'Observed')}<p>${esc(s.name)}</p></div>`).join('')}</div></div>`,
    },
    {
      key: 'audience', pill: 'Explore Audience', title: 'Map the people.<br>Approve what’s true.', sub: 'Claims stay drafts until you sign off.', flip: true,
      visual: `<div class="v4-card v4-constellation"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${nodes.map((n) => `<line x1="50" y1="50" x2="${n.x}" y2="${n.y}"/>`).join('')}</svg><span class="v4-core">Gen Z runners</span>${nodes.map((n, i) => `<span class="v4-node v4-${n.tone}" style="--x:${n.x}%;--y:${n.y}%;--i:${i}"><i></i>${n.label}</span>`).join('')}</div>`,
    },
    {
      key: 'radar', pill: 'Explore Opportunity', title: 'Spot the opening<br>before it’s obvious.', sub: 'Ranked on audience, brand fit and timing.',
      visual: `<div class="v4-card v4-radar-card">${radar('v4-radar')}<ol>${SAMPLE_OPPORTUNITIES.map((o, i) => { const [a] = scores(o.scores); return `<li><em>0${i + 1}</em><strong>${esc(o.name)}</strong>${bar(a)}</li>`; }).join('')}</ol><small class="v4-card-note">Example scores</small></div>`,
    },
    {
      key: 'campaign', pill: 'Explore Campaign', title: 'Leave with a direction,<br>not a deck.', sub: 'Idea, message, channels and what to measure.', flip: true,
      visual: `<div class="v4-card v4-fan">${[['Idea', 'Campus-first challenge'], ['Message', '“Your first 5K, together.”'], ['Channels', 'Reels · campus WhatsApp'], ['Measure', 'Week-two retention']].map(([tag, text], i) => `<div class="v4-fan-card" style="--i:${i}"><span>${tag}</span><strong>${esc(text)}</strong></div>`).join('')}<small class="v4-card-note">Example direction</small></div>`,
    },
  ];
  return `<section class="v4-features" id="capabilities" aria-labelledby="v4-feat-title"><h2 class="v4-h2" id="v4-feat-title" data-reveal>One question in.<br><span class="v4-grad">Five moves out.</span></h2>${rows.map(featureRow).join('')}</section>`;
}


const EVIDENCE = [
  { key: 'observed', name: 'Observed', meaning: 'Directly supported by a source.', claim: SAMPLE_SIGNALS[0].name, source: 'event-calendar data' },
  { key: 'inferred', name: 'Inferred', meaning: 'A reasoned reading of the evidence.', claim: SAMPLE_SIGNALS[2].name, source: 'industry report' },
  { key: 'hypothesis', name: 'Hypothesis', meaning: 'Plausible, worth testing first.', claim: SAMPLE_CLAIMS[1].name, source: 'audience claim' },
  { key: 'unknown', name: 'Unknown', meaning: 'An honest gap, flagged not filled.', claim: 'Whether first-jobbers would pay for coached 5K plans', source: 'open question' },
];

function evidenceV4Markup() {
  return `<section class="v4-evidence" id="evidence" aria-labelledby="v4-ev-title">
    <div class="v4-ev-head" data-reveal><span class="v4-pill">The MarketMind promise</span><h2 class="v4-h2" id="v4-ev-title">Confidence <span class="v4-grad">with edges.</span></h2><p>Every claim carries its label. Sources stay next to it.</p></div>
    <div class="v4-ev-grid">${EVIDENCE.map((item, i) => `<article class="v4-ev-card v4-ev-${item.key}" data-reveal data-tilt style="--i:${i}">
      <div class="v4-ev-orb" aria-hidden="true"><div class="v4-ev-fallback"></div><canvas class="v4-orb v4-ev-canvas" data-v4-ev-orb="${item.key}"></canvas></div>
      <h3><i></i>${item.name}</h3>
      <p class="v4-ev-meaning">${item.meaning}</p>
      <blockquote>“${esc(item.claim)}”</blockquote>
      <span class="v4-ev-source">Example · ${item.source}</span>
    </article>`).join('')}</div>
    <div class="v4-ev-scale" data-reveal aria-hidden="true"><span>Most certain</span><i></i><span>Least certain</span></div>
  </section>`;
}

function ctaMarkup(icon) {
  return `<section class="v4-cta" aria-labelledby="v4-cta-title"><div class="v4-cta-stage" data-reveal><div class="v4-cta-orb-wrap" aria-hidden="true"><div class="v4-cta-orb"></div><canvas class="v4-orb v4-cta-canvas" data-v4-orb2></canvas></div><h2 id="v4-cta-title">Bring the question.<br><span class="v4-grad">Leave with direction.</span></h2><button class="evidence-link" type="button" data-scroll-to="sample-strategy" data-magnetic>Explore the sample ${icon('arrow', 16)}</button></div></section>`;
}

function pricingMarkup(access) {
  const live=access?.mode==='public' && access.generationEnabled && access.compact;
  return `<section id="pricing" class="mm-pricing" aria-labelledby="pricing-title">
    <div><span class="v4-pill">Pricing</span><h2 id="pricing-title">Free during beta</h2>
    <p>No card required. No automatic upgrades.</p>
    <button class="button v4-btn-dark" type="button" data-demo>Try the guided demo</button></div>
    <div><h3>What’s included</h3>
    <p>Save briefs, review evidence and export a campaign as a PDF. The guided demo works without an account.</p>
    <p>${live ? `Up to ${Number(access.dailyLimit)} AI runs per account each day${access.sharedLimit ? ', with '+Number(access.sharedLimit)+' shared across the site' : ''}. A full campaign typically takes four runs. Capacity resets at 00:00 UTC (05:30 IST). You can still edit briefs and use the demo when the pool is empty.` : access?.generationEnabled===false ? 'Live AI is paused. You can explore the full example now.' : 'Live AI depends on available capacity.'}</p>
    <a href="mailto:sauravsahbrj@gmail.com?subject=MarketMind%20AI%20plan%20updates&amp;body=Please%20email%20me%20when%20higher%20limits%20are%20available.">Request higher-limit updates by email ↗</a></div>
  </section>`;
}

export function guideMarkup() {
  return `<section class="mm-pricing" aria-label="About MarketMind AI" itemscope itemtype="https://schema.org/WebApplication">
    <div><span class="v4-pill">Field guide</span><h2>What is <span itemprop="name">MarketMind AI</span>?</h2>
    <link itemprop="url" href="https://marketmindai.site/">
    <meta itemprop="applicationCategory" content="BusinessApplication">
    <meta itemprop="operatingSystem" content="Web browser">
    <p itemprop="description">MarketMind AI is a market research and campaign planning tool for founders and marketers. Start with a business question, review sources and audience claims, then choose a campaign idea to test.</p>
    <p>The beta is free. The guided demo uses sample data and needs no sign-up. Live research requires a verified account and is subject to daily account and shared limits.</p>
    <p><a href="/guides.html">Marketing guides and comparisons</a> · <a href="/about.html">About MarketMind AI</a></p></div>
    <div><h3>Plan your first campaign</h3>
    <p><a href="/campaign-brief-template.html">Free campaign brief template</a><br>Define the audience, separate evidence from assumptions and choose a success metric.</p>
    <p><a href="/coffee-launch-example.html">Coffee launch campaign example</a><br>Compare two sampler messages and work out when a test is worth scaling.</p>
    <h3>Can I share the results?</h3><p>Review the sources and edit the brief before exporting a PDF. AI suggestions are hypotheses to check against customer behaviour.</p></div>
  </section>`;
}

export function landingV4Body(icon, access) {
  return `<div class="lx-glow" aria-hidden="true"></div>${heroMarkup(icon, access)}${publicSampleStrategyMarkup()}${sourcesMarkup()}${manifestoMarkup()}${featuresMarkup()}${evidenceV4Markup()}${pricingMarkup(access)}${guideMarkup()}${ctaMarkup(icon)}`;
}
