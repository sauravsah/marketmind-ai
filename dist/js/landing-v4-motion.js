// Landing v4 motion: the WebGL iridescent orb, the dot-matrix halo and the
// stage tabs that play the example workspace. Everything pauses off-screen,
// and reduced motion gets a still frame with working tabs.
import { V4_TABS, v4TableMarkup } from './landing-v4.js';

const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const isDark = () => document.documentElement.dataset.theme !== 'light';

// Vibrant palette: lime, aqua, iris, pink.
const PALETTE = [[198, 244, 50], [32, 227, 194], [123, 92, 255], [255, 95, 162]];
function paletteAt(t) {
  const x = (((t % 1) + 1) % 1) * PALETTE.length;
  const i = Math.floor(x); const f = x - i; const s = f * f * (3 - 2 * f);
  const a = PALETTE[i]; const b = PALETTE[(i + 1) % PALETTE.length];
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
}

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
uniform vec2 uRes;uniform float uTime;uniform vec2 uMouse;uniform float uDark;uniform float uDecals;uniform sampler2D uAtlas;uniform vec3 uTint;uniform float uMono;
vec3 pal(float t){
  vec3 c1=vec3(.776,.957,.196),c2=vec3(.125,.890,.761),c3=vec3(.482,.361,1.),c4=vec3(1.,.373,.635);
  t=fract(t)*4.;
  if(t<1.)return mix(c1,c2,smoothstep(0.,1.,t));
  if(t<2.)return mix(c2,c3,smoothstep(0.,1.,t-1.));
  if(t<3.)return mix(c3,c4,smoothstep(0.,1.,t-2.));
  return mix(c4,c1,smoothstep(0.,1.,t-3.));
}
vec3 palT(float t){
  if(uMono<.5)return pal(t);
  float k=.5+.5*sin(t*6.2831853);
  return mix(uTint*.55,mix(uTint,vec3(1.),.45),k);
}
vec3 env(vec3 d){
  float a=atan(d.z,d.x)/6.2831853+uTime*.035;
  float h=d.y+.22*sin(a*12.566+uTime*.6)*(.6+.4*d.z)+.1*sin(d.x*5.+uTime*.4);
  vec3 top=mix(vec3(1.,1.,1.02),vec3(.10,.10,.18),uDark);
  vec3 low=mix(vec3(.90,.89,.96),vec3(.02,.02,.05),uDark);
  vec3 col=mix(low,top,smoothstep(-.3,.9,h));
  col=mix(col,palT(a+h*.5)*1.15,exp(-pow((h-.05)*2.6,2.))*.95);
  col=mix(col,palT(a+.45-h*.3),exp(-pow((h+.5)*3.2,2.))*.8);
  float strip=smoothstep(.45,.6,d.y)*smoothstep(.92,.75,d.y)*smoothstep(.55,.2,abs(d.x+.2));
  col+=vec3(1.)*strip*1.3;
  col+=vec3(1.)*smoothstep(.975,.998,dot(d,normalize(vec3(-.6,.55,.6))))*1.2;
  return col;
}
mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,s,0.,1.,0.,-s,0.,c);}
mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,-s,0.,s,c);}
void main(){
  vec2 p=(gl_FragCoord.xy*2.-uRes)/min(uRes.x,uRes.y);
  float R=.74;
  float r=length(p);
  float px=2./min(uRes.x,uRes.y);
  float ang=atan(p.y,p.x)/6.2831853;
  float glow=exp(-max(r-R,0.)*5.5)*.55*smoothstep(R-px,R+px*2.,r)*(1.-smoothstep(.8,.99,r));
  vec3 gcol=palT(ang+uTime*.05);
  if(r>R+px){gl_FragColor=vec4(gcol*glow,glow);return;}
  float z=sqrt(max(R*R-r*r,0.));
  vec3 n0=normalize(vec3(p,z));
  float t=uTime;
  mat3 view=rotY(uMouse.x*.9+sin(t*.17)*.25)*rotX(uMouse.y*.7);
  vec3 n=n0+.05*vec3(sin(3.1*n0.y+t*.9)+sin(5.3*n0.z-t*.6),sin(2.7*n0.x-t*.8)+sin(4.1*n0.z+t*.5),sin(3.7*n0.x+t*.7))*(.6+.4*sin(t*.3));
  n=view*normalize(n);
  vec3 v=vec3(0.,0.,1.);
  vec3 rf=reflect(-v,n);
  vec3 refl=env(rf);
  float fr=pow(1.-clamp(n0.z,0.,1.),2.6);
  vec3 iri=palT(fr*.9+n.y*.25+t*.04);
  vec3 col=mix(refl,refl*iri*1.7,.38);
  // The surface: a rotating globe in object space.
  vec3 o=rotX(.28+uMouse.y*.4)*rotY(-t*.22-uMouse.x*1.2)*n0;
  float lon=atan(o.x,o.z); float lat=asin(clamp(o.y,-1.,1.));
  float face=smoothstep(.0,.45,n0.z);
  vec2 g=vec2(lon/6.2831853*16.,lat/3.14159265*9.);
  vec2 gd=abs(fract(g)-.5);
  float line=max(smoothstep(.47,.5,gd.x),smoothstep(.46,.5,gd.y));
  col+=palT(lon/6.2831853+lat*.3+t*.03)*line*.32*face;
  vec2 cell=floor(g);
  float h=fract(sin(dot(cell,vec2(12.9898,78.233)))*43758.5453);
  float node=smoothstep(.14,.02,length(fract(g)-.5))*step(.82,h)*(.6+.4*sin(t*2.+h*30.));
  col+=palT(h+t*.05)*node*1.6*face;
  // Six 3D icons sealed under the glass, curving with the sphere.
  if(uDecals>.5){
    for(int i=0;i<6;i++){
      float fi=float(i);
      float clon=fi*1.0471976+.5; float clat=(mod(fi,2.)<.5?.42:-.38);
      vec3 c=vec3(cos(clat)*sin(clon),sin(clat),cos(clat)*cos(clon));
      vec3 T=normalize(cross(vec3(0.,1.,0.),c)); vec3 B=cross(c,T);
      float d=dot(o,c);
      if(d>.9){
        vec2 uv=vec2(dot(o,T),dot(o,B))/.43*.5+.5;
        if(uv.x>.01&&uv.x<.99&&uv.y>.01&&uv.y<.99){
          float cx=mod(fi,3.); float cy=floor(fi/3.);
          vec4 dc=texture2D(uAtlas,vec2((cx+uv.x)/3.,(cy+1.-uv.y)/2.));
          float da=dc.a*face;
          vec3 lit=dc.rgb/max(dc.a,.001)*(.75+.45*max(dot(n,normalize(vec3(-.4,.6,.7))),0.));
          col=mix(col,lit,da*.9);
        }
      }
    }
  }
  col+=iri*fr*.75;
  col+=refl*smoothstep(1.3,2.2,dot(refl,vec3(.333)))*.5;
  col=col/(1.+col*.18);
  float edge=smoothstep(R+px,R-px,r);
  col=mix(gcol*glow,col,edge);
  float al=max(edge,glow);
  gl_FragColor=vec4(col*al,al);
}`;

function createOrb(canvas, { still, decals = [], tint = null }) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: true });
  if (!gl) return null;
  const compile = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const vs = compile(gl.VERTEX_SHADER, VERT); const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const program = gl.createProgram(); gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = { res: gl.getUniformLocation(program, 'uRes'), time: gl.getUniformLocation(program, 'uTime'), mouse: gl.getUniformLocation(program, 'uMouse'), dark: gl.getUniformLocation(program, 'uDark') };
  gl.clearColor(0, 0, 0, 0);
  // Icon atlas (3 x 2 cells) for the surface decals; drawn once all load.
  u.decals = gl.getUniformLocation(program, 'uDecals');
  gl.uniform3fv(gl.getUniformLocation(program, 'uTint'), tint || [1, 1, 1]);
  gl.uniform1f(gl.getUniformLocation(program, 'uMono'), tint ? 1 : 0);
  let decalsReady = 0;
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.uniform1i(gl.getUniformLocation(program, 'uAtlas'), 0);
  if (decals.length === 6) {
    Promise.all(decals.map((src) => new Promise((resolve, reject) => { const img = new Image(); img.decoding = 'async'; img.onload = () => resolve(img); img.onerror = reject; img.src = src; }))).then((images) => {
      if (gl.isContextLost()) return;
      const cell = 256; const atlas = document.createElement('canvas');
      atlas.width = cell * 3; atlas.height = cell * 2;
      const ctx = atlas.getContext('2d');
      images.forEach((img, i) => {
        const scale = Math.min((cell * 0.86) / img.width, (cell * 0.86) / img.height);
        const w = img.width * scale; const h = img.height * scale;
        ctx.drawImage(img, (i % 3) * cell + (cell - w) / 2, Math.floor(i / 3) * cell + (cell - h) / 2, w, h);
      });
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      decalsReady = 1;
      if (!running) draw(performance.now());
    }).catch(() => {});
  }
  let raf = 0; let running = false; const start = performance.now() - (tint ? Math.random() * 40000 : 0);
  let mx = 0; let my = 0; let tx = 0; let ty = 0; let dark = isDark() ? 1 : 0;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth; const h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = (now) => {
    mx += (tx - mx) * 0.06; my += (ty - my) * 0.06;
    const target = isDark() ? 1 : 0; dark += (target - dark) * 0.15;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform1f(u.time, still ? 6 : (now - start) / 1000);
    gl.uniform2f(u.mouse, mx, my);
    gl.uniform1f(u.dark, dark);
    gl.uniform1f(u.decals, decalsReady);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const loop = (now) => { if (!running) return; draw(now); raf = requestAnimationFrame(loop); };
  const ro = new ResizeObserver(() => { resize(); if (!running) draw(performance.now()); });
  ro.observe(canvas);
  resize(); draw(performance.now());
  canvas.classList.add('is-on');
  return {
    start() { if (running || still) return; running = true; raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    pointer(x, y) { tx = x; ty = y; if (still) draw(performance.now()); },
    redraw() { draw(performance.now()); },
    destroy() { running = false; cancelAnimationFrame(raf); ro.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// Dot-matrix halo: a grid of dots that swell into two rotating arcs around
// the orb and into a soft spotlight under the cursor.
function createDots(canvas, stage, orbWrap, { still, tier }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let w = 0; let h = 0; let dpr = 1; let gap = 14; let cx = 0; let cy = 0; let ring = 200;
  let mouseX = -9999; let mouseY = -9999; let raf = 0; let running = false; const start = performance.now();
  const BUCKETS = 28;
  const resize = () => {
    const rect = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, tier === 'low' ? 1 : 2);
    w = rect.width; h = rect.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    gap = w < 640 ? 11 : 15;
    const o = orbWrap.getBoundingClientRect();
    cx = o.left - rect.left + o.width / 2; cy = o.top - rect.top + o.height / 2;
    ring = o.width * 0.62;
  };
  const draw = (now) => {
    const t = still ? 4 : (now - start) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const paths = Array.from({ length: BUCKETS }, () => new Path2D());
    const maxR = gap * 0.46;
    const dark = isDark();
    for (let y = gap / 2; y < h; y += gap) {
      for (let x = gap / 2; x < w; x += gap) {
        const dx = x - cx; const dy = y - cy;
        const d = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        const r1 = Math.exp(-(((d - ring) / (ring * 0.2)) ** 2)) * Math.max(0, Math.sin(a * 2 + t * 0.5));
        const r2 = Math.exp(-(((d - ring * 1.45) / (ring * 0.16)) ** 2)) * Math.max(0, Math.sin(-a * 3 + t * 0.35 + 1.4)) * 0.9;
        const md = Math.hypot(x - mouseX, y - mouseY);
        const spot = Math.exp(-((md / 150) ** 2));
        let k = r1 + r2;
        // Keep the headline clear: fade the rings above the orb in the centre column.
        if (dy < -ring * 0.35 && Math.abs(dx) < ring * 1.6) k *= clamp(1 - (-dy - ring * 0.35) / (ring * 0.35));
        k = Math.min(1, k * (1 + spot * 1.4));
        if (k < 0.08) continue;
        const r = maxR * (0.25 + 0.75 * k);
        const bucket = Math.floor(((((a / (Math.PI * 2)) + t * 0.02 + d / (ring * 6)) % 1 + 1) % 1) * BUCKETS);
        paths[bucket].moveTo(x + r, y);
        paths[bucket].arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.globalAlpha = dark ? 0.95 : 0.9;
    paths.forEach((path, i) => {
      const [r, g, b] = paletteAt(i / BUCKETS);
      ctx.fillStyle = `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
      ctx.fill(path);
    });
  };
  const loop = (now) => { if (!running) return; draw(now); raf = requestAnimationFrame(loop); };
  const ro = new ResizeObserver(() => { resize(); draw(performance.now()); });
  ro.observe(stage);
  resize(); draw(performance.now());
  return {
    start() { if (running || still) return; running = true; raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    pointer(clientX, clientY) {
      const rect = stage.getBoundingClientRect();
      mouseX = clientX - rect.left; mouseY = clientY - rect.top;
      if (still) draw(performance.now());
    },
    leave() { mouseX = -9999; mouseY = -9999; },
    redraw() { draw(performance.now()); },
    destroy() { running = false; cancelAnimationFrame(raf); ro.disconnect(); },
  };
}


