import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldShowWelcomeTour} from '../js/client/workspace-navigation.js';
import {createDefaultBrandProfile,createDefaultStrategy} from '../js/models.js';
import {readFileSync} from 'node:fs';
const ready={page:'dashboard',cloud:{status:'ready'},migration:{status:'ready'},auth:{status:'signed-in'},brand:createDefaultBrandProfile(),workspace:{},strategy:createDefaultStrategy(),strategies:[],onboarding:null,record:null,welcomeOffered:false};
test('tour only auto-opens for a fresh synced account',()=>{
 assert.equal(shouldShowWelcomeTour(ready),true);
 for(const patch of [{record:{path:'own'}},{welcomeOffered:true},{onboarding:{}},{strategies:[{}]},{page:'strategy'},{cloud:{status:'loading'}},{migration:{status:'pending'}},{auth:{status:'signed-in-unverified'}},{brand:{name:'A'}},{brand:{...ready.brand,voice:{...ready.brand.voice,tone:'Premium & Minimal'}}},{workspace:{workspaceName:'A'}},{workspace:{defaultPlatform:'X'}},{strategy:{idea:'draft'}},{strategy:{audience:'A'}},{strategy:{platforms:['X']}},{strategy:{audienceScope:{ageRange:'18-24'}}}]) assert.equal(shouldShowWelcomeTour({...ready,...patch}),false,JSON.stringify(patch));
});
test('guide reuses existing setup choices and includes skip, sample safety, account reset and modal focus',()=>{
 const s=readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
 const modal=s.slice(s.indexOf('function onboardingModal'),s.indexOf('function onboardingChip'));
 for(const text of ['Brand Voice','Market Intelligence','Opportunity Radar','Campaign Strategy','choice-questions','choice-sample','choice-own','Live generation is currently off'])assert.ok(modal.includes(text),text);
 assert.match(s,/storage\.setAccount\(userId\);\s*state\.onboarding = null;\s*state\.welcomeOffered = false;/);
 assert.match(s,/shouldShowWelcomeTour\(\{\.\.\.state, record: storage\.getOnboarding\(\)\}\)/);
 assert.match(s,/el\.inert = true/);
});
