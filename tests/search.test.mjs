import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guideMarkup,landingV4Body} from '../js/landing-v4.js';
import {isPublicStaticPath} from '../server/static-files.mjs';
const read=p=>readFileSync(p,'utf8');
test('Public search content is visible before and after app startup',()=>{
 const source=read('index.html'),live=landingV4Body(()=>'',{mode:'public',compact:true,generationEnabled:true,dailyLimit:4,sharedLimit:8});
 for(const page of [source,live]){
   assert.ok(page.includes(guideMarkup()));
   assert.equal(page.match(/<h1\b/g).length,1);
   assert.match(page,/schema.org\/WebApplication/);
   for(const guide of ['campaign-brief-template','coffee-launch-example'])assert.ok(page.includes('href="/'+guide+'.html"'));
 }
});
test('Every sitemap destination is public, canonical, unique and internally linked',()=>{
 const base='https://marketmindai.site/';
 const urls=Array.from(read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g),m=>m[1]);
 assert.equal(new Set(urls).size,14);
 const titles=new Set();
 for(const url of urls){
   assert.ok(url.startsWith(base));
   const file=url.slice(base.length)||'index.html';
   assert.ok(isPublicStaticPath(file));
   const html=read(file);
   assert.ok(html.includes('rel="canonical" href="'+url+'"'));
   assert.doesNotMatch(html,/noindex/i);
   titles.add(html.match(/<title>(.+)<\/title>/)[1]);
   for(const [,href] of html.matchAll(/<a [^>]*href="(\/[^"]*)"/g))assert.ok(urls.includes(base+href.slice(1).split('#')[0]),href);
 }
 assert.equal(titles.size,urls.length);
});

import {runInNewContext} from 'node:vm';
test('AI referral labels are fixed and respect privacy settings',()=>{
 function visit(referrer,search='',navigator={}){
  const events=[],scripts=[];
  const ctx={location:{hostname:'marketmindai.site',search},URLSearchParams,URL,navigator,
   sessionStorage:{getItem:()=>null},document:{referrer,head:{appendChild:s=>scripts.push(s)},createElement:()=>({setAttribute(){}})}};
  ctx.window=ctx;
  runInNewContext(read('js/boot/analytics.js'),ctx);
  ctx.umami={track:(...args)=>events.push(args)};
  scripts.at(-1)?.onload();
  return events;
 }
 assert.deepEqual(visit('https://chatgpt.com/c/private','?utm_source=claude.ai'),[['AI referral - ChatGPT']]);
 assert.deepEqual(visit('','?utm_source=perplexity.ai'),[['AI referral - Perplexity']]);
 assert.deepEqual(visit('https://chatgpt.com.example.org/'),[]);
 assert.deepEqual(visit('https://claude.ai/','',{doNotTrack:'1'}),[]);
 assert.deepEqual(visit('https://gemini.google.com/','?oobCode=test'),[]);
});
test('Every article is linked from the public homepage within two clicks',()=>{
 const urls=new Set(['/']);
 for(let depth=0;depth<2;depth++)for(const path of [...urls]){
  const html=read(path==='/'?'index.html':path.slice(1));
  for(const m of html.matchAll(/<a [^>]*href="(\/[a-z-]+\.html)"/g))urls.add(m[1]);
 }
 for(const m of read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)){
  const path=new URL(m[1]).pathname;
  if(!['/privacy.html','/terms.html'].includes(path))assert.ok(urls.has(path),path);
 }
});
