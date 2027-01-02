// Analytics (GA + self-hosted Umami, aggregate only). Loaded only on the live
// production host so local development, previews and automated QA never send
// telemetry. External file so the Content-Security-Policy can forbid inline
// scripts; the hosts it loads are allowed in server/security-headers.mjs.
  (function () {
    var host = location.hostname;
    if (host !== 'marketmindai.site' && host !== 'marketmind-ai-five.vercel.app') return;
    // Never load trackers on email actions, including when storage is blocked.
    var hash = location.hash || '';
    var query = new URLSearchParams(location.search);
    var fragment = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
    if ([query, fragment].some(function (p) { return p.has('oobCode') || p.has('mode') || p.has('continueUrl'); })) return;
    try {
      if (sessionStorage.getItem('marketmind.email-action')) return;
    } catch (e) { return; }
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
    var ga = document.createElement('script');
    ga.async = true;
    ga.src = 'https://www.googletagmanager.com/gtag/js?id=G-G4Q8FCXC3E';
    document.head.appendChild(ga);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', 'G-G4Q8FCXC3E');
    var umami = document.createElement('script');
    umami.defer = true;
    umami.src = 'https://saurav-analytics.netlify.app/script.js';
    umami.setAttribute('data-website-id', '25a3af2d-6aa6-4ec1-99c1-97b45a362cb0');
    // Queue early interactions while the deferred tracker loads. Never accept
    // account identifiers, campaign content or arbitrary event properties.
    var allowed = new Set(['Demo opened', 'Demo research viewed', 'Demo audience viewed', 'Demo radar viewed', 'Demo completed', 'Account created',
      'Research received', 'Campaign ready', 'Feedback sent', 'Demo signup clicked',
      'Research attempted', 'Audience attempted', 'Opportunities attempted', 'Campaign attempted',
      'AI rate limited', 'AI request declined', 'AI request failed', 'AI result failed',
      'AI result returned', 'Research needs review']);
    var aiSources = new Map([
      ['chatgpt.com','ChatGPT'], ['chat.openai.com','ChatGPT'],
      ['perplexity.ai','Perplexity'], ['gemini.google.com','Gemini'],
      ['claude.ai','Claude'], ['copilot.microsoft.com','Copilot'], ['grok.com','Grok']
    ]);
    aiSources.forEach(function (name) { allowed.add('AI referral - '+name); });
    var pending = [];
    function send(name) {
      try {
        Promise.resolve(window.umami.track(name)).catch(function () {});
      } catch (_) { /* Analytics must never interrupt the product. */ }
    }
    window.marketmindTrack = function (name) {
      if (!allowed.has(name)) return;
      if (pending === null) send(name);
      else if (pending.length < 30) pending.push(name);
    };
    // Classify only known external hosts. Never forward arbitrary referral text.
    try {
      var ref = document.referrer ? new URL(document.referrer).hostname : query.get('utm_source');
      var source = aiSources.get((ref || '').toLowerCase().replace(/^www[.]/,''));
      if (source) window.marketmindTrack('AI referral - '+source);
    } catch (_) { /* No usable referrer */ }
    umami.onload = function () {
      var queue = pending;
      pending = null;
      if (queue) queue.forEach(send);
    };
    umami.onerror = function () {
      pending = null;
      window.marketmindTrack = function () {};
    };
    document.head.appendChild(umami);
  })();
