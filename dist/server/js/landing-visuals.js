// Landing visuals: the hero product console, the capability tiles and the
// evidence spectrum. Visual-first markup with short captions. Anything that
// looks like product data comes from the fixed Stride example workspace
// (js/onboarding.js) and is labelled as example data; the rest is abstract
// motion with no numbers, so the landing never implies live results.
import { SAMPLE_OPPORTUNITIES, SAMPLE_SIGNALS } from './onboarding.js';

const esc = (value = '') => String(value).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]);

// A smooth wave path for the signal-stream chart (deterministic, no data).
export function wave(width, height, seed, amp) {
  const points = [];
  for (let i = 0; i <= 12; i += 1) {
    const x = (i / 12) * width;
    const y = height * 0.55 - Math.sin(i * 0.9 + seed) * amp - Math.sin(i * 0.37 + seed * 2) * amp * 0.6 - (i / 12) * height * 0.22;
    points.push([x, y]);
  }
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const [px, py] = points[i - 1]; const [x, y] = points[i];
    const cx = (px + x) / 2;
    d += ` C${cx.toFixed(1)} ${py.toFixed(1)}, ${cx.toFixed(1)} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

export function streamChart(id, width = 520, height = 170) {
  const line = wave(width, height, 1.2, height * 0.16);
  const line2 = wave(width, height, 2.6, height * 0.1);
  return `<svg class="lx-stream-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-stroke" x1="0" x2="1"><stop offset="0" stop-color="#d4f56a"/><stop offset=".5" stop-color="#3ee0cf"/><stop offset="1" stop-color="#8f7dff"/></linearGradient>
      <linearGradient id="${id}-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3ee0cf" stop-opacity=".32"/><stop offset="1" stop-color="#8f7dff" stop-opacity="0"/></linearGradient>
    </defs>
    ${[0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${width}" y1="${(height * f).toFixed(0)}" y2="${(height * f).toFixed(0)}" class="lx-grid-line"/>`).join('')}
    <path d="${line2}" class="lx-line-2" fill="none" stroke="#8f7dff" stroke-opacity=".45" stroke-width="1.5" stroke-dasharray="4 6"/>
    <path d="${line} L${width} ${height} L0 ${height} Z" fill="url(#${id}-fill)" class="lx-area"/>
    <path d="${line}" class="lx-line" fill="none" stroke="url(#${id}-stroke)" stroke-width="3" stroke-linecap="round" pathLength="1"/>
  </svg>`;
}

export function radar(className = '') {
  return `<div class="lx-mini-radar ${className}" aria-hidden="true"><span class="r1"></span><span class="r2"></span><span class="r3"></span><span class="sweep"></span><i class="b1"></i><i class="b2"></i><i class="b3"></i></div>`;
}

function gauge(label, value, max, tone) {
  const ratio = value / max;
  return `<div class="lx-gauge lx-${tone}" style="--g:${ratio}"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="track"/><circle cx="22" cy="22" r="18" class="fill" pathLength="1"/></svg><b>${value}/${max}</b><span>${label}</span></div>`;
}

export function heroConsoleMarkup() {
  const labels = [['observed', 'Observed'], ['observed', 'Observed'], ['inferred', 'Inferred']];
  const top = SAMPLE_OPPORTUNITIES[0];
  return `<div class="lx-console-wrap" data-hero-stage aria-hidden="true">
    <div class="lx-console-halo"></div>
    <div class="lx-console" data-tilt>
      <div class="lx-console-top"><span class="lx-dots"><i></i><i></i><i></i></span><span>MarketMind · Stride example</span><span class="lx-sample-tag">Example data</span></div>
      <div class="lx-console-grid">
        <div class="lx-tile lx-tile-chart"><small>Signal stream</small>${streamChart('hero')}<span class="lx-pulse-dot"></span></div>
        <div class="lx-tile lx-tile-radar"><small>Opportunity radar</small>${radar()}</div>
        <div class="lx-tile lx-tile-feed"><small>Sourced signals</small><ul>${SAMPLE_SIGNALS.slice(0, 3).map((signal, i) => `<li style="--i:${i}"><span class="lx-chip lx-${labels[i][0]}">${labels[i][1]}</span><p>${esc(signal.name)}</p></li>`).join('')}</ul></div>
        <div class="lx-tile lx-tile-top"><small>Top opening</small><strong>${esc(top.name)}</strong><div class="lx-gauges">${gauge('Audience', 5, 5, 'lime')}${gauge('Brand fit', 4, 5, 'aqua')}${gauge('Timing', 4, 5, 'iris')}</div></div>
      </div>
    </div>
    <div class="lx-float lx-float-a"><i class="lx-dot lx-observed"></i><span>Market signal</span><b>Observed</b></div>
    <div class="lx-float lx-float-b"><i class="lx-dot lx-inferred"></i><span>Audience context</span><b>Inferred</b></div>
    <div class="lx-float lx-float-c"><i class="lx-dot lx-hypothesis"></i><span>Next move</span><b>To explore</b></div>
  </div>`;
}

export function capabilitiesMarkup() {
  const sources = ['News', 'Category', 'Culture', 'Competitors', 'Technology', 'Events'];
  const nodes = [
    { x: 18, y: 26, label: 'Motivation', tone: 'observed' },
    { x: 80, y: 22, label: 'Friction', tone: 'inferred' },
    { x: 86, y: 72, label: 'Moment', tone: 'hypothesis' },
    { x: 22, y: 78, label: 'Unknown', tone: 'unknown' },
  ];
  const pieces = [['Idea', 'Campus-first challenge'], ['Message', '"Your first 5K, together."'], ['Channels', 'Clubs · Reels · WhatsApp'], ['Measures', 'Questions, not vanity metrics']];
  return `<section class="lx-bento lx-v" id="capabilities" aria-labelledby="lx-cap-title">
    <div class="lx-vhead" data-reveal><div class="lx-eyebrow"><i></i>The intelligence layer</div><h2 id="lx-cap-title">See it. Map it. <span class="lx-grad">Move on it.</span></h2></div>
    <div class="lx-bento-grid">
      <article class="lx-card lx-card-wide lx-cap-market" data-reveal data-tilt data-spot>
        <div class="lx-cap-copy"><div class="lx-card-index">01 · Market</div><h3>Read the market as it moves.</h3></div>
        <div class="lx-cap-visual" aria-hidden="true">${streamChart('cap')}<div class="lx-source-chips">${sources.map((s, i) => `<span style="--i:${i}">${s}</span>`).join('')}</div></div>
      </article>
      <article class="lx-card lx-cap-audience" data-reveal data-tilt data-spot>
        <div class="lx-cap-copy"><div class="lx-card-index">02 · Audience</div><h3>Map the people.</h3></div>
        <div class="lx-constellation" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">${nodes.map((n) => `<line x1="50" y1="50" x2="${n.x}" y2="${n.y}"/>`).join('')}</svg><span class="lx-node-core">Audience</span>${nodes.map((n, i) => `<span class="lx-node lx-${n.tone}" style="--x:${n.x}%;--y:${n.y}%;--i:${i}"><i></i>${n.label}</span>`).join('')}</div>
      </article>
      <article class="lx-card lx-cap-radar" data-reveal data-tilt data-spot>
        <div class="lx-cap-copy"><div class="lx-card-index">03 · Opportunity</div><h3>Spot the openings.</h3></div>
        <div class="lx-planet" aria-hidden="true"><div class="lx-planet-core"></div><div class="lx-planet-ring ring-1"><span></span></div><div class="lx-planet-ring ring-2"><span></span></div><div class="lx-planet-ring ring-3"><span></span></div></div>
      </article>
      <article class="lx-card lx-card-wide lx-cap-campaign" data-reveal data-tilt data-spot>
        <div class="lx-cap-copy"><div class="lx-card-index">04 · Campaign strategy</div><h3>Shape the direction.</h3><p class="lx-cap-note">Example direction · production stays outside MarketMind</p></div>
        <div class="lx-fan" aria-hidden="true">${pieces.map(([tag, text], i) => `<div class="lx-fan-card" style="--i:${i}"><span>${tag}</span><strong>${esc(text)}</strong></div>`).join('')}</div>
      </article>
    </div>
  </section>`;
}

export function evidenceMarkup() {
  const orbs = [['observed', 'Observed', 'Directly supported'], ['inferred', 'Inferred', 'A reasoned reading'], ['hypothesis', 'Hypothesis', 'Worth testing'], ['unknown', 'Unknown', 'An honest gap']];
  return `<section class="lx-spectrum lx-v" id="evidence" aria-labelledby="lx-ev-title">
    <div class="lx-vhead lx-vhead-center" data-reveal><div class="lx-eyebrow"><i></i>The MarketMind promise</div><h2 id="lx-ev-title">Confidence <span class="lx-grad">with edges.</span></h2><p class="lx-vsub">Every claim carries its label. Sources stay next to it.</p></div>
    <div class="lx-orbs"><div class="lx-beam" aria-hidden="true"><i></i></div>${orbs.map(([key, name, caption], i) => `<div class="lx-orb-item lx-${key}" data-reveal style="--d:${i + 1};--i:${i}"><div class="lx-orb3d" aria-hidden="true"><span></span></div><strong>${name}</strong><small>${caption}</small></div>`).join('')}</div>
  </section>`;
}
