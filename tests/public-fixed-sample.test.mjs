import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {landingV4Body} from '../js/landing-v4.js';
const html=landingV4Body(()=>'');
const start=html.indexOf('<section class="v4-fixed-demo"');
const sample=html.slice(start,html.indexOf('</section>',start)+10);
test('landing offers a no-credit and no-account public evidence sample',()=>{
 assert.match(html,/data-scroll-to="sample-strategy" data-magnetic>Read the survey example/);
 assert.match(sample,/id="sample-strategy"/);assert.match(sample,/no live generation/);
 assert.match(sample,/No account required/);
 assert.match(html,/This sample does not run live AI/);
 assert.doesNotMatch(html,/Start free/);
 assert.doesNotMatch(sample,/<form|<input|\/api\/|checkout|<button/i);
});
test('observed survey and unranked hypothesis are visibly separate and attributed',()=>{
 assert.match(sample,/Observed in the survey sample/);assert.match(sample,/105 of 199/);
 assert.match(sample,/not establish market share or demand/);
 assert.match(sample,/Hypothesis, not a finding/);assert.match(sample,/might help/);
 assert.match(sample,/best-trekking-shoes-india-2025/);assert.match(sample,/choosing-trekking-shoes/);
 assert.match(sample,/<summary>Show the test plan<\/summary>/);assert.match(sample,/time to shortlist/);
});
test('sample disclosure animation is limited to people who did not request reduced motion',()=>{
 const styles=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
 assert.match(styles,/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.v4-fixed-demo-plan\[open\]/);
});

test('sample heading stays in flow despite the later animated heading stylesheet',()=>{
 const styles=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
 const design=readFileSync(new URL('../design.css',import.meta.url),'utf8');
 const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.ok(index.indexOf('href="/styles.css"')<index.indexOf('href="/design.css"'));
 assert.match(design,/\.v4-h2\s*\{[^}]*margin:\s*0 0 -40px/);
 assert.match(styles,/\.v4-fixed-demo-title\s*\{\s*display: grid; gap: \.75rem;/);
 const title=styles.match(/\.v4-fixed-demo-title > \.v4-h2\s*\{([^}]+)\}/)[1];
 assert.match(title,/position: static; transform: none; margin: 0;/);
 assert.match(title,/font-size: clamp\(1\.625rem, 4vw, 3\.5rem\); line-height: 1\.12; overflow-wrap: anywhere;/);
 assert.match(styles,/\.v4-fixed-demo-title > p\s*\{\s*position: static; transform: none; margin: 0; line-height: 1\.55;/);
});

test('paused access appears before the landing signup action and clears when enabled', () => {
  const paused = landingV4Body(() => '', {generationEnabled:false});
  assert.match(paused.split('Create a workspace')[0], /Live AI is paused/);
  assert.doesNotMatch(landingV4Body(() => '', {generationEnabled:true}), /Live AI is paused/);
});
