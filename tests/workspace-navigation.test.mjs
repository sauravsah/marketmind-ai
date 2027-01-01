import {brandHasContent} from '../js/client/strategy-brand.js';
import {nextBriefStep} from "../js/client/launch.js";
import {researchNeedsReview} from "../js/research-readiness.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readWorkspaceNavigation,writeWorkspaceNavigation,workspaceNavigationLabel,applyWorkspaceNavigation,attachDesktopWorkspaceNavigation,firstWorkspaceAction} from '../js/client/workspace-navigation.js';
const app=readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../design.css',import.meta.url),'utf8');
test('workspace navigation hides only at desktop widths and its button restores focusability',()=>{
 const map=new Map();
 const storage=()=>({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)});
 const button={setAttribute(k,v){this[k]=v;}},classes=new Set();
 const shell={classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k);}}};
 assert.equal(readWorkspaceNavigation(storage),false);
 applyWorkspaceNavigation(shell,button,writeWorkspaceNavigation(storage,true));
 assert.equal(readWorkspaceNavigation(storage),true);assert.equal(button['aria-expanded'],'false');
 assert.equal(button['aria-label'],'Pin navigation open');assert.ok(classes.has('is-workspace-nav-hidden'));
 applyWorkspaceNavigation(shell,button,writeWorkspaceNavigation(storage,false));
 assert.equal(button['aria-expanded'],'true');assert.equal(button['aria-label'],'Collapse navigation');
 assert.equal(classes.size,0);
 assert.equal(readWorkspaceNavigation(()=>{throw Error();}),false);
 assert.equal(workspaceNavigationLabel(writeWorkspaceNavigation(()=>{throw Error();},true)),'Pin navigation open');
 assert.deepEqual([...map.keys()],['marketmind:workspace-navigation-hidden']);
 assert.match(css,/--workspace-nav-rail: 60px; --workspace-nav-current: var\(--sidebar-width\)/);
 assert.match(css,/is-workspace-nav-hidden:not\(\.is-workspace-nav-peek\) \{ --workspace-nav-current: var\(--workspace-nav-rail\)/);
 assert.match(css,/\.sidebar \{ width: var\(--workspace-nav-current\)/);
 assert.match(css,/\.main-content \{ min-width: 0; margin-left: var\(--workspace-nav-current\); width: calc\(100% - var\(--workspace-nav-current\)\)/);
 assert.match(css,/@media \(min-width: 761px\) and \(prefers-reduced-motion: no-preference\)/);
 assert.match(css,/@media \(max-width: 760px\)\s*\{\s*\.app-shell \.workspace-nav-toggle\s*\{ display: none/);
 assert.match(app,/aria-controls="sidebar" aria-expanded=/);
 assert.match(app,/aria-controls="workspace-nav-content" aria-expanded=.*aria-label=.*\$\{icon\('sidebarPanel', 18\)\}/);
 assert.match(app,/setMobileNavigation\(false, true\)/);
});
test('stage titles retain a full accessible status and locked stages stay disabled',()=>{
 assert.match(app,/aria-label="\$\{stage.label\}, \$\{stateLabel\}" title="\$\{stage.label\} · \$\{stateLabel\}"/);
 assert.match(app,/status.unlocked \? '' : 'disabled'/);
 assert.match(css,/\.side-nav \.side-link \.side-badge[^\n]*flex: 0 0 auto/);
 assert.match(css,/\.side-nav \.side-link \.side-label[^\n]*min-width: 0/);
});
test('empty workspace guides setup; saved work and in-progress briefs keep their own path',()=>{
 assert.equal(firstWorkspaceAction({}),'set-up-brand');
 assert.equal(firstWorkspaceAction({brand:{name:'Saved brand'}}),'start-brief');
 assert.equal(firstWorkspaceAction({workspace:{defaultMarket:'India'}}),'start-brief');
 assert.equal(firstWorkspaceAction({strategy:{idea:'Draft decision'},brand:{name:'Saved brand'}}),'resume-brief');
 assert.equal(firstWorkspaceAction({strategies:[{id:'saved'}]}),'existing');
 assert.match(app,/data-onboarding-open="questions">Set up my brand/);
 assert.match(app,/Explore example workspace \(no AI\)/);
 assert.match(app,/data-route="strategy">Start on my own/);
 assert.match(app,/<summary>See the workflow and setup options<\/summary>/);
 assert.match(app,/BRAND SETUP · \$\{step \+ 1\} OF 5/);
 assert.doesNotMatch(app,/if \(!state.onboarding && state.page === 'dashboard' && shouldOfferOnboarding/);
});

test('dashboard renders actual first-run choices and retains the populated recent strategy section',()=>{
 const source=app.slice(app.indexOf('function dashboardPage()'),app.indexOf('function strategyRow('));
 const helpers={
   brandHasContent,nextBriefStep,researchNeedsReview,firstWorkspaceAction,greeting:()=> 'Welcome',icon:()=>'',progressionRail:()=>'<div>Current step: Strategy</div>',
   researchStageStatus:()=> 'not-started',getAudienceReviewSummary:()=>({}),getRadarEligibleAudienceItems:()=>[],
   escapeHtml:String,shortIdea:x=>x,strategyRow:x=>'<p>'+x.idea+'</p>',emptyRecent:()=>'',initials:()=> 'MM',
 };
 const render=(state)=>Function('state',...Object.keys(helpers),source+'\nreturn dashboardPage();')(state,...Object.values(helpers));
 const blank={strategies:[],strategy:{},brand:{},workspace:{}};
 const fresh=render(blank);
 assert.equal((fresh.match(/class="button button-primary"/g)||[]).length,1);
 assert.match(fresh,/data-onboarding-open="questions">Set up my brand/);
 assert.match(fresh,/Current step: Strategy/);
 assert.match(fresh,/Explore example workspace \(no AI\)/);
 const draft=render({...blank,strategy:{idea:'Retain me'},brand:{name:'Existing'}});
 assert.match(draft,/Continue my first brief/);assert.doesNotMatch(draft,/data-new-strategy|data-onboarding-open="questions"/);
 const saved=render({...blank,strategies:[{id:'saved',idea:'Existing strategy'}],strategy:{id:'saved'},brand:{name:'Existing'}});
 assert.match(saved,/data-resume="strategy"/);
 assert.match(saved,/Recent strategies/);assert.match(saved,/<p>Existing strategy<\/p>/);assert.doesNotMatch(saved,/Set up my brand/);
});

test('collapsed icon rail peeks without persisting; click pins; touch ignores hover; Escape restores panel focus',()=>{
 const make=()=>({on:{},addEventListener(k,f){this.on[k]=f;},setAttribute(k,v){this[k]=v;}});
 const sidebar=make(),button=make(),panelLink={},mainLink={},changes=[];
 sidebar.contains=x=>x===button||x===panelLink;
 const classes=new Set();
 const shell={classList:{toggle(k,v){v?classes.add(k):classes.delete(k);}}};
 let focus=mainLink,mobile=false,timer=null;
 const schedule=(fn,ms)=>{assert.equal(ms,110);timer=fn;return 1;};
 const cancel=()=>{timer=null;};
 const flush=()=>{const cb=timer;timer=null;cb?.();};
 button.focus=()=>{focus=button;};
 attachDesktopWorkspaceNavigation({shell,sidebar,button,initialHidden:true,onChange:x=>changes.push(x),canHover:()=>!mobile,getFocus:()=>focus,schedule,cancel});
 assert.equal(button['aria-expanded'],'false');
 sidebar.on.pointerenter({pointerType:'touch'});
 assert.equal(button['aria-expanded'],'false');
 sidebar.on.pointerenter({pointerType:'mouse'});
 assert.ok(classes.has('is-workspace-nav-peek'));assert.ok(classes.has('is-workspace-nav-hidden'));
 assert.equal(button['aria-expanded'],'true');assert.deepEqual(changes,[]);
 sidebar.on.pointerleave({pointerType:'mouse'});
 assert.equal(button['aria-expanded'],'true','small exit grace keeps the panel stable');
 sidebar.on.pointerenter({pointerType:'mouse'});flush();
 assert.equal(button['aria-expanded'],'true','re-entry during the grace cancels close');
 sidebar.on.pointerleave({pointerType:'mouse'});flush();
 assert.equal(button['aria-expanded'],'false');
 sidebar.on.pointerenter({pointerType:'mouse'});focus=panelLink;
 sidebar.on.pointerleave({pointerType:'mouse'});
 assert.equal(button['aria-expanded'],'true','focus within the temporary panel keeps it available');
 sidebar.on.keydown({key:'Escape',preventDefault(){}});
 assert.equal(focus,button);assert.equal(button['aria-expanded'],'false');assert.deepEqual(changes,[]);
 sidebar.on.pointerenter({pointerType:'mouse'});button.on.click();
 assert.equal(button['aria-expanded'],'true');assert.ok(!classes.has('is-workspace-nav-hidden'));assert.deepEqual(changes,[false]);
 button.on.click();assert.equal(button['aria-expanded'],'false');assert.deepEqual(changes,[false,true]);
 focus=mainLink;sidebar.on.pointerleave({pointerType:'mouse'});mobile=true;sidebar.on.pointerenter({pointerType:'mouse'});
 assert.equal(button['aria-expanded'],'false');
 mobile=false;sidebar.on.pointerenter({pointerType:'mouse'});sidebar.on.keydown({key:'Escape',preventDefault(){}});
 assert.equal(focus,mainLink);assert.equal(button['aria-expanded'],'false');
});


test('workspace logo remains visible in slim rail without the long tagline or an oversized toggle',()=>{
 const header=app.slice(app.indexOf('<div class="workspace-sidebar-heading">'),app.indexOf('<div class="workspace-nav-content"'));
 assert.match(header,/brand-mark/);assert.match(header,/MarketMind/);assert.doesNotMatch(header,/MARKETING INTELLIGENCE/);
 assert.match(css,/workspace-sidebar-heading \.brand-mark \{ flex: 0 0 28px/);
 assert.match(css,/workspace-nav-toggle \{[^}]*width: 30px; height: 30px/);
 assert.match(css,/is-workspace-nav-hidden:not\(\.is-workspace-nav-peek\) \.workspace-sidebar-brand \{ display: none/);
 assert.doesNotMatch(css,/is-workspace-nav-hidden:not\(\.is-workspace-nav-peek\) \.workspace-sidebar-heading[^{}]*\.brand-mark/);
 assert.match(css,/\.workspace-nav-content \.workspace-switcher \{ margin-top: 0/);
});
