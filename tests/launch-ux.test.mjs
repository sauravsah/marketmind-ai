import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { signUpAccessNote } from '../js/client/access-copy.js';
import { decideAuthRoute } from '../js/auth-routes.js';

const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
const authSource = await readFile(new URL('../js/auth.js', import.meta.url), 'utf8');
const { normalizeAccess } = await import(`data:text/javascript;base64,${Buffer.from(authSource).toString('base64')}`);

test('sign-up copy follows the server access mode and stays silent until it is known', () => {
  assert.equal(signUpAccessNote(null), '');
  assert.match(signUpAccessNote({ mode: 'invite-only', generationEnabled: true }), /invite-only pilot/);
  assert.match(signUpAccessNote({ mode: 'public', generationEnabled: true, dailyLimit: 12 }), /up to 12 research and generation runs a day/);
  assert.doesNotMatch(signUpAccessNote({ mode: 'public', generationEnabled: true, dailyLimit: 12 }), /invite-only/);
  assert.match(signUpAccessNote({ mode: 'public', generationEnabled: false }), /paused/);
});

test('runtime access config is normalized defensively', () => {
  assert.equal(normalizeAccess(undefined), null);
  assert.deepEqual(normalizeAccess({ mode: 'public', dailyLimit: '7' }), { mode: 'public', generationEnabled: true, dailyLimit: 7 });
  assert.deepEqual(normalizeAccess({ mode: 'weird', dailyLimit: 7 }), { mode: 'invite-only', generationEnabled: true });
});

test('public pages link to privacy, terms and contact', () => {
  assert.match(app, /function legalLinks\(\)/);
  assert.match(app, /href="\/privacy\.html"/);
  assert.match(app, /href="\/terms\.html"/);
  assert.equal((app.match(/\$\{legalLinks\(\)\}/g) || []).length, 2, 'landing and auth footers');
});

test('no dead help button and no workflow-demo promise without a demo', () => {
  assert.doesNotMatch(app, /product guide will be available/);
  assert.doesNotMatch(app, /See the workflow in action/);
});

test('reset-password without a code shows an invalid-link state instead of a dead form', () => {
  assert.match(app, /isReset && !emailActionParams\(\)\.get\('oobCode'\) && !state\.auth\.session/);
  assert.match(app, /This reset link<br><em>is not valid/);
});

test('signed-out deep links go to sign in and remember the destination', () => {
  assert.deepEqual(decideAuthRoute('radar', null), { route: 'sign-in', redirectTo: 'radar' });
  assert.match(app, /state\.page = 'sign-in';\n    window\.history\.replaceState\(null, '', '#sign-in'\);/);
});

test('auth validation keeps the typed email and only stale errors are cleared', () => {
  assert.match(app, /state\.auth\.pendingEmail = email;\n    if \(!isPlausibleEmail\(email\)\)/);
  assert.match(app, /function clearStaleAuthFeedback/);
  assert.doesNotMatch(app, /requested !== 'verify-email'\) state\.auth\.feedback = null/);
});

test('sign-in does not demand the sign-up password length', () => {
  assert.match(app, /placeholder="\$\{isSignUp \? 'At least 8 characters' : 'Your password'\}"/);
  assert.match(app, /state\.page !== 'sign-up' && !password/);
});

test('auth errors are user-facing and specific', async () => {
  const { authErrorMessage } = await import(`data:text/javascript;base64,${Buffer.from(authSource).toString('base64')}`);
  assert.match(authErrorMessage({ code: 'auth/network-request-failed', message: 'Firebase: Error (auth/network-request-failed).' }), /connection/);
  assert.equal(authErrorMessage({ code: 'auth/invalid-email', message: 'x' }), 'Enter a valid email address.');
  // A message that merely mentions "password" is not a weak-password error.
  assert.doesNotMatch(authErrorMessage({ code: 'auth/internal-error', message: 'password reset backend failed' }), /8 characters/);
  assert.doesNotMatch(authErrorMessage({ code: 'auth/operation-not-allowed', message: '' }), /Firebase/);
  assert.match(authErrorMessage(new Error('Sign-in is temporarily unavailable. Please try again in a few minutes.')), /temporarily unavailable/);
});

test('public-facing copy never tells visitors to configure Firebase', () => {
  assert.doesNotMatch(app, /Add the Firebase web configuration|Check the Firebase Firestore rules/);
  assert.doesNotMatch(authSource, /Add the Firebase web configuration/);
});

test('every data-action="help" control has a handler', () => {
  if (/data-action="help"/.test(app)) assert.match(app, /querySelectorAll\('\[data-action="help"\]'\)\.forEach/);
});

test('a refused run (no access, daily limit, paused) is not recorded as a research failure', () => {
  assert.equal((app.match(/throw await refusedRequestError\(response,/g) || []).length, 5);
  assert.match(app, /if \(error\?\.refused\) \{\n      state\.researchRun = null;/);
  assert.match(app, /type === 'error' \? 7000 : 3200/);
});

test('research page offers to run research when nothing has been attempted, instead of claiming an outage', () => {
  assert.match(app, /if \(!\(research\.runs\?\.length\) && !research\.meta\?\.warnings\?\.length && !research\.meta\?\.lastAttemptedAt\) return researchNotRunPage\(research\);/);
  assert.match(app, /function researchNotRunPage[\s\S]*data-action="refresh-research"/);
});

test('source links only ever point at http(s) URLs', () => {
  assert.match(app, /href="\$\{escapeHtml\(safeExternalUrl\(actual\.url\)\)\}"/);
  const body = app.match(/function safeExternalUrl\(value\) \{[\s\S]*?\n\}/)[0];
  const safeExternalUrl = new Function(`${body}; return safeExternalUrl;`)();
  assert.equal(safeExternalUrl('javascript:alert(1)'), '#');
  assert.equal(safeExternalUrl('data:text/html,hi'), '#');
  assert.equal(safeExternalUrl('https://example.com/a'), 'https://example.com/a');
});
