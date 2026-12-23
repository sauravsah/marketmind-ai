import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../js/app.js', import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../design.css',import.meta.url),'utf8');
const section=source.slice(source.indexOf('function preLoginBrandVoice()'),source.indexOf('function authPage(route)'));
const render=Function(section+';return preLoginBrandVoice();');
test('pre-login voice sample is local, clearly fictional, with three distinct radio options',()=>{
 const html=render(); assert.match(html,/Fictional running brand/);assert.match(html,/Fixed examples, not live AI/);
 const choices=[...html.matchAll(/type="radio" id="([^"]+)" name="auth-voice-tone"([^>]*)>/g)];
 assert.equal(choices.length,3);assert.equal(choices.filter(x=>x[2].includes('checked')).length,1);
 for(const c of choices) assert.ok(html.includes('for="'+c[1]+'"'));
 assert.equal([...html.matchAll(/class="auth-voice-copy /g)].length,3);
 assert.doesNotMatch(section,/fetch\(|localStorage|sessionStorage|firebase|\/api\/|type="password"/);
});
test('pre-login voice sample precedes independent auth credentials and has accessible CSS controls',()=>{
 assert.equal((source.match(/\$\{preLoginBrandVoice\(\)\}/g)||[]).length,1);
 assert.match(source,/auth-voice-intro[\s\S]*?\$\{preLoginBrandVoice\(\)\}[\s\S]*?\$\{content\}<\/main>/);
 assert.match(css,/\.auth-voice-choices input:focus-visible\+label/);
 for(const choice of ['bold','friendly','professional']) assert.ok(css.includes('#auth-voice-'+choice+':checked~.auth-voice-result .auth-voice-'+choice));
});
test('only first-time signup includes Brand Voice, returning login is centered and short screens can scroll',()=>{
 assert.match(source,/const isSignIn = route === 'sign-in';\s*const hasVoiceDemo = isSignUp;/);
 assert.match(source,/hasVoiceDemo \? ' auth-layout-voice' : isSignIn \? ' auth-layout-signin'/);
 assert.match(source,/preLoginBrandVoice\(\)\}<\/div>` : isSignIn \? '' : `<div class="auth-aside"/);
 assert.ok(css.includes('.auth-layout.auth-layout-signin{grid-template-columns:minmax(0,460px)'));
 assert.doesNotMatch(css.slice(css.indexOf('/* Signup discovery'), css.indexOf('/* Workspace and tablet refinement')),/overflow\s*:\s*hidden|height\s*:\s*100vh/);
});