// Six 3D marketing objects orbit the orb on a tilted ring: in front of it on
// the near side, behind it on the far side, scattering as the hero scrolls.
function createOrbit(container, wrap, stage, { still }) {
  const sats = [...container.querySelectorAll('.v4-sat')];
  if (!sats.length) return null;
  let raf = 0; let running = false; const start = performance.now();
  let mx = 0; let my = 0; let tx = 0; let ty = 0;
  const draw = (now) => {
    const t = still ? 0 : (now - start) / 1000;
    mx += (tx - mx) * 0.05; my += (ty - my) * 0.05;
    const size = wrap.clientWidth;
    const stageW = stage.clientWidth;
    const sy = Number(stage.style.getPropertyValue('--sy')) || 0;
    const spread = 1 + sy * 0.9;
    const rx = Math.min(size * 0.98, stageW * 0.43) * spread;
    const ry = size * (0.3 + my * 0.25) * spread;
    const tilt = -0.22 + mx * 0.35;
    sats.forEach((sat, i) => {
      const a = t * 0.32 + (i / sats.length) * Math.PI * 2;
      const depth = Math.sin(a);
      const x = Math.cos(a) * rx;
      const y = depth * ry + Math.cos(a) * rx * tilt + Math.sin(t * 1.3 + i) * 6;
      const scale = 0.62 + 0.45 * ((depth + 1) / 2);
      const front = depth > -0.05;
      sat.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${(Math.sin(t * 0.8 + i * 1.7) * 10).toFixed(1)}deg)`;
      sat.style.zIndex = front ? '3' : '-1';
      sat.style.opacity = String(Math.max(0, (front ? 1 : 0.55 + 0.4 * (depth + 1)) * (1 - sy * 1.1)).toFixed(3));
      sat.style.filter = front ? 'drop-shadow(0 14px 18px rgba(40, 20, 120, .35))' : `blur(${(1.5 * -depth).toFixed(2)}px) saturate(.85)`;
    });
  };
  const loop = (now) => { if (!running) return; draw(now); raf = requestAnimationFrame(loop); };
  draw(performance.now());
  container.classList.add('is-on');
  return {
    start() { if (running || still) return; running = true; raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    pointer(x, y) { tx = x; ty = y; },
    redraw() { draw(performance.now()); },
    destroy() { running = false; cancelAnimationFrame(raf); },
  };
}

export function mountV4(root, { reduced, finePointer, tier }) {
  const cleanups = [];
  const on = (target, type, handler, options) => { target.addEventListener(type, handler, options); cleanups.push(() => target.removeEventListener(type, handler, options)); };
  const stage = root.querySelector('[data-v4-stage]');
  const still = reduced || tier === 'low';
  const orbCanvas = root.querySelector('[data-v4-orb]');
  const orbWrap = root.querySelector('.v4-orb-wrap');
  const decalSources = [...root.querySelectorAll('.v4-sat')].map((img) => img.getAttribute('src'));
  const orb = orbCanvas ? createOrb(orbCanvas, { still, decals: decalSources }) : null;
  const dotsCanvas = root.querySelector('[data-v4-dots]');
  const dots = dotsCanvas && stage && orbWrap ? createDots(dotsCanvas, stage, orbWrap, { still, tier }) : null;
  const orbitEl = root.querySelector('[data-v4-orbit]');
  const orbit = orbitEl && orbWrap && stage ? createOrbit(orbitEl, orbWrap, stage, { still }) : null;
  cleanups.push(() => orb?.destroy(), () => dots?.destroy(), () => orbit?.destroy());

  // Run the canvases only while the stage is on screen and the tab is visible.
  let visible = true;
  const sync = () => { if (visible && !document.hidden) { orb?.start(); dots?.start(); orbit?.start(); } else { orb?.stop(); dots?.stop(); orbit?.stop(); } };
  if (stage) {
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }, { threshold: 0 });
    io.observe(stage); cleanups.push(() => io.disconnect());
  }
  on(document, 'visibilitychange', sync);
  const themeObserver = new MutationObserver(() => { orb?.redraw(); dots?.redraw(); });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  cleanups.push(() => themeObserver.disconnect());

  if (finePointer && stage) {
    on(window, 'pointermove', (event) => {
      orb?.pointer((event.clientX / window.innerWidth) - 0.5, (event.clientY / window.innerHeight) - 0.5);
      dots?.pointer(event.clientX, event.clientY);
      orbit?.pointer((event.clientX / window.innerWidth) - 0.5, (event.clientY / window.innerHeight) - 0.5);
    }, { passive: true });
    on(stage, 'pointerleave', () => dots?.leave());
  }

  // Stage tabs: auto-play while the window is on screen, click to pick.
  const tabs = [...root.querySelectorAll('[data-v4-tab]')];
  const wrap = root.querySelector('[data-v4-table-wrap]');
  const agent = root.querySelector('[data-v4-agent]');
  const next = root.querySelector('[data-v4-next]');
  const crumb = root.querySelector('[data-v4-crumb]');
  const num = root.querySelector('[data-v4-stage-num]');
  const windowEl = root.querySelector('.v4-window');
  let current = 0; let timer = 0; let paused = false; let windowVisible = false;
  const DURATION = 4200;
  const select = (index, { user = false } = {}) => {
    current = index;
    tabs.forEach((tab, i) => { tab.classList.toggle('is-active', i === index); tab.classList.toggle('is-done', i < index); tab.setAttribute('aria-selected', String(i === index)); });
    if (wrap) wrap.innerHTML = v4TableMarkup(index);
    if (agent) agent.textContent = V4_TABS[index].agent;
    if (next) next.textContent = V4_TABS[index].next;
    if (crumb) crumb.textContent = V4_TABS[index].name;
    if (num) num.textContent = String(index + 1);
    if (user) paused = true;
    schedule();
  };
  const schedule = () => {
    clearTimeout(timer);
    root.style.setProperty('--v4-tab-ms', `${DURATION}ms`);
    if (reduced || paused || !windowVisible) { root.classList.add('v4-tabs-paused'); return; }
    root.classList.remove('v4-tabs-paused');
    tabs.forEach((tab) => { tab.classList.remove('is-timing'); });
    void tabs[current]?.offsetWidth;
    tabs[current]?.classList.add('is-timing');
    timer = setTimeout(() => select((current + 1) % tabs.length), DURATION);
  };
  tabs.forEach((tab, i) => on(tab, 'click', () => select(i, { user: true })));
  const nextBtn = root.querySelector('[data-v4-next-btn]');
  if (nextBtn) on(nextBtn, 'click', () => select((current + 1) % tabs.length, { user: true }));
  const ask = root.querySelector('[data-v4-ask]');
  const reply = root.querySelector('[data-v4-reply]');
  if (ask && reply) on(ask, 'submit', (event) => {
    event.preventDefault();
    const input = ask.querySelector('input');
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    paused = true; schedule();
    reply.hidden = false;
    reply.innerHTML = '';
    const q = document.createElement('div'); q.className = 'v4-bubble v4-bubble-sm'; q.textContent = text;
    const a = document.createElement('p'); a.className = 'v4-reply-text';
    a.textContent = 'This window plays a fixed example. Create a free workspace and I’ll research that for your own brand, with sources.';
    const cta = document.createElement('button'); cta.type = 'button'; cta.className = 'button v4-btn-dark v4-reply-cta'; cta.dataset.route = 'sign-up'; cta.textContent = 'Start free →';
    reply.append(q, a, cta);
    input.value = '';
  });
  if (windowEl) {
    const io = new IntersectionObserver(([entry]) => { windowVisible = entry.isIntersecting; schedule(); }, { threshold: 0.2 });
    io.observe(windowEl); cleanups.push(() => io.disconnect());
  }
  cleanups.push(() => clearTimeout(timer));
  schedule();

  // Closing orb: a second live orb that only runs while the CTA is on screen.
  const orb2Canvas = root.querySelector('[data-v4-orb2]');
  const orb2 = orb2Canvas ? createOrb(orb2Canvas, { still, decals: decalSources }) : null;
  if (orb2) {
    cleanups.push(() => orb2.destroy());
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !document.hidden) orb2.start(); else orb2.stop(); }, { threshold: 0 });
    io.observe(orb2Canvas); cleanups.push(() => io.disconnect());
    if (finePointer) on(window, 'pointermove', (event) => orb2.pointer((event.clientX / window.innerWidth) - 0.5, (event.clientY / window.innerHeight) - 0.5), { passive: true });
  }

  // Evidence orbs: one live glass orb per label, tinted, running only on screen.
  const TINTS = { observed: [0.78, 0.96, 0.2], inferred: [0.48, 0.36, 1], hypothesis: [1, 0.66, 0.24], unknown: [0.55, 0.58, 0.68] };
  root.querySelectorAll('[data-v4-ev-orb]').forEach((canvas) => {
    const evOrb = createOrb(canvas, { still, tint: TINTS[canvas.dataset.v4EvOrb] });
    if (!evOrb) return;
    cleanups.push(() => evOrb.destroy());
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !document.hidden) evOrb.start(); else evOrb.stop(); }, { threshold: 0 });
    io.observe(canvas); cleanups.push(() => io.disconnect());
    if (finePointer) on(window, 'pointermove', (event) => evOrb.pointer((event.clientX / window.innerWidth) - 0.5, (event.clientY / window.innerHeight) - 0.5), { passive: true });
  });

  // Scroll choreography: the headline lifts away, the orb sinks and shrinks,
  // the product window tilts up into place, the manifesto glow grows.
  const manifesto = root.querySelector('[data-v4-manifesto]');
  if (!reduced) {
    let ticking = false;
    const update = () => {
      ticking = false;
      const vh = window.innerHeight;
      if (stage) {
        const rect = stage.getBoundingClientRect();
        if (rect.bottom > -vh) stage.style.setProperty('--sy', clamp(-rect.top / (rect.height * 0.75)).toFixed(4));
      }
      if (windowEl) {
        const rect = windowEl.getBoundingClientRect();
        if (rect.top < vh * 1.5 && rect.bottom > 0) windowEl.style.setProperty('--wt', clamp((vh * 1.02 - rect.top) / (vh * 0.62)).toFixed(4));
      }
      if (manifesto) {
        const rect = manifesto.getBoundingClientRect();
        if (rect.top < vh && rect.bottom > 0) manifesto.style.setProperty('--mp', clamp((vh * 0.9 - rect.top) / (rect.height + vh * 0.2)).toFixed(4));
      }
    };
    const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    on(window, 'scroll', request, { passive: true });
    on(window, 'resize', request, { passive: true });
    update();
  }

  return () => cleanups.forEach((fn) => fn());
}
