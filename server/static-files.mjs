// Public static files at the project root. Everything served to browsers is
// either listed here or lives under js/. Used by the build (dist/) and by the
// local server, so neither can expose server code, tests, or tooling files.
export const STATIC_FILES = [
  'index.html',
  '404.html',
  'privacy.html',
  'terms.html',
  'styles.css',
  'legal.css',
  'favicon.svg',
  'favicon.ico',
  'favicon-32.png',
  'apple-touch-icon.png',
  'og-image.png',
  'robots.txt',
  'sitemap.xml',
  'site.webmanifest',
];

export function isPublicStaticPath(pathname = '') {
  const clean = String(pathname || '').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((segment) => !segment || segment.startsWith('.') || segment === '..')) return false;
  if (STATIC_FILES.includes(clean)) return true;
  return /^js\/[a-z0-9/_-]+\.js$/i.test(clean);
}
