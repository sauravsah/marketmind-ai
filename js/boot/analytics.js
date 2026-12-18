// Analytics (GA + self-hosted Umami, aggregate only). Loaded only on the live
// production host so local development, previews and automated QA never send
// telemetry. External file so the Content-Security-Policy can forbid inline
// scripts; the hosts it loads are allowed in server/security-headers.mjs.
  (function () {
    var host = location.hostname;
    if (host !== 'marketmind-ai-five.vercel.app') return;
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
    document.head.appendChild(umami);
  })();
