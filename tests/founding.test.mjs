import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../scripts/founding-50.mjs';
import {foundingBenefit,memberKey} from '../server/founding.mjs';
const cutoff='2025-01-01T00:00:00+05:30';
const rows=Array.from({length:51},(_,i)=>({uid:'test-'+i,createdAt:Date.parse(cutoff)+i}));
test('reviewed accounts are ranked by signup time with a hard cap',async()=>{
 const keys=await prepare([...rows,{uid:'before',createdAt:Date.parse(cutoff)-1}].reverse(),cutoff);
 const env={MM_FOUNDING_50:keys};
 const lookup=uid=>foundingBenefit(env,{uid,emailVerified:true});
 assert.equal(keys.split(',').length,50);
 assert.equal(keys.includes('test-'),false);
 assert.deepEqual(await lookup('test-0'),{number:1,discountPercent:50,paidMonths:3,earlyAccess:true,priorityFeedback:true});
 assert.equal((await lookup('test-49')).number,50);
 assert.equal(await lookup('test-50'),null);
 assert.equal(await lookup('before'),null);
 assert.equal(await foundingBenefit(env,{uid:'test-0',emailVerified:false}),null);
 assert.equal(await prepare(rows,cutoff,keys),keys);
});
test('invalid batches and changing existing numbers are rejected',async()=>{
 const key=await memberKey('test-1');
 await assert.rejects(prepare(rows,cutoff,key));
 await assert.rejects(prepare([rows[0],rows[0]],cutoff));
 await assert.rejects(prepare([{...rows[0],email:'private'}],cutoff));
 await assert.rejects(prepare(rows,'2025-01-01'));
 for(const value of ['',key+','+key,'broken'])assert.equal(await foundingBenefit({MM_FOUNDING_50:value},{uid:'test-1',emailVerified:true}),null);
});

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as onboarding from '../js/onboarding.js';
const source=readFileSync('js/app.js','utf8');
test('public demo counts one finish and opens signup only on request',()=>{
 const events=[];
 let click;
 const dialog={addEventListener:(name,fn)=>{if(name==='click')click=fn},querySelector:()=>({focus(){}}),setAttribute(){},showModal(){},close(){}};
 const context={...onboarding,document:{body:{append(){}},createElement:()=>dialog},window:{marketmindTrack:n=>events.push(n)},sampleOverlay:({sample})=>sample.stage,navigate:n=>events.push(n)};
 runInNewContext(source.slice(source.indexOf('function openPublicDemo()'),source.indexOf('function attachPublicEvents()'))+'\nopenPublicDemo()',context);
 for(const name of ['signup','next','back','next','next','claim','next','opp','next','back','next','signup'])click({target:{closest:()=>({dataset:{onboardingAction:'sample-'+name,index:'0',decision:'approved'}})}});
 assert.deepEqual(events,['Demo opened','Demo research viewed','Demo audience viewed','Demo radar viewed','Demo completed','Demo signup clicked','sign-up']);
});
test('stale membership responses cannot display a badge on another account',async()=>{
 const target={hidden:true,isConnected:true,querySelector(){return this}};
 const context={document:{querySelector:()=>target},authenticatedFetch:async()=>({ok:true,json:async()=>({founding:{number:7}})})};
 runInNewContext(source.slice(source.indexOf('let memberRequest='),source.indexOf("document.addEventListener('visibilitychange'")),context);
 const pending=context.showMembership();
 runInNewContext('memberRequest=null',context);
 await pending;
 assert.equal(target.hidden,true);
 await context.showMembership();
 assert.equal(target.hidden,false);
 assert.match(target.textContent,/#07/);
});
