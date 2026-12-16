// One source of truth for the HTTP security headers. vercel.json carries the
// same values for the static site on Vercel (tests/security-headers.test.mjs
// keeps the two in sync); server.mjs applies them locally.
//
// The CSP allows exactly what the app loads: the Firebase web SDK from
// gstatic, Firebase Auth / Firestore / token endpoints on googleapis.com,
// Google Fonts, and the production-only analytics (GA4 and self-hosted Umami).
// Inline scripts are not allowed; inline style attributes are.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://www.gstatic.com https://apis.google.com https://www.googletagmanager.com https://saurav-analytics.netlify.app",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://www.googletagmanager.com https://*.google-analytics.com https://*.g.doubleclick.net https://www.google.com",
  "connect-src 'self' https://*.googleapis.com https://www.gstatic.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.g.doubleclick.net https://saurav-analytics.netlify.app",
  'frame-src https://*.firebaseapp.com https://*.web.app',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
};

// Plain-http local development: no HSTS, and no upgrade-insecure-requests,
// which would rewrite http://localhost asset URLs to https and break the page.
export const LOCAL_SECURITY_HEADERS = Object.fromEntries(
  Object.entries(SECURITY_HEADERS)
    .filter(([name]) => name !== 'Strict-Transport-Security')
    .map(([name, value]) => [name, name === 'Content-Security-Policy' ? value.replace(/;\s*upgrade-insecure-requests/, '') : value]),
);
