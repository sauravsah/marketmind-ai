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
 assert.equal(new Set(urls).size,5);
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
