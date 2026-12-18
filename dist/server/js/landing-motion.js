// Landing page motion: the hero signal sphere, scroll-scrubbed "How it works"
// scenes, reveals and pointer micro-interactions. Native scrolling is never
// hijacked: everything reads window.scrollY inside one requestAnimationFrame
// pass and writes CSS custom properties. With prefers-reduced-motion the page
// stays fully static (lx-static) and only a single still frame is drawn.

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function deviceTier() {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  if (saveData || cores <= 2 || memory <= 2) return 'low';
  if (cores <= 4 || memory <= 4 || window.innerWidth < 760) return 'mid';
  return 'high';
}

// ---------------------------------------------------------------------------
// Hero: a rotating sphere of market signals drawn on a 2D canvas with a
// perspective projection. No WebGL or library needed, so nothing extra loads
// and the CSP stays untouched. Signals drift in from the edges and land on it.
// ---------------------------------------------------------------------------
function createSphere(canvas, { tier, still, anchor }) {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return { start() {}, stop() {}, destroy() {} };
  const count = tier === 'low' ? 160 : tier === 'mid' ? 280 : 440;
  const dprCap = tier === 'high' ? 1.75 : 1.25;
  const points = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(1 - y * y);
    const theta = golden * i;
    points.push({ x: Math.cos(theta) * radius, y, z: Math.sin(theta) * radius, hot: i % 37 === 0 });
  }
  // Fixed neighbour pairs (the sphere rotates rigidly, so they never change).
  const links = [];
  if (tier !== 'low') {
    for (let i = 0; i < count; i += 1) {
      let best = -1; let second = -1; let bestD = Infinity; let secondD = Infinity;
      for (let j = 0; j < count; j += 1) {
        if (i === j) continue;
        const dx = points[i].x - points[j].x; const dy = points[i].y - points[j].y; const dz = points[i].z - points[j].z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bestD) { second = best; secondD = bestD; best = j; bestD = d; } else if (d < secondD) { second = j; secondD = d; }
      }
      if (best > i) links.push([i, best]);
      if (second > i) links.push([i, second]);
    }
  }
  const signals = Array.from({ length: tier === 'low' ? 8 : 18 }, () => ({ life: Math.random(), speed: 0.12 + Math.random() * 0.18, angle: Math.random() * Math.PI * 2, tone: Math.floor(Math.random() * 3) }));
  const tones = ['212, 245, 106', '62, 224, 207', '143, 125, 255'];

  let width = 0; let height = 0; let dpr = 1; let raf = 0; let running = false; let last = 0;
  let anchorX = 0.5; let anchorY = 0.3;
  let rotation = 0.6; let tiltX = 0; let tiltY = 0; let targetX = 0; let targetY = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    width = Math.max(1, rect.width); height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // On narrow screens the sphere sits behind the hero visual (below the
    // copy), never behind the headline.
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      anchorX = clamp((a.left + a.width / 2 - rect.left) / width);
      // v3 hero: the sphere rises behind the top edge of the product console.
      const edge = anchor.querySelector('.lx-console') ? a.top + a.height * 0.08 : a.top + a.height / 2;
      anchorY = clamp((edge - rect.top) / height);
    }
    if (!running) draw(0);
  }

  function draw(delta) {
    rotation += delta * 0.00011;
    tiltX += (targetX - tiltX) * 0.05; tiltY += (targetY - tiltY) * 0.05;
    ctx.clearRect(0, 0, width, height);
    const mobile = width < 760;
    const anchored = Boolean(anchor);
    const cx = anchored || mobile ? width * anchorX : width * 0.72;
    const cy = anchored || mobile ? height * anchorY : height * 0.5;
    const r = mobile ? Math.min(width * 0.46, 210) : anchored ? Math.min(width * 0.3, 400) : Math.min(width * 0.3, height * 0.42);
    const cosR = Math.cos(rotation + tiltY * 0.6); const sinR = Math.sin(rotation + tiltY * 0.6);
    const tilt = -0.35 + tiltX * 0.35; const cosT = Math.cos(tilt); const sinT = Math.sin(tilt);
    const projected = new Array(count);
    for (let i = 0; i < count; i += 1) {
      const p = points[i];
      const x1 = p.x * cosR - p.z * sinR; const z1 = p.x * sinR + p.z * cosR;
      const y2 = p.y * cosT - z1 * sinT; const z2 = p.y * sinT + z1 * cosT;
      const scale = 1.9 / (2.6 - z2);
      projected[i] = { x: cx + x1 * r * scale, y: cy + y2 * r * scale, z: z2, hot: p.hot };
    }
    // Links: only the facing hemisphere, faint.
    if (links.length) {
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = 'rgba(122, 140, 255, 0.16)';
      ctx.beginPath();
      for (const [a, b] of links) {
        const pa = projected[a]; const pb = projected[b];
        if (pa.z < 0.05 || pb.z < 0.05) continue;
        ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
    }
    // Points in depth buckets, one fill per bucket.
    const buckets = [[], [], [], []];
    for (const p of projected) buckets[Math.min(3, Math.floor((p.z + 1) * 2))].push(p);
    const bucketStyle = ['rgba(110, 100, 220, 0.25)', 'rgba(125, 120, 255, 0.45)', 'rgba(110, 210, 230, 0.7)', 'rgba(220, 245, 170, 0.95)'];
    buckets.forEach((bucket, index) => {
      ctx.fillStyle = bucketStyle[index];
      ctx.beginPath();
      const size = 0.6 + index * 0.45;
      for (const p of bucket) { ctx.moveTo(p.x + size, p.y); ctx.arc(p.x, p.y, size, 0, Math.PI * 2); }
      ctx.fill();
    });
    // Hot nodes pulse: the signals worth a closer look.
    const pulse = (Math.sin(performance.now() / 600) + 1) / 2;
    for (const p of projected) {
      if (!p.hot || p.z < -0.1) continue;
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14 + pulse * 8);
      glow.addColorStop(0, 'rgba(212, 245, 106, 0.85)'); glow.addColorStop(1, 'rgba(212, 245, 106, 0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, 14 + pulse * 8, 0, Math.PI * 2); ctx.fill();
    }
    // Incoming signals: short comet trails flowing toward the sphere.
    if (!still) {
      for (const s of signals) {
        s.life += (delta / 1000) * s.speed;
        if (s.life > 1) { s.life = 0; s.angle = Math.random() * Math.PI * 2; s.tone = Math.floor(Math.random() * 3); }
        const dist = r * (2.6 - s.life * 1.6);
        const x = cx + Math.cos(s.angle) * dist; const y = cy + Math.sin(s.angle) * dist * 0.62;
        const tx = cx + Math.cos(s.angle) * (dist + 26); const ty = cy + Math.sin(s.angle) * (dist + 26) * 0.62;
        const alpha = Math.sin(s.life * Math.PI);
        const trail = ctx.createLinearGradient(tx, ty, x, y);
        trail.addColorStop(0, `rgba(${tones[s.tone]}, 0)`); trail.addColorStop(1, `rgba(${tones[s.tone]}, ${0.8 * alpha})`);
        ctx.strokeStyle = trail; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
      }
    }
  }

  function frame(now) {
    if (!running) return;
    const delta = last ? Math.min(64, now - last) : 16;
    // Low-tier devices draw at ~30fps.
    if (tier === 'low' && delta < 30) { raf = requestAnimationFrame(frame); return; }
    last = now;
    draw(delta);
    raf = requestAnimationFrame(frame);
  }

  const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(canvas);
  resize();
  document.fonts?.ready.then(() => { if (canvas.isConnected) resize(); });

  return {
    start() { if (running || still) return; running = true; last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    pointer(x, y) { targetX = y; targetY = x; },
    destroy() { running = false; cancelAnimationFrame(raf); resizeObserver?.disconnect(); },
  };
}

import { mountV4 } from './landing-v4-motion.js';

export function mountLanding(root) {
  const cleanups = [];
  const on = (target, type, handler, options) => { target.addEventListener(type, handler, options); cleanups.push(() => target.removeEventListener(type, handler, options)); };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const tier = deviceTier();
  root.classList.add(reduced ? 'lx-static' : 'lx-motion');
  root.dataset.tier = tier;

  const canvas = root.querySelector('[data-lx-canvas]');
  const sphere = canvas ? createSphere(canvas, { tier, still: reduced, anchor: root.querySelector('[data-hero-stage]') }) : null;
  cleanups.push(() => sphere?.destroy());

  // Step buttons work in every mode: they jump to that stage of the sequence.
  const track = root.querySelector('[data-how-track]');
  const sticky = root.querySelector('[data-how-sticky]');
  root.querySelectorAll('[data-step-jump]').forEach((button) => on(button, 'click', () => {
    if (!track || reduced) return;
    const index = Number(button.dataset.stepJump);
    const top = track.getBoundingClientRect().top + window.scrollY;
    const span = track.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + span * ((index + 0.55) / 5), behavior: 'smooth' });
  }));

  if (root.classList.contains('lx4')) cleanups.push(mountV4(root, { reduced, finePointer, tier }));

  if (reduced) {
    root.querySelectorAll('[data-reveal]').forEach((element) => element.classList.add('is-in'));
    return () => cleanups.forEach((fn) => fn());
  }

  // Reveals.
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      revealObserver.unobserve(entry.target);
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
  root.querySelectorAll('[data-reveal]').forEach((element) => revealObserver.observe(element));
  cleanups.push(() => revealObserver.disconnect());

  // Looping card visuals and the sphere only animate while on screen.
  const hero = root.querySelector('[data-lx-hero]');
  const liveObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      entry.target.classList.toggle('is-live', entry.isIntersecting);
      if (entry.target === hero) { if (entry.isIntersecting && !document.hidden) sphere?.start(); else sphere?.stop(); }
    });
  }, { threshold: 0 });
  [hero, ...root.querySelectorAll('.lx-card, .lx-how, .v4-panel, .v4-stage, .v4-window')].filter(Boolean).forEach((element) => liveObserver.observe(element));
  cleanups.push(() => liveObserver.disconnect());
  on(document, 'visibilitychange', () => { if (document.hidden) sphere?.stop(); else if (hero?.classList.contains('is-live')) sphere?.start(); });

  // One scroll pass per frame.
  const progressBar = root.querySelector('.lx-progress span');
  const header = root.querySelector('[data-lx-header]');
  const heroStage = root.querySelector('[data-hero-stage]');
  const heroCopy = root.querySelector('.lx-hero-copy');
  const ticker = root.querySelector('[data-ticker]');
  const scenes = [...root.querySelectorAll('.lx-scene')];
  const steps = [...root.querySelectorAll('.lx-step-item')];
  const rails = [...root.querySelectorAll('[data-rail]')];
  const lit = root.querySelector('[data-lit]');
  const litWords = lit ? [...lit.querySelectorAll('span')] : [];
  let ticking = false; let lastStage = -1;

  function update() {
    ticking = false;
    const y = window.scrollY;
    const vh = window.innerHeight;
    const max = Math.max(1, document.documentElement.scrollHeight - vh);
    if (progressBar) progressBar.style.transform = `scaleX(${(y / max).toFixed(4)})`;
    header?.classList.toggle('is-scrolled', y > 24);
    if (y < vh * 1.2) {
      const h = clamp(y / vh);
      heroCopy?.style.setProperty('--hy', h.toFixed(3));
      heroStage?.style.setProperty('--hy', (heroStage.querySelector('.lx-console') ? clamp(y / (vh * 0.55)) : h).toFixed(3));
    }
    if (ticker) {
      const rect = ticker.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < vh) ticker.style.transform = `translate3d(${(-((y * 0.35) % (ticker.scrollWidth / 2))).toFixed(1)}px, 0, 0)`;
    }
    if (track && sticky) {
      const rect = track.getBoundingClientRect();
      const span = Math.max(1, rect.height - vh);
      const progress = clamp(-rect.top / span);
      const position = progress * 5;
      const stage = Math.min(4, Math.floor(position));
      const local = clamp(position - stage);
      sticky.style.setProperty('--p', progress.toFixed(4));
      // Each scene finishes building in the first 70% of its window, so the
      // completed state holds on screen before the next stage takes over.
      const build = clamp(local / 0.7);
      scenes.forEach((scene, index) => {
        const t = index < stage ? 1 : index > stage ? 0 : build;
        scene.style.setProperty('--t', t.toFixed(4));
      });
      steps.forEach((step, index) => step.style.setProperty('--fill', (index < stage ? 1 : index > stage ? 0 : local).toFixed(4)));
      if (stage !== lastStage) {
        lastStage = stage;
        sticky.dataset.stage = String(stage);
        scenes.forEach((scene, index) => scene.classList.toggle('is-active', index === stage));
        steps.forEach((step, index) => { step.classList.toggle('is-active', index === stage); step.classList.toggle('is-done', index < stage); });
        rails.forEach((rail, index) => { rail.classList.toggle('is-active', index === stage); rail.classList.toggle('is-done', index < stage); });
      }
    }
    if (litWords.length) {
      const rect = lit.getBoundingClientRect();
      const amount = clamp((vh * 0.85 - rect.top) / (rect.height + vh * 0.35));
      const litCount = Math.round(amount * litWords.length);
      litWords.forEach((word, index) => word.classList.toggle('on', index < litCount));
    }
  }
  const requestUpdate = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  on(window, 'scroll', requestUpdate, { passive: true });
  on(window, 'resize', requestUpdate, { passive: true });
  update();

  // Pointer: sphere parallax, card tilt + spotlight, magnetic CTAs, cursor glow.
  if (finePointer) {
    const glow = root.querySelector('.lx-glow');
    let gx = window.innerWidth / 2; let gy = window.innerHeight / 3; let tx = gx; let ty = gy; let glowRaf = 0;
    const moveGlow = () => {
      gx += (tx - gx) * 0.12; gy += (ty - gy) * 0.12;
      if (glow) glow.style.transform = `translate3d(${gx.toFixed(1)}px, ${gy.toFixed(1)}px, 0)`;
      glowRaf = Math.abs(tx - gx) + Math.abs(ty - gy) > 0.5 ? requestAnimationFrame(moveGlow) : 0;
    };
    on(window, 'pointermove', (event) => {
      tx = event.clientX; ty = event.clientY;
      if (!glowRaf) glowRaf = requestAnimationFrame(moveGlow);
      sphere?.pointer((event.clientX / window.innerWidth) - 0.5, (event.clientY / window.innerHeight) - 0.5);
    }, { passive: true });
    cleanups.push(() => cancelAnimationFrame(glowRaf));
    root.classList.add('has-pointer');

    root.querySelectorAll('[data-tilt]').forEach((element) => {
      const strength = element.classList.contains('lx-device') || element.classList.contains('lx-console') ? 4 : element.matches('[data-hero-stage]') ? 10 : 6;
      on(element, 'pointermove', (event) => {
        const rect = element.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width; const py = (event.clientY - rect.top) / rect.height;
        element.style.setProperty('--rx', `${((0.5 - py) * strength).toFixed(2)}deg`);
        element.style.setProperty('--ry', `${((px - 0.5) * strength).toFixed(2)}deg`);
        element.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        element.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      }, { passive: true });
      on(element, 'pointerleave', () => { element.style.setProperty('--rx', '0deg'); element.style.setProperty('--ry', '0deg'); });
    });
    root.querySelectorAll('[data-magnetic]').forEach((element) => {
      on(element, 'pointermove', (event) => {
        const rect = element.getBoundingClientRect();
        element.style.setProperty('--bx', `${((event.clientX - rect.left - rect.width / 2) * 0.18).toFixed(1)}px`);
        element.style.setProperty('--by', `${((event.clientY - rect.top - rect.height / 2) * 0.28).toFixed(1)}px`);
      }, { passive: true });
      on(element, 'pointerleave', () => { element.style.setProperty('--bx', '0px'); element.style.setProperty('--by', '0px'); });
    });
  }

  requestAnimationFrame(() => root.classList.add('is-ready'));
  return () => cleanups.forEach((fn) => fn());
}
