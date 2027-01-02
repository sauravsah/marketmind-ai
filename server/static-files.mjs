// Public static files at the project root (plus the self-hosted fonts/). Everything served to browsers is
// either listed here or lives under js/. Used by the build (dist/) and by the
// local server, so neither can expose server code, tests, or tooling files.
export const STATIC_FILES = [
  'index.html',
  'campaign-brief-template.html',
  'coffee-launch-example.html',
  'market-research-for-startups.html',
  'customer-interview-questions.html',
  'customer-feedback-analysis.html',
  'product-launch-checklist.html',
  'campaign-measurement-plan.html',
  'marketmind-vs-sparktoro.html',
  'marketmind-vs-semrush.html',
  'about.html',
  'guides.html',
  '404.html',
  'privacy.html',
  'terms.html',
  'styles.css',
  'design.css',
  'legal.css',
  'fonts/bricolage-grotesque-latin-wght.woff2',
  'fonts/geist-latin-wght.woff2',
  'fonts/geist-mono-latin-wght.woff2',
  'favicon.svg',
  'favicon.ico',
  'favicon-32.png',
  'apple-touch-icon.png',
  'og-image.png',
  'marketmind-social-v3.png',
  '2feda25d4c07e339ce52f610d53510b5.txt',
  'robots.txt',
  'sitemap.xml',
  'site.webmanifest',
  'img/3d-bulb.webp',
  'img/3d-chart.webp',
  'img/3d-chat.webp',
  'img/3d-magnifier.webp',
  'img/3d-megaphone.webp',
  'img/3d-target.webp',
];

export function isPublicStaticPath(pathname = '') {
  const clean = String(pathname || '').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((segment) => !segment || segment.startsWith('.') || segment === '..')) return false;
  if (STATIC_FILES.includes(clean)) return true;
  // These two pure helpers are also imported by the browser evidence review.
  if (clean === 'js/services/claim-consistency.js' || clean === 'js/prompts/budget.js') return true;
  if (/^js\/(services|prompts)\//i.test(clean)) return false;
  return /^js\/[a-z0-9/_-]+\.js$/i.test(clean);
}
