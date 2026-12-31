import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CONTENT_SECURITY_POLICY, LOCAL_SECURITY_HEADERS, SECURITY_HEADERS } from '../server/security-headers.mjs';
import { STATIC_FILES, isPublicStaticPath } from '../server/static-files.mjs';

const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));

test('vercel.json applies exactly the shared security headers to every path', () => {
  const rule = vercel.headers.find((entry) => entry.source === '/(.*)');
  assert.ok(rule, 'catch-all header rule');
  const applied = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]));
  assert.deepEqual(applied, SECURITY_HEADERS);
});

test('CSP forbids inline scripts, framing, plugins and base hijacking', () => {
  const script = CONTENT_SECURITY_POLICY.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src'));
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval/);
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
  assert.match(CONTENT_SECURITY_POLICY, /object-src 'none'/);
  assert.match(CONTENT_SECURITY_POLICY, /base-uri 'self'/);
  assert.match(CONTENT_SECURITY_POLICY, /https:\/\/www\.gstatic\.com/, 'Firebase SDK');
  assert.match(CONTENT_SECURITY_POLICY, /connect-src[^;]*https:\/\/\*\.googleapis\.com/, 'Firebase Auth and Firestore');
});

test('every HTML page works under the CSP: no inline scripts or inline event handlers', async () => {
  for (const file of STATIC_FILES.filter((name) => name.endsWith('.html'))) {
    const html = await readFile(file, 'utf8');
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${file} has an inline <script>`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${file} has an inline event handler`);
  }
});

test('the email-action stash runs before analytics', async () => {
  const html = await readFile('index.html', 'utf8');
  const stash = html.indexOf('/js/boot/email-action-stash.js');
  const analytics = html.indexOf('/js/boot/analytics.js');
  assert.ok(stash > 0 && analytics > stash);
  assert.doesNotMatch(html.slice(0, analytics), /async|defer/);
});

test('local headers drop HSTS and https upgrades so http://localhost keeps working', () => {
  assert.equal(LOCAL_SECURITY_HEADERS['Strict-Transport-Security'], undefined);
  assert.doesNotMatch(LOCAL_SECURITY_HEADERS['Content-Security-Policy'], /upgrade-insecure-requests/);
  assert.equal(LOCAL_SECURITY_HEADERS['X-Frame-Options'], 'DENY');
});

test('Vercel builds a static-only dist so server code is never public', async () => {
  assert.equal(vercel.buildCommand, 'npm run build:web');
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.match(pkg.scripts['build:web'], /--static-only/);
});

test('static allowlist serves public files only', () => {
  for (const ok of ['/index.html', '/privacy.html', '/404.html', '/js/app.js', '/js/prompts/budget.js', '/js/services/claim-consistency.js', '/js/client/context.js', '/js/boot/analytics.js']) assert.equal(isPublicStaticPath(ok), true, ok);
  for (const blocked of ['/js/services/ai.js', '/js/services/research.js', '/js/prompts/audience.js', '/.env', '/.git/config', '/server/worker.mjs', '/functions/index.mjs', '/firebase/firestore.rules', '/tests/auth.test.mjs', '/package.json', '/js/../server.mjs', '/js/.hidden.js', '/README.md', '/dist/index.html']) assert.equal(isPublicStaticPath(blocked), false, blocked);
});

test('fonts are self-hosted: no Google Fonts in the CSP or any page', async () => {
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(CONTENT_SECURITY_POLICY, /font-src 'self'(;|$)/);
  for (const file of STATIC_FILES.filter((name) => /\.(html|css)$/.test(name))) {
    assert.doesNotMatch(await readFile(file, 'utf8'), /fonts\.googleapis\.com|fonts\.gstatic\.com/, file);
  }
  for (const font of STATIC_FILES.filter((name) => name.startsWith('fonts/'))) {
    assert.equal(isPublicStaticPath(`/${font}`), true, font);
  }
  assert.equal(isPublicStaticPath('/fonts/unlisted.woff2'), false);
  const html = await readFile('index.html', 'utf8');
  assert.ok(html.indexOf('/styles.css') > 0 && html.indexOf('/design.css') > html.indexOf('/styles.css'), 'design.css loads after styles.css');
});
