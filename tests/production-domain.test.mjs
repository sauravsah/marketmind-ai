import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {landingV4Body} from '../js/landing-v4.js';
const read=name=>readFileSync(name,'utf8');
const host='marketmindai.site';
test('public discovery and preview URLs agree',()=>{
 const map=read('sitemap.xml');
 assert.ok(read('robots.txt').includes('https://'+host+'/sitemap.xml'));
 for(const path of ['','privacy.html','terms.html']){
   const url='https://'+host+'/'+path;
   assert.ok(read(path||'index.html').includes('rel="canonical" href="'+url+'"'));
   assert.ok(map.includes('<loc>'+url+'</loc>'));
 }
 assert.equal(read('index.html').split('https://'+host+'/marketmind-social-v3.png').length,3);
});
test('live beta explains the shared cap without advertising generation when paused',()=>{
 const html=enabled=>landingV4Body(()=>'',{compact:true,generationEnabled:enabled,dailyLimit:4});
 assert.match(html(true),/Up to 4 runs per account/);
 assert.doesNotMatch(html(false),/Start live research|Up to 4 runs/);
});
test('analytics skips previews, private email actions and privacy opt-outs',()=>{
 function count({hostname=host,search='',hash='',blocked=false,navigator={}}={}){
   const scripts=[],store=new Map();
   const ctx={location:{hostname,search,hash,pathname:'/'},URLSearchParams,navigator,
    sessionStorage:{getItem:k=>store.get(k),setItem(k,v){if(blocked)throw Error();store.set(k,v)}},
    history:{replaceState(){ctx.location.search=''}},
    document:{head:{appendChild:s=>scripts.push(s)},createElement:()=>({setAttribute(){}})}};
   ctx.window=ctx;
   for(const name of ['email-action-stash','analytics'])runInNewContext(read('js/boot/'+name+'.js'),ctx);
   return scripts.length;
 }
 assert.equal(count(),2);
 for(const opts of [{hostname:'preview.vercel.app'},{search:'?mode=verifyEmail&oobCode=test'},{search:'?oobCode=test',blocked:true},{hash:'#reset-password?oobCode=test'},{navigator:{globalPrivacyControl:true}}])assert.equal(count(opts),0);
});
test('large social card matches the published PNG and has accessible copy',()=>{
 const html=read('index.html');
 const png=readFileSync('marketmind-social-v3.png');
 assert.equal(png.toString('ascii',1,4),'PNG');
 for(const [field,offset] of [['width',16],['height',20]]){
   assert.ok(html.includes('property="og:image:'+field+'" content="'+png.readUInt32BE(offset)+'"'));
 }
 assert.match(html,/name="twitter:card" content="summary_large_image"/);
 for(const prefix of ['og','twitter']){
   assert.ok(html.includes(prefix+':image:alt" content="MarketMind AI — Turn market signals into campaign strategy."'));
 }
});
test('Umami queues only known event names and tolerates a blocked tracker',()=>{
 const scripts=[],events=[];
 const ctx={location:{hostname:host,search:''},URLSearchParams,navigator:{},
   sessionStorage:{getItem:()=>null},
   document:{head:{appendChild:s=>scripts.push(s)},createElement:()=>({setAttribute(){}})}};
 ctx.window=ctx;
 runInNewContext(read('js/boot/analytics.js'),ctx);
 const script=scripts.at(-1);
 ctx.marketmindTrack('Demo opened',{email:'private'});
 ctx.marketmindTrack('unknown');
 ctx.umami={track:(...args)=>events.push(args)};
 assert.equal(events.length,0);
 script.onload();
 ctx.marketmindTrack('Account created','private');
 assert.deepEqual(events,[['Demo opened'],['Account created']]);
 ctx.umami.track=()=>{throw Error('offline')};
 assert.doesNotThrow(()=>ctx.marketmindTrack('Campaign ready'));
 script.onerror();
 assert.doesNotThrow(()=>ctx.marketmindTrack('Feedback sent'));
});
