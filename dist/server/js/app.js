import { usageLabel, briefText, attachExports, nextBriefStep } from './client/launch.js';
import {radarEvidenceStep} from './radar-evidence-step.js';
import { safeSourceUrl } from './safe-source-url.js';
import { researchNeedsReview, researchReadinessIssues, researchSourceOnly, compactResearchNeedsAudienceEvidence } from './research-readiness.js';
import {readWorkspaceNavigation,writeWorkspaceNavigation,workspaceNavigationLabel,attachDesktopWorkspaceNavigation,firstWorkspaceAction,shouldShowWelcomeTour} from './client/workspace-navigation.js';
import {
  AUDIENCE_DEPTH_OPTIONS,
  CAMPAIGN_OBJECTIVES,
  CAMPAIGN_PLATFORMS,
  CAMPAIGN_SCALES,
  OPPORTUNITY_LENS_OPTIONS,
  PURCHASE_RELATIONSHIPS,
  PERSONALITY_OPTIONS,
  RESEARCH_DEPTH_OPTIONS,
  RESEARCH_FILTERS,
  TONE_OPTIONS,
  createEmptyResearch,
  createEmptyOpportunityRadar,
  createEmptyCampaignStrategy,
  createDefaultBrandProfile,
  createDefaultStrategy,
} from './models.js';
import { buildStrategyContext } from './client/context.js';
import { assessIntelligence, campaignFreshness, journeyStageReview, researchIsStale, researchStageStatus } from './client/intelligence.js';
import { applyCampaignOverrides, campaignSectionHasContent, regenerateConfirmCopy } from './client/campaign.js';
import { storage } from './storage.js';
import { collectStrategyBrief } from './strategy-brief.js';
import { authService, authErrorMessage, authenticatedFetch, describeEmailActionError, emailActionParams, getRuntimeAccess } from './auth.js';
import { signUpAccessNote } from './client/access-copy.js';
import { landingV4Body } from './landing-v4.js';
import { createWorkspaceRepository, summarizeMigration } from './repository.js';
import { readInitialCloudWorkspace } from './client/initial-workspace.js';
import { decideAuthRoute, isProtectedRoute, isVerifiedUser, routeFromHash as mapHashRoute, PUBLIC_ROUTES } from './auth-routes.js';
import {
  ONBOARDING_CATEGORIES,
  ONBOARDING_OBJECTIVES,
  ONBOARDING_AUDIENCE_TYPES,
  ONBOARDING_MARKETS,
  SAMPLE_STAGE_NAMES,
  SAMPLE_BRIEF,
  SAMPLE_SIGNALS,
  SAMPLE_CLAIMS,
  SAMPLE_OPPORTUNITIES,
  SAMPLE_CAMPAIGN,
  buildOnboardingPrefill,
  buildQuestionStarters,
  createOnboardingSession,
  createSampleSession,
  mapOnboardingObjective,
  onboardingStepReady,
  sampleStageUnlocked,
} from './onboarding.js';
import { appendResearchRun, countResearchSignals, researchRunIsCurrent } from './research-history.js';
import {
  brandHasContent,
  brandPinStatus,
  brandRunGate,
  pinBrandToStrategy,
  resolveStrategyBrand,
  sortStrategiesForHistory,
  strategyBrandLabel,
  strategyStageIcon,
  strategyStageLabel,
  strategyUpdatedAt,
} from './client/strategy-brand.js';
import {
  AUDIENCE_ITEM_KEYS,
  applyAudienceClaimReview,
  ensureAudienceClaimMetadata,
  ensureAudienceReviewProfile,
  getAudienceReviewSummary,
  getRadarEligibleAudienceItems,
  mergeAudienceReviewState,
} from './audience-review.js';

function routeFromHash() {
  // The live query has already been stripped of Firebase action parameters
  // for token hygiene; emailActionParams() checks the sessionStorage stash.
  const queryMode = emailActionParams().get('mode');
  if (queryMode === 'resetPassword') return 'reset-password';
  if (queryMode === 'verifyEmail') return 'verify-email';
  return mapHashRoute(window.location.hash);
}

const WORKSPACE_ROUTES = new Set(['dashboard', 'strategy', 'research', 'audience', 'radar', 'campaigns', 'history', 'brand', 'workspace']);
const PAGE_LABELS = { dashboard: 'Dashboard', strategy: 'New Strategy', research: 'Market Intelligence', audience: 'Audience Intelligence', radar: 'Opportunity Radar', campaigns: 'Campaign Strategy', history: 'Strategy History', brand: 'Brand Voice', workspace: 'Workspace' };

const state = {
  page: routeFromHash(),
  brand: storage.getBrand(createDefaultBrandProfile()),
  strategies: storage.getStrategies(),
  workspace: storage.getWorkspace(),
  strategy: createDefaultStrategy(),
  researchFilter: 'all',
  audienceReviewFilter: 'all',
  audienceEditingClaimId: null,
  audienceValidationClaimId: null,
  selectedSource: null,
  researchRun: null,
  audienceRun: null,
  opportunityRun: null,
  evidenceOnlyRadarId: null,
  campaignRun: null,
  campaignEditorOpen: false,
  compareTerritoryIds: [],
  openOpportunityId: null,
  compareOpportunityIds: [],
  auth: { status: 'loading', configured: null, session: null, user: null, error: null, redirectTo: null, feedback: null, pendingEmail: '', actionError: null },
  onboarding: null,
  welcomeOffered: false,
  cloud: { status: 'idle', repository: null, error: null, userId: null },
  migration: { status: 'idle', summary: null, error: null },
  deleteAccount: { open: false, working: false, error: null },
  betaFeedback: { open: false, sending: false, error: null },
  accessRequest: { open: false, sending: false, sent: false, error: null },
};

const activeRequests = new Map();
let usage=null, usageAt=0, usageSeq=0;
let resetTimer;
let memberRequest=null;
async function showMembership(){
  const target=document.querySelector('[data-founding]');
  if(!target)return;
  const pending=memberRequest ??= authenticatedFetch('/api/usage?membership=1',{cache:'no-store'})
    .then(response=>response.ok?response.json():null).catch(()=>null);
  const data=await pending;
  if(pending!==memberRequest || !target.isConnected)return;
  if(!data){memberRequest=null;return}
  const member=data.founding;
  if(!Number.isInteger(member?.number)||member.number<1||member.number>50)return;
  target.querySelector('summary').textContent='★ Founding 50 · Member #'+String(member.number).padStart(2,'0');
  target.hidden=false;
}
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')updateMeter();
});
let starter='';
async function updateMeter(force=false){
  const meter=document.querySelector('[data-usage]');
  if(!meter)return;
  const label=()=>usageLabel(usage,getRuntimeAccess()?.dailyLimit);
  meter.textContent=label();
  if(!force && Date.now()-usageAt<30000 && (!usage || usage.resetAt>Date.now()))return;
  usageAt=Date.now();
  const seq=++usageSeq;
  try{
    const res=await authenticatedFetch('/api/usage',{cache:'no-store'});
    const value=res.ok?await res.json():null;
    if(seq!==usageSeq)return;
    usage=value;
    clearTimeout(resetTimer);
    const delay=Number(value?.resetAt)-Date.now();
    if(delay>0 && delay<90000000)resetTimer=setTimeout(()=>updateMeter(true),delay+1200);
  }catch{if(seq!==usageSeq)return;usage=null}
  const target=document.querySelector('[data-usage]');
  if(target)target.textContent=label();
}

function beginRequest(key) {
  activeRequests.get(key)?.abort();
  const controller = new AbortController();
  controller.account = storage.capture();
  controller.strategyId = state.strategy?.id;
  activeRequests.set(key, controller);
  return controller;
}

function isCurrentRequest(controller) {
  return !controller.signal.aborted && storage.isCurrent(controller.account) && controller.strategyId === state.strategy?.id;
}

function finishRequest(key, controller) {
  if (activeRequests.get(key) === controller) { activeRequests.delete(key); if(isCurrentRequest(controller)) updateMeter(true); }
}

function abortActiveRequests() {
  const runStateByRequest = {
    research: 'researchRun',
    audience: 'audienceRun',
    radar: 'opportunityRun',
    campaigns: 'campaignRun',
  };
  activeRequests.forEach((controller, key) => {
    controller.abort();
    if (runStateByRequest[key]) state[runStateByRequest[key]] = null;
  });
  activeRequests.clear();
}

function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

const root = document.querySelector('#app');

if (state.page === 'research' || state.page === 'audience' || state.page === 'radar' || state.page === 'campaigns') {
  const savedStrategy = state.strategies.find((strategy) => strategy.campaignStrategy || strategy.opportunityRadar || strategy.audienceInsights || strategy.research) || state.strategies[0];
  if (savedStrategy) state.strategy = { ...state.strategy, ...normalizeStrategyAudience(savedStrategy) };
}

const icons = {
  grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  sparkles: '<path d="m12 3-1.3 5.7L5 10l5.7 1.3L12 17l1.3-5.7L19 10l-5.7-1.3L12 3Z"/><path d="m5 16-.6 2.4L2 19l2.4.6L5 22l.6-2.4L8 19l-2.4-.6L5 16ZM19 2l-.5 1.5L17 4l1.5.5L19 6l.5-1.5L21 4l-1.5-.5L19 2Z"/>',
  radar: '<circle cx="12" cy="12" r="8.5"/><path d="M12 12 18 6M12 3.5V2M20.5 12H22M12 20.5V22M3.5 12H2"/><circle cx="12" cy="12" r="1.3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  message: '<path d="M20 11.5a7.5 7.5 0 0 1-7.8 7.5 8.7 8.7 0 0 1-3.5-.7L4 20l1.7-4.2A7.3 7.3 0 0 1 4.5 11c.5-3.8 3.7-6.5 7.7-6.5A7.5 7.5 0 0 1 20 11.5Z"/><path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01"/>',
  settings: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="m19.4 15 .1.1a2 2 0 1 1-2.8 2.8l-.1-.1a2 2 0 0 0-3.4 1.4v.3a2 2 0 1 1-4 0v-.2A2 2 0 0 0 5.8 18l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A2 2 0 0 0 1.6 12a2 2 0 1 1 0-4h.2A2 2 0 0 0 3 4.6l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A2 2 0 0 0 9.2 0h.3a2 2 0 1 1 4 0v.2A2 2 0 0 0 17 1.8l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A2 2 0 0 0 21.2 8h.2a2 2 0 1 1 0 4h-.2a2 2 0 0 0-1.8 3Z" transform="translate(.4 1.7) scale(.8)"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21V5.5Z"/><path d="M4 5.5V21M8 7h8M8 11h8"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  sidebarPanel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16m5-11-3 3 3 3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 5v6h-6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
  alert: '<path d="M12 4 2.5 20h19L12 4Z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>',
  moon: '<path d="M20.5 14.7A8.5 8.5 0 0 1 9.3 3.5 8.5 8.5 0 1 0 20.5 14.7Z"/>',
};

function icon(name, size = 18) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
}

const THEME_STORAGE_KEY = 'marketmind.theme';

function readThemePreference() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch { /* Private browsing or storage restrictions should not block rendering. */ }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function updateThemeControls() {
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  document.querySelectorAll('[data-action="toggle-theme"]').forEach((button) => {
    button.setAttribute('aria-label', `Switch to ${nextTheme} mode`);
    button.setAttribute('aria-pressed', String(theme === 'light'));
    button.dataset.theme = theme;
    const label = button.querySelector('[data-theme-label]');
    if (label) label.textContent = `${nextTheme === 'light' ? 'Light' : 'Dark'} mode`;
    const iconTarget = button.querySelector('[data-theme-icon]');
    if (iconTarget) iconTarget.innerHTML = icon(nextTheme === 'light' ? 'sun' : 'moon', 15);
  });
}

function applyTheme(theme, persist = true) {
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = nextTheme;
  document.documentElement.style.colorScheme = nextTheme;
  if (persist) {
    try { window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme); } catch { /* Keep the theme for this page when storage is unavailable. */ }
  }
  updateThemeControls();
}

function themeToggleMarkup() {
  return `<button class="theme-toggle" type="button" data-action="toggle-theme" aria-label="Switch to light mode" aria-pressed="false"><span class="theme-toggle-icon" data-theme-icon>${icon('sun', 15)}</span><span data-theme-label>Light mode</span></button>`;
}

applyTheme(readThemePreference(), false);

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

// Model output sometimes carries internal citation tokens like "(source-szp8ew)"
// in the statement text. Citations render separately as source chips mapped from
// sourceIds, so display strips the raw tokens without touching the stored claim
// Token separators accept ASCII hyphen and the Unicode dashes models emit (U+2010-2015, U+2212).
// or its sourceIds mapping. Display-only - saved output is never mutated.
const SOURCE_TOKEN_RUN = /\s*\(\s*source[-‐-―−][a-z0-9]+(?:\s*[,;]\s*source[-‐-―−][a-z0-9]+)*\s*\)/gi;
function stripSourceTokens(value = '') {
  return String(value).replace(SOURCE_TOKEN_RUN, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function initials(name = '') {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'MM';
}

function formatDate(date) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date));
}

function sanitizeProductCopy(markup) {
  return markup
    .replaceAll('Configure an AI provider to turn the collected evidence into a grounded market view.', 'MarketMind is temporarily unable to complete this analysis. Please try again.')
    .replaceAll('AI synthesis is not configured. Evidence is shown without invented conclusions.', 'MarketMind is temporarily unable to complete this analysis. Please try again.')
    .replaceAll('Live evidence is available, but an AI provider has not synthesized it into signals yet.', 'MarketMind is temporarily unable to complete this analysis. Please try again.')
    .replaceAll('The provider returned no excerpt for this source.', 'No excerpt was available for this source.')
    .replaceAll('No creative territories are available yet. Regenerate this section when an AI provider is connected.', 'No creative territories are available yet. Try again when strategy generation is available.');
}

const CONTACT_URL = 'mailto:sauravsahbrj@gmail.com';

function legalLinks() {
  return `<nav class="public-footer-links" aria-label="Legal"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="${CONTACT_URL}" target="_blank" rel="noopener">Contact</a></nav>`;
}

function loadingPage() {
  return `<div class="public-loading"><div class="brand-lockup"><div class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">MarketMind</div><div class="brand-caption">MARKETING INTELLIGENCE</div></div></div><p role="status">Preparing your workspace…</p><progress aria-label="Opening workspace"></progress></div>`;
}

function publicHeader() {
  const links = '<a href="#how-it-works" data-scroll-to="how-it-works">How it works</a><a href="#capabilities" data-scroll-to="capabilities">Capabilities</a><a href="#evidence" data-scroll-to="evidence">Evidence</a><a href="#pricing" data-scroll-to="pricing">Pricing</a>';
  return `<header class="public-header lx-header" data-lx-header><a class="public-brand" href="#landing" data-route="landing" aria-label="MarketMind home"><span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span><span><strong>MarketMind</strong><small>MARKETING INTELLIGENCE</small></span></a><nav class="public-nav" aria-label="Public navigation">${links}</nav><div class="public-actions"><div class="public-theme-toggle">${themeToggleMarkup()}</div><button class="button button-ghost" type="button" data-route="sign-in">Sign in</button><button class="button button-primary" type="button" data-route="sign-up" data-magnetic>Get started ${icon('arrow', 15)}</button></div><button class="public-nav-toggle" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="public-mobile-nav" data-action="toggle-public-nav"><span></span><span></span><span></span></button><div class="public-nav-panel" id="public-mobile-nav" aria-label="Mobile navigation">${links}<button class="button button-ghost" type="button" data-route="sign-in">Sign in</button></div></header>`;
}

function landingPage() {
  return `<div class="public-page landing-page lx lx4"><a class="skip-link" href="#main-content" data-skip-link>Skip to content</a><div class="lx-progress" aria-hidden="true"><span></span></div><div class="lx-grain" aria-hidden="true"></div>${publicHeader()}<main id="main-content" tabindex="-1">${landingV4Body(icon, getRuntimeAccess())}</main><footer class="public-footer lx-footer"><span class="lx-footer-brand">MarketMind AI</span><span>Marketing intelligence for what comes next.</span><span>© ${new Date().getFullYear()}</span>${legalLinks()}</footer></div>`;
}

function preLoginBrandVoice() {
  const samples = [['bold','Bold','Own your first 5K. Rally your crew, lace up, and make the start line yours.'],['friendly','Friendly','Your first 5K feels easier with friends. Pick a buddy and take that first step together.'],['professional','Professional','Build toward your first 5K with a supportive group. Join the next beginner run.']];
  return `<section class="auth-voice-demo" aria-labelledby="auth-voice-heading"><div class="eyebrow">BRAND VOICE · TRY IT BEFORE SIGN-IN</div><h2 id="auth-voice-heading">Same campaign. Your style.</h2><p>Fictional running brand · First 5K with friends</p><fieldset class="auth-voice-choices"><legend>Choose a sample tone</legend>${samples.map(([id,tone],i)=>`<input type="radio" id="auth-voice-${id}" name="auth-voice-tone" ${i===0?'checked':''}><label for="auth-voice-${id}">${tone}</label>`).join('')}<div class="auth-voice-result">${samples.map(([id,tone,copy])=>`<p class="auth-voice-copy auth-voice-${id}"><strong>${tone} campaign idea</strong><span>${copy}</span></p>`).join('')}</div></fieldset><p class="auth-voice-disclosure">Fixed examples, not live AI. Nothing is saved or sent. Create your account to set up your own Brand Voice.</p></section>`;
}

function authPage(route) {
  const isSignUp = route === 'sign-up';
  const isSignIn = route === 'sign-in';
  const hasVoiceDemo = isSignUp;
  const isForgot = route === 'forgot-password';
  const isReset = route === 'reset-password';
  const isVerify = route === 'verify-email';
  const feedback = state.auth.feedback;
  const email = state.auth.pendingEmail || '';
  const configNotice = state.auth.configured === false ? `<div class="config-notice" role="status">${icon('settings', 15)} <span>Sign-in is temporarily unavailable. Please refresh the page or try again in a few minutes.</span></div>` : '';
  let content = '';
  if (isVerify) {
    // The mail app's browser may hold no session at all, so every state here
    // must be honest about what this page can do: the background watcher and
    // the resend button only work while this browser is signed in and
    // unverified. Signed-out visitors get sign-in routed copy instead.
    const signedInUnverified = state.auth.status === 'signed-in-unverified';
    const actionCopy = state.auth.actionError ? describeEmailActionError(state.auth.actionError.code, { signedIn: signedInUnverified }) : null;
    const justVerified = state.auth.actionSuccess?.mode === 'verifyEmail';
    if (justVerified) {
      content = `<div class="auth-message-card"><div class="auth-icon">${icon('check', 24)}</div><div class="eyebrow">ALL SET</div><h1>You're<br><em>verified.</em></h1><p>Your email address is confirmed.${signedInUnverified ? ' Your workspace opens now.' : ' Sign in to open your workspace.'}</p>${feedback ? `<div class="form-feedback ${feedback.type}" role="status">${escapeHtml(feedback.message)}</div>` : ''}<button class="button button-primary button-wide" type="button" data-route="sign-in">${signedInUnverified ? 'Continue' : 'Sign in'} ${icon('arrow', 16)}</button></div>`;
    } else if (signedInUnverified) {
      content = `<div class="auth-message-card"><div class="auth-icon">${icon('check', 24)}</div><div class="eyebrow">ONE SMALL STEP</div><h1>Check your<br><em>inbox.</em></h1><p>We sent a verification link${email ? ` to <strong>${escapeHtml(email)}</strong>` : ''}. Open the newest MarketMind verification email to unlock your workspace. The sender may appear as marketmind-ai-76b21.firebaseapp.com. Email delivery can take a few minutes; if it doesn't arrive, check your Spam folder. This page keeps checking in the background and opens the workspace the moment you're verified.</p>${actionCopy ? `<div class="form-feedback error" role="alert"><strong>${escapeHtml(actionCopy.title)}</strong> ${escapeHtml(actionCopy.body)}</div>` : `<p class="verify-recovery-hint">Opened your link and landed on an error page instead? If it said the link was already used, you may already be verified - this page keeps checking automatically. If nothing happens within a minute, send a fresh link below and open the newest email.</p>`}${feedback ? `<div class="form-feedback ${feedback.type}" role="status">${escapeHtml(feedback.message)}</div>` : ''}<button class="button button-primary button-wide" type="button" data-auth-action="resend">Resend verification email ${icon('arrow', 16)}</button><button class="text-button centered" type="button" data-route="sign-in">Back to sign in</button></div>`;
    } else {
      content = `<div class="auth-message-card"><div class="auth-icon">${icon('check', 24)}</div><div class="eyebrow">EMAIL VERIFICATION</div><h1>Check your<br><em>status.</em></h1><p>A verification link is sent when an account is created. Sign in and MarketMind checks your verification status automatically - and lets you send a fresh link if you still need one.</p>${actionCopy ? `<div class="form-feedback error" role="alert"><strong>${escapeHtml(actionCopy.title)}</strong> ${escapeHtml(actionCopy.body)}</div>` : ''}${feedback ? `<div class="form-feedback ${feedback.type}" role="status">${escapeHtml(feedback.message)}</div>` : ''}<button class="button button-primary button-wide" type="button" data-route="sign-in">Sign in ${icon('arrow', 16)}</button><button class="text-button centered" type="button" data-route="landing">Back to home</button></div>`;
    }
  } else if (isForgot) {
    content = `<div class="auth-form-card"><div class="eyebrow">ACCOUNT RECOVERY</div><h1>Reset your<br><em>password.</em></h1><p>Enter your email and we’ll send a secure reset link.</p>${feedback ? `<div class="form-feedback ${feedback.type}" role="alert">${escapeHtml(feedback.message)}</div>` : ''}<form id="forgot-form" class="auth-form" novalidate><div class="field"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" autocomplete="email" required value="${escapeHtml(email)}" placeholder="you@company.com"></div><button class="button button-primary button-wide" type="submit">Send reset link ${icon('arrow', 16)}</button></form><button class="text-button centered" type="button" data-route="sign-in">Back to sign in</button></div>`;
  } else if (isReset && !emailActionParams().get('oobCode') && !state.auth.session) {
    content = `<div class="auth-message-card"><div class="eyebrow">ACCOUNT RECOVERY</div><h1>This reset link<br><em>is not valid.</em></h1><p>Open the newest password reset email and use its link, or request a fresh one. Reset links expire and work only once.</p>${feedback ? `<div class="form-feedback ${feedback.type}" role="status">${escapeHtml(feedback.message)}</div>` : ''}<button class="button button-primary button-wide" type="button" data-route="forgot-password">Request a new link ${icon('arrow', 16)}</button><p class="auth-switch"><button class="inline-link" type="button" data-route="sign-in">Back to sign in</button></p></div>`;
  } else if (isReset) {
    content = `<div class="auth-form-card"><div class="eyebrow">ACCOUNT RECOVERY</div><h1>Choose a new<br><em>password.</em></h1><p>Set a new password for your MarketMind account.</p>${feedback ? `<div class="form-feedback ${feedback.type}" role="alert">${escapeHtml(feedback.message)}</div>` : ''}<form id="reset-form" class="auth-form" novalidate><div class="field"><label for="auth-password">New password</label><input id="auth-password" name="password" type="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></div><div class="field"><label for="auth-password-confirm">Confirm password</label><input id="auth-password-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="Repeat your password"></div><button class="button button-primary button-wide" type="submit">Update password ${icon('arrow', 16)}</button></form></div>`;
  } else {
    content = `<div class="auth-form-card"><div class="eyebrow">${isSignUp ? 'CREATE YOUR WORKSPACE' : 'SIGN IN'}</div><h1>${isSignUp ? 'Create your account.' : 'Welcome back.'}</h1><p>${isSignUp ? 'Set up your brand, create a strategy brief and explore a fixed sample.' : 'Sign in to continue your saved workspace.'}</p>${feedback ? `<div class="form-feedback ${feedback.type}" role="alert">${escapeHtml(feedback.message)}</div>` : ''}<form id="auth-form" class="auth-form" novalidate><div class="field"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" autocomplete="email" required value="${escapeHtml(email)}" placeholder="you@company.com"></div><div class="field"><div class="field-label-row"><label for="auth-password">Password</label>${!isSignUp ? '<button class="inline-link" type="button" data-route="forgot-password">Forgot password?</button>' : ''}</div><input id="auth-password" name="password" type="password" autocomplete="${isSignUp ? 'new-password' : 'current-password'}" ${isSignUp ? 'minlength="8" ' : ''}required placeholder="${isSignUp ? 'At least 8 characters' : 'Your password'}"></div>${isSignUp ? '<div class="field"><label for="auth-password-confirm">Confirm password</label><input id="auth-password-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="Repeat your password"></div>' : ''}<button class="button button-primary button-wide" type="submit">${isSignUp ? 'Create account' : 'Sign in'} ${icon('arrow', 16)}</button></form><p class="auth-switch">${isSignUp ? 'Already have an account?' : 'New to MarketMind?'} <button class="inline-link" type="button" data-route="${isSignUp ? 'sign-in' : 'sign-up'}">${isSignUp ? 'Sign in' : 'Create an account'}</button></p>${isSignUp ? `${signUpAccessNote(getRuntimeAccess()) ? `<p class="auth-pilot-note">${escapeHtml(signUpAccessNote(getRuntimeAccess()))}</p>` : ''}<p class="auth-legal-note">By creating an account you agree to the <a href="/terms.html">Terms</a> and <a href="/privacy.html">Privacy Policy</a>.</p>` : ''}</div>`;
  }
  return `<div class="public-page auth-page${isSignUp || isSignIn ? ' auth-page-compact' : ''}"><div class="auth-shell"><div class="auth-topbar"><a class="public-brand auth-brand" href="#landing" data-route="landing" aria-label="MarketMind home"><span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span><span><strong>MarketMind</strong><small>MARKETING INTELLIGENCE</small></span></a>${themeToggleMarkup()}</div>${configNotice}<main class="auth-layout${hasVoiceDemo ? ' auth-layout-voice' : isSignIn ? ' auth-layout-signin' : ''}" id="main-content">${hasVoiceDemo ? `<div class="auth-voice-intro"><div class="eyebrow">MARKETMIND · BRAND VOICE</div><h2>Plan your next campaign with evidence.</h2><p>See how tone changes the same campaign idea, then create an account to set up your own brief.</p>${preLoginBrandVoice()}</div>` : isSignIn ? '' : `<div class="auth-aside"><div class="eyebrow">${isVerify ? 'EMAIL VERIFICATION' : 'MARKETING INTELLIGENCE FOR WHAT COMES NEXT'}</div><h2>${isVerify ? 'Your workspace is<br><em>almost ready.</em>' : 'Keep the signal.<br><em>Lose the noise.</em>'}</h2><p>${isVerify ? 'A verified account keeps your strategy context and intelligence private to you.' : 'A focused workflow for teams who need to make a better next move, with evidence and uncertainty in the same frame.'}</p><div class="auth-aside-line"></div><span class="auth-aside-note">STRATEGY → MARKET → AUDIENCE → OPPORTUNITY → CAMPAIGN</span></div>`}${content}</main><footer class="public-footer auth-footer"><span>© ${new Date().getFullYear()} MarketMind AI</span>${legalLinks()}<button class="inline-link" type="button" data-route="landing">Back to home</button></footer></div></div>`;
}

function deleteAccountModal() {
  const dialog = state.deleteAccount;
  if (!dialog.open) return '';
  const strategyCount = state.strategies.length;
  return `<div class="feedback-overlay" data-action="close-delete-account"><section class="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" data-delete-account-dialog><button class="modal-close" type="button" aria-label="${dialog.pending ? 'Close' : 'Cancel account deletion'}" data-action="close-delete-account">${icon('close', 17)}</button><div class="eyebrow">PERMANENT DELETION</div><h2 id="delete-account-title">${dialog.pending ? 'Finish deleting<br><em>your account.</em>' : 'Delete your<br><em>account?</em>'}</h2>${dialog.pending ? `<p class="delete-account-limits">Your earlier deletion did not finish. Saving is locked and stays locked until the deletion is finished. Enter your password to finish deleting your account and remaining workspace data.</p>` : ''}<p>This removes from your account and workspace:</p><ul class="delete-account-list"><li>Your MarketMind sign-in (${escapeHtml(state.auth.user?.email || 'this email')})</li><li>Your workspace, brand context, and ${strategyCount} saved ${strategyCount === 1 ? 'strategy' : 'strategies'} from the cloud</li><li>The local copy stored on this device</li></ul><p class="delete-account-limits">Already-collected server logs and aggregate analytics cannot be removed from here. Provider backups may retain copies; their retention period has not been verified. A minimal deletion marker (your account ID and the deletion date, no content) stays in the provider database to enforce the deletion. This cannot be undone.</p>${dialog.error ? `<div class="form-feedback error" role="alert">${escapeHtml(dialog.error)}</div>` : ''}<form id="delete-account-form" class="auth-form" novalidate><div class="field"><label for="delete-account-password">Your password</label><input id="delete-account-password" name="password" type="password" autocomplete="current-password" required placeholder="Confirms it is really you"></div><div class="field"><label for="delete-account-confirm">Type DELETE to confirm</label><input id="delete-account-confirm" name="confirm" type="text" autocomplete="off" required placeholder="DELETE"></div><button class="button button-danger button-wide" type="submit" ${dialog.working ? 'disabled' : ''}>${dialog.working ? 'Deleting…' : 'Permanently delete my account'}</button></form><button class="text-button centered" type="button" data-action="close-delete-account">${dialog.pending ? 'Close' : 'Cancel - keep my account'}</button></section></div>`;
}

function betaFeedbackModal() {
  if (!state.betaFeedback.open) return '';
  return `<div class="feedback-overlay" data-action="close-feedback"><section class="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="feedback-title" data-feedback-dialog><button class="modal-close" type="button" aria-label="Close feedback" data-action="close-feedback">${icon('close', 17)}</button><div class="eyebrow">BETA FEEDBACK</div><h2 id="feedback-title">Help us make the next move clearer.</h2><p>Share a short note about what worked, what felt confusing, or what you would change.</p>${state.betaFeedback.error ? `<div class="form-feedback error" role="alert">${escapeHtml(state.betaFeedback.error)}</div>` : ''}<form id="beta-feedback-form"><label for="feedback-category">Feedback type</label><select id="feedback-category" name="category" required><option value="bug">Something is broken</option><option value="confusing">Something is confusing</option><option value="idea">I have an idea</option><option value="praise">Something worked well</option><option value="other">Other</option></select><label for="feedback-message">Your note</label><textarea id="feedback-message" name="message" rows="5" maxlength="1200" required placeholder="What should we know?"></textarea><div class="feedback-dialog-actions"><button class="button button-secondary" type="button" data-action="close-feedback">Cancel</button><button class="button button-primary" type="submit" ${state.betaFeedback.sending ? 'disabled' : ''}>${state.betaFeedback.sending ? 'Sending…' : 'Send feedback'} ${icon('arrow', 15)}</button></div></form></section></div>`;
}

function accessRequestModal() {
  if (!state.accessRequest.open) return '';
  const email = state.auth.user?.email || '';
  const body = state.accessRequest.sent
    ? `<p>Request received. Your account email (${escapeHtml(email)}) is in the beta administrator's review queue. Access is added by hand in small waves, so there is no fixed wait we can promise. When your seat is switched on, research and generation start working on this account - no need to sign up again.</p><div class="feedback-dialog-actions"><button class="button button-primary" type="button" data-action="close-access-request">Done</button></div>`
    : `<p>MarketMind is in an invite-only pilot. Your account is registered, but research and generation are not turned on for it yet.</p><p>Request a seat and your account email (${escapeHtml(email)}) goes to the beta administrator's review queue. Requesting does not change access by itself - seats are switched on by hand.</p>${state.accessRequest.error ? `<div class="form-feedback error" role="alert">${escapeHtml(state.accessRequest.error)}</div>` : ''}<div class="feedback-dialog-actions"><button class="button button-secondary" type="button" data-action="close-access-request">Not now</button><button class="button button-primary" type="button" data-action="submit-access-request" ${state.accessRequest.sending ? 'disabled' : ''}>${state.accessRequest.sending ? 'Sending…' : 'Request access'} ${icon('arrow', 15)}</button></div>`;
  return `<div class="feedback-overlay" data-action="close-access-request"><section class="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="access-request-title" data-access-request-dialog><button class="modal-close" type="button" aria-label="Close access request" data-action="close-access-request">${icon('close', 17)}</button><div class="eyebrow">INVITE-ONLY PILOT</div><h2 id="access-request-title">Request a pilot seat.</h2>${body}</section></div>`;
}


function onboardingModal() {
  const onboarding = state.onboarding;
  if (!onboarding) return '';
  if (onboarding.view === 'sample') return sampleOverlay(onboarding);
  if (onboarding.view === 'questions') return questionsOverlay(onboarding);
  return `<div class="feedback-overlay onboarding-overlay" data-onboarding-overlay><section class="feedback-dialog onboarding-dialog welcome-tour-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><button class="modal-close" type="button" aria-label="Close setup" data-onboarding-action="dismiss">${icon('close', 17)}</button><div class="eyebrow">WELCOME TO MARKETMIND</div><h2 id="onboarding-title" tabindex="-1">Welcome to MarketMind.</h2><p>Try the guided example for free, or start with your brand. ${getRuntimeAccess()?.compact ? 'A complete campaign can take four AI runs. Saving a brief and reviewing claims use none.' : ''}</p><ol class="welcome-tour-steps"><li><strong>01 · Brand Voice &amp; brief</strong><span>Set your voice, audience and first marketing question.</span></li><li><strong>02 · Market Intelligence</strong><span>Explore evidence and source-backed market signals.</span></li><li><strong>03 · Audience &amp; Opportunity Radar</strong><span>Review audience claims before choosing an opportunity worth testing.</span></li><li><strong>04 · Campaign Strategy</strong><span>Turn the selected hypothesis into a practical campaign and test plan.</span></li></ol><p class="welcome-tour-note">${generationPaused() ? 'Live generation is currently off. Try the fixed fictional example.' : 'Review each source before you approve a claim.'} The tour and sample use no credits.</p><div class="onboarding-choice-list"><button class="onboarding-choice" type="button" data-onboarding-action="choice-questions"><span class="onboarding-choice-mark">${icon('message', 17)}</span><span><strong>Set up my brand</strong><small>Your answers fill the brand profile, workspace defaults and first brief. Edit them later in Brand Voice or your workspace.</small></span>${icon('arrow', 15)}</button><button class="onboarding-choice" type="button" data-onboarding-action="choice-sample"><span class="onboarding-choice-mark">${icon('radar', 17)}</span><span><strong>Explore an example</strong><small>A complete sample workspace for a fictional brand. Fixed example data - no live research, nothing saved to you.</small></span>${icon('arrow', 15)}</button></div><button class="text-button centered" type="button" data-onboarding-action="choice-own">Skip tour · Start on my own</button></section></div>`;
}

function onboardingChip(question, label, selected) {
  return `<button type="button" class="onboarding-chip ${selected ? 'selected' : ''}" aria-pressed="${selected}" data-onboarding-chip="${question}" data-value="${escapeHtml(label)}">${escapeHtml(label)}</button>`;
}

function questionsOverlay(onboarding) {
  const { step, answers } = onboarding;
  const dots = [0, 1, 2, 3, 4].map((i) => `<span class="onboarding-dot ${i < step || step === 5 ? 'done' : ''}"></span>`).join('');
  let body = '';
  if (step === 0) {
    body = `<div class="onboarding-q">What are you building?</div><div class="onboarding-hint">Choose a category and enter your actual brand or product name if known. These are separate, and you can edit both later in Brand Voice.</div><div class="field"><label for="onboarding-brand">Brand or product name <span class="optional">OPTIONAL</span></label><input id="onboarding-brand" name="brand" maxlength="80" value="${escapeHtml(answers.brand)}" placeholder="e.g. Stride" data-onboarding-field="brand"></div><div class="onboarding-hint" id="onboarding-category-status">Selected category: <strong>${escapeHtml(answers.category || 'Not selected')}</strong></div><div class="onboarding-chips" role="group" aria-label="Choose category">${ONBOARDING_CATEGORIES.map((item) => onboardingChip('category', item, answers.category === item)).join('')}</div>`;
  } else if (step === 1) {
    body = `<div class="onboarding-q">What should your marketing do first?</div><div class="onboarding-hint">Pick the one that matters right now. You can change it later.</div><div class="onboarding-chips">${ONBOARDING_OBJECTIVES.map((option) => onboardingChip('objective', option.label, answers.objective === option.label)).join('')}</div>`;
  } else if (step === 2) {
    body = `<div class="onboarding-q">Who is it for?</div><div class="onboarding-hint">A rough idea is fine. MarketMind's research fills in the real depth later.</div><div class="onboarding-chips">${ONBOARDING_AUDIENCE_TYPES.map((item) => onboardingChip('audienceType', item, answers.audienceType === item)).join('')}</div><div class="field"><label for="onboarding-audience-detail">Anything specific? <span class="optional">OPTIONAL</span></label><input id="onboarding-audience-detail" name="audienceDetail" maxlength="120" value="${escapeHtml(answers.audienceDetail)}" placeholder="e.g. First-time founders in India" data-onboarding-field="audienceDetail"></div>`;
  } else if (step === 3) {
    body = `<div class="onboarding-q">Where does this matter?</div><div class="onboarding-hint">Trends and audience behavior are local, so this keeps the intelligence relevant.</div><div class="onboarding-chips">${ONBOARDING_MARKETS.map((item) => onboardingChip('market', item, answers.market === item)).join('')}</div>`;
  } else if (step === 4) {
    const starters = buildQuestionStarters(answers);
    body = `<div class="onboarding-q">What's the question on your mind?</div><div class="onboarding-hint">Tap a starter built from your answers, or write your own.</div><div class="onboarding-starters">${starters.map((starter) => `<button type="button" class="onboarding-starter ${answers.question === starter ? 'selected' : ''}" aria-pressed="${answers.question === starter}" data-onboarding-starter="${escapeHtml(starter)}">${escapeHtml(starter)}</button>`).join('')}</div><div class="field"><label for="onboarding-question">Or write it your way</label><textarea id="onboarding-question" name="question" maxlength="600" rows="3" placeholder="What challenge, launch, or opportunity are you exploring?" data-onboarding-field="question">${escapeHtml(answers.question)}</textarea></div>`;
  } else {
    const prefill = buildOnboardingPrefill(answers);
    const rows = [['Brand name',prefill.brand.name||'Not set (optional)',0],['Category',prefill.brand.industry||'Not selected',0],['Objective',prefill.workspace.defaultObjective||'Not set',1],['Audience',prefill.workspace.defaultAudience||'Not set',2],['Market',prefill.workspace.defaultMarket||'Not set',3],['First question',prefill.strategy.idea||'Not set',4]];
    body = `<div class="onboarding-q">Review your setup.</div><div class="onboarding-hint">Edit answers now, or refine brand and brief details later in your workspace. Recheck your question if you changed earlier answers.</div><div class="onboarding-done-list">${rows.map(([label,value,editStep])=>`<div class="onboarding-review-row"><strong>${label}</strong><span>${escapeHtml(value)}</span><button type="button" class="quiet-button" data-onboarding-action="edit-review" data-step="${editStep}" aria-label="Edit ${label}">Edit</button></div>`).join('')}</div><div class="onboarding-hint">Nothing here starts research or uses credits.</div>`;
  }
  const ready = step === 5 || onboardingStepReady(answers, step);
  const editingReview = Boolean(onboarding.editingReview);
  const nav = `<div class="onboarding-nav">${editingReview ? '<button class="quiet-button" type="button" data-onboarding-action="return-review">Back to review</button>' : step > 0 ? '<button class="quiet-button" type="button" data-onboarding-action="back">Back</button>' : ''}${step < 5 ? `<button class="button button-primary" type="button" data-onboarding-action="next" ${ready ? '' : 'disabled'}>${editingReview ? 'Save changes' : step === 4 ? 'Review' : 'Next'} ${icon('arrow',15)}</button>` : ''}${step === 5 ? `<button class="button button-primary" type="button" data-onboarding-action="finish">See my workspace ${icon('arrow',15)}</button>` : ''}${step < 4 && !editingReview ? '<button class="text-button" type="button" data-onboarding-action="skip-step">Skip</button>' : ''}</div>`;
  return `<div class="feedback-overlay onboarding-overlay" data-onboarding-overlay><section class="feedback-dialog onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><button class="modal-close" type="button" aria-label="Close setup" data-onboarding-action="dismiss">${icon('close', 17)}</button><div class="onboarding-steps" aria-hidden="true">${dots}</div><div class="eyebrow">${step === 5 ? 'REVIEW YOUR ANSWERS' : `BRAND SETUP · ${step + 1} OF 5`}</div><h2 id="onboarding-title" class="onboarding-sr">Set up my brand</h2>${body}${nav}</section></div>`;
}

function sampleFieldBox(label, value, placeholder) {
  return `<div class="sample-field ${value ? 'filled' : ''}"><span class="sample-field-label">${escapeHtml(label)}</span><span>${escapeHtml(value || placeholder)}</span></div>`;
}

function sampleOverlay(onboarding) {
  const sample = onboarding.sample;
  const stage = sample.stage;
  const unlocked = sampleStageUnlocked(sample);
  const approvedCount = sample.claimStates.filter((claimState) => claimState === 'approved').length;
  const stageChips = SAMPLE_STAGE_NAMES.map((name, index) => `<button type="button" class="onboarding-chip ${stage === index ? 'selected' : ''} ${unlocked[index] ? '' : 'locked'}" aria-disabled="${unlocked[index] ? 'false' : 'true'}" data-onboarding-action="sample-stage" data-stage="${index}">${escapeHtml(name)}</button>`).join('');
  let body = '';
  if (stage === 0) {
    body = `<div class="onboarding-hint">${onboarding.publicDemo ? 'Help Stride launch a running challenge. Review the sample brief, then see what the research suggests.' : 'The brief starts empty, exactly like the real form. One tap on the example fills it - no typing, no research spend.'}</div>${sampleFieldBox('Strategy question', sample.briefFilled ? SAMPLE_BRIEF.question : '', 'What challenge, launch, or opportunity are you exploring?')}${sampleFieldBox('Audience', sample.briefFilled ? SAMPLE_BRIEF.audience : '', 'e.g. First-time founders in India')}${sampleFieldBox('Market / region', sample.briefFilled ? SAMPLE_BRIEF.market : '', 'e.g. India')}${sampleFieldBox('Objective', sample.briefFilled ? SAMPLE_BRIEF.objective : '', 'Choose an objective')}${sample.briefFilled ? '' : `<button class="onboarding-starter" type="button" data-onboarding-action="sample-fill">Use this example - fills every field above</button>`}`;
  } else if (stage === 1) {
    body = `<div class="onboarding-hint">Example Market Intelligence: what a finished research run returns. Each signal keeps its evidence label - and each label here says it is simulated.</div><div class="sample-list">${SAMPLE_SIGNALS.map((signal) => `<div class="sample-card"><span class="sample-tag">Example signal</span><strong>${escapeHtml(signal.name)}</strong><span class="sample-evidence">${escapeHtml(signal.evidence)}</span></div>`).join('')}</div>`;
  } else if (stage === 2) {
    body = `<div class="onboarding-hint">Example Audience Intelligence. Claims wait for review, exactly like the real product - approve at least one to unlock the radar.</div><div class="sample-list">${SAMPLE_CLAIMS.map((claim, index) => `<div class="sample-card ${sample.claimStates[index] === 'rejected' ? 'dim' : ''}"><span class="sample-tag">Example claim · ${sample.claimStates[index] === 'pending' ? 'Needs review' : sample.claimStates[index] === 'approved' ? 'Approved' : 'Rejected'}</span><strong>${escapeHtml(claim.name)}</strong><span class="sample-evidence">${escapeHtml(claim.evidence)}</span><span class="sample-actions"><button type="button" class="sample-mini ${sample.claimStates[index] === 'approved' ? 'approve-on' : ''}" data-onboarding-action="sample-claim" data-index="${index}" data-decision="approved">Approve</button><button type="button" class="sample-mini ${sample.claimStates[index] === 'rejected' ? 'reject-on' : ''}" data-onboarding-action="sample-claim" data-index="${index}" data-decision="rejected">Reject</button></span></div>`).join('')}</div>${approvedCount === 0 ? `<div class="onboarding-hint">Radar stays locked until you approve a claim - the same gate as the real workspace.</div>` : ''}`;
  } else if (stage === 3) {
    body = `<div class="onboarding-hint">Example Opportunity Radar: ranked directions built from the research and your approved claims. Select one to hand to the campaign stage.</div><div class="sample-list">${SAMPLE_OPPORTUNITIES.map((opportunity, index) => `<button type="button" class="sample-card opp-selectable ${sample.selectedOpportunity === index ? 'selected' : ''}" aria-pressed="${sample.selectedOpportunity === index}" data-onboarding-action="sample-opp" data-index="${index}"><span class="sample-tag">Example opportunity · Confidence: ${escapeHtml(opportunity.confidence)}${sample.selectedOpportunity === index ? ' · Selected' : ''}</span><strong>${escapeHtml(opportunity.name)}</strong><span class="sample-detail">${escapeHtml(opportunity.thesis)}</span><span class="sample-evidence">${escapeHtml(opportunity.scores)}</span></button>`).join('')}</div>${sample.selectedOpportunity === null ? `<div class="onboarding-hint">Select an opportunity to continue - the campaign stage builds only from a real selection.</div>` : ''}`;
  } else {
    body = `<div class="onboarding-hint">Example Campaign Strategy, built from "${escapeHtml(SAMPLE_OPPORTUNITIES[sample.selectedOpportunity ?? 0].name)}". In the real product every line links back to the evidence behind it.</div><div class="sample-list">${SAMPLE_CAMPAIGN.map((card) => `<div class="sample-card"><span class="sample-tag">${escapeHtml(card.tag)}</span><strong>${escapeHtml(card.name)}</strong><span class="sample-detail">${escapeHtml(card.detail)}</span></div>`).join('')}</div><div class="onboarding-hint">That is a complete workspace. Everything you tapped through was fixed example content - a real workspace builds this from live research that you start.</div>`;
  }
  const nav = `<div class="onboarding-nav">${stage > 0 ? `<button class="quiet-button" type="button" data-onboarding-action="sample-back">Back</button>` : ''}${stage === 0 ? `<button class="button button-primary" type="button" data-onboarding-action="sample-next" ${sample.briefFilled ? '' : 'disabled'}>${onboarding.publicDemo ? 'View sample research' : 'Run example research'} ${icon('arrow', 15)}</button>` : ''}${stage === 1 ? `<button class="button button-primary" type="button" data-onboarding-action="sample-next">Review audience claims ${icon('arrow', 15)}</button>` : ''}${stage === 2 ? `<button class="button button-primary" type="button" data-onboarding-action="sample-next" ${approvedCount > 0 ? '' : 'disabled'}>Open the radar ${icon('arrow', 15)}</button>` : ''}${stage === 3 ? `<button class="button button-primary" type="button" data-onboarding-action="sample-next" ${sample.selectedOpportunity !== null ? '' : 'disabled'}>Build campaign direction ${icon('arrow', 15)}</button>` : ''}${stage===SAMPLE_STAGE_NAMES.length-1 && onboarding.publicDemo?'<button class="button button-primary" type="button" data-onboarding-action="sample-signup">Start my own brief for free</button>':''}<button class="text-button" type="button" data-onboarding-action="sample-leave">Leave example</button></div>`;
  return `<div class="feedback-overlay onboarding-overlay" data-onboarding-overlay><section class="feedback-dialog onboarding-dialog sample-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><button class="modal-close" type="button" aria-label="Leave example" data-onboarding-action="sample-leave">${icon('close', 17)}</button><div class="sample-banner">SAMPLE WORKSPACE · FIXED EXAMPLE DATA · NOT LIVE RESEARCH</div><h2 id="onboarding-title" class="sample-title">Stride - a running app</h2><div class="onboarding-chips sample-stages" aria-label="Example stages">${stageChips}</div>${body}${nav}</section></div>`;
}

// Landing motion is loaded on demand so auth pages and the workspace never
// pay for it. Every render tears down the previous instance (listeners,
// observers and the animation loop) before the DOM is replaced.
let landingMotionTeardown = null;
function teardownLandingMotion() {
  if (landingMotionTeardown) { try { landingMotionTeardown(); } catch { /* already detached */ } }
  landingMotionTeardown = null;
}
function mountLandingMotion(landing) {
  landing.querySelectorAll('[data-scroll-to]').forEach((element) => element.addEventListener('click', (event) => {
    const target = document.getElementById(element.dataset.scrollTo);
    if (!target) return;
    event.preventDefault();
    document.body.classList.remove('public-nav-open');
    target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
  import('./landing-motion.js').then(({ mountLanding }) => {
    if (!landing.isConnected) return;
    teardownLandingMotion();
    landingMotionTeardown = mountLanding(landing);
  }).catch(() => landing.classList.add('lx-static'));
}

function renderPublic() {
  teardownLandingMotion();
  if (state.page === 'verify-email' && state.auth.status === 'signed-in-unverified') startVerificationWatcher();
  else stopVerificationWatcher();
  root.innerHTML = state.page === 'landing' ? landingPage() : authPage(state.page);
  attachPublicEvents();
}

function attachThemeEvents() {
  document.querySelectorAll('[data-action="toggle-theme"]').forEach((element) => element.addEventListener('click', () => {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }));
  updateThemeControls();
}

// Stored research can come from older app versions, imports, or a tampered
// local copy: only ever link out to http(s) URLs.
function safeExternalUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '#';
  } catch {
    return '#';
  }
}

function isPlausibleEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

// Error banners belong to the form that produced them. Success and info
// notices (for example "Verification email sent") may carry to the next page.
function clearStaleAuthFeedback(nextRoute) {
  if (!state.auth.feedback) return;
  if (state.auth.feedback.type === 'error' || nextRoute !== 'verify-email') state.auth.feedback = null;
}

function setAuthFeedback(type, message, focusField = '') {
  state.auth.feedback = { type, message };
  render();
  if (focusField) document.querySelector(`#${focusField}`)?.focus();
}

let verificationWatcher = null;
let resendCooldownUntil = 0;

function stopVerificationWatcher() {
  if (verificationWatcher) {
    window.clearInterval(verificationWatcher);
    verificationWatcher = null;
  }
}

function startVerificationWatcher() {
  stopVerificationWatcher();
  if (state.auth.status !== 'signed-in-unverified') return;
  const email = state.auth.user?.email || state.auth.pendingEmail || '';
  if (!email) return;
  verificationWatcher = window.setInterval(async () => {
    if (state.auth.status !== 'signed-in-unverified') { stopVerificationWatcher(); return; }
    try {
      const { data, error } = await authService.refreshUser();
      const user = data?.user;
      if (!error && user && isVerifiedUser(user)) {
        stopVerificationWatcher();
        await applyAuthState(data.session, user);
        return;
      }
    } catch { /* keep polling; the resend button stays available */ }
  }, 5000);
}

function resetAccountState(userId) {
  memberRequest=null;
  clearTimeout(resetTimer);usage=null;usageAt=0;usageSeq++;if(!userId)starter="";
  abortActiveRequests();
  storage.setAccount(userId);
  state.onboarding = null;
  state.welcomeOffered = false;
  state.brand = storage.getBrand(createDefaultBrandProfile());
  state.workspace = storage.getWorkspace();
  state.strategies = storage.getStrategies().map(normalizeStrategyAudience);
  state.strategy = createDefaultStrategy();
  state.cloud = { status: 'idle', repository: null, error: null, userId: null };
  state.migration = { status: 'idle', summary: null, error: null };
  state.selectedSource = null;
  state.researchRun = state.audienceRun = state.opportunityRun = state.campaignRun = null;
  state.campaignEditorOpen = false;
  state.compareTerritoryIds = []; state.compareOpportunityIds = []; state.openOpportunityId = null;
  state.audienceEditingClaimId = state.audienceValidationClaimId = null;
  state.betaFeedback = { open: false, sending: false, error: null };
  state.accessRequest = { open: false, sending: false, sent: false, error: null };
  state.deleteAccount = { open: false, working: false, error: null };
}

async function loadCloudWorkspace() {
  if (state.cloud.status === 'loading' && state.cloud.userId === state.auth.user?.id) return;
  const account = storage.capture();
  const current = () => storage.isCurrent(account);
  teardownLandingMotion();
  root.innerHTML=loadingPage();
  state.cloud.status = 'loading';
  state.cloud.userId = state.auth.user?.id || null;
  try {
    const client = await authService.getClient();
    if (!current()) return;
    if (!client || !state.auth.user?.id) throw new Error('Workspace persistence is not configured yet.');
    const repository = createWorkspaceRepository({ client, userId: account.userId, isCurrent: current });
    state.cloud.repository = repository;
    const loaded = await readInitialCloudWorkspace(repository, current);
    if (!loaded || !current()) return;
    if (loaded.deletionPending) {
      // A previous deletion wrote the server-side tombstone but did not
      // finish: the sign-in still exists, the workspace may already be gone,
      // and saves are locked. Offer to finish instead of loading or
      // recreating anything.
      state.cloud.status = 'ready';
      state.deleteAccount = { open: true, working: false, error: null, pending: true };
      state.page = 'workspace';
      render();
      return;
    }
    const { workspace, strategies } = loaded;
    state.workspace = { ...storage.getWorkspace(), ...workspace };
    state.brand = { ...createDefaultBrandProfile(), ...(workspace.brandProfile || {}) };
    state.strategies = strategies.map((strategy) => normalizeStrategyAudience(strategy));
    state.strategy = state.strategies[0] ? { ...createDefaultStrategy(), ...state.strategies[0] } : createDefaultStrategy();
    state.cloud.status = 'ready';
    const marker = storage.getMigrationMarker(state.auth.user.id);
    const snapshot = storage.getLocalSnapshot();
    const migrationSummary = summarizeMigration(snapshot, workspace, strategies);
    if (!marker && (migrationSummary.importableStrategyCount || migrationSummary.workspaceFieldCount || migrationSummary.brandFieldCount)) {
      state.migration = { status: 'pending', summary: migrationSummary, error: null };
      render();
      return;
    }
    state.migration = { status: 'ready', summary: null, error: null };
    const decision = decideAuthRoute(state.auth.redirectTo || state.page, state.auth.session, state.auth.user);
    state.page = decision.route;
    if(starter && !strategies.length && state.page!=='reset-password'){
      state.strategy.idea=starter;
      state.page='strategy';
      state.welcomeOffered=true;
    }
    starter='';
    state.auth.redirectTo = null;
    render();
  } catch (error) {
    if (!current()) return;
    state.cloud.status = 'error';
    state.cloud.repository = null;
    state.cloud.error = error;
    state.auth.status = 'signed-in';
    state.auth.feedback = { type: 'error', message: 'Your account is signed in, but your workspace could not be loaded. Check your connection and try again in a moment.' };
    state.page = 'workspace';
    render();
  }
}

async function applyAuthState(session, user = session?.user || null) {
  const nextUser = user || session?.user || null;
  const nextId = session && isVerifiedUser(nextUser) ? nextUser?.id : null;
  if (storage.capture().userId !== nextId) resetAccountState(nextId);
  state.auth.session = session || null;
  state.auth.user = user || session?.user || null;
  state.auth.feedback = null;
  if (!session) {
    const initialLanding=state.auth.status==='loading' && state.page==='landing' && root.querySelector('.landing-page');
    state.auth.status = 'signed-out';
    state.cloud = { status: 'idle', repository: null, error: null, userId: null };
    state.migration = { status: 'idle', summary: null, error: null };
    const decision = decideAuthRoute(state.page, null);
    state.page = decision.route;
    state.auth.redirectTo = decision.redirectTo || state.auth.redirectTo || null;
    if (state.page === 'sign-in' && state.auth.redirectTo) state.auth.feedback = { type: 'info', message: 'Sign in to open your workspace.' };
    syncHashToPage();
    // Keep the existing input, demo, scroll position and canvas while auth resolves.
    if(initialLanding && state.page==='landing'){
      const template=document.createElement('template');
      template.innerHTML=landingPage();
      for(const selector of ['.v4-news','.v4-sub','.v4-actions [data-route]','#pricing p:last-of-type']){
        const current=initialLanding.querySelector(selector);
        const updated=template.content.querySelector(selector);
        if(current && updated)current.innerHTML=updated.innerHTML;
      }
      const limits=template.content.querySelector('.v4-limit-note');
      if(limits && !initialLanding.querySelector('.v4-limit-note'))initialLanding.querySelector('.sample-link')?.after(limits);
      return;
    }
    render();
    return;
  }
  if (!isVerifiedUser(state.auth.user)) {
    state.auth.status = 'signed-in-unverified';
    state.auth.pendingEmail = state.auth.user?.email || state.auth.pendingEmail;
    const decision = decideAuthRoute(state.auth.redirectTo || state.page, state.auth.session, state.auth.user);
    state.auth.redirectTo = decision.redirectTo || state.auth.redirectTo;
    state.page = 'verify-email';
    if (window.location.hash !== '#verify-email') window.history.replaceState(null, '', '#verify-email');
    render();
    return;
  }
  if (state.cloud.status === 'ready' && state.cloud.userId === state.auth.user?.id) {
    const decision = decideAuthRoute(state.auth.redirectTo || state.page, state.auth.session, state.auth.user);
    state.page = decision.route;
    state.auth.redirectTo = null;
    render();
    return;
  }
  state.auth.status = 'signed-in';
  state.auth.actionError = null;
  state.auth.actionSuccess = null;
  await loadCloudWorkspace();
}

function attachMigrationEvents() {
  document.querySelector('[data-migration-action="skip"]')?.addEventListener('click', () => {
    storage.setMigrationMarker(state.auth.user.id, { completedAt: new Date().toISOString(), skipped: true });
    state.migration = { status: 'ready', summary: null, error: null };
    state.page = state.auth.redirectTo || 'dashboard';
    state.auth.redirectTo = null;
    render();
  });
  document.querySelector('[data-migration-action="import"]')?.addEventListener('click', async (event) => {
    const account = storage.capture();
    event.currentTarget.disabled = true;
    state.migration.error = null;
    try {
      const result = await state.cloud.repository.migrateLocalData();
      if (!storage.isCurrent(account)) return;
      state.workspace = { ...state.workspace, ...result.workspace };
      state.brand = { ...createDefaultBrandProfile(), ...(result.workspace.brandProfile || {}) };
      state.strategies = result.strategies.map((strategy) => normalizeStrategyAudience(strategy));
      state.strategy = state.strategies[0] ? { ...createDefaultStrategy(), ...state.strategies[0] } : createDefaultStrategy();
      state.migration = { status: 'ready', summary: result.summary, error: null };
      state.page = state.auth.redirectTo || 'dashboard';
      state.auth.redirectTo = null;
      render();
      showToast(`Imported ${result.imported.length} strateg${result.imported.length === 1 ? 'y' : 'ies'} into your workspace.`, 'success');
    } catch (error) {
      if (!storage.isCurrent(account)) return;
      state.migration.error = 'The import could not be completed. Your local backup is unchanged.';
      event.currentTarget.disabled = false;
      render();
    }
  });
}

// This demo has no account, storage, generation or workspace side effects.
function openPublicDemo(){
  const sample=createSampleSession();
  sample.briefFilled=true;
  const reached=new Set();
  const milestones=['Demo opened','Demo research viewed','Demo audience viewed','Demo radar viewed','Demo completed'];
  let finished=false;
  const dialog=document.createElement('dialog');
  dialog.className='guided-demo';
  dialog.setAttribute('aria-label','Interactive sample campaign');
  const paint=()=>{
    dialog.innerHTML=sampleOverlay({sample,publicDemo:true});
    const panel=dialog.querySelector('.sample-dialog');
    panel.tabIndex=-1;
    panel.focus({preventScroll:true});
  };
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('click',event=>{
    const button=event.target.closest('[data-onboarding-action]');
    if(!button || button.disabled)return;
    const action=button.dataset.onboardingAction;
    if(action==='sample-signup' && finished){
      window.marketmindTrack?.('Demo signup clicked');
      dialog.close();
      navigate('sign-up');
      return;
    }
    if(action==='sample-leave'){dialog.close();return}
    if(advanceSample(sample,action,button)){
      paint();
      if(sample.stage>0 && !reached.has(sample.stage)){
        reached.add(sample.stage);
        window.marketmindTrack?.(milestones[sample.stage]);
      }
      if(!finished && sample.stage===SAMPLE_STAGE_NAMES.length-1){
        finished=true;
      }
    }
  });
  document.body.append(dialog);
  paint();
  dialog.showModal();
  window.marketmindTrack?.(milestones[0]);
}

function advanceSample(sample,action,element){
  const index=Number(element.dataset.index);
  switch(action){
    case 'sample-fill': sample.briefFilled=true; break;
    case 'sample-claim': {
      const decision=element.dataset.decision;
      sample.claimStates[index]=sample.claimStates[index]===decision?'pending':decision;
      break;
    }
    case 'sample-opp': sample.selectedOpportunity=sample.selectedOpportunity===index?null:index; break;
    case 'sample-stage':
    case 'sample-next': {
      const target=action==='sample-next'?sample.stage+1:Number(element.dataset.stage);
      if(!sampleStageUnlocked(sample)[target])return false;
      sample.stage=target;
      break;
    }
    case 'sample-back': sample.stage=Math.max(0,sample.stage-1);break;
    default:return false;
  }
  return true;
}

function attachPublicEvents() {
  attachThemeEvents();
  const landing = document.querySelector('.landing-page');
  if (landing) {
    landing.querySelectorAll('[data-demo]').forEach(btn=>btn.addEventListener('click',openPublicDemo));
    landing.addEventListener('brief-starter',e=>{starter=String(e.detail||'').slice(0,600);navigate('sign-up')});
    mountLandingMotion(landing);
  }
  document.querySelectorAll('[data-route]').forEach((element) => element.addEventListener('click', (event) => {
    if (element.tagName === 'A') event.preventDefault();
    navigate(element.dataset.route);
  }));
  document.querySelectorAll('[data-action="toggle-public-nav"]').forEach((element) => element.addEventListener('click', () => {
    const isOpen = document.body.classList.toggle('public-nav-open');
    element.setAttribute('aria-expanded', String(isOpen));
    element.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  }));
  document.querySelectorAll('.public-nav-panel a').forEach((element) => element.addEventListener('click', () => document.body.classList.remove('public-nav-open')));
  document.querySelector('#auth-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    const confirmPassword = String(data.get('confirmPassword') || '');
    state.auth.pendingEmail = email;
    if (!isPlausibleEmail(email)) return setAuthFeedback('error', 'Enter a valid email address.', 'auth-email');
    if (state.page === 'sign-up' && password.length < 8) return setAuthFeedback('error', 'Use a password with at least 8 characters.', 'auth-password');
    if (state.page !== 'sign-up' && !password) return setAuthFeedback('error', 'Enter your password.', 'auth-password');
    if (state.page === 'sign-up' && password !== confirmPassword) return setAuthFeedback('error', 'Passwords do not match.', 'auth-password-confirm');
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    state.auth.pendingEmail = email;
    try {
      if (state.page === 'sign-up') {
        const { data: result, error } = await authService.signUp(email, password);
        if (error) throw error;
        state.auth.feedback = { type: 'success', message: 'Verification email sent. Check your inbox to continue.' };
        state.auth.pendingEmail = result?.user?.email || email;
        state.page = 'verify-email';
        window.location.hash = 'verify-email';
        render();
      } else {
        const { data: result, error } = await authService.signIn(email, password);
        if (error) throw error;
        state.auth.session = result?.session || null;
        state.auth.user = result?.user || result?.session?.user || null;
        await applyAuthState(state.auth.session, state.auth.user);
      }
    } catch (error) {
      submit.disabled = false;
      if (state.page === 'sign-in' && /email not confirmed/i.test(String(error?.message || ''))) {
        state.auth.feedback = { type: 'error', message: 'Verify your email before entering the workspace.' };
        state.page = 'verify-email';
        window.history.replaceState(null, '', '#verify-email');
        render();
        return;
      }
      setAuthFeedback('error', authErrorMessage(error));
    }
  });
  document.querySelector('#forgot-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') || '').trim();
    state.auth.pendingEmail = email;
    if (!isPlausibleEmail(email)) return setAuthFeedback('error', 'Enter a valid email address.', 'auth-email');
    const submit = event.currentTarget.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const { error } = await authService.sendPasswordReset(email);
      if (error) throw error;
      state.auth.pendingEmail = email;
      setAuthFeedback('success', 'If an account matches that email, a secure reset link is on its way. Look for the newest MarketMind email and check Spam.');
    } catch (error) {
      submit.disabled = false;
      setAuthFeedback('error', authErrorMessage(error));
    }
  });
  document.querySelector('#reset-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') || '');
    if (password.length < 8) return setAuthFeedback('error', 'Use a password with at least 8 characters.', 'auth-password');
    if (password !== String(data.get('confirmPassword') || '')) return setAuthFeedback('error', 'Passwords do not match.', 'auth-password-confirm');
    const submit = event.currentTarget.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const { error } = await authService.updatePassword(password);
      if (error) throw error;
      state.auth.feedback = { type: 'success', message: 'Password updated. You can sign in with your new password.' };
      state.page = 'sign-in';
      window.location.hash = 'sign-in';
      render();
    } catch (error) {
      submit.disabled = false;
      setAuthFeedback('error', authErrorMessage(error));
    }
  });
  document.querySelector('[data-auth-action="resend"]')?.addEventListener('click', async (event) => {
    const email = state.auth.pendingEmail;
    if (!email) return setAuthFeedback('error', 'Enter your email on the sign-in screen so we know where to send the verification link.');
    if (Date.now() < resendCooldownUntil) {
      const wait = Math.ceil((resendCooldownUntil - Date.now()) / 1000);
      return setAuthFeedback('error', `The last link is still on its way. You can resend again in ${wait}s.`);
    }
    event.currentTarget.disabled = true;
    try {
      const { error } = await authService.resendVerification(email);
      if (error) throw error;
      resendCooldownUntil = Date.now() + 60000;
      setAuthFeedback('success', 'A fresh verification link is on its way. This page watches for it and opens the workspace the moment you verify.');
    } catch (error) {
      event.currentTarget.disabled = false;
      setAuthFeedback('error', authErrorMessage(error));
    }
  });
}

const workspaceNavigationStorage = () => window.localStorage;
let workspaceNavigationHidden = readWorkspaceNavigation(workspaceNavigationStorage);

function setMobileNavigation(open, restoreFocus = false) {
  document.body.classList.toggle('menu-open', open);
  const toggle = document.querySelector('.mobile-menu');
  toggle?.setAttribute('aria-expanded', String(open));
  if (open) document.querySelector('.mobile-drawer-close')?.focus();
  else if (restoreFocus) toggle?.focus();
}

function renderShell(content) {
  const brandName = state.workspace.workspaceName || state.brand.name || 'Your workspace';
  const pauseNotice = generationPaused() ? '<div class="config-notice workspace-sync-notice" role="status">Live research and AI generation are paused. You can still save drafts, review evidence and open saved work.</div>' : '';
  const workspaceSyncNotice = state.cloud.error ? `<div class="config-notice workspace-sync-notice" role="alert">${icon('alert', 15)}<span>Your account is signed in, but workspace sync is unavailable right now. Changes stay on this device until you <button class="inline-link" type="button" data-action="retry-cloud">retry the connection</button>.</span></div>` : '';
  root.innerHTML = sanitizeProductCopy(`
    <div class="app-shell${workspaceNavigationHidden ? ' is-workspace-nav-hidden' : ''}">
      <aside class="sidebar" id="sidebar" aria-label="Workspace navigation panel">
        <button class="mobile-drawer-close quiet-button" type="button" data-action="close-menu">Close navigation</button>
        <div class="workspace-sidebar-heading">
          <div class="brand-lockup"><div class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></div><div class="workspace-sidebar-brand"><div class="brand-name">MarketMind</div></div></div>
          <button class="workspace-nav-toggle" type="button" aria-controls="workspace-nav-content" aria-expanded="${!workspaceNavigationHidden}" aria-label="${workspaceNavigationLabel(workspaceNavigationHidden)}" title="${workspaceNavigationLabel(workspaceNavigationHidden)}" data-action="toggle-workspace-navigation">${icon('sidebarPanel', 18)}</button>
        </div>
        <div class="workspace-nav-content" id="workspace-nav-content">
          <details class="account-menu">
            <summary class="workspace-switcher" aria-label="Open workspace and account menu">
            <div class="avatar">${escapeHtml(initials(state.brand.name))}</div>
            <div class="workspace-copy"><strong>${escapeHtml(brandName)}</strong><span>${escapeHtml(state.auth.user?.email || 'Workspace account')}</span></div>
            ${icon('chevron', 15)}
            </summary>
            <div class="account-popover"><button type="button" data-route="history">${icon('grid', 15)} Strategy history</button><button type="button" data-route="workspace">${icon('settings', 15)} Workspace settings</button><button type="button" data-route="brand">${icon('message', 15)} Brand voice</button><button type="button" data-action="open-feedback">${icon('message', 15)} Send beta feedback</button><div class="account-popover-rule"></div><button type="button" data-auth-action="sign-out">${icon('arrow', 15)} Sign out</button></div>
          </details>
        ${sidebarNav()}
        <div class="sidebar-bottom">
          <div class="sidebar-rule"></div>
          <button class="sidebar-help" type="button" data-onboarding-open="choice">${icon('book',16)} <span>Show welcome guide</span></button><button class="sidebar-help" type="button" data-action="help">${icon('book', 16)} <span>Explore example workspace (no AI)</span></button>
          <div class="sidebar-footer"><span>MARKETMIND AI</span><span>v0.5</span></div>
        </div>
        </div>
      </aside>
      <div class="mobile-backdrop" data-action="close-menu"></div>
      <main class="main-content">
        <header class="topbar">
          <button class="mobile-menu" type="button" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="${document.body.classList.contains('menu-open')}" data-action="open-menu">☰</button>
          <div class="breadcrumb"><span>${escapeHtml(brandName)}</span><span class="breadcrumb-separator">/</span><strong>${escapeHtml(pageLabel(state.page))}</strong></div>
          <div class="topbar-actions">${themeToggleMarkup()}<button class="icon-button" type="button" aria-label="Help and feedback" title="Help and feedback" data-action="open-feedback">?</button><div class="topbar-divider"></div><button class="profile-avatar profile-avatar-button" type="button" data-route="workspace" aria-label="Open workspace settings">${escapeHtml(initials(state.brand.name || state.auth.user?.email))}</button></div>
        </header>
        <div class="page-wrap"><details hidden data-founding style="margin:0 0 1rem"><summary style="width:fit-content;cursor:pointer;background:#d7fc65;color:#141711;padding:.55rem 1rem;border-radius:2rem;font-weight:700"></summary><p>You get early access to new features and priority consideration for requests. When paid plans launch, your first three paid months are 50% off. No automatic upgrade.</p></details>${workspaceSyncNotice}${pauseNotice}${getRuntimeAccess()?.compact && !generationPaused()?'<div class="run-meter"><span class="meter-dot"></span><span data-usage aria-live="polite"></span><button type="button" data-meter-refresh>Refresh usage</button><button type="button" data-onboarding-open="sample">Explore example · 0 runs</button></div>':''}${brandPinNotice()}${state.page === 'history' || (state.page === 'dashboard' && state.strategies.length === 0) ? '' : progressionRail()}${content}</div>
      </main>
      <div id="toast-region" class="toast-region" aria-live="polite"></div>${deleteAccountModal()}${betaFeedbackModal()}${accessRequestModal()}${onboardingModal()}
    </div>`);
  attachGlobalEvents();
  showMembership();
  updateMeter();
  root.querySelector('[data-meter-refresh]')?.addEventListener('click',()=>updateMeter(true));
  if(root.querySelector('[data-brief-copy]'))attachExports(briefText(state.strategy,currentCampaignStrategy(),selectedOpportunity(),currentResearch().sources||[]),showToast);
  const welcome = root.querySelector('.welcome-tour-dialog');
  if (welcome) {
    root.querySelectorAll('.app-shell > .sidebar, .app-shell > .main-content, .app-shell > .mobile-backdrop').forEach(el => { el.inert = true; });
    welcome.querySelector('#onboarding-title')?.focus();
    welcome.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const controls = [...welcome.querySelectorAll('button:not([disabled])')].filter(el => el.getClientRects().length);
      if (!controls.length) return;
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
  }
}

// Persistent sidebar navigation: the five stages with their live status,
// plus the library pages. Locked stages explain why instead of hiding.
function sidebarNav() {
  const statuses = journeyState();
  const link = (route, label, iconName, extra = '') => `<button class="side-link${state.page === route ? ' is-active' : ''}" type="button" data-route="${route}"${state.page === route ? ' aria-current="page"' : ''}>${icon(iconName, 15)}<span>${label}</span>${extra}</button>`;
  const stages = JOURNEY_STAGES.map((stage, index) => {
    const status = statuses[index] || {};
    const active = state.page === stage.id;
    const stateLabel = status.needsReview ? 'Needs review' : status.complete ? 'Complete' : status.unlocked ? 'Available' : 'Locked';
    const badge = status.needsReview ? `<em class="side-badge review" aria-hidden="true">${icon('clock', 11)}</em>` : status.complete ? `<em class="side-badge done" aria-hidden="true">${icon('check', 11)}</em>` : status.unlocked ? '' : `<em class="side-badge locked" aria-hidden="true">${icon('lock', 11)}</em>`;
    return `<button class="side-link side-stage${active ? ' is-active' : ''}${status.unlocked ? '' : ' is-locked'}" type="button" data-route="${stage.id}" aria-label="${stage.label}, ${stateLabel}" title="${stage.label} · ${stateLabel}" ${status.unlocked ? '' : 'disabled'}${active ? ' aria-current="page"' : ''}><span class="side-num" aria-hidden="true">0${index + 1}</span><span class="side-label">${stage.label}</span>${badge}</button>`;

  }).join('');
  return `<nav class="side-nav" aria-label="Workspace">
    ${link('dashboard', 'Dashboard', 'grid')}
    <div class="side-group"><div class="eyebrow">Your journey</div>${stages}</div>
    <div class="side-group"><div class="eyebrow">Library</div>${link('history', 'Strategy history', 'clock')}${link('brand', 'Brand voice', 'message')}${link('workspace', 'Workspace settings', 'settings')}</div>
  </nav>`;
}

function pageLabel(page) {
  return PAGE_LABELS[page] || 'Dashboard';
}

const JOURNEY_STAGES = [
  { id: 'strategy', short: 'Strategy', label: 'Strategy brief', icon: 'book' },
  { id: 'research', short: 'Market', label: 'Market intelligence', icon: 'radar' },
  { id: 'audience', short: 'Audience', label: 'Audience intelligence', icon: 'message' },
  { id: 'radar', short: 'Radar', label: 'Opportunity radar', icon: 'radar' },
  { id: 'campaigns', short: 'Campaign', label: 'Campaign strategy', icon: 'layers' },
];

function journeyState() {
  // Progression reflects saved work only: an in-memory brief draft (for
  // example the onboarding prefill) must not mark a stage complete before
  // the user saves it or starts research.
  const saved = state.strategies.find((item) => item.id === state.strategy?.id);
  const strategy = saved || {};
  const hasBrief = Boolean(strategy.idea?.trim() && strategy.market?.trim());
  const researchStatus = researchStageStatus(strategy.research);
  const hasResearch = researchStatus === 'complete';
  const qualityBlocked = researchNeedsReview(strategy.research);
  const researchPartial = researchStatus === 'partial';
  const hasAudience = Boolean(strategy.audienceInsights);
  const hasReviewedAudience = getRadarEligibleAudienceItems(strategy.audienceInsights, strategy.research).length > 0;
  const hasOpportunity = Boolean(strategy.selectedOpportunityId);
  const hasCampaign = strategy.campaignStrategy?.meta?.status === 'ready';
  const radarComplete = Boolean(strategy.opportunityRadar?.opportunities?.length) || strategy.opportunityRadar?.meta?.status === 'ready';
  const review = journeyStageReview(strategy);
  return [
    { unlocked: true, complete: hasBrief, needsReview: false },
    { unlocked: hasBrief, complete: hasResearch, needsReview: researchPartial || (hasResearch && review.research) },
    { unlocked: hasBrief && !qualityBlocked, complete: hasAudience, needsReview: hasAudience && (review.audience || qualityBlocked) },
    { unlocked: hasReviewedAudience && !qualityBlocked, complete: radarComplete, needsReview: radarComplete && (review.radar || qualityBlocked) },
    { unlocked: hasOpportunity && !qualityBlocked, complete: hasCampaign, needsReview: hasCampaign && (review.campaign || qualityBlocked) },
  ];
}

function journeyCurrentStage() {
  if (state.page === 'dashboard') {
    const index = journeyState().findIndex((item) => !item.complete && item.unlocked);
    return index >= 0 ? JOURNEY_STAGES[index].id : JOURNEY_STAGES[JOURNEY_STAGES.length - 1].id;
  }
  return JOURNEY_STAGES.some((stage) => stage.id === state.page) ? state.page : 'strategy';
}

function progressionRail() {
  const statuses = journeyState();
  const current = journeyCurrentStage();
  const completedCount = statuses.filter((item) => item.complete && !item.needsReview).length;
  const nextLocked = statuses.findIndex((item) => !item.unlocked);
  const reviewStages = JOURNEY_STAGES.filter((stage, index) => statuses[index]?.needsReview);
  const nextActionIndex = statuses.findIndex((item) => item.needsReview || (item.unlocked && !item.complete));
  const lockedCopy = ['Start with a strategy question and market.', 'Save a strategy brief first.', 'Complete audience intelligence first.', 'Approve or validate a source-backed audience claim first.', 'Select an opportunity from the radar first.'];
  const actionCopy = ['Add your strategy question and market.', 'Run market research to ground this brief.', 'Build the audience picture for this brief.', 'Open the radar and select an opportunity.', 'Develop the campaign strategy.'];
  return `<section class="progression-wrap" aria-label="Strategy progression"><div class="progression-header"><div><div class="eyebrow">YOUR PROGRESSION</div><p>Complete the next available stage.</p></div><span class="progression-count">${completedCount} / ${JOURNEY_STAGES.length} complete</span></div><progress class="journey-completion" aria-label="Stages complete" value="${completedCount}" max="${JOURNEY_STAGES.length}"></progress><div class="progression-rail" role="list">${JOURNEY_STAGES.map((stage, index) => { const status = statuses[index]; const isCurrent = stage.id === current; const stateClass = status.needsReview ? 'needs-review' : status.complete ? 'complete' : status.unlocked ? 'available' : 'locked'; return `<button class="progression-stage ${stateClass} ${isCurrent ? 'current' : ''}" type="button" data-route="${stage.id}" ${status.unlocked ? '' : 'disabled'} aria-current="${isCurrent ? 'step' : 'false'}" aria-label="${stage.label}${status.complete ? (status.needsReview ? ', needs review after newer intelligence' : ', completed') : status.unlocked ? ', available' : `, locked. ${lockedCopy[Math.min(index, lockedCopy.length - 1)]}`}" title="${status.needsReview ? `${stage.label} needs review after newer intelligence` : status.unlocked ? stage.label : lockedCopy[Math.min(index, lockedCopy.length - 1)]}"><span class="progression-number">${status.complete ? (status.needsReview ? icon('clock', 12) : icon('check', 13)) : `0${index + 1}`}</span><span class="progression-stage-copy"><strong>${stage.short}</strong><small>${status.needsReview ? 'Needs review' : status.complete ? 'Complete' : status.unlocked ? (isCurrent ? 'In progress' : 'Available') : 'Locked'}</small></span><span class="progression-icon">${icon(stage.icon, 15)}</span></button>${index < JOURNEY_STAGES.length - 1 ? `<span class="progression-connector ${statuses[index + 1].unlocked ? 'active' : ''}" aria-hidden="true"></span>` : ''}`; }).join('')}</div>${nextActionIndex >= 0 ? (statuses[nextActionIndex].needsReview ? `<div class="progression-helper stale"><span class="helper-lock">${icon('clock', 13)}</span><span><strong>${JOURNEY_STAGES[nextActionIndex].label}</strong> needs review before you build on it.</span><button class="inline-link" type="button" data-route="${JOURNEY_STAGES[nextActionIndex].id}">Review ${JOURNEY_STAGES[nextActionIndex].short} ${icon('arrow', 13)}</button></div>` : `<div class="progression-helper"><span class="helper-lock">${icon('arrow', 13)}</span><span><strong>Next up: ${JOURNEY_STAGES[nextActionIndex].label}</strong> · ${actionCopy[Math.min(nextActionIndex, actionCopy.length - 1)]}</span><button class="inline-link" type="button" data-route="${JOURNEY_STAGES[nextActionIndex].id}">Continue ${JOURNEY_STAGES[nextActionIndex].short} ${icon('arrow', 13)}</button></div>`) : (nextLocked >= 0 ? `<div class="progression-helper"><span class="helper-lock">${icon('lock', 13)}</span><span><strong>Next up: ${JOURNEY_STAGES[nextLocked].label}</strong> · ${lockedCopy[Math.min(nextLocked, lockedCopy.length - 1)]}</span><button class="inline-link" type="button" data-route="${nextLocked === 0 ? 'strategy' : JOURNEY_STAGES[Math.max(0, nextLocked - 1)].id}">${nextLocked === 0 ? 'Begin' : 'Continue previous stage'} ${icon('arrow', 13)}</button></div>` : (reviewStages.length ? `<div class="progression-helper stale"><span class="helper-lock">${icon('clock', 13)}</span><span><strong>${reviewStages.map((stage) => stage.label).join(' and ')}</strong> ${reviewStages.length === 1 ? 'needs' : 'need'} review: newer intelligence was added later.</span><button class="inline-link" type="button" data-route="${reviewStages[0].id}">Review ${reviewStages[0].short} ${icon('arrow', 13)}</button></div>` : `<div class="progression-helper ready"><span class="helper-lock">${icon('check', 13)}</span><span><strong>Your intelligence path is complete.</strong> Revisit any stage to keep refining the direction.</span></div>`))}</section>`;
}

function migrationPage() {
  const summary = state.migration.summary || {};
  return `<div class="migration-page page-entrance"><div class="migration-card"><div class="auth-icon">${icon('refresh', 23)}</div><div class="eyebrow">WELCOME TO YOUR WORKSPACE</div><h1>Bring your existing<br><em>context with you.</em></h1><p>We found local MarketMind work in this browser. Review the one-time import before anything is copied to your private workspace. Your local backup stays here.</p><div class="migration-summary"><div><strong>${summary.importableStrategyCount || 0}</strong><span>strateg${summary.importableStrategyCount === 1 ? 'y' : 'ies'} ready to import</span></div><div><strong>${summary.workspaceFieldCount || 0}</strong><span>workspace defaults to add</span></div><div><strong>${summary.brandFieldCount || 0}</strong><span>brand fields to fill</span></div><div><strong>${summary.conflictingStrategyCount || 0}</strong><span>existing conflicts kept remote</span></div></div>${state.migration.error ? `<div class="form-feedback error" role="alert">${escapeHtml(state.migration.error)}</div>` : ''}<div class="migration-actions"><button class="button button-primary" type="button" data-migration-action="import">Import into workspace ${icon('arrow', 16)}</button><button class="button button-secondary" type="button" data-migration-action="skip">Skip for now</button></div><small class="migration-note">Local data is retained as a browser backup until you remove it explicitly.</small></div></div>`;
}

function sectionEyebrow(number, label, detail = '') {
  return `<div class="section-heading"><div class="section-number">${number}</div><div><div class="eyebrow">${label}</div>${detail ? `<p>${detail}</p>` : ''}</div></div>`;
}

function dashboardPage() {
  const firstAction = firstWorkspaceAction(state);
  if (firstAction !== 'existing') {
    const canSetUp = firstAction === 'set-up-brand';
    const resume = firstAction === 'resume-brief';
    const primary = canSetUp
      ? '<button class="button button-primary" type="button" data-onboarding-open="questions">Set up my brand</button>'
      : `<button class="button button-primary" type="button" data-route="strategy">${resume ? 'Continue my first brief' : 'Create my first brief'}</button>`;
    return `<div class="dashboard-page dashboard-first-run page-entrance">
      <div class="page-header dashboard-header"><div><div class="eyebrow">${greeting()} · WORKSPACE</div><h1>${canSetUp ? 'Set up your workspace.' : 'Start with a question.'}</h1><p>${canSetUp ? 'Answer five short questions about your brand, goal, audience, market and first brief. Your answers fill editable fields and do not start AI or research.' : 'Give your first strategy a goal and a market. Creating a brief does not start research or use credits.'}</p></div></div>
      <section class="content-card first-run-actions" aria-label="Get started">
        ${primary}
        <button class="quiet-button" type="button" data-onboarding-open="sample">Explore example workspace (no AI)</button>
        ${canSetUp ? '<button class="quiet-button" type="button" data-route="strategy">Start on my own</button>' : ''}
      </section>
      <details class="first-run-details">
        <summary>See the workflow and setup options</summary>
        <p>Save a brief, approve source-backed audience claims, then select an opportunity.</p>
        ${progressionRail()}
        <div class="first-run-optional"><button class="quiet-button" type="button" data-route="brand">Edit brand profile</button></div>
      </details>
    </div>`;
  }
  const recent = state.strategies.slice(0, 3);
  // Anchor the intelligence path to the currently open project, matching the
  // progression rail, and fall back to the most recently updated one.
  const active = state.strategies.find((item) => item.id === state.strategy?.id) || state.strategies[0] || null;
  const brandReady = brandHasContent(state.brand);
  const activeResearchStatus = researchStageStatus(active?.research);
  const researchReady = activeResearchStatus === 'complete';
  const audienceReady = Boolean(active?.audienceInsights);
  const audienceReview = getAudienceReviewSummary(active?.audienceInsights);
  const radarReady = getRadarEligibleAudienceItems(active?.audienceInsights, active?.research).length > 0 && (Boolean(active?.opportunityRadar?.opportunities?.length) || active?.opportunityRadar?.meta?.status === 'ready');
  const campaignReady = active?.campaignStrategy?.meta?.status === 'ready';
  const next=nextBriefStep(active,{researchReady,needsReview:researchNeedsReview(active?.research)||activeResearchStatus==='partial',audienceReady,approved:getRadarEligibleAudienceItems(active?.audienceInsights,active?.research).length>0,radarReady,campaignReady});
  const intelligenceSteps = [
    { route: 'strategy', number: '01', label: 'Strategy brief', detail: state.strategies.length ? `${state.strategies.length} saved ${state.strategies.length === 1 ? 'brief' : 'briefs'}` : 'Start with a clear question', ready: state.strategies.length > 0 },
    { route: 'research', number: '02', label: 'Market intelligence', detail: researchReady ? `${active.research.sources?.length || 0} sources · ${capitalize(active.research.meta?.aiStatus || 'limited')}` : activeResearchStatus === 'partial' ? 'Partial run · needs review' : 'Not started', ready: researchReady },
    { route: 'audience', number: '03', label: 'Audience intelligence', detail: audienceReady ? `${audienceReview.reviewedCount}/${audienceReview.total} claims reviewed` : 'Not started', ready: audienceReady },
    { route: 'radar', number: '04', label: 'Opportunity radar', detail: radarReady ? (active.opportunityRadar.opportunities?.length ? `${active.opportunityRadar.opportunities.length} openings surfaced` : 'Analysis saved') : 'Not started', ready: radarReady },
    { route: 'campaigns', number: '05', label: 'Campaign strategy', detail: campaignReady ? 'Strategy saved' : 'Not started', ready: campaignReady },
  ];
  return `
    <div class="dashboard-page page-entrance">
      <div class="page-header dashboard-header"><div><div class="eyebrow">${greeting()} · WORKSPACE</div><h1>What should we<br><em>figure out today?</em></h1><p>Turn market evidence into your next move.</p></div><button class="button button-primary" type="button" data-route="strategy" data-new-strategy="true">${icon('plus', 17)} New strategy</button></div>
      <section class="hero-panel">
        <div class="hero-copy"><div class="status-kicker"><span class="status-pulse"></span> NEXT STEP · ${next.stage}</div><h2>${escapeHtml(next.label)}</h2><p>${escapeHtml(shortIdea(active?.idea || 'Start a question using your brand context.'))}</p><button class="text-button" type="button" data-action="resume-strategy" data-id="${escapeHtml(active?.id || '')}" data-resume="${next.route}">Continue ${next.section} ${icon('arrow', 16)}</button></div>
        <div class="hero-diagram" aria-label="MarketMind workflow diagram"><div class="diagram-orbit orbit-one"></div><div class="diagram-orbit orbit-two"></div><div class="diagram-core">${icon('message', 24)}<span>YOUR<br>QUESTION</span></div><div class="diagram-node node-top">MARKET<br>SIGNALS</div><div class="diagram-node node-right">AUDIENCE<br>CONTEXT</div><div class="diagram-node node-bottom">NEXT<br>MOVE</div><div class="diagram-line line-a"></div><div class="diagram-line line-b"></div><div class="diagram-line line-c"></div></div>
      </section>

      <section class="dashboard-intelligence" aria-labelledby="dashboard-intelligence-title">
        <div class="dashboard-section-heading"><div><div class="eyebrow">YOUR INTELLIGENCE PATH${active?.idea ? ` · ${escapeHtml(shortIdea(active.idea))}` : ''}</div><h2 id="dashboard-intelligence-title">See what is ready to use.</h2></div><button class="quiet-button" type="button" data-route="workspace">Workspace defaults ${icon('arrow', 14)}</button></div>
        <div class="dashboard-signal-grid">${intelligenceSteps.map((item) => `<button class="dashboard-signal ${item.ready ? 'ready' : 'not-started'}" type="button" data-route="${item.route}"><span class="dashboard-signal-number">${item.number}</span><span class="dashboard-signal-copy"><strong>${item.label}</strong><small>${item.detail}</small></span>${icon('arrow', 14)}</button>`).join('')}</div>
      </section>
      <div class="dashboard-grid">
        <section class="content-card recent-card"><div class="card-heading"><div><div class="eyebrow">WORK IN PROGRESS</div><h3>Recent strategies</h3></div>${recent.length ? '<button class="quiet-button" type="button" data-route="history">View all</button>' : ''}</div>${recent.length ? recent.map(strategyRow).join('') : emptyRecent()}</section>
<section class="content-card context-card"><div class="card-heading"><div><div class="eyebrow">YOUR CONTEXT</div><h3>Brand profile</h3></div><button class="quiet-button" type="button" data-route="brand">Edit</button></div><div class="context-preview"><div class="context-avatar">${escapeHtml(initials(state.brand.name))}</div><div><strong>${escapeHtml(state.brand.name || (brandReady ? 'Unnamed brand' : 'Add your brand'))}</strong><span>${escapeHtml(state.brand.industry || 'Industry not set')}</span></div></div><div class="context-state ${brandReady ? 'ready' : 'not-started'}"><span class="context-state-dot"></span><span>${brandReady ? 'Brand context is ready to travel with new work.' : 'Brand context is not set yet.'}</span></div><p class="card-note">${brandReady ? 'Your brand voice will shape every strategy you create.' : 'Define your voice once, then reuse it across the workspace.'}</p></section>
      </div>
    </div>`;
}

function strategyRow(strategy) {
  return `<button class="strategy-row" type="button" data-action="open-strategy" data-id="${escapeHtml(strategy.id)}"><span class="strategy-icon">${icon(strategyStageIcon(strategy), 16)}</span><span class="strategy-row-copy"><strong>${escapeHtml(strategy.idea)}</strong><span>${escapeHtml(strategyStageLabel(strategy, researchStageStatus(strategy.research)))} · ${escapeHtml(strategy.market || strategy.platforms?.join(', ') || 'Market to define')}</span></span><span class="strategy-date">${formatDate(strategyUpdatedAt(strategy))}</span>${icon('arrow', 15)}</button>`;
}

function competitorTag(competitor) {
  return `<span class="input-tag">${escapeHtml(competitor)}<button type="button" data-action="remove-competitor" data-competitor="${escapeHtml(competitor)}" aria-label="Remove ${escapeHtml(competitor)}">${icon('close', 12)}</button></span>`;
}

function emptyRecent() {
  return `<div class="empty-state compact"><div class="empty-icon">${icon('book', 20)}</div><div><strong>No strategies yet</strong><p>Your next clear direction starts with a question.</p></div><button class="quiet-button" type="button" data-route="strategy" data-new-strategy="true">Create one ${icon('arrow', 14)}</button></div>`;
}

function strategyPage() {
  const strategy = state.strategy;
  const workspace = state.workspace;
  const audience = strategy.audience || workspace.defaultAudience || "";
  const market = strategy.market || workspace.defaultMarket || "";
  const platform = strategy.platforms?.[0] || workspace.defaultPlatform || "";
  const objective = strategy.objective || workspace.defaultObjective || "";
  const isValid = strategy.idea.trim().length > 0;
  return `
    <div class="strategy-page page-entrance">
      <div class="page-header strategy-header"><div><div class="eyebrow">NEW STRATEGY · START HERE</div><h1>Build your<br><em>strategy brief.</em></h1><p>Review the brand, question, audience and market.</p></div><div class="step-indicator"><div class="step active"><span>01</span><small>Brief</small></div><div class="step-line"></div><div class="step"><span>02</span><small>Intelligence</small></div><div class="step-line"></div><div class="step"><span>03</span><small>Direction</small></div></div></div>
      <form id="strategy-form" class="strategy-layout" novalidate>
        <div class="strategy-main">
          <div class="form-card" role="note"><strong>Use public or fictional information</strong>${getRuntimeAccess()?.compact ? '<p>Research searches three angles. Each stage uses one run. Tavily receives search terms and Groq receives your brief and excerpts. You can use up to four runs a day across all stages, subject to shared capacity.</p>' : ''}<p>Do not enter personal, sensitive, or confidential information in the brief, Brand Voice, or sources. If generation is available and you request it, configured providers may receive your search queries or strategy context. <a href="/privacy.html">Privacy details</a>.</p></div>
          <section class="form-card brand-context-summary">${sectionEyebrow("00", "BRAND VOICE & CONTEXT", "Your workspace foundation for this brief.")}${brandContextSection()}</section>
          <section class="form-card strategy-step strategy-question">${sectionEyebrow("01", "WHAT ARE YOU TRYING TO SOLVE?", "Start with the change you want to create.")}
            <div class="field large-field"><label for="strategy-idea">Your strategy question <span class="required">*</span></label><textarea id="strategy-idea" name="idea" maxlength="600" rows="5" placeholder="What challenge, launch, or opportunity are you exploring?">${escapeHtml(strategy.idea)}</textarea><div class="field-meta"><span>Be specific about the decision or change you want to make.</span><span id="idea-count">${strategy.idea.length} / 600</span></div><div id="idea-error" class="field-error" role="alert"></div></div>
            <div class="example-callout"><div class="example-label">EXAMPLE</div><p>“I want to make running more exciting for Gen Z in India.”</p><button class="inline-link" type="button" data-action="use-example">Use this example ${icon("arrow", 14)}</button></div>
          </section>
          <section class="form-card strategy-steps-card">${sectionEyebrow("02", "WHO ARE YOU TRYING TO REACH?", "Name the people this strategy should understand.")}<div class="field"><label for="strategy-audience">Audience</label><input id="strategy-audience" name="audience" maxlength="180" value="${escapeHtml(audience)}" placeholder="e.g. First-time founders in India"></div></section>
          <section class="form-card strategy-steps-card">${sectionEyebrow("03", "WHERE DOES THIS MATTER?", "Market context keeps intelligence relevant.")}<div class="field"><label for="strategy-market">Market / region <span class="required">*</span></label><input id="strategy-market" name="market" list="market-suggestions" maxlength="100" value="${escapeHtml(market)}" placeholder="e.g. India"><datalist id="market-suggestions"><option>India</option><option>United States</option><option>United Kingdom</option><option>Global</option><option>Southeast Asia</option><option>Australia</option></datalist><div class="field-meta"><span>Trends and audience behavior are geographically dependent.</span></div><div id="market-error" class="field-error" role="alert"></div></div></section>
          <section class="form-card strategy-steps-card">${sectionEyebrow("04", "WHAT DO YOU WANT TO ACHIEVE?", "Choose the primary job for this strategy.")}<div class="field"><label for="strategy-objective">Objective</label><select id="strategy-objective" name="objective"><option value="">Choose an objective</option>${["Awareness", "Engagement", "Consideration", "Conversion", "Retention", "Launch", "Community Building"].map((item) => `<option ${objective === item ? "selected" : ""}>${item}</option>`).join("")}</select></div></section>
          <details class="optional-details"><summary><span><span class="eyebrow">OPTIONAL CONTEXT</span><strong>Add context</strong></span><span class="optional-summary">Platform and competitors ${icon("chevron", 14)}</span></summary><div class="optional-details-body"><div class="form-grid"><div class="field"><label for="strategy-platform">Primary platform</label><select id="strategy-platform" name="platform"><option value="">Choose a platform</option>${["Instagram", "LinkedIn", "YouTube", "TikTok", "Website", "Multi-platform"].map((item) => `<option ${platform === item ? "selected" : ""}>${item}</option>`).join("")}</select></div><div class="field" ${getRuntimeAccess()?.compact ? 'hidden' : ''}><label for="strategy-depth">Research depth</label><select id="strategy-depth" name="researchDepth">${RESEARCH_DEPTH_OPTIONS.map((option) => `<option value="${option.id}" ${strategy.researchDepth === option.id ? "selected" : ""}>${option.label}</option>`).join("")}</select><div class="field-meta"><span id="depth-description">${escapeHtml(RESEARCH_DEPTH_OPTIONS.find((option) => option.id === strategy.researchDepth)?.description || RESEARCH_DEPTH_OPTIONS[1].description)}</span></div></div></div><div class="field"><label for="competitor-entry">Competitors <span class="optional">OPTIONAL</span></label><div class="tag-input"><div id="competitor-tags" class="tag-list">${(strategy.competitors || []).map(competitorTag).join("")}</div><input id="competitor-entry" maxlength="80" placeholder="Add brands for MarketMind to watch..." aria-describedby="competitor-help"></div><div id="competitor-help" class="field-meta"><span>Press Enter or comma after each brand.</span></div></div></div></details>
          
        </div>
        <aside class="strategy-aside"><div class="aside-card strategy-brief-aside"><div class="aside-mark">${icon("book", 18)}</div><div class="eyebrow">A USEFUL BRIEF</div><h3>Clarity gives intelligence somewhere to go.</h3><p>A clear brief grounds your next decision.</p><div class="aside-divider"></div><div class="aside-list"><div><span class="list-check">${icon("check", 13)}</span><span>One clear question</span></div><div><span class="list-check">${icon("check", 13)}</span><span>A defined audience</span></div><div><span class="list-check">${icon("check", 13)}</span><span>A market to understand</span></div></div></div><div class="form-actions"><button class="button button-primary button-wide" type="submit" ${isValid && !generationPaused() ? "" : "disabled"}>${icon("radar", 17)} Research Market</button><button class="text-button centered" type="button" data-action="save-strategy-draft">Save for later</button></div></aside>
      </form>
    </div>`;
}

function brandContextSection() {
  const pinned = state.strategy?.brandSnapshot;
  if (pinned && brandHasContent(pinned)) {
    return `<div class="brand-summary-ready"><div class="context-avatar">${escapeHtml(initials(pinned.name))}</div><div><strong>${escapeHtml(pinned.name || "Brand name not set")}</strong><span>${escapeHtml(pinned.industry || "Industry not set")} · ${escapeHtml(pinned.voice?.tone || "")}</span></div></div><div class="field-meta brand-context-note"><span>This brief keeps its own copy of ${escapeHtml(pinned.name ? pinned.name + "'s" : "this")} Brand Voice, pinned ${escapeHtml(formatDate(state.strategy.brandPinnedAt || state.strategy.updatedAt || state.strategy.createdAt))}. Editing the workspace Brand Voice will not change future runs for this brief.</span></div>`;
  }
  if (brandHasContent(state.brand)) {
    const pinStatus = brandPinStatus({ strategy: state.strategy, savedStrategies: state.strategies });
    const pinAction = pinStatus === 'unpinned-saved' ? `<div class="brand-pin-action"><button class="quiet-button" type="button" data-action="pin-strategy-brand">${icon('check', 14)} Pin ${escapeHtml(state.brand.name ? state.brand.name + "'s" : "the workspace")} Brand Voice to this brief</button><span class="brand-pin-hint">Pinning keeps future runs for this brief on this brand, even if the workspace Brand Voice changes later.</span></div>` : '';
    return `<div class="brand-summary-ready"><div class="context-avatar">${escapeHtml(initials(state.brand.name))}</div><div><strong>${escapeHtml(state.brand.name || "Brand name not set")}</strong><span>${escapeHtml(state.brand.industry || "Category not set")} · ${escapeHtml(state.brand.voice?.tone || "Tone not set")}${state.brand.audience ? ` · ${escapeHtml(state.brand.audience)}` : ''}</span></div><button class="quiet-button" type="button" data-action="edit-strategy-brand">${state.brand.name ? 'Edit brand details & voice' : 'Add name / edit voice'}</button></div><p class="card-note brand-detail-tip">Optional: edit brand details, tone, guidelines and examples to tailor future campaigns when generation is available.</p><div class="field-meta brand-context-note"><span>${pinStatus === 'unpinned-saved' ? `Pin a brand to this brief before future AI runs.` : `Briefs here use ${escapeHtml(state.brand.name ? state.brand.name + "'s" : "this workspace's")} Brand Voice, pinned to the brief when it is first saved.`}</span></div>${pinAction}`;
  }
  return `<div class="brand-summary-empty"><div class="empty-icon">${icon("message", 18)}</div><div><strong>No brand context yet</strong><p>Add a few brand details to start. You can add tone, guidelines and examples later for a more tailored campaign strategy when generation is available.</p></div><button class="quiet-button" type="button" data-action="edit-strategy-brand">Set up brand ${icon("arrow", 14)}</button></div>`;
}

function currentStrategyBrand() {
  return resolveStrategyBrand({ strategy: state.strategy, workspaceBrand: state.brand }) || createDefaultBrandProfile();
}

function pinNewStrategyBrief(strategy) {
  // Only briefs that were never saved pin automatically: they were authored
  // against the Brand Voice shown in section 00. Saved-but-unpinned (legacy)
  // strategies keep their ambiguity until the owner pins one explicitly.
  if (brandPinStatus({ strategy, savedStrategies: state.strategies }) !== 'unsaved') return strategy;
  return pinBrandToStrategy(strategy, state.brand);
}

function brandPinNotice() {
  const stagePages = new Set(['strategy', 'research', 'audience', 'radar', 'campaigns']);
  if (!stagePages.has(state.page) || !state.strategy?.idea) return '';
  const status = brandPinStatus({ strategy: state.strategy, savedStrategies: state.strategies });
  if (status === 'unpinned-saved' && brandHasContent(state.brand)) {
    return `<div class="config-notice brand-pin-notice" role="status">${icon('message', 15)}<span>New AI runs are paused for this saved brief until you choose its brand. <button class="inline-link" type="button" data-action="pin-strategy-brand">Pin ${escapeHtml(state.brand.name || 'the workspace brand')} to this brief</button>, or update Brand Voice first and then pin. Existing results stay unchanged.</span></div>`;
  }
  if (status === 'pinned') {
    const pinnedName = strategyBrandLabel(state.strategy);
    if (pinnedName && pinnedName !== state.brand.name) {
      return `<div class="config-notice brand-pin-notice brand-pin-info" role="status">${icon('check', 15)}<span>This brief uses its pinned brand, ${escapeHtml(pinnedName)}. The workspace Brand Voice (${escapeHtml(state.brand.name || 'not set')}) does not affect it.</span></div>`;
    }
  }
  return '';
}

function historyPage() {
  const strategies = sortStrategiesForHistory(state.strategies);
  return `
    <div class="history-page page-entrance">
      <div class="page-header history-header"><div><div class="eyebrow">STRATEGY HISTORY</div><h1>Every brief,<br><em>kept and reopenable.</em></h1><p>Reopen any saved strategy and its intelligence.</p></div><button class="button button-primary" type="button" data-route="strategy" data-new-strategy="true">${icon('plus', 17)} New strategy</button></div>
      ${strategies.length ? `<section class="content-card history-card"><div class="card-heading"><div><div class="eyebrow">SAVED WORK</div><h3>${strategies.length} ${strategies.length === 1 ? 'strategy' : 'strategies'}</h3></div></div><div class="history-list-full">${strategies.map(historyRow).join('')}</div></section>` : emptyHistory()}
    </div>`;
}

function historyRow(strategy) {
  const brandLabel = strategyBrandLabel(strategy);
  return `<button class="strategy-row history-row-item" type="button" data-action="open-strategy" data-id="${escapeHtml(strategy.id)}"><span class="strategy-icon">${icon(strategyStageIcon(strategy), 16)}</span><span class="strategy-row-copy"><strong>${escapeHtml(strategy.idea || 'Untitled strategy')}</strong><span>${escapeHtml(strategyStageLabel(strategy, researchStageStatus(strategy.research)))} · ${escapeHtml(strategy.market || strategy.platforms?.join(', ') || 'Market to define')}</span><span class="history-brand">${brandLabel ? `Pinned brand · ${escapeHtml(brandLabel)}` : 'Uses workspace Brand Voice'}</span></span><span class="strategy-date">${formatDate(strategyUpdatedAt(strategy))}</span>${icon('arrow', 15)}</button>`;
}

function emptyHistory() {
  return `<section class="content-card"><div class="empty-state compact"><div class="empty-icon">${icon('book', 20)}</div><div><strong>No saved strategies yet</strong><p>Everything you save will be listed here, ready to reopen.</p></div><button class="quiet-button" type="button" data-route="strategy" data-new-strategy="true">Start a strategy ${icon('arrow', 14)}</button></div></section>`;
}

function brandPage() {
  const brand = state.brand;
  const voice = brand.voice;
  return `
    <div class="brand-page page-entrance">
      <div class="page-header"><div><div class="eyebrow">BRAND VOICE STUDIO</div><h1>Make it sound<br><em>like you.</em></h1><p>Set the voice and rules for new strategies.</p></div><button class="button button-primary" type="button" data-action="save-brand">${icon('check', 17)} Save brand voice</button></div>
      <form id="brand-form" class="brand-layout" novalidate>
        <div class="brand-main">
          <section class="form-card">${sectionEyebrow('01', 'BRAND FOUNDATIONS', 'The context behind the work.')}
            <div class="form-grid"><div class="field"><label for="brand-name">Brand name <span class="optional">OPTIONAL</span></label><input id="brand-name" name="name" maxlength="80" value="${escapeHtml(brand.name)}" placeholder="e.g. Nike"></div><div class="field"><label for="brand-industry">Industry / category</label><input id="brand-industry" name="industry" maxlength="80" value="${escapeHtml(brand.industry)}" placeholder="e.g. Sports & wellness"></div></div>
            <div class="field"><label for="brand-description">What does your brand do?</label><textarea id="brand-description" name="description" maxlength="400" rows="3" placeholder="Describe your product, the problem it solves, and why it matters...">${escapeHtml(brand.description)}</textarea><div class="field-meta"><span>Keep it clear and human.</span><span id="description-count">${brand.description.length} / 400</span></div></div>
            <div class="form-grid"><div class="field"><label for="brand-website">Website <span class="optional">OPTIONAL</span></label><input id="brand-website" name="website" type="url" value="${escapeHtml(brand.website)}" placeholder="https://yourbrand.com"></div><div class="field"><label for="brand-audience">Who is your audience?</label><input id="brand-audience" name="audience" maxlength="180" value="${escapeHtml(brand.audience)}" placeholder="e.g. Curious, time-poor urban professionals"></div></div>
          </section>
          <section class="form-card voice-card">${sectionEyebrow('02', 'TONE & PERSONALITY', 'Tone is how you sound. Personality is what people feel.')}
            <div class="field"><label>Preferred tone</label><div class="tone-grid">${TONE_OPTIONS.map((tone) => `<button class="tone-option ${voice.tone === tone ? 'selected' : ''}" type="button" data-tone="${escapeHtml(tone)}"><span class="tone-radio"></span><span>${tone}</span></button>`).join('')}</div></div>
            <div class="field personality-field"><label>Personality traits <span class="field-hint">Choose up to 4</span></label><div class="chip-grid">${PERSONALITY_OPTIONS.map((trait) => `<button class="trait-chip ${voice.personality.includes(trait) ? 'selected' : ''}" type="button" data-trait="${trait}">${voice.personality.includes(trait) ? icon('check', 13) : ''}${trait}</button>`).join('')}</div></div>
            <div class="field"><label for="communication-style">Communication style</label><textarea id="communication-style" name="communicationStyle" maxlength="500" rows="3" placeholder="How should the brand communicate? e.g. Short, direct sentences. Explain the why, not just the what.">${escapeHtml(voice.communicationStyle)}</textarea></div>
          </section>
          <section class="form-card">${sectionEyebrow('03', 'COMMUNICATION RULES', 'The rules that keep every output recognizably yours.')}
            <div class="form-grid"><div class="field"><label for="preferred-words">Words & phrases to use</label><textarea id="preferred-words" name="preferredWords" rows="4" placeholder="Paste words, phrases, or ideas you want to hear...">${escapeHtml(voice.preferredWords)}</textarea></div><div class="field"><label for="avoid-words">Words & phrases to avoid</label><textarea id="avoid-words" name="avoidWords" rows="4" placeholder="Paste clichés, claims, or language to stay away from...">${escapeHtml(voice.avoidWords)}</textarea></div></div>
            <div class="field"><label for="additional-guidelines">Additional brand guidelines</label><textarea id="additional-guidelines" name="additionalGuidelines" rows="3" placeholder="Anything else the team should know about your brand...">${escapeHtml(voice.additionalGuidelines)}</textarea></div>
          </section>
          <section class="form-card examples-card">${sectionEyebrow('04', 'TEACH MARKETMIND HOW YOUR BRAND SOUNDS', 'Paste previous ads, social posts, campaign copy, emails, website messaging, or other examples.')}
            <div id="examples-list">${voice.examples.map((example, index) => exampleField(example, index)).join('')}</div><button class="add-example" type="button" data-action="add-example">${icon('plus', 15)} Add example</button>
          </section>
        </div>
        <aside class="brand-aside"><div class="voice-preview-card"><div class="preview-top"><div class="eyebrow">VOICE PREVIEW</div><span class="live-badge"><i></i> Live</span></div><div class="preview-quote">“${escapeHtml(voice.personality.length ? `${voice.personality[0]} ideas for ${brand.name || 'your brand'}.` : 'Your brand, in a sentence.') }”</div><div class="preview-meta"><span class="preview-swatch"></span><span>${escapeHtml(voice.tone)}</span></div></div><div class="strictness-card"><div class="eyebrow">VOICE STRICTNESS</div><p>How much creative room should MarketMind have?</p><div class="strictness-options">${[['loose','Loose','Stay recognizable, but give the AI creative freedom.'],['balanced','Balanced','Maintain the brand identity while allowing creative exploration.'],['strict','Strict','Stay closely aligned with your voice and communication rules.']].map(([id, label, copy]) => `<button class="strictness-option ${voice.strictness === id ? 'selected' : ''}" type="button" data-strictness="${id}"><span class="strictness-radio"></span><span><strong>${label}</strong><small>${copy}</small></span></button>`).join('')}</div></div><div class="save-reminder">${icon('lock', 15)} <span>Your brand voice is saved locally in this browser.</span></div></aside>
      </form>
    </div>`;
}

function exampleField(example, index) {
  return `<div class="example-field"><div class="example-field-top"><label for="example-${index}">Example ${index + 1}</label>${index > 0 || example ? `<button class="remove-example" type="button" data-action="remove-example" data-index="${index}" aria-label="Remove example ${index + 1}">${icon('close', 15)}</button>` : ''}</div><textarea id="example-${index}" data-example-index="${index}" rows="4" maxlength="1000" placeholder="Paste a piece of real brand communication...">${escapeHtml(example)}</textarea></div>`;
}


const RESEARCH_STAGES = [
  { id: 'understanding', label: 'Understanding strategy' },
  { id: 'queries', label: 'Building research queries' },
  { id: 'searching', label: 'Searching the market' },
  { id: 'evaluating', label: 'Evaluating sources' },
  { id: 'synthesizing', label: 'Synthesizing findings' },
];

function currentResearch() {
  return state.strategy?.research || createEmptyResearch();
}

function researchForStream(research) {
  if (!research) return null;
  // Run history is for the local audit UI; the analysis services only need the
  // active research payload. Keeping it out of the request avoids oversized
  // requests after several research passes.
  const { runs, activeRunId, ...activeResearch } = research;
  return activeResearch;
}

function normalizeStrategyAudience(strategy) {
  if (!strategy?.audienceInsights) return strategy;
  return { ...strategy, audienceInsights: ensureAudienceReviewProfile(strategy.audienceInsights) };
}

function researchLoadingPage() {
  const run = state.researchRun || { current: 'understanding', stages: [] };
  const activeIndex = Math.max(0, RESEARCH_STAGES.findIndex((stage) => stage.id === run.current));
  return `<div class="research-loading page-entrance"><div class="eyebrow">MARKET INTELLIGENCE · LIVE RESEARCH</div><h1>Reading the<br><em>market signals.</em></h1><p class="loading-context">${escapeHtml(state.strategy.idea)}</p><div class="loading-board"><div class="loading-board-top"><span class="status-kicker"><span class="status-pulse"></span> RESEARCH IN PROGRESS</span><span class="loading-depth">${escapeHtml(capitalize(state.strategy.researchDepth || 'balanced'))} depth</span></div><div class="research-stage-list">${RESEARCH_STAGES.map((stage, index) => `<div class="research-stage ${index < activeIndex ? 'complete' : ''} ${stage.id === run.current ? 'active' : ''}"><span class="stage-marker">${index < activeIndex ? icon('check', 13) : index + 1}</span><span>${stage.label}</span>${stage.id === run.current ? '<i class="stage-pending"></i>' : ''}</div>`).join('')}</div><div class="loading-detail">${run.detail ? escapeHtml(run.detail) : 'Working from the strategy context you provided. No conclusions are being generated ahead of evidence.'}</div></div><button class="text-button" type="button" data-route="dashboard">Return to workspace</button></div>`;
}

function researchEmptyPage() {
  return `<div class="research-empty page-entrance"><div class="research-empty-art">${icon('radar', 28)}<span></span><span></span><span></span></div><div class="eyebrow">MARKET INTELLIGENCE</div><h1>Start with a<br><em>strategy question.</em></h1><p>Create a strategy brief before researching.</p><button class="button button-primary" type="button" data-route="strategy">${icon('plus', 16)} Start a new strategy</button></div>`;
}

function researchNotRunPage(research) {
  return `<div class="research-page page-entrance"><div class="page-header research-header"><div><div class="eyebrow">MARKET INTELLIGENCE · ${escapeHtml(capitalize(state.strategy.researchDepth || 'balanced'))} DEPTH</div><h1>Ready to research<br><em>this question.</em></h1><p>Brief saved. Research the market or use a labelled research-light model.</p></div><div class="research-header-actions"><button class="button button-secondary" type="button" data-route="strategy">Edit strategy</button><button class="button button-primary" type="button" data-action="refresh-research">${icon('radar', 16)} Run market research</button></div></div>${researchRunHistorySection(research)}${researchHistorySection()}</div>`;
}

function researchUnavailablePage(research) {
  // Nothing has been attempted for this brief yet (for example the run was
  // refused before it started): offer to run it instead of claiming an outage.
  if (!(research.runs?.length) && !research.meta?.warnings?.length && !research.meta?.lastAttemptedAt) return researchNotRunPage(research);
  const warning = research.meta?.warnings?.[0] || 'Live research is unavailable.';
  return `<div class="research-page page-entrance"><div class="page-header research-header"><div><div class="eyebrow">MARKET INTELLIGENCE · ${escapeHtml(capitalize(state.strategy.researchDepth || 'balanced'))} DEPTH</div><h1>Here's what could<br><em>happen next.</em></h1><p>Live evidence is unavailable. No signals are invented.</p></div><div class="research-header-actions"><button class="button button-secondary" type="button" data-route="strategy">Edit strategy</button><button class="button button-primary" type="button" data-route="audience">${icon('message', 16)} Understand audience</button></div></div><section class="research-unavailable"><div class="unavailable-icon">${icon('radar', 21)}</div><div><div class="eyebrow">LIVE RESEARCH UNAVAILABLE</div><h2>${escapeHtml(warning)}</h2><p>MarketMind could not connect to live market intelligence right now. You can still build a clearly labelled research-light audience model from the strategy context.</p><div class="unavailable-actions"><button class="text-button" type="button" data-route="workspace">Open workspace ${icon('arrow', 15)}</button><button class="text-button" type="button" data-route="audience">Proceed with limited context ${icon('arrow', 15)}</button></div></div></section>${researchRunHistorySection(research)}${researchHistorySection()}</div>`;
}

function researchProvenanceNote(research) {
  const audit = research.evidenceAudit;
  if (!audit) return '';
  return `<section class="form-card"><h2>Research draft, not verified claims</h2><p>Each draft signal links to a supplied source excerpt. That does not prove the conclusion. Review Audience claims before using Radar.</p><p>${audit.audienceEvidence === 'insufficient' ? 'The supplied excerpts did not establish reported buyer behavior. Offers and consumer category context cannot substitute for it.' : 'Reported behavior context still needs review for relevance to the target buyers.'}</p><details><summary>Details: evidence selection and original draft</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(JSON.stringify(audit, null, 2))}</pre></details></section>`;
}

function researchReviewPage(research) {
  const issues = researchReadinessIssues(research);
  return `<div class="research-page page-entrance"><div class="page-header"><div><div class="eyebrow">MARKET INTELLIGENCE · NEEDS REVIEW</div><h1>Sources collected.<br><em>Review the evidence.</em></h1><p>Check the excerpts below before continuing. You can revise your brief without spending another run.</p></div></div><section class="form-card"><h2>Why this run is paused</h2><ul>${issues.map(issue => `<li>${escapeHtml(issue.reason === 'missing-audience-evidence' ? 'No cited audience behavior was found. Keep the sources below. Try a broader market or an audience described in public surveys, such as first-time buyers. Treat wider findings as context only.' : issue.reason === 'past-date-framed-as-upcoming' ? 'The summary describes a past event as upcoming.' : issue.reason === 'redacted-numeric-placeholder' ? 'A generated claim contains a hidden number, not a usable figure.' : 'A generated claim needs a source review.')}<details><summary>Details</summary><p>${escapeHtml(issue.field)}: ${escapeHtml(issue.reason)}. ${escapeHtml(issue.detail)}</p></details></li>`).join('')}</ul><p>Review the cited sources. To continue, run research again after revising the brief. Each refresh counts toward the daily limit. Nothing reruns automatically.</p><button class="button button-secondary" type="button" data-route="strategy">Edit brief</button> <button class="quiet-button" type="button" data-action="refresh-research">Run again</button></section><section class="sources-section"><div class="eyebrow">SOURCE-ONLY VIEW</div><h2>Evidence to inspect.</h2><p>Search excerpts are not verified facts. Open the original source before relying on a claim.</p><div class="source-grid">${(research.sources || []).map(sourceRow).join('')}</div></section><details class="form-card"><summary>Original synthesis - not cleared for use</summary><p>${escapeHtml(research.researchSummary || 'No summary returned.')}</p>${allResearchSignals(research).map(signal => `<article><h3>${escapeHtml(signal.title)}</h3><p>${escapeHtml(signal.summary)}</p>${signal.interpretation ? `<p>${escapeHtml(signal.interpretation)}</p>` : ''}</article>`).join('')}${['emergingThemes', 'contradictions'].map(key => (research[key] || []).map(item => `<article><h3>${escapeHtml(item.title || key)}</h3><p>${escapeHtml(item.summary || item)}</p></article>`).join('')).join('')}</details>${researchProvenanceNote(research)}${researchRunHistorySection(research)}${researchHistorySection()}${state.selectedSource ? sourceModal(state.selectedSource, research.sources) : ''}</div>`;
}

function researchResultsPage() {
  const research = currentResearch();
  const sourcesOnly = researchSourceOnly(research);
  const compact = research.meta?.synthesisScope === 'market-signals-only';
  const audienceUnavailable = sourcesOnly || compactResearchNeedsAudienceEvidence(research);
  if (researchNeedsReview(research)) return researchReviewPage(research);
  const signals = filteredSignals(research);
  const all = allResearchSignals(research);
  const metricData = [
    ['signals', all.length, research.evidenceAudit ? 'draft signals' : 'meaningful signals'],
    ['sources', research.sources.length, 'sources collected'],
    ['themes', research.emergingThemes.length, 'emerging themes'],
    ['competitors', research.competitorSignals.length, 'competitor movements'],
  ];
  return `<div class="research-page page-entrance"><div class="page-header research-header"><div><div class="eyebrow">MARKET INTELLIGENCE · ${escapeHtml(capitalize(research.meta?.depth || 'balanced'))} DEPTH</div><h1>Here's what is<br><em>happening around you.</em></h1><p>${escapeHtml(state.strategy.idea)}</p></div><div class="research-header-actions"><button class="button button-secondary" type="button" data-action="refresh-research" ${state.researchRun?.loading ? 'disabled' : ''}>${icon('refresh', 16)} Refresh research</button><button class="button button-secondary" type="button" data-action="save-research">${icon('check', 16)} Save to strategy</button><button class="button button-primary" type="button" data-route="audience" ${audienceUnavailable ? 'disabled' : ''}>${icon('message', 16)} Understand audience</button></div></div><div class="research-meta-line"><span>${escapeHtml(state.strategy.market || 'Market not specified')}</span><span>·</span><span>Last researched: ${research.meta?.researchedAt ? formatDateTime(research.meta.researchedAt) : 'Not yet'}</span><span>·</span><span>${capitalize(research.meta?.depth || 'balanced')} depth</span></div>${sourcesOnly ? '<p class="config-notice" role="status"><strong>Sources saved. AI synthesis unavailable.</strong> Review the original sources below or try refreshing later. Audience analysis and Opportunity Radar are paused until there are usable signals.</p>' : ''}${compact ? `<p class="config-notice" role="note"><strong>Limited market draft.</strong> This run synthesized market signals only; it did not analyze all research categories. ${audienceUnavailable ? 'The source packet does not contain reported audience evidence, so Audience and Radar are paused.' : 'Audience claims still require independent evidence review.'}</p>` : ''}${researchIntegrityNote(research)}${researchProvenanceNote(research)}${campaignReviewBanner(research)}<section class="research-snapshot"><div class="snapshot-lead"><div class="eyebrow">RESEARCH SNAPSHOT</div><h2>Evidence before<br><em>assumptions.</em></h2><p>${research.evidenceAudit ? 'Draft signals have quoted provenance. Source support and conclusions still need review.' : 'Every factual signal below is mapped to a source. Interpretations are clearly separated.'}</p></div><div class="snapshot-metrics">${metricData.map(([id, value, label]) => `<div class="snapshot-metric"><strong>${value}</strong><span>${label}</span></div>`).join('')}</div></section><section class="research-summary"><div class="summary-label"><span class="summary-index">01</span><div><div class="eyebrow">RESEARCH SUMMARY</div><h2>What's happening?</h2></div></div><p>${escapeHtml(research.researchSummary || (sourcesOnly ? 'No usable market signals were generated from this run.' : 'No synthesized summary is available.'))}</p>${research.meta?.aiStatus !== 'verified' ? `<div class="summary-note">${icon('lock', 14)} <span>${escapeHtml(research.meta?.warnings?.[0] || 'AI synthesis is not configured. Evidence is shown without invented conclusions.')}</span></div>` : ''}</section>${research.emergingThemes.length ? themesSection(research.emergingThemes, research.sources) : ''}<section class="signals-section"><div class="signals-heading"><div><div class="eyebrow">${research.evidenceAudit ? 'DRAFT SIGNALS' : 'OBSERVED SIGNALS'}</div><h2>Read the field.</h2></div><div class="signal-count">${signals.length} shown</div></div><div class="filter-bar" role="tablist" aria-label="Filter research signals">${RESEARCH_FILTERS.map((filter) => `<button class="filter-tab ${state.researchFilter === filter.id ? 'active' : ''}" type="button" data-filter="${filter.id}" role="tab" aria-selected="${state.researchFilter === filter.id}">${filter.label}</button>`).join('')}</div>${signals.length ? `<div class="signal-list">${signals.map((signal) => signalCard(signal, research.sources)).join('')}</div>` : `<div class="research-no-signals"><div class="empty-icon">${icon('radar', 19)}</div><div><strong>${all.length ? 'No signals in this view' : 'No synthesized signals yet'}</strong><p>${all.length ? 'Try another category filter.' : 'Live evidence is available, but an AI provider has not synthesized it into signals yet.'}</p></div></div>`}</section>${research.contradictions.length ? contradictionsSection(research.contradictions, research.sources) : ''}<section class="sources-section"><div class="signals-heading"><div><div class="eyebrow">EVIDENCE TRAIL</div><h2>Sources collected.</h2></div><div class="signal-count">${research.sources.length} total</div></div>${research.sources.length ? `<div class="source-grid">${research.sources.slice(0, 6).map(sourceRow).join('')}</div>${research.sources.length > 6 ? `<details class="source-disclosure"><summary>Show ${research.sources.length - 6} more sources</summary><div class="source-grid">${research.sources.slice(6).map(sourceRow).join('')}</div></details>` : ''}` : '<p class="muted-copy">No sources were returned.</p>'}</section>${researchRunHistorySection(research)}${researchHistorySection()}${state.selectedSource ? sourceModal(state.selectedSource, research.sources) : ''}</div>`;
}

function currentAudienceScope() {
  const saved = state.strategy.audienceScope || {};
  return {
    ageRange: '',
    lifeStage: '',
    occupation: '',
    context: '',
    purchaseRelationship: 'prospect',
    analysisDepth: 'balanced',
    ...saved,
    primaryAudience: saved.primaryAudience || state.strategy.audience || currentStrategyBrand()?.audience || '',
    market: saved.market || state.strategy.market || '',
  };
}

function audienceHasResearch() {
  const research = currentResearch();
  return Boolean(research.sources?.length || research.meta?.researchedAt);
}

function audienceSetupPage() {
  const scope = currentAudienceScope();
  const hasResearch = audienceHasResearch();
  const stale = state.strategy.audienceInsights && audienceNeedsUpdate(state.strategy.audienceInsights);
  return `<div class="audience-page page-entrance"><div class="page-header audience-header"><div><div class="eyebrow">AUDIENCE INTELLIGENCE · STEP 01 OF 02</div><h1>Understand the<br><em>people behind it.</em></h1><p>Understand audiences. Observations, inferences, hypotheses and unknowns stay separate.</p></div><div class="audience-header-mark">${icon('message', 25)}<span>Evidence<br>with humility.</span></div></div>${stale ? `<div class="audience-update-banner">${icon('refresh', 15)} <span>Market research has been updated since this audience analysis.</span></div>` : ''}<form id="audience-form" class="audience-setup-layout" novalidate><div class="audience-setup-main"><section class="form-card">${sectionEyebrow('01', 'AUDIENCE SCOPE', 'Define the people and situation this analysis should consider.')}
      <div class="field"><label for="audience-primary">Primary audience <span class="required">*</span></label><input id="audience-primary" name="primaryAudience" maxlength="180" value="${escapeHtml(scope.primaryAudience)}" placeholder="e.g. First-time founders in India"><div id="audience-primary-error" class="field-error" role="alert"></div></div>
      <div class="form-grid"><div class="field"><label for="audience-market">Market / geography <span class="required">*</span></label><input id="audience-market" name="market" maxlength="100" value="${escapeHtml(scope.market)}" placeholder="e.g. India"><div id="audience-market-error" class="field-error" role="alert"></div></div><div class="field"><label for="audience-relation">Purchase relationship</label><select id="audience-relation" name="purchaseRelationship">${PURCHASE_RELATIONSHIPS.map((option) => `<option value="${option.id}" ${scope.purchaseRelationship === option.id ? 'selected' : ''}>${option.label}</option>`).join('')}</select></div></div>
      <div class="form-grid"><div class="field"><label for="audience-age">Age range <span class="optional">OPTIONAL</span></label><input id="audience-age" name="ageRange" maxlength="60" value="${escapeHtml(scope.ageRange)}" placeholder="Only if relevant"></div><div class="field"><label for="audience-life-stage">Life stage <span class="optional">OPTIONAL</span></label><input id="audience-life-stage" name="lifeStage" maxlength="80" value="${escapeHtml(scope.lifeStage)}" placeholder="e.g. Early career"></div></div>
      <div class="form-grid"><div class="field"><label for="audience-occupation">Occupation / context <span class="optional">OPTIONAL</span></label><input id="audience-occupation" name="occupation" maxlength="100" value="${escapeHtml(scope.occupation)}" placeholder="e.g. Independent professionals"></div><div class="field"><label for="audience-context">Situation to understand <span class="optional">OPTIONAL</span></label><input id="audience-context" name="context" maxlength="160" value="${escapeHtml(scope.context)}" placeholder="e.g. Choosing a first tool"></div></div>
    </section><section class="form-card">${sectionEyebrow('02', 'ANALYSIS DEPTH', 'Choose how much audience context to map.') }<div class="audience-depth-options">${AUDIENCE_DEPTH_OPTIONS.map((option) => `<label class="audience-depth-option ${scope.analysisDepth === option.id ? 'selected' : ''}"><input type="radio" name="analysisDepth" value="${option.id}" ${scope.analysisDepth === option.id ? 'checked' : ''}><span class="depth-radio"></span><span><strong>${option.label}</strong><small>${option.description}</small></span></label>`).join('')}</div></section></div><aside class="audience-setup-aside"><div class="aside-card"><div class="aside-mark">${icon('radar', 18)}</div><div class="eyebrow">EVIDENCE MODEL</div><h3>Confidence has levels.</h3><p>Review evidence, inferences and untested hypotheses.</p><div class="audience-legend"><span><i class="evidence-dot observed"></i>Observed</span><span><i class="evidence-dot inferred"></i>Inferred</span><span><i class="evidence-dot hypothesis"></i>Hypothesis</span><span><i class="evidence-dot unknown"></i>Unknown</span></div></div>${hasResearch ? `<div class="audience-research-ready"><span class="status-pulse"></span><div><strong>Research is ready</strong><p>${currentResearch().sources.length} source${currentResearch().sources.length === 1 ? '' : 's'} available for evidence mapping.</p></div><button class="text-button" type="button" data-route="research">Review research ${icon('arrow', 14)}</button></div>` : `<div class="audience-research-light"><div class="eyebrow">RESEARCH-LIGHT MODE</div><strong>Live market evidence is not attached.</strong><p>Continue with clearly labelled context, without fabricated evidence.</p><button class="text-button" type="button" data-route="research">Return to market intelligence ${icon('arrow', 14)}</button></div>`}<div class="form-actions"><button class="button button-primary button-wide" type="submit">${icon('message', 17)} Analyze Audience</button><button class="text-button centered" type="button" data-route="research">Back to market intelligence</button></div></aside></form></div>`;
}

const AUDIENCE_STAGES = [
  { id: 'reading', label: 'Reading market evidence' },
  { id: 'signals', label: 'Identifying behavioral signals' },
  { id: 'motivations', label: 'Mapping motivations and barriers' },
  { id: 'evidence', label: 'Separating evidence from hypotheses' },
  { id: 'model', label: 'Building audience model' },
];

function audienceLoadingPage() {
  const run = state.audienceRun || { current: 'reading', stages: [] };
  const activeIndex = Math.max(0, AUDIENCE_STAGES.findIndex((stage) => stage.id === run.current));
  return `<div class="audience-loading page-entrance"><div class="eyebrow">AUDIENCE INTELLIGENCE · ANALYSIS IN PROGRESS</div><h1>Understanding the<br><em>people behind it.</em></h1><p class="loading-context">${escapeHtml(state.strategy.idea)}</p><div class="loading-board audience-loading-board"><div class="loading-board-top"><span class="status-kicker"><span class="status-pulse"></span> AUDIENCE MODEL IN PROGRESS</span><span class="loading-depth">${escapeHtml(capitalize(currentAudienceScope().analysisDepth))} depth</span></div><div class="research-stage-list">${AUDIENCE_STAGES.map((stage, index) => `<div class="research-stage ${index < activeIndex ? 'complete' : ''} ${stage.id === run.current ? 'active' : ''}"><span class="stage-marker">${index < activeIndex ? icon('check', 13) : index + 1}</span><span>${stage.label}</span>${stage.id === run.current ? '<i class="stage-pending"></i>' : ''}</div>`).join('')}</div><div class="loading-detail">${run.detail ? escapeHtml(run.detail) : 'Keeping observations, interpretations, hypotheses, and unknowns separate.'}</div></div><button class="text-button" type="button" data-route="dashboard">Return to workspace</button></div>`;
}

function audienceReviewLabel(status) {
  return ({ pending: 'Pending review', approved: 'Approved', edited: 'Edited · validated', rejected: 'Rejected', 'needs-validation': 'Needs validation' })[status] || 'Pending review';
}

function audienceValidationEditor(item, sources) {
  const preferredType = ['observed', 'inferred'].includes(item.originalEvidenceType) ? item.originalEvidenceType : 'inferred';
  return `<form class="audience-validation-editor" data-audience-validation-id="${escapeHtml(item.id)}"><div class="audience-editor-heading"><strong>Revalidate with current research</strong><span>Select the excerpts that support this claim now.</span></div><div class="audience-source-checks">${sources.length ? sources.map((source) => `<label><input type="checkbox" name="sourceIds" value="${escapeHtml(source.id)}" ${item.sourceIds.includes(source.id) ? 'checked' : ''}><span><strong>${escapeHtml(source.domain || 'Source')}</strong><small>${escapeHtml(source.title || 'Current research source')}</small></span></label>`).join('') : '<span class="audience-no-evidence">No current research sources are available.</span>'}</div><div class="audience-validation-fields"><label>Evidence type<select name="evidenceType"><option value="observed" ${preferredType === 'observed' ? 'selected' : ''}>Observed</option><option value="inferred" ${preferredType === 'inferred' ? 'selected' : ''}>Inferred</option></select></label><label>Confidence<select name="confidence"><option value="low" ${item.confidence === 'low' ? 'selected' : ''}>Low</option><option value="medium" ${item.confidence !== 'low' && item.confidence !== 'high' ? 'selected' : ''}>Medium</option><option value="high" ${item.confidence === 'high' ? 'selected' : ''}>High</option></select></label></div><div class="audience-editor-actions"><button class="button button-primary" type="submit">Validate claim</button><button class="quiet-button" type="button" data-audience-review-cancel="validation">Cancel</button></div></form>`;
}

function audienceItemCard(item, sources, category) {
  const claim = ensureAudienceClaimMetadata(item, category);
  const evidence = (claim.sourceIds || []).map((id) => sources.find((source) => source.id === id)).filter(Boolean);
  const type = claim.evidenceType || 'unknown';
  const editing = state.audienceEditingClaimId === claim.id;
  const validating = state.audienceValidationClaimId === claim.id;
  const canApprove = claim.sourceIds?.length && ['observed', 'inferred'].includes(type);
  const editForm = editing ? `<form class="audience-claim-editor" data-audience-editor-id="${escapeHtml(claim.id)}"><label for="audience-edit-${escapeHtml(claim.id)}">Edit claim</label><textarea id="audience-edit-${escapeHtml(claim.id)}" name="statement" maxlength="500" required>${escapeHtml(claim.statement)}</textarea><small>The generated version stays in the audit trail. Editing clears active source mappings until you revalidate them.</small><div class="audience-editor-actions"><button class="button button-primary" type="submit">Save edit</button><button class="quiet-button" type="button" data-audience-review-cancel="edit">Cancel</button></div></form>` : '';
  const actions = [
    canApprove && claim.reviewStatus !== 'approved' ? `<button type="button" data-audience-review="approve" data-claim-id="${escapeHtml(claim.id)}">Approve</button>` : '',
    claim.reviewStatus === 'needs-validation' || claim.reviewStatus === 'edited' ? `<button type="button" data-audience-review="validate" data-claim-id="${escapeHtml(claim.id)}">${claim.reviewStatus === 'edited' ? 'Revalidate sources' : 'Validate sources'}</button>` : '',
    claim.reviewStatus !== 'rejected' ? `<button type="button" data-audience-review="edit" data-claim-id="${escapeHtml(claim.id)}">Edit</button>` : '',
    claim.reviewStatus !== 'needs-validation' && claim.reviewStatus !== 'rejected' ? `<button type="button" data-audience-review="needs-validation" data-claim-id="${escapeHtml(claim.id)}">Needs validation</button>` : '',
    claim.reviewStatus !== 'rejected' ? `<button type="button" data-audience-review="reject" data-claim-id="${escapeHtml(claim.id)}">Reject</button>` : '',
  ].filter(Boolean).join('');
  return `<article class="audience-item audience-item-${escapeHtml(type)} audience-review-${escapeHtml(claim.reviewStatus)}" data-audience-claim-id="${escapeHtml(claim.id)}"><div class="audience-item-top"><span class="evidence-badge evidence-${escapeHtml(type)}"><i></i>${escapeHtml(capitalize(type))}</span><span class="audience-review-status status-${escapeHtml(claim.reviewStatus)}">${escapeHtml(audienceReviewLabel(claim.reviewStatus))}</span><span class="audience-item-meta">${escapeHtml(capitalize(claim.confidence || 'low'))} confidence${claim.freshness && claim.freshness !== 'unknown' ? ` · ${escapeHtml(freshnessLabel(claim.freshness))}` : ''}</span></div>${claim.generatedStatement && claim.generatedStatement !== claim.statement ? `<div class="audience-generated-note">Generated: ${escapeHtml(claim.generatedStatement)}</div>` : ''}<p>${escapeHtml(stripSourceTokens(claim.statement))}</p>${claim.reviewNote ? `<div class="audience-review-note"><span>Review note</span><strong>${escapeHtml(claim.reviewNote)}</strong></div>` : ''}${claim.whyItMatters ? `<div class="audience-why"><span>Why this matters</span><strong>${escapeHtml(claim.whyItMatters)}</strong></div>` : ''}${claim.validationMethod ? `<div class="audience-test"><span>Test or learn through</span><strong>${escapeHtml(claim.validationMethod)}</strong></div>` : ''}${evidence.length ? `<div class="audience-evidence">${evidence.map((source) => `<button type="button" data-audience-source-id="${escapeHtml(source.id)}">${escapeHtml(source.domain)} ${icon('external', 12)}</button>`).join('')}</div>` : `<div class="audience-no-evidence">No live source mapped</div>`}${actions ? `<div class="audience-review-actions" aria-label="Review controls">${actions}</div>` : ''}${editForm}${validating ? audienceValidationEditor(claim, sources) : ''}</article>`;
}

function audienceVisibleItems(items) {
  return (items || []).filter((item) => state.audienceReviewFilter === 'all' || ensureAudienceClaimMetadata(item).reviewStatus === state.audienceReviewFilter);
}

function audienceSection(number, eyebrow, title, items, sources, emptyCopy = 'No supported items in this analysis yet.', category = '') {
  const visible = audienceVisibleItems(items);
  const empty = state.audienceReviewFilter === 'all' ? emptyCopy : 'No claims match this review filter.';
  return `<section class="audience-results-section"><div class="audience-section-heading"><span class="section-number">${number}</span><div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2></div><span class="signal-count">${visible.length} item${visible.length === 1 ? '' : 's'}</span></div>${visible.length ? `<div class="audience-item-list">${visible.map((item) => audienceItemCard(item, sources, category)).join('')}</div>` : `<div class="audience-empty-list">${empty}</div>`}</section>`;
}

function audienceCombinedSection(number, eyebrow, title, groups, sources) {
  const visibleGroups = groups.map((group) => ({ ...group, items: audienceVisibleItems(group.items) }));
  const items = visibleGroups.flatMap((group) => group.items);
  return `<section class="audience-results-section"><div class="audience-section-heading"><span class="section-number">${number}</span><div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2></div><span class="signal-count">${items.length} item${items.length === 1 ? '' : 's'}</span></div><div class="audience-subgroups">${visibleGroups.map((group) => `<div class="audience-subgroup"><div class="audience-subgroup-label">${group.label}</div>${group.items.length ? `<div class="audience-item-list">${group.items.map((item) => audienceItemCard(item, sources, group.category)).join('')}</div>` : `<div class="audience-empty-list">${state.audienceReviewFilter === 'all' ? `No supported ${group.label.toLowerCase()} yet.` : 'No claims match this review filter.'}</div>`}</div>`).join('')}</div></section>`;
}

function audienceNeedsUpdate(profile) {
  const researchedAt = currentResearch().meta?.researchedAt;
  if (!researchedAt || !profile?.researchVersion) return false;
  return new Date(researchedAt).getTime() > new Date(profile.researchVersion).getTime();
}

function audienceResultsPage() {
  const profile = ensureAudienceReviewProfile(state.strategy.audienceInsights);
  state.strategy.audienceInsights = profile;
  const research = currentResearch();
  const sources = research.sources || [];
  const updateNeeded = audienceNeedsUpdate(profile);
  const summary = getAudienceReviewSummary(profile);
  const radarEligible = getRadarEligibleAudienceItems(profile, research).length;
  const allItems = AUDIENCE_ITEM_KEYS.flatMap((key) => profile[key] || []);
  const observed = allItems.filter((item) => item.evidenceType === 'observed').length;
  const hypotheses = (profile.hypotheses || []).length;
  const filters = [['all', 'All', summary.total], ['pending', 'Pending', summary.pending], ['approved', 'Approved', summary.approved], ['edited', 'Edited', summary.edited], ['rejected', 'Rejected', summary.rejected], ['needs-validation', 'Needs validation', summary['needs-validation']]];
  const filterMarkup = filters.map(([id, label, count]) => `<button class="audience-review-filter ${state.audienceReviewFilter === id ? 'selected' : ''}" type="button" data-audience-filter="${id}" aria-pressed="${state.audienceReviewFilter === id}">${label}<span>${count}</span></button>`).join('');
  const radarCta = radarEligible ? `<button class="button button-primary" type="button" data-route="radar">${icon('radar', 16)} Find opportunities</button>` : `<button class="button button-primary" type="button" data-route="audience" disabled title="Review at least one source-backed claim first">${icon('lock', 16)} Review audience first</button>`;
  return `<div class="audience-page page-entrance"><div class="page-header audience-header audience-results-header"><div><div class="eyebrow">AUDIENCE INTELLIGENCE · ${escapeHtml(capitalize(profile.meta?.mode || 'research-backed'))}</div><h1>The audience<br><em>comes into focus.</em></h1><p>${escapeHtml(state.strategy.idea)}</p></div><div class="research-header-actions"><button class="button button-secondary" type="button" data-action="reanalyze-audience">${icon('refresh', 16)} Re-analyze audience</button><button class="button button-secondary" type="button" data-action="save-audience">${icon('check', 16)} Save audience intelligence</button>${radarCta}</div></div>${profile.meta?.mode === 'research-light' ? `<div class="research-light-banner">${icon('lock', 15)} <span>Based primarily on strategy context and general reasoning, not live market evidence.</span></div>` : ''}${updateNeeded ? `<div class="audience-update-banner">${icon('refresh', 15)} <span>Market research has been updated since this audience analysis.</span><button class="text-button" type="button" data-action="update-audience">Update Audience Intelligence ${icon('arrow', 14)}</button></div>` : ''}${campaignReviewBanner(profile)}<div class="research-meta-line"><span>${escapeHtml(profile.evidenceCoverage?.level || 'limited')} citation coverage</span><span>·</span><span>${summary.reviewCoveragePercent}% review coverage</span><span>·</span><span>${radarEligible} Radar-ready</span><span>·</span><span>${observed} observed items</span><span>·</span><span>${hypotheses} hypotheses</span><span>·</span><span>${profile.createdAt ? `Analyzed ${formatDateTime(profile.createdAt)}` : 'Analysis ready'}</span></div><div class="audience-review-gate ${radarEligible ? 'ready' : ''}">${icon(radarEligible ? 'check' : 'lock', 15)}<span>${radarEligible ? `${radarEligible} reviewed claim${radarEligible === 1 ? '' : 's'} can feed Opportunity Radar.` : 'Review and validate source-backed audience claims before they can feed Opportunity Radar.'}</span></div><div class="audience-review-toolbar"><div><div class="eyebrow">CLAIM REVIEW</div><strong>${summary.reviewedCount} of ${summary.total} claims reviewed</strong><small>Reviewed claims survive regeneration. ${profile.reviewArchive?.length || 0} retained review${profile.reviewArchive?.length === 1 ? '' : 's'} are archived from older runs.</small></div><div class="audience-review-filters" role="group" aria-label="Filter audience claims">${filterMarkup}</div></div><section class="audience-snapshot"><div class="audience-snapshot-copy"><div class="eyebrow">AUDIENCE SNAPSHOT</div><h2>${escapeHtml(profile.summary || 'No summary was generated.')}</h2><div class="audience-scope-line"><span>${escapeHtml(currentAudienceScope().primaryAudience || state.strategy.audience || 'Audience not specified')}</span><span>·</span><span>${escapeHtml(currentAudienceScope().market || state.strategy.market || 'Market not specified')}</span><span>·</span><span>${escapeHtml(capitalize(currentAudienceScope().purchaseRelationship || 'prospect'))}</span></div>${profile.segments?.length ? `<div class="audience-segment-preview"><div class="eyebrow">SEGMENTS IN SCOPE</div><div>${profile.segments.map((item) => `<span class="segment-chip"><span class="evidence-dot ${escapeHtml(item.evidenceType)}"></span>${escapeHtml(item.statement)}</span>`).join('')}</div></div>` : ''}</div><div class="snapshot-metrics"><div class="snapshot-metric"><strong>${profile.segments?.length || 0}</strong><span>segments</span></div><div class="snapshot-metric"><strong>${observed}</strong><span>observed</span></div><div class="snapshot-metric"><strong>${hypotheses}</strong><span>hypotheses</span></div><div class="snapshot-metric"><strong>${sources.length}</strong><span>sources</span></div></div></section>${audienceSection('00', 'SEGMENTATION', 'Segments In Scope', profile.segments || [], sources, 'No segments were generated.', 'segments')}<section class="evidence-coverage-card"><div><div class="eyebrow">CITATION COVERAGE</div><h3>${escapeHtml(capitalize(profile.evidenceCoverage?.level || 'limited'))}</h3><p>${escapeHtml(profile.evidenceCoverage?.reason || 'Coverage will improve as relevant evidence is added.')}</p></div><div><div class="eyebrow">REVIEW COVERAGE</div><h3>${summary.reviewCoveragePercent}%</h3><p>${summary.radarReadyCount} approved or validated claims are ready for Radar.</p></div></section>${audienceSection('01', 'BEHAVIOR CLAIMS', 'Behavior to review', profile.observedBehaviors || [], sources, 'No source-mapped behavior claims survived validation.', 'observedBehaviors')}${audienceSection('02', 'MOTIVATION', 'What Moves Them', profile.motivations || [], sources, undefined, 'motivations')}${audienceCombinedSection('03', 'FRICTION', 'What Gets In The Way', [{ label: 'Pains', category: 'pains', items: profile.pains || [] }, { label: 'Barriers', category: 'barriers', items: profile.barriers || [] }, { label: 'Objections', category: 'objections', items: profile.objections || [] }], sources)}${audienceSection('04', 'DESIRE', 'What They Want', profile.desires || [], sources, undefined, 'desires')}${audienceSection('05', 'TENSION', 'Audience Tensions', profile.tensions || [], sources, undefined, 'tensions')}${audienceSection('06', 'ACTION', 'What May Trigger Action', profile.triggers || [], sources, undefined, 'triggers')}${audienceSection('07', 'IDENTITY', 'Who They Want To Be', profile.identityDrivers || [], sources, undefined, 'identityDrivers')}${audienceSection('08', 'CONTENT', 'How They Engage With Content', profile.contentBehaviors || [], sources, undefined, 'contentBehaviors')}${audienceSection('09', 'CONTEXT', 'Moments That Matter', profile.momentsThatMatter || [], sources, undefined, 'momentsThatMatter')}${audienceSection('10', 'DECISION', 'What Shapes The Decision', profile.decisionFactors || [], sources, undefined, 'decisionFactors')}${audienceSection('11', 'TEST NEXT', 'Hypotheses Worth Testing', profile.hypotheses || [], sources, 'No hypotheses were generated. Keep the unknowns visible and gather more evidence before acting.', 'hypotheses')}${audienceSection('12', 'OPEN QUESTIONS', 'What We Don’t Know Yet', profile.uncertainties || [], sources, undefined, 'uncertainties')}${state.selectedSource ? sourceModal(state.selectedSource, sources) : ''}</div>`;
}

function audiencePage() {
  if (state.audienceRun?.loading) return audienceLoadingPage();
  if (!state.strategy?.idea) return `<div class="audience-empty research-empty page-entrance"><div class="research-empty-art">${icon('message', 28)}<span></span><span></span><span></span></div><div class="eyebrow">AUDIENCE INTELLIGENCE</div><h1>Start with a<br><em>strategy question.</em></h1><p>Audience Intelligence uses a strategy brief, brand context, and available market evidence to build a careful audience model.</p><button class="button button-primary" type="button" data-route="strategy">${icon('plus', 16)} Start a new strategy</button></div>`;
  if (!state.strategy.audienceInsights) return audienceSetupPage();
  return audienceResultsPage();
}

function currentOpportunityRadar() {
  return state.strategy?.opportunityRadar || createEmptyOpportunityRadar();
}

function currentOpportunityReadiness() {
  return assessIntelligence({ strategy: state.strategy, brand: currentStrategyBrand(), research: currentResearch(), audience: state.strategy?.audienceInsights });
}

function currentCampaignStrategy() {
  return state.strategy?.campaignStrategy || createEmptyCampaignStrategy();
}

function opportunityStatusCard(label, status, detail) {
  return `<div class="radar-status-card status-${escapeHtml(status)}"><span class="radar-status-dot"></span><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(capitalize(status))}</strong><small>${escapeHtml(detail)}</small></div></div>`;
}

function radarSetupPage() {
  const readiness = currentOpportunityReadiness();
  const radar = currentOpportunityRadar();
  const needsAudienceReview = readiness.audienceStatus === 'needs-review' || (!readiness.audienceEligibleCount && readiness.audienceStatus !== 'missing');
  const blocked = readiness.bothMissing || readiness.audienceEligibleCount === 0;
  const hasNotice = radar.meta?.status && radar.meta.status !== 'not-run';
  const notice = radar.meta?.warnings?.[0];
  const statusCopy = readiness.audienceStatus === 'needs-review' ? 'Audience claims exist, but at least one must be reviewed and mapped to current research before Radar can use it.' : readiness.audienceStatus === 'missing' ? 'Analyze the audience to add behavioral context.' : readiness.audienceStatus === 'limited' ? 'Some audience context is hypothetical or uncertain.' : 'Audience signals are available for intersection.';
  const blockedCopy = needsAudienceReview ? '<strong>Review audience intelligence before opening the radar.</strong><p>Approve a source-backed claim or edit and revalidate against a current excerpt. Stale and unreviewed claims stay excluded.</p>' : '<strong>MarketMind needs more evidence before it can identify meaningful opportunities.</strong><p>Run Market Intelligence and Audience Intelligence first. The Radar will not invent missing signals.</p>';
  return `<div class="radar-page page-entrance"><div class="page-header radar-header"><div><div class="eyebrow">OPPORTUNITY RADAR · SETUP</div><h1>Find the<br><em>next opening.</em></h1><p>Find opportunities worth testing, not guaranteed outcomes.</p></div><div class="radar-header-mark">${icon('radar', 25)}<span>Strategy<br>territories.</span></div></div>${hasNotice ? `<div class="radar-notice ${escapeHtml(radar.meta.status)}"><div class="unavailable-icon">${icon(radar.meta.status === 'blocked' ? 'lock' : 'radar', 18)}</div><div><div class="eyebrow">${escapeHtml(capitalize(radar.meta.status))} INTELLIGENCE</div><p>${escapeHtml(notice || 'More evidence is needed before meaningful opportunities can be identified.')}</p></div></div>` : ''}<section class="radar-intelligence-status"><div class="eyebrow">INTELLIGENCE CHECK</div><h2>Start from what MarketMind knows.</h2><div class="radar-status-grid">${opportunityStatusCard('Market research', readiness.researchStatus, readiness.researchStatus === 'missing' ? 'Current market evidence is required.' : readiness.researchStatus === 'limited' ? 'Evidence is available, but coverage is limited.' : `${readiness.sources.length} mapped sources available.`)}${opportunityStatusCard('Audience intelligence', readiness.audienceStatus, statusCopy)}</div>${blocked ? `<div class="radar-blocked-copy">${blockedCopy}<div class="radar-blocked-actions"><button class="button button-secondary" type="button" data-action="research-market">${icon('radar', 16)} Research Market</button><button class="button button-secondary" type="button" data-route="audience">${icon('message', 16)} Review Audience</button></div></div>` : `<div class="radar-limited-copy"><span class="status-pulse"></span><p>${readiness.limited ? 'Limited intelligence: the resulting opportunities will carry lower confidence and make uncertainty visible.' : 'Both intelligence layers are available. Choose a strategic lens, then ask MarketMind to find potential opportunities.'}</p></div>`}</section><form id="radar-form" class="radar-controls" novalidate><div><div class="eyebrow">EXPLORE THROUGH</div><h2>Choose a strategic lens.</h2><p>Optional. This changes the emphasis of the next analysis.</p></div><div class="field"><label for="opportunity-lens">Strategic lens</label><select id="opportunity-lens" name="lens">${OPPORTUNITY_LENS_OPTIONS.map((option) => `<option value="${option.id}" ${(radar.lens || 'balanced') === option.id ? 'selected' : ''}>${option.label} — ${option.description}</option>`).join('')}</select></div><div class="form-actions"><button class="button button-primary" type="submit" ${blocked ? 'disabled' : ''}>${icon('radar', 17)} Find Opportunities</button><button class="text-button centered" type="button" data-route="audience">Review audience intelligence</button></div></form></div>`;
}

const OPPORTUNITY_STAGES = [
  { id: 'market', label: 'Reading market signals' },
  { id: 'audience', label: 'Connecting audience insights' },
  { id: 'brand', label: 'Evaluating brand fit' },
  { id: 'competition', label: 'Checking competitive context' },
  { id: 'whitespace', label: 'Identifying strategic whitespace' },
  { id: 'scoring', label: 'Scoring opportunities' },
];

function opportunityLoadingPage() {
  const run = state.opportunityRun || { current: 'market', stages: [] };
  const activeIndex = Math.max(0, OPPORTUNITY_STAGES.findIndex((stage) => stage.id === run.current));
  return `<div class="opportunity-loading page-entrance"><div class="eyebrow">OPPORTUNITY RADAR · ANALYSIS IN PROGRESS</div><h1>Finding the<br><em>next opening.</em></h1><p class="loading-context">${escapeHtml(state.strategy.idea)}</p><div class="loading-board opportunity-loading-board"><div class="loading-board-top"><span class="status-kicker"><span class="status-pulse"></span> RADAR IN PROGRESS</span><span class="loading-depth">${escapeHtml(capitalize(run.lens || 'balanced'))} lens</span></div><div class="research-stage-list">${OPPORTUNITY_STAGES.map((stage, index) => `<div class="research-stage ${index < activeIndex ? 'complete' : ''} ${stage.id === run.current ? 'active' : ''}"><span class="stage-marker">${index < activeIndex ? icon('check', 13) : index + 1}</span><span>${stage.label}</span>${stage.id === run.current ? '<i class="stage-pending"></i>' : ''}</div>`).join('')}</div><div class="loading-detail">${run.detail ? escapeHtml(run.detail) : 'Connecting only to the evidence already present in this strategy.'}</div></div><button class="text-button" type="button" data-route="dashboard">Return to workspace</button></div>`;
}

function opportunityEvidenceButtons(items, sources) {
  const ids = unique((items || []).flatMap((item) => item?.sourceIds || [])).map((id) => sources.find((source) => source.id === id)).filter(Boolean);
  return ids.length ? `<div class="opportunity-evidence-buttons">${ids.map((source) => `<button type="button" data-opportunity-source-id="${escapeHtml(source.id)}">${escapeHtml(source.domain)} ${icon('external', 12)}</button>`).join('')}</div>` : '';
}

function opportunityEvidenceRow(item, sources) {
  if (!item) return '';
  return `<div class="opportunity-evidence-row"><div class="opportunity-evidence-row-top"><span class="evidence-badge evidence-${escapeHtml(item.evidenceType || 'unknown')}"><i></i>${escapeHtml(capitalize(item.evidenceType || 'unknown'))}</span><span class="audience-item-meta">${escapeHtml(capitalize(item.confidence || 'low'))} confidence</span></div><p>${escapeHtml(item.statement || item.summary || '')}</p>${item.whyItMatters ? `<small>${escapeHtml(item.whyItMatters)}</small>` : ''}${opportunityEvidenceButtons([item], sources)}</div>`;
}

function opportunityCard(opportunity, rank, sources) {
  const selected = state.compareOpportunityIds.includes(opportunity.id);
  return `<article class="opportunity-card opportunity-status-${escapeHtml(opportunity.status || 'exploring')}"><div class="opportunity-card-top"><span class="opportunity-rank">${String(rank).padStart(2, '0')}</span><span class="opportunity-type">${escapeHtml(capitalize(opportunity.type))} opportunity</span><span class="opportunity-status-tag">${escapeHtml(capitalize(opportunity.status || 'exploring'))}</span></div><div class="opportunity-card-main"><div><h3>${escapeHtml(opportunity.title)}</h3><p class="opportunity-one-line">${escapeHtml(opportunity.oneLineDescription || opportunity.strategicThesis)}</p><div class="opportunity-thesis"><span>Strategic thesis</span><strong>${escapeHtml(opportunity.strategicThesis)}</strong></div></div><div class="opportunity-score"><strong>${opportunity.scores?.overall || 0}<small>/100</small></strong><span>Opportunity score</span><em>AI assessment</em></div></div><div class="opportunity-stat-grid"><div><span>Confidence</span><strong class="confidence-${escapeHtml(opportunity.confidence)}">${escapeHtml(capitalize(opportunity.confidence))}</strong></div><div><span>Timing</span><strong>${escapeHtml(capitalize(opportunity.timing?.level || 'unknown'))}</strong></div><div><span>Brand fit</span><strong>${escapeHtml(capitalize(opportunity.brandFit?.level || 'low'))}</strong></div><div><span>Audience relevance</span><strong>${opportunity.scores?.audienceRelevance || 0}/10</strong></div></div><div class="opportunity-card-reasoning"><div><span>Why now</span><p>${escapeHtml(opportunity.timing?.explanation || 'Timing remains uncertain from the available evidence.')}</p></div><div><span>Potential whitespace</span><p>${escapeHtml(opportunity.whitespace?.statement || 'No specific whitespace was supported.')}</p></div></div>${opportunityEvidenceButtons([...(opportunity.marketSignals || []), ...(opportunity.audienceSignals || []), ...(opportunity.evidence || [])], sources)}<div class="opportunity-card-actions"><button class="button button-secondary" type="button" data-action="view-opportunity" data-id="${escapeHtml(opportunity.id)}">Explore Opportunity ${icon('arrow', 15)}</button><button class="quiet-button compare-toggle ${selected ? 'selected' : ''}" type="button" data-action="toggle-compare" data-id="${escapeHtml(opportunity.id)}">${selected ? icon('check', 13) : ''}${selected ? 'Compared' : 'Compare'}</button></div></article>`;
}

function compareOpportunities(opportunities) {
  const selected = opportunities.filter((opportunity) => state.compareOpportunityIds.includes(opportunity.id));
  if (selected.length < 2) return '';
  const row = (label, render) => `<div class="compare-row"><span>${label}</span>${selected.map((opportunity) => `<div>${render(opportunity)}</div>`).join('')}</div>`;
  return `<section class="opportunity-compare"><div class="signals-heading"><div><div class="eyebrow">COMPARISON</div><h2>Where should attention go?</h2></div><button class="quiet-button" type="button" data-action="clear-compare">Clear comparison</button></div><div class="compare-grid" style="--compare-count:${selected.length}"><div class="compare-row compare-header"><span>Assessment</span>${selected.map((opportunity) => `<strong>${escapeHtml(opportunity.title)}</strong>`).join('')}</div>${row('Opportunity score', (item) => `<strong>${item.scores?.overall || 0}/100</strong>`)}${row('Confidence', (item) => `<strong class="confidence-${escapeHtml(item.confidence)}">${escapeHtml(capitalize(item.confidence))}</strong>`)}${row('Brand fit', (item) => escapeHtml(capitalize(item.brandFit?.level || 'low')))}${row('Audience relevance', (item) => `${item.scores?.audienceRelevance || 0}/10`)}${row('Timing', (item) => escapeHtml(capitalize(item.timing?.level || 'unknown')))}${row('Whitespace', (item) => escapeHtml(item.whitespace?.statement || 'Not specified'))}${row('Risk', (item) => escapeHtml(item.risks?.[0]?.statement || 'No risk specified'))}</div></section>`;
}

function opportunityResultsPage() {
  const radar = currentOpportunityRadar();
  const opportunities = radar.opportunities || [];
  const sources = currentResearch().sources || [];
  const high = opportunities.filter((opportunity) => opportunity.confidence === 'high').length;
  const medium = opportunities.filter((opportunity) => opportunity.confidence === 'medium').length;
  const exploratory = opportunities.filter((opportunity) => opportunity.confidence === 'low').length;
  const stale = Boolean(radar.meta?.stale || (radar.researchTimestamp && currentResearch().meta?.researchedAt && new Date(currentResearch().meta.researchedAt) > new Date(radar.researchTimestamp)) || researchIsStale(radar.researchTimestamp));
  const contradictionCount = radar.meta?.contradictionsConsidered?.length || 0;
  return `<div class="radar-page page-entrance"><div class="page-header radar-header radar-results-header"><div><div class="eyebrow">OPPORTUNITY RADAR · ${escapeHtml(capitalize(radar.lens || 'balanced'))} LENS</div><h1>Where the signal<br><em>becomes direction.</em></h1><p>Where market signals, audience needs and brand strengths intersect.</p></div><div class="research-header-actions"><button class="button button-secondary" type="button" data-action="find-more-opportunities">${icon('refresh', 16)} Find More Opportunities</button><button class="button button-primary" type="button" data-route="audience">${icon('message', 16)} Review audience</button></div></div>${stale ? `<div class="radar-stale-banner">${icon('clock', 15)} <span>Research may be stale. Refresh Market Intelligence before treating these assessments as current.</span><button class="text-button" type="button" data-route="research">Refresh Market Intelligence ${icon('arrow', 14)}</button></div>` : ''}${campaignReviewBanner(radar)}<div class="research-meta-line"><span>${opportunities.length} potential opportunities</span><span>·</span><span>${high} high-confidence</span><span>·</span><span>${medium} medium-confidence</span><span>·</span><span>${exploratory} exploratory</span><span>·</span><span>${contradictionCount} contradictions considered</span></div><section class="radar-summary"><div class="radar-summary-lead"><div class="eyebrow">OPPORTUNITY SUMMARY</div><h2>${opportunities.length} potential opportunit${opportunities.length === 1 ? 'y' : 'ies'}<br><em>worth exploring.</em></h2><p>These are strategic hypotheses, not guarantees. Scores show a MarketMind assessment based on the available evidence.</p></div><div class="radar-summary-stats"><div><strong>${high}</strong><span>High confidence</span></div><div><strong>${medium}</strong><span>Medium confidence</span></div><div><strong>${exploratory}</strong><span>Exploratory</span></div><div><strong>${sources.length}</strong><span>Sources used</span></div></div></section><div class="opportunity-toolbar"><div><div class="eyebrow">STRATEGIC LENS</div><select id="results-opportunity-lens">${OPPORTUNITY_LENS_OPTIONS.map((option) => `<option value="${option.id}" ${(radar.lens || 'balanced') === option.id ? 'selected' : ''}>${option.label}</option>`).join('')}</select></div><div class="compare-help">${state.compareOpportunityIds.length >= 2 ? `<span>${state.compareOpportunityIds.length} selected for comparison</span>` : '<span>Select two or more to compare.</span>'}</div></div>${compareOpportunities(opportunities)}<section class="opportunity-list"><div class="signals-heading"><div><div class="eyebrow">RANKED TERRITORIES</div><h2>Potential opportunities.</h2></div><div class="signal-count">${opportunities.length} returned</div></div>${opportunities.map((opportunity, index) => opportunityCard(opportunity, index + 1, sources)).join('')}</section>${state.selectedSource ? sourceModal(state.selectedSource, sources) : ''}</div>`;
}

function opportunityReviewBanner(opportunity) {
  const radar = currentOpportunityRadar();
  const flags = Array.isArray(radar?.meta?.claimFlags) ? radar.meta.claimFlags : [];
  const adjustments = Array.isArray(radar?.meta?.labelAdjustments) ? radar.meta.labelAdjustments : [];
  if (!flags.length && !adjustments.length) return '';
  const index = (radar.opportunities || []).findIndex((item) => item?.id === opportunity.id);
  if (index < 0) return '';
  const prefix = `opportunities[${index}]`;
  const subLabels = { timing: 'Timing', strategicThesis: 'Strategic thesis', oneLineDescription: 'Summary line' };
  const titled = (field) => {
    const sub = subLabels[String(field || '').slice(prefix.length + 1)] || 'Claim';
    return `"${opportunity.title}" · ${sub}`;
  };
  return campaignReviewBanner({ meta: {
    claimFlags: flags.filter((flag) => String(flag.field || '').startsWith(prefix)).map((flag) => ({ ...flag, field: titled(flag.field) })),
    labelAdjustments: adjustments.filter((adjustment) => String(adjustment.field || '').startsWith(prefix)).map((adjustment) => ({ ...adjustment, field: titled(adjustment.field) })),
  } });
}

function opportunityDetailPage(opportunity) {
  const sources = currentResearch().sources || [];
  const status = opportunity.status || 'exploring';
  return `<div class="radar-page page-entrance"><div class="detail-back"><button class="text-button" type="button" data-action="back-to-radar">${icon('arrow', 16)} Back to Opportunity Radar</button></div><div class="opportunity-detail-header"><div><div class="eyebrow">OPPORTUNITY · ${escapeHtml(capitalize(opportunity.type))}</div><h1>${escapeHtml(opportunity.title)}</h1><p>${escapeHtml(opportunity.oneLineDescription || '')}</p></div><div class="opportunity-detail-actions"><span class="opportunity-status-tag">${escapeHtml(capitalize(status))}</span><button class="button button-secondary" type="button" data-action="set-opportunity-status" data-status="selected" data-id="${escapeHtml(opportunity.id)}">${icon('check', 15)} Select</button><button class="quiet-button" type="button" data-action="set-opportunity-status" data-status="rejected" data-id="${escapeHtml(opportunity.id)}">Reject</button><button class="button button-primary" type="button" data-action="develop-campaign" data-id="${escapeHtml(opportunity.id)}">${icon('layers', 15)} Develop Campaign</button></div></div>${opportunityReviewBanner(opportunity)}<section class="detail-thesis"><div class="eyebrow">STRATEGIC THESIS · HYPOTHESIS</div><h2>${escapeHtml(opportunity.strategicThesis)}</h2><p>This is a strategic hypothesis to explore, not a prediction of success.</p></section><section class="detail-chain"><div class="eyebrow">WHY THIS OPPORTUNITY EXISTS</div><h2>Follow the evidence chain.</h2><div class="evidence-chain"><div class="chain-step"><span>01</span><div><div class="eyebrow">MARKET SIGNALS</div>${(opportunity.marketSignals || []).length ? opportunity.marketSignals.map((item) => opportunityEvidenceRow(item, sources)).join('') : '<p class="muted-copy">No market signal was mapped.</p>'}</div></div><div class="chain-arrow">↓</div><div class="chain-step"><span>02</span><div><div class="eyebrow">AUDIENCE SIGNALS</div>${(opportunity.audienceSignals || []).length ? opportunity.audienceSignals.map((item) => opportunityEvidenceRow(item, sources)).join('') : '<p class="muted-copy">No audience signal was mapped.</p>'}</div></div><div class="chain-arrow">↓</div><div class="chain-step"><span>03</span><div><div class="eyebrow">BRAND RELEVANCE</div><div class="detail-object"><span class="evidence-badge evidence-${escapeHtml(opportunity.brandFit?.evidenceType || 'unknown')}"><i></i>${escapeHtml(capitalize(opportunity.brandFit?.evidenceType || 'unknown'))}</span><p>${escapeHtml(opportunity.brandFit?.explanation || 'Brand fit remains uncertain.')}</p>${opportunityEvidenceButtons([opportunity.brandFit], sources)}</div></div></div><div class="chain-arrow">↓</div><div class="chain-step"><span>04</span><div><div class="eyebrow">OPPORTUNITY</div><div class="detail-object opportunity-object"><span class="evidence-badge evidence-hypothesis"><i></i>Hypothesis</span><p>${escapeHtml(opportunity.oneLineDescription || opportunity.strategicThesis)}</p></div></div></div></div></section><section class="detail-card competitive-detail"><div class="eyebrow">COMPETITIVE CONTEXT</div><h2>What the category appears to occupy.</h2><p>${escapeHtml(opportunity.competitiveContext?.summary || 'Competitive evidence is limited.')}</p>${opportunityEvidenceButtons([opportunity.competitiveContext], sources)}</section><div class="detail-two-column"><section class="detail-card"><div class="eyebrow">WHY NOW</div><h2>${escapeHtml(capitalize(opportunity.timing?.level || 'unknown'))}</h2><p>${escapeHtml(opportunity.timing?.explanation || 'Timing is unknown from the available evidence.')}</p>${opportunityEvidenceButtons([opportunity.timing], sources)}</section><section class="detail-card"><div class="eyebrow">POTENTIAL WHITESPACE</div><h2>Worth exploring</h2><p>${escapeHtml(opportunity.whitespace?.statement || 'No potential whitespace was supported by the current evidence.')}</p>${opportunityEvidenceButtons([opportunity.whitespace], sources)}</section></div>${opportunity.contradictions?.length ? `<section class="detail-card contradiction-detail"><div class="eyebrow">CONTRADICTIONS TO HOLD</div><h2>Evidence is mixed.</h2>${opportunity.contradictions.map((item) => opportunityEvidenceRow(item, sources)).join('')}</section>` : ''}<section class="assessment-card"><div><div class="eyebrow">MARKETMIND ASSESSMENT</div><h2>${opportunity.scores?.overall || 0}<small>/100</small></h2><p>AI assessment based on available evidence. Not a probability of success.</p></div><div class="score-breakdown">${[['Audience relevance','audienceRelevance'],['Brand fit','brandFit'],['Evidence strength','evidenceStrength'],['Timing','timing'],['Competitive whitespace','competitiveWhitespace'],['Actionability','actionability']].map(([label, key]) => `<div><span>${label}</span><strong>${opportunity.scores?.[key] || 0}/10</strong><i><b style="width:${(opportunity.scores?.[key] || 0) * 10}%"></b></i></div>`).join('')}</div><div class="assessment-confidence"><span>Confidence</span><strong class="confidence-${escapeHtml(opportunity.confidence)}">${escapeHtml(capitalize(opportunity.confidence))}</strong><p>Confidence is separate from the Opportunity Score.</p></div></section><div class="detail-two-column"><section class="detail-card"><div class="eyebrow">POTENTIAL RISKS</div><h2>What could weaken this?</h2>${opportunity.risks?.length ? opportunity.risks.map((item) => opportunityEvidenceRow(item, sources)).join('') : '<p class="muted-copy">No specific risks were returned; validate before acting.</p>'}</section><section class="detail-card"><div class="eyebrow">WHAT WOULD DISPROVE THIS?</div><h2>Falsification signals</h2>${opportunity.falsificationSignals?.length ? opportunity.falsificationSignals.map((item) => opportunityEvidenceRow(item, sources)).join('') : '<p class="muted-copy">Define disconfirming evidence before investing attention.</p>'}</section></div><section class="validation-card"><div><div class="eyebrow">HOW TO VALIDATE</div><h2>${escapeHtml(opportunity.validationPlan?.method || 'Research or experiment')}</h2><p>${escapeHtml(opportunity.validationPlan?.plan || 'Create a small, measurable test before building a campaign.')}</p></div><div><div class="eyebrow">RECOMMENDED NEXT STEP</div><h2>${escapeHtml(opportunity.recommendedNextStep || 'Validate the audience tension')}</h2><p>Phase 4 stops here. No campaign is created automatically.</p></div></section>${state.selectedSource ? sourceModal(state.selectedSource, sources) : ''}</div>`;
}

function radarEvidenceStepPanel(step, unavailable) {
  return `<section class="radar-intelligence-status" aria-label="Evidence-based next step">
    <div class="eyebrow">OPPORTUNITY RADAR · NO AI ANALYSIS</div>
    <h2>Evidence-based next step${unavailable?' (AI unavailable)':''}</h2>
    <p>This is a suggested test, not a ranked opportunity or verified result.</p>
    <p><strong>Reviewed ${escapeHtml(step.evidenceType)} claim:</strong> ${escapeHtml(step.claim)}</p>
    <ul>${step.references.map(source=>`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`).join('')}</ul>
    <p><strong>What to test:</strong> ${escapeHtml(step.action)}</p>
    <button class="button button-secondary" type="button" data-route="audience">Review audience evidence</button>
  </section>`;
}

function opportunityPage() {
  if (state.opportunityRun?.loading) return opportunityLoadingPage();
  if (!state.strategy?.idea) return `<div class="radar-empty research-empty page-entrance"><div class="research-empty-art">${icon('radar', 28)}<span></span><span></span><span></span></div><div class="eyebrow">OPPORTUNITY RADAR</div><h1>Start with a<br><em>strategy question.</em></h1><p>Opportunity Radar connects market signals, audience understanding, and brand fit to find strategic territories worth exploring.</p><button class="button button-primary" type="button" data-route="strategy">${icon('plus', 16)} Start a new strategy</button></div>`;
  const radar = currentOpportunityRadar();
  const step=radarEvidenceStep({research:currentResearch(),audience:state.strategy.audienceInsights});
  if(step&&(radar.meta?.status==='evidence-step'||state.evidenceOnlyRadarId===state.strategy.id)) return radarEvidenceStepPanel(step,radar.meta?.status==='evidence-step');
  if (!radar.opportunities?.length || radar.meta?.status !== 'ready' || currentOpportunityReadiness().audienceEligibleCount === 0) {
    return radarSetupPage()+(step?'<section class="radar-intelligence-status"><button class="button button-secondary" type="button" data-action="radar-evidence-only">See an evidence-based next step without AI</button></section>':'');
  }
  const selected = radar.opportunities.find((opportunity) => opportunity.id === state.openOpportunityId);
  return selected ? opportunityDetailPage(selected) : opportunityResultsPage();
}

function selectedOpportunity() {
  const radar = currentOpportunityRadar();
  return radar.opportunities?.find((item) => item.id === state.strategy?.selectedOpportunityId) || radar.opportunities?.find((item) => item.status === 'selected') || null;
}

function campaignClaim(claim, fallback = 'Not defined yet.') {
  const object = typeof claim === 'string' ? { statement: claim } : claim || {};
  return escapeHtml(stripSourceTokens(object.statement) || fallback);
}

function campaignClaimBlock(label, claim, sources, fallback = 'Not defined yet.') {
  const object = typeof claim === 'string' ? { statement: claim } : claim || {};
  return `<div class="campaign-claim"><div class="campaign-claim-top"><span class="eyebrow">${escapeHtml(label)}</span><span class="evidence-badge evidence-${escapeHtml(object.evidenceType || 'unknown')}"><i></i>${escapeHtml(capitalize(object.evidenceType || 'unknown'))}</span></div><p>${campaignClaim(object, fallback)}</p>${opportunityEvidenceButtons([object], sources).replaceAll('data-opportunity-source-id', 'data-campaign-source-id')}</div>`;
}

function campaignSetupPage(opportunity) {
  const campaign = currentCampaignStrategy();
  const warning = campaign.meta?.warnings?.[0];
  return `<div class="campaign-page page-entrance"><div class="page-header campaign-header"><div><div class="eyebrow">CAMPAIGN STRATEGY STUDIO · SETUP</div><h1>Turn the opportunity<br><em>into a strategy.</em></h1><p>Define the message, audience and test plan.</p></div><div class="campaign-header-mark">${icon('layers', 25)}<span>Strategy<br>before output.</span></div></div>${warning ? `<div class="campaign-notice ${escapeHtml(campaign.meta?.status || 'unavailable')}">${icon(campaign.meta?.status === 'blocked' ? 'lock' : 'layers', 16)}<span>${escapeHtml(warning)}</span></div>` : ''}<section class="campaign-confirmation"><div class="eyebrow">SELECTED OPPORTUNITY</div><h2>${escapeHtml(opportunity.title)}</h2><p>${escapeHtml(opportunity.strategicThesis || opportunity.oneLineDescription || '')}</p><div class="campaign-confirmation-grid"><div><span>Audience</span><strong>${escapeHtml(state.strategy.audience || currentStrategyBrand()?.audience || 'Not specified')}</strong></div><div><span>Objective</span><strong>${escapeHtml(state.strategy.objective || 'Not specified')}</strong></div><div><span>Market</span><strong>${escapeHtml(state.strategy.market || 'Not specified')}</strong></div><div><span>Brand</span><strong>${escapeHtml(currentStrategyBrand()?.name || 'Not specified')}</strong></div></div></section><form id="campaign-setup-form" class="campaign-setup-form" novalidate><div class="eyebrow">OPTIONAL REFINEMENT</div><h2>Give the strategy a working shape.</h2><div class="form-grid"><div class="field"><label for="campaign-name">Campaign name</label><input id="campaign-name" name="name" maxlength="120" value="${escapeHtml(campaign.name || '')}" placeholder="e.g. Run Together"></div><div class="field"><label for="campaign-duration">Campaign duration</label><input id="campaign-duration" name="duration" maxlength="80" value="${escapeHtml(campaign.duration || '')}" placeholder="e.g. 4 weeks"></div></div><div class="form-grid"><div class="field"><label for="campaign-primary-platform">Primary platform</label><select id="campaign-primary-platform" name="primaryPlatform"><option value="">Use strategy default</option>${CAMPAIGN_PLATFORMS.map((item) => `<option value="${escapeHtml(item)}" ${campaign.primaryPlatform === item || (!campaign.primaryPlatform && state.strategy.platforms?.[0] === item) ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select></div><div class="field"><label for="campaign-scale">Desired campaign scale</label><select id="campaign-scale" name="scale">${CAMPAIGN_SCALES.map((item) => `<option value="${item.id}" ${(campaign.scale || 'standard') === item.id ? 'selected' : ''}>${item.label} — ${item.description}</option>`).join('')}</select></div></div><div class="field"><label>Secondary platforms <span class="optional">OPTIONAL</span></label><div class="platform-check-grid">${CAMPAIGN_PLATFORMS.filter((item) => item !== 'Multi-platform').map((item) => `<label class="platform-check"><input type="checkbox" name="secondaryPlatforms" value="${escapeHtml(item)}" ${(campaign.secondaryPlatforms || []).includes(item) ? 'checked' : ''}><span>${escapeHtml(item)}</span></label>`).join('')}</div></div><div class="campaign-form-actions"><button class="button button-primary" type="submit">${icon('layers', 17)} Develop Campaign Strategy</button><button class="text-button" type="button" data-action="view-intelligence">View selected intelligence ${icon('arrow', 14)}</button></div></form></div>`;
}

const CAMPAIGN_UI_STAGES = [
  { id: 'opportunity', label: 'Reading selected opportunity' },
  { id: 'audience', label: 'Connecting audience insight' },
  { id: 'foundation', label: 'Building strategic foundation' },
  { id: 'territories', label: 'Exploring creative territories' },
  { id: 'concept', label: 'Developing campaign concept' },
  { id: 'channels', label: 'Building channel strategy' },
];

function campaignLoadingPage() {
  const run = state.campaignRun || { current: 'opportunity', stages: [] };
  const activeIndex = Math.max(0, CAMPAIGN_UI_STAGES.findIndex((stage) => stage.id === run.current));
  return `<div class="campaign-loading page-entrance"><div class="eyebrow">CAMPAIGN STRATEGY STUDIO · ANALYSIS IN PROGRESS</div><h1>Building the<br><em>strategic bridge.</em></h1><p class="loading-context">${escapeHtml(state.strategy.idea)}</p><div class="loading-board campaign-loading-board"><div class="loading-board-top"><span class="status-kicker"><span class="status-pulse"></span> STRATEGY IN PROGRESS</span><span class="loading-depth">${escapeHtml(capitalize(run.section || 'all'))} scope</span></div><div class="research-stage-list">${CAMPAIGN_UI_STAGES.map((stage, index) => `<div class="research-stage ${index < activeIndex ? 'complete' : ''} ${stage.id === run.current ? 'active' : ''}"><span class="stage-marker">${index < activeIndex ? icon('check', 13) : index + 1}</span><span>${stage.label}</span>${stage.id === run.current ? '<i class="stage-pending"></i>' : ''}</div>`).join('')}</div><div class="loading-detail">${escapeHtml(run.detail || 'Connecting only to the intelligence already selected for this strategy.')}</div></div><button class="text-button" type="button" data-route="dashboard">Return to workspace</button></div>`;
}

function campaignProgress(campaign) {
  const hasTerritories = Boolean(campaign.creativeTerritories?.length);
  const hasConcept = Boolean(campaign.campaignConcept?.bigIdea);
  return `<div class="campaign-progress"><div class="campaign-progress-step complete"><span>01</span><strong>Opportunity</strong></div><div class="campaign-progress-line"></div><div class="campaign-progress-step complete"><span>02</span><strong>Strategy</strong></div><div class="campaign-progress-line"></div><div class="campaign-progress-step ${hasTerritories ? 'complete' : ''}"><span>03</span><strong>Territory</strong></div><div class="campaign-progress-line"></div><div class="campaign-progress-step ${hasConcept ? 'complete' : ''}"><span>04</span><strong>Concept</strong></div><div class="campaign-progress-line"></div><div class="campaign-progress-step ${hasConcept ? 'ready' : ''}"><span>05</span><strong>Ready for creative</strong></div></div>`;
}

function territoryCard(territory, index, campaign) {
  const selected = campaign.selectedCreativeTerritoryId === territory.id;
  const compared = state.compareTerritoryIds.includes(territory.id);
  const score = territory.scores || {};
  return `<article class="territory-card ${selected ? 'territory-selected' : ''}"><div class="territory-card-top"><span class="territory-number">0${index + 1}</span><span class="territory-confidence confidence-${escapeHtml(territory.confidence || 'medium')}">${escapeHtml(capitalize(territory.confidence || 'medium'))} confidence</span></div><h3>${escapeHtml(stripSourceTokens(territory.name))}</h3><p class="territory-thought">${escapeHtml(stripSourceTokens(territory.coreThought))}</p><div class="territory-detail"><div><span>Emotional direction</span><strong>${escapeHtml(stripSourceTokens(territory.emotionalDirection || 'To explore'))}</strong></div><div><span>Audience relevance</span><p>${escapeHtml(stripSourceTokens(territory.audienceRelevance || 'Evidence is limited.'))}</p></div><div><span>Brand relevance</span><p>${escapeHtml(stripSourceTokens(territory.brandRelevance || 'Evidence is limited.'))}</p></div></div><div class="territory-score-grid"><div><span>Resonance</span><strong>${score.audienceResonance || 0}/10</strong></div><div><span>Brand fit</span><strong>${score.brandFit || 0}/10</strong></div><div><span>Distinctive</span><strong>${score.distinctiveness || 0}/10</strong></div><div><span>Execution</span><strong>${score.executionPotential || 0}/10</strong></div></div>${territory.creativePossibilities?.length ? `<div class="territory-possibilities"><span>Creative possibilities</span><p>${territory.creativePossibilities.map((item) => escapeHtml(stripSourceTokens(item))).join(' · ')}</p></div>` : ''}${territory.risks?.length ? `<div class="territory-risk"><span>Risk</span><p>${escapeHtml(stripSourceTokens(territory.risks[0].statement || ''))}</p></div>` : ''}<div class="territory-actions"><button class="button ${selected ? 'button-primary' : 'button-secondary'}" type="button" data-action="select-territory" data-id="${escapeHtml(territory.id)}">${selected ? icon('check', 15) + ' Territory selected' : 'Develop this territory'}</button><button class="quiet-button ${compared ? 'selected' : ''}" type="button" data-action="toggle-territory-compare" data-id="${escapeHtml(territory.id)}">${compared ? icon('check', 13) + ' Compared' : 'Compare'}</button></div></article>`;
}

function territoryComparison(campaign) {
  const selected = campaign.creativeTerritories.filter((item) => state.compareTerritoryIds.includes(item.id));
  if (selected.length < 2) return '';
  const row = (label, key, lowerIsBetter = false) => `<div class="territory-compare-row"><span>${label}</span>${selected.map((item) => `<div><strong class="${lowerIsBetter ? 'risk-score' : ''}">${item.scores?.[key] || 0}/10</strong></div>`).join('')}</div>`;
  return `<section class="territory-comparison"><div class="signals-heading"><div><div class="eyebrow">TERRITORY COMPARISON · MARKETMIND ASSESSMENT</div><h2>Where should the idea go?</h2></div><button class="quiet-button" type="button" data-action="clear-territory-compare">Clear comparison</button></div><div class="territory-compare-grid" style="--territory-count:${selected.length}"><div class="territory-compare-row territory-compare-header"><span>Assessment</span>${selected.map((item) => `<strong>${escapeHtml(stripSourceTokens(item.name))}</strong>`).join('')}</div>${row('Audience resonance', 'audienceResonance')}${row('Brand fit', 'brandFit')}${row('Distinctiveness', 'distinctiveness')}${row('Emotional potential', 'emotionalPotential')}${row('Execution potential', 'executionPotential')}${row('Risk', 'risk', true)}</div><p class="assessment-note">These are directional MarketMind assessments, not objective measurements.</p></section>`;
}

function platformRolesText(campaign) {
  return (campaign.platformStrategy || []).map((item) => `${item.platform || ''} — ${item.role || ''}`).filter(Boolean).join('\n');
}

function contentPillarsText(campaign) {
  return (campaign.contentPillars || []).map((item) => `${item.name || ''} — ${item.purpose || item.message || ''}`).filter(Boolean).join('\n');
}

function campaignEditor(campaign) {
  if (!state.campaignEditorOpen) return `<button class="quiet-button campaign-edit-toggle" type="button" data-action="toggle-campaign-editor">${icon('layers', 14)} Edit strategy</button>`;
  return `<form id="campaign-editor-form" class="campaign-editor"><div class="campaign-editor-top"><div><div class="eyebrow">USER OVERRIDE</div><h2>Keep the strategist in control.</h2><p>Your version becomes the source of truth for future regeneration.</p></div><button class="quiet-button" type="button" data-action="toggle-campaign-editor">Close</button></div><div class="form-grid"><div class="field"><label for="editor-campaign-name">Campaign name</label><input id="editor-campaign-name" value="${escapeHtml(campaign.name)}"></div><div class="field"><label for="editor-objective">Objective</label><select id="editor-objective">${CAMPAIGN_OBJECTIVES.map((item) => `<option ${campaign.objective === item ? 'selected' : ''}>${item}</option>`).join('')}</select></div></div><div class="field"><label for="editor-thesis">Campaign thesis</label><textarea id="editor-thesis" rows="3">${escapeHtml(campaign.campaignThesis?.statement || '')}</textarea></div><div class="field"><label for="editor-core-message">Core message</label><textarea id="editor-core-message" rows="2">${escapeHtml(campaign.coreMessage?.statement || '')}</textarea></div><div class="field"><label for="editor-primary-cta">Primary CTA</label><input id="editor-primary-cta" value="${escapeHtml(campaign.ctaStrategy?.primary || '')}"></div><div class="form-grid"><div class="field"><label for="editor-platform-roles">Platform roles</label><textarea id="editor-platform-roles" rows="4" placeholder="Instagram — Discovery and participation">${escapeHtml(platformRolesText(campaign))}</textarea><div class="field-meta"><span>One per line: Platform — Role</span></div></div><div class="field"><label for="editor-content-pillars">Content pillars</label><textarea id="editor-content-pillars" rows="4" placeholder="The community — Make belonging tangible">${escapeHtml(contentPillarsText(campaign))}</textarea><div class="field-meta"><span>One per line: Name — Purpose</span></div></div></div><div class="campaign-form-actions"><button class="button button-primary" type="submit">${icon('check', 15)} Use my version</button><span class="editor-note">Edited sections stay intact during regeneration.</span></div></form>`;
}

function campaignReviewBanner(campaign) {
  const flags = Array.isArray(campaign?.meta?.claimFlags) ? campaign.meta.claimFlags : [];
  const adjustments = Array.isArray(campaign?.meta?.labelAdjustments) ? campaign.meta.labelAdjustments : [];
  if (!flags.length && !adjustments.length) return '';
  // Self-contained helpers: render tests extract this function alone.
  const fieldNames = {
    researchSummary: 'Research summary', strategicProblem: 'Strategic problem', audienceInsight: 'Audience insight',
    campaignThesis: 'Campaign thesis', currentPerception: 'Current perception', desiredPerception: 'Desired perception',
    brandRole: 'Brand role', coreMessage: 'Core message', creativePrinciple: 'Creative principle',
    supportingMessages: 'Supporting message', contentPillars: 'Content pillar', kpis: 'KPI', experiments: 'Experiment',
    risks: 'Risk', killCriteria: 'Kill criterion', segments: 'Segment', observedBehaviors: 'Observed behavior',
    motivations: 'Motivation', pains: 'Pain', desires: 'Desire', tensions: 'Tension', barriers: 'Barrier',
    objections: 'Objection', triggers: 'Trigger', identityDrivers: 'Identity driver', contentBehaviors: 'Content behavior',
    decisionFactors: 'Decision factor', momentsThatMatter: 'Moment that matters', hypotheses: 'Hypothesis', uncertainties: 'Open question',
    timing: 'Timing', strategicThesis: 'Strategic thesis', oneLineDescription: 'Summary line', opportunities: 'Opportunity',
  };
  const camelLabel = (key) => String(key || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  const fieldLabel = (field) => {
    const raw = String(field || '');
    if (!raw) return '';
    if (!raw.includes('[') && !raw.includes('.')) return fieldNames[raw] || camelLabel(raw);
    const listMatch = raw.match(/^(\w+)\[(\d+)\](?:\.(\w+))?$/);
    if (listMatch) {
      const base = fieldNames[listMatch[1]] || camelLabel(listMatch[1]).replace(/s$/, '');
      const label = `${base} ${Number(listMatch[2]) + 1}`;
      return listMatch[3] ? `${label} · ${camelLabel(listMatch[3])}` : label;
    }
    const dotMatch = raw.match(/^(\w+)\.(\w+)$/);
    if (dotMatch) return `${camelLabel(dotMatch[1])} · ${camelLabel(dotMatch[2])}`;
    return raw;
  };
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const readableDate = (iso) => {
    const date = new Date(iso || '');
    if (Number.isNaN(date.getTime())) return iso || 'unknown';
    return `${date.getUTCDate()} ${monthNames[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  };
  const adjustmentReasonLabels = {
    'hedged-language': 'hedged language',
    'inferential-framing': 'inferential framing',
    'qualifier-not-in-sources': 'qualifier absent from cited sources',
    'persuasive-copy': 'persuasive copy, not an observation',
    'behavior-inferred-from-offer': "behavior inferred from an offer's existence",
    'awareness-inferred-from-content': 'awareness inferred from content existence',
    'past-date-framed-as-upcoming': 'past-dated material framed as upcoming',
  };
  const messages = flags.map((flag) => {
    const label = fieldLabel(flag.field);
    const where = label ? ` (${label})` : '';
    if (flag.reason === 'past-date-framed-as-upcoming' && flag.datedMaterial) {
      return `Review recommended${where}: "${flag.datedMaterial}" appears in the past relative to this output's generation date (${readableDate(flag.checkedAt)}), but a claim frames it as upcoming.`;
    }
    if (flag.reason === 'company-stat-generalized' && flag.detail) {
      return `Review recommended${where}: ${flag.detail}.`;
    }
    if (flag.reason === 'absolute-language' && flag.detail) {
      return `Review recommended${where}: "${flag.detail}" is absolute language that no cited excerpt supports.`;
    }
    if (flag.reason === 'offer-market-unverified' && flag.detail) {
      return `Review recommended${where}: this claim relies on an offer that no cited source verifies for the target market (${flag.detail}).`;
    }
    if (flag.reason === 'offer-premise-unsourced' && flag.detail) {
      return `Review recommended${where}: this claim asserts an existing offer that no cited source supports (${flag.detail}).`;
    }
    if (flag.reason === 'source-region-mismatch' && flag.detail) {
      return `Review recommended${where}: a cited source is region-specific (${flag.detail}).`;
    }
    return `Review recommended${where}: ${flag.reason || 'claim consistency flag'}.`;
  });
  if (adjustments.length) {
    const shown = adjustments.slice(0, 4).map((adjustment) => `${fieldLabel(adjustment.field)} (${adjustmentReasonLabels[adjustment.reason] || adjustment.reason})`);
    const more = adjustments.length > shown.length ? `, and ${adjustments.length - shown.length} more` : '';
    messages.push(`The consistency check relabeled ${adjustments.length} claim${adjustments.length === 1 ? '' : 's'} toward caution: ${shown.join('; ')}${more}.`);
  }
  return `<div class="campaign-limited-banner">${icon('clock', 15)} <span>${messages.map(escapeHtml).join(' ')} This check is limited and does not verify other claims.</span></div>`;
}

function campaignFreshnessBanner(freshness, opportunity) {
  if (!freshness.needsReview) return '';
  const reasons = [];
  if (freshness.reasons.includes('opportunity-mismatch')) {
    reasons.push(`it was developed for ${freshness.developedFor ? `"${freshness.developedFor.title}"` : 'an opportunity that is no longer in the radar'}, while "${opportunity.title}" is selected now`);
  }
  if (freshness.reasons.includes('newer-research')) reasons.push('newer market intelligence was added after it was generated');
  if (freshness.reasons.includes('newer-radar')) reasons.push('the opportunity radar was refreshed after it was generated');
  return `<div class="campaign-stale-banner" role="status">${icon('clock', 15)} <span>Review this strategy before using it: ${escapeHtml(reasons.join('; '))}. Regenerate to align it with the current selection.</span><button class="text-button" type="button" data-action="regenerate-campaign" data-section="all">Regenerate strategy ${icon('arrow', 14)}</button></div>`;
}

function regenerateConfirmDialog() {
  const pending = state.confirmRegenerate;
  if (!pending) return '';
  const campaign = currentCampaignStrategy();
  const hasContent = campaignSectionHasContent(pending.section, campaign);
  const copy = regenerateConfirmCopy(pending.section, hasContent);
  return `<div class="modal-backdrop" role="presentation"><div class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="regenerate-confirm-title" aria-describedby="regenerate-confirm-body"><div class="eyebrow">CONFIRM REGENERATION</div><h2 id="regenerate-confirm-title">${escapeHtml(copy.title)}</h2><p id="regenerate-confirm-body">${escapeHtml(copy.body)}</p><div class="confirm-dialog-actions"><button class="button button-secondary" type="button" data-action="cancel-regenerate">Cancel</button><button class="button button-primary" type="button" data-action="confirm-regenerate">${icon('refresh', 15)} ${escapeHtml(copy.confirmLabel)}</button></div></div></div>`;
}

function campaignOverviewPage(opportunity) {
  const campaign = currentCampaignStrategy();
  const freshness = campaignFreshness(state.strategy);
  const opportunityMismatch = freshness.reasons.includes('opportunity-mismatch');
  const sources = currentResearch().sources || [];
  const selectedTerritory = campaign.creativeTerritories?.find((item) => item.id === campaign.selectedCreativeTerritoryId);
  const limited = campaign.confidence === 'low' || opportunity.confidence === 'low' || campaign.meta?.status === 'limited';
  const concept = campaign.campaignConcept;
  return `<div class="campaign-page page-entrance"><div class="page-header campaign-header campaign-overview-header"><div><div class="eyebrow">CAMPAIGN STRATEGY STUDIO · ${escapeHtml(capitalize(campaign.scale || 'standard'))} SCALE</div><h1>${escapeHtml(campaign.name || 'Campaign strategy')}<br><em>with a point of view.</em></h1><p>${campaignClaim(campaign.campaignThesis, 'A campaign thesis will appear here once the strategy is developed.')}</p></div><div class="campaign-overview-actions"><button class="button button-secondary" type="button" data-brief-copy>Copy brief</button><button class="button button-secondary" type="button" data-brief-share hidden>Share brief</button><button class="button button-secondary" type="button" data-brief-download>Download text</button><button class="button button-secondary" type="button" data-brief-print>Print / Save PDF</button><button class="button button-secondary" type="button" data-action="view-intelligence">${icon('radar', 16)} View intelligence</button><button class="button button-primary" type="button" data-action="regenerate-campaign" data-section="all">${icon('refresh', 16)} Regenerate strategy</button></div></div>${limited ? `<div class="campaign-limited-banner">${icon('lock', 15)} <span>This strategy is exploratory because the underlying evidence is limited.</span></div>` : ''}${campaignReviewBanner(campaign)}${campaignFreshnessBanner(freshness, opportunity)}<section class="campaign-overview-strip${opportunityMismatch ? ' mismatch' : ''}">${opportunityMismatch ? `<div><span>Developed for</span><strong>${escapeHtml(freshness.developedFor?.title || 'Earlier opportunity (no longer in radar)')}</strong></div><div><span>Current selection</span><strong>${escapeHtml(opportunity.title)}</strong></div>` : `<div><span>Selected opportunity</span><strong>${escapeHtml(opportunity.title)}</strong></div>`}<div><span>Audience</span><strong>${escapeHtml(state.strategy.audience || currentStrategyBrand()?.audience || 'Not specified')}</strong></div><div><span>Objective</span><strong>${escapeHtml(campaign.objective || campaign.originalObjective || 'Not specified')}</strong>${campaign.objective !== campaign.originalObjective && campaign.objectiveRationale ? `<small>${escapeHtml(stripSourceTokens(campaign.objectiveRationale))}</small>` : ''}</div><div><span>Confidence</span><strong class="confidence-${escapeHtml(campaign.confidence)}">${escapeHtml(capitalize(campaign.confidence))}</strong></div></section>${campaignProgress(campaign)}<section class="campaign-foundation"><div class="section-heading"><div class="section-number">01</div><div><div class="eyebrow">STRATEGIC FOUNDATION</div><h2>The reason to believe.</h2></div><button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="foundation">Regenerate foundation</button></div><div class="campaign-foundation-grid">${campaignClaimBlock('THE PROBLEM WE ARE SOLVING', campaign.strategicProblem, sources, 'The strategic problem is not defined yet.')}${campaignClaimBlock('MARKETMIND INSIGHT · INTERPRETATION', campaign.audienceInsight, sources, 'The audience insight is not defined yet.')}${campaignClaimBlock('CAMPAIGN THESIS · HYPOTHESIS', campaign.campaignThesis, sources, 'The campaign thesis is not defined yet.')}${campaignClaimBlock('CURRENT PERCEPTION', campaign.currentPerception, sources, 'Current perception is not defined yet.')}${campaignClaimBlock('DESIRED PERCEPTION · HYPOTHESIS', campaign.desiredPerception, sources, 'Desired perception is not defined yet.')}${campaignClaimBlock('BRAND ROLE', campaign.brandRole, sources, 'Brand role is not defined yet.')}</div><div class="campaign-differentiation"><div><div class="eyebrow">WHAT WE WILL NOT DO</div><p>${escapeHtml(stripSourceTokens(campaign.differentiation?.notDo || 'Not defined yet.'))}</p></div><div><div class="eyebrow">WHAT WE WILL DO INSTEAD</div><p>${escapeHtml(stripSourceTokens(campaign.differentiation?.doInstead || 'Not defined yet.'))}</p></div></div><div class="campaign-message-row"><div>${campaignClaimBlock('ONE CORE MESSAGE · HYPOTHESIS', campaign.coreMessage, sources, 'Core message is not defined yet.')}</div><div class="campaign-supporting"><div class="eyebrow">SUPPORTING MESSAGES</div>${campaign.supportingMessages?.length ? campaign.supportingMessages.map((item) => `<div class="supporting-message"><span>${escapeHtml(item.category || 'Message')}</span><strong>${escapeHtml(stripSourceTokens(item.message || item.statement))}</strong></div>`).join('') : '<p class="muted-copy">No supporting messages yet.</p>'}</div></div></section><section class="creative-territories-section"><div class="section-heading"><div class="section-number">02</div><div><div class="eyebrow">CREATIVE TERRITORIES</div><h2>Three ways into the idea.</h2><p>Meaningfully different strategic directions, not three versions of the same campaign.</p></div><button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="territories">Regenerate territories</button></div><div class="territory-toolbar"><span>${campaign.creativeTerritories?.length || 0} territories returned</span><span>${state.compareTerritoryIds.length >= 2 ? `${state.compareTerritoryIds.length} selected for comparison` : 'Compare two or more territories'}</span></div><div class="territory-grid">${campaign.creativeTerritories?.length ? campaign.creativeTerritories.map((item, index) => territoryCard(item, index, campaign)).join('') : '<div class="campaign-empty-card">No creative territories are available yet. Regenerate this section when an AI provider is connected.</div>'}</div>${territoryComparison(campaign)}</section>${selectedTerritory ? `<section class="campaign-concept-section"><div class="section-heading"><div class="section-number">03</div><div><div class="eyebrow">CAMPAIGN CONCEPT · ${concept?.bigIdea ? 'DEVELOPED' : 'READY TO DEVELOP'}</div><h2>${escapeHtml(selectedTerritory.name)} becomes the foundation.</h2></div><div class="section-heading-actions">${concept?.bigIdea ? '<button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="concept">Regenerate concept</button>' : `<button class="button button-primary" type="button" data-action="develop-campaign-concept">Develop Campaign Concept</button>`}</div></div>${concept?.bigIdea ? `<div class="concept-card"><div class="concept-hero"><div><div class="eyebrow">CAMPAIGN BIG IDEA</div><h3>${escapeHtml(concept.bigIdea)}</h3></div><span class="evidence-badge evidence-hypothesis"><i></i>Strategic concept</span></div><div class="concept-grid"><div><span>Campaign name</span><strong>${escapeHtml(concept.campaignName || campaign.name)}</strong></div><div><span>Campaign thought</span><strong>${escapeHtml(stripSourceTokens(concept.campaignThought))}</strong></div><div><span>Emotional promise</span><strong>${escapeHtml(stripSourceTokens(concept.emotionalPromise))}</strong></div><div><span>Brand role</span><strong>${escapeHtml(stripSourceTokens(concept.brandRole))}</strong></div><div><span>Audience role</span><strong>${escapeHtml(stripSourceTokens(concept.audienceRole))}</strong></div><div><span>CTA</span><strong>${escapeHtml(concept.cta || campaign.ctaStrategy?.primary)}</strong></div></div><div class="concept-narrative"><span>Core narrative</span><p>${escapeHtml(stripSourceTokens(concept.coreNarrative))}</p></div></div><div class="campaign-support-row"><div>${campaignClaimBlock('CREATIVE PRINCIPLE', campaign.creativePrinciple, sources, 'Every creative execution should...')}</div><div><div class="eyebrow">EMOTIONAL TERRITORY</div><p class="emotion-list">${(campaign.emotionalTerritory?.include || []).map((item) => `<span>${escapeHtml(item)}</span>`).join('') || '<span>To be defined</span>'}</p><small>Avoid: ${escapeHtml((campaign.emotionalTerritory?.avoid || []).join(', ') || 'No exclusions specified')}</small></div></div>` : '<div class="campaign-next-card">Select this territory as the strategic foundation, then develop the campaign concept.</div>'}</section>` : '<section class="campaign-next-card"><div class="eyebrow">NEXT DECISION</div><h2>Select a creative territory to continue.</h2><p>The selected territory becomes the foundation for the campaign concept.</p></section>'}<section class="campaign-channel-section"><div class="section-heading"><div class="section-number">04</div><div><div class="eyebrow">CHANNEL STRATEGY</div><h2>Give every platform a role.</h2><p>Define channel jobs and content roles before writing individual assets.</p></div><button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="channels">Regenerate channels</button></div><div class="channel-role-grid">${campaign.platformStrategy?.length ? campaign.platformStrategy.map((item) => `<article class="channel-role-card"><div class="eyebrow">${escapeHtml(item.platform)}</div><h3>${escapeHtml(stripSourceTokens(item.role || 'Platform role not defined'))}</h3><p>${escapeHtml(stripSourceTokens(item.contentType || 'Content type not defined'))}</p><span>${escapeHtml(stripSourceTokens(item.audienceBehavior || 'Audience behavior not defined'))}</span><strong>Primary KPI · ${escapeHtml(stripSourceTokens(item.primaryKpi || 'To define'))}</strong></article>`).join('') : '<div class="campaign-empty-card">Channel roles will appear after strategy generation.</div>'}</div><div class="campaign-pillar-grid"><div><div class="eyebrow">CONTENT PILLARS</div>${campaign.contentPillars?.length ? campaign.contentPillars.map((item) => `<div class="pillar-row"><strong>${escapeHtml(stripSourceTokens(item.name))}</strong><span>${escapeHtml(stripSourceTokens(item.purpose || item.message))}</span><small>${escapeHtml((item.contentForms || []).join(' · '))}</small></div>`).join('') : '<p class="muted-copy">No content pillars yet.</p>'}</div><div><div class="eyebrow">CTA STRATEGY</div><div class="cta-box"><strong>${escapeHtml(stripSourceTokens(campaign.ctaStrategy?.primary || 'Primary CTA not defined'))}</strong><span>Secondary · ${escapeHtml(stripSourceTokens(campaign.ctaStrategy?.secondary || 'Not defined'))}</span><p>${escapeHtml(stripSourceTokens(campaign.ctaStrategy?.rationale || 'CTA rationale will appear here.'))}</p></div></div></div>${campaign.campaignPhases?.length ? `<div class="campaign-phases"><div class="eyebrow">CAMPAIGN PHASES · ${escapeHtml(campaign.duration || 'HIGH-LEVEL')}</div>${campaign.campaignPhases.map((item) => `<div><strong>${escapeHtml(stripSourceTokens(item.name))}</strong><span>${escapeHtml(stripSourceTokens(item.focus))}</span><p>${escapeHtml(stripSourceTokens(item.description))}</p></div>`).join('')}</div>` : ''}</section><section class="campaign-measure-section"><div class="section-heading"><div class="section-number">05</div><div><div class="eyebrow">KPIS & EXPERIMENTS</div><h2>Know what to learn.</h2></div><button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="measurement">Regenerate KPIs &amp; tests</button></div><div class="measure-grid"><div><div class="eyebrow">SUCCESS METRICS</div>${campaign.kpis?.length ? campaign.kpis.map((item) => `<div class="measure-row"><strong>${escapeHtml(stripSourceTokens(item.name || item.message))}</strong><span>${escapeHtml(stripSourceTokens(item.statement || item.message))}</span></div>`).join('') : '<p class="muted-copy">No success metrics generated yet. MarketMind will not fabricate benchmarks or predicted results.</p>'}</div><div><div class="eyebrow">WHAT SHOULD WE TEST?</div>${campaign.experiments?.length ? campaign.experiments.map((item) => `<div class="measure-row"><strong>${escapeHtml(stripSourceTokens(item.name))}</strong><span>${escapeHtml(stripSourceTokens(item.statement || item.message))} ${item.variants?.length ? `Variants: ${escapeHtml(item.variants.join(' vs '))}` : ''}</span></div>`).join('') : '<p class="muted-copy">No experiments generated yet.</p>'}</div></div></section><section class="campaign-risk-section"><div class="section-heading"><div class="section-number">06</div><div><div class="eyebrow">RISKS & DISCIPLINE</div><h2>Keep the strategy honest.</h2></div><button class="quiet-button" type="button" data-action="regenerate-campaign" data-section="measurement">Regenerate risks</button></div><div class="risk-grid"><div><div class="eyebrow">RISKS</div>${campaign.risks?.length ? campaign.risks.map((item) => `<div class="risk-row"><strong>${escapeHtml(item.category || 'Risk')}</strong><p>${escapeHtml(stripSourceTokens(item.statement || item.message))}</p><small>${escapeHtml(stripSourceTokens(item.mitigation || ''))}</small></div>`).join('') : '<p class="muted-copy">No risks generated yet.</p>'}</div><div><div class="eyebrow">KILL CRITERIA</div>${campaign.killCriteria?.length ? campaign.killCriteria.map((item) => `<div class="risk-row"><strong>Reconsider when</strong><p>${escapeHtml(stripSourceTokens(item.statement || item.message))}</p></div>`).join('') : '<p class="muted-copy">No kill criteria generated yet.</p>'}</div></div></section><section class="campaign-edit-section">${campaignEditor(campaign)}</section>${campaignReadyBanner(campaign, concept, Boolean(selectedTerritory))}${regenerateConfirmDialog()}${state.selectedSource ? sourceModal(state.selectedSource, sources) : ''}</div>`;
}

function campaignIncompleteSections(campaign, concept, hasTerritory) {
  if (!campaign) return [];
  const missing = [];
  if (!campaign.creativeTerritories?.length) missing.push({ label: 'Creative territories', section: 'territories' });
  if (!hasTerritory) missing.push({ label: 'Campaign concept (select a creative territory first)', section: null });
  else if (!concept?.bigIdea) missing.push({ label: 'Campaign concept', section: 'concept' });
  if (!campaign.platformStrategy?.length) missing.push({ label: 'Channel strategy', section: 'channels' });
  if (!campaign.kpis?.length) missing.push({ label: 'Success metrics', section: 'measurement' });
  if (!campaign.experiments?.length) missing.push({ label: 'Experiments', section: 'measurement' });
  if (!campaign.risks?.length) missing.push({ label: 'Risks', section: 'measurement' });
  if (!campaign.killCriteria?.length) missing.push({ label: 'Kill criteria', section: 'measurement' });
  return missing;
}

function campaignReadyBanner(campaign, concept, hasTerritory) {
  const missing = campaignIncompleteSections(campaign, concept, hasTerritory);
  if (!missing.length) {
    return `<section class="campaign-ready-banner"><div><div class="eyebrow">CAMPAIGN STRATEGY READY</div><h2>Every section has content.</h2><p>The strategy is complete enough to hand off. Creative development is Phase 6 and is not available yet; campaign production is intentionally not included in this phase.</p></div><button class="button button-primary" type="button" disabled title="Creative development is coming in Phase 6 and is not available yet.">${icon('clock', 16)} Create Creative · Coming in Phase 6</button></section>`;
  }
  const items = missing.map((item) => `<li>${escapeHtml(item.label)}${item.section ? ` <button class="inline-link" type="button" data-action="regenerate-campaign" data-section="${escapeHtml(item.section)}">Generate</button>` : ''}</li>`).join('');
  return `<section class="campaign-ready-banner campaign-incomplete-banner"><div><div class="eyebrow">CAMPAIGN STRATEGY INCOMPLETE</div><h2>Some sections still need generation.</h2><p>The strategy saved, but ${missing.length} section${missing.length === 1 ? ' is' : 's are'} still empty. MarketMind will not invent this content silently: generate each missing section, then the strategy is ready to hand off.</p><ul class="campaign-incomplete-list">${items}</ul></div></section>`;
}

function campaignPage() {
  if (state.campaignRun?.loading) return campaignLoadingPage();
  if (!state.strategy?.idea) return `<div class="campaign-empty-page research-empty page-entrance"><div class="research-empty-art">${icon('layers', 28)}<span></span><span></span><span></span></div><div class="eyebrow">CAMPAIGN STRATEGY STUDIO</div><h1>Start with a<br><em>strategy question.</em></h1><p>Campaign Strategy Studio turns a selected opportunity into a clear strategic foundation for creative work.</p><button class="button button-primary" type="button" data-route="strategy">${icon('plus', 16)} Start a new strategy</button></div>`;
  const opportunity = selectedOpportunity();
  if (!opportunity) return `<div class="campaign-empty-page research-empty page-entrance"><div class="research-empty-art">${icon('layers', 28)}<span></span><span></span><span></span></div><div class="eyebrow">CAMPAIGN STRATEGY STUDIO</div><h1>Select the<br><em>opportunity first.</em></h1><p>Select an opportunity in Radar first. No campaign is invented without it.</p><button class="button button-primary" type="button" data-route="radar">${icon('radar', 16)} Review Opportunity Radar</button></div>`;
  const campaign = currentCampaignStrategy();
  if (!campaign.strategicProblem?.statement && !campaign.creativeTerritories?.length && !campaign.campaignConcept?.bigIdea) return campaignSetupPage(opportunity);
  return campaignOverviewPage(opportunity);
}

function allResearchSignals(research) {
  return ['marketSignals', 'audienceSignals', 'industryDevelopments', 'culturalSignals', 'competitorSignals', 'events', 'technologySignals'].flatMap((key) => research[key] || []);
}

function filteredSignals(research) {
  const all = allResearchSignals(research);
  if (state.researchFilter === 'all') return all;
  return all.filter((signal) => signal.type === state.researchFilter);
}

function signalCard(signal, sources) {
  const evidence = (signal.sourceIds || []).map((id) => sources.find((source) => source.id === id)).filter(Boolean);
  return `<article class="signal-card importance-${escapeHtml(signal.importance)}"><div class="signal-card-top"><div class="signal-type"><span class="signal-type-dot"></span>${escapeHtml(labelForType(signal.type))}</div><div class="signal-tags"><span class="freshness-tag freshness-${escapeHtml(signal.freshness)}">${escapeHtml(signal.evidence ? 'Source publication date not assessed' : freshnessLabel(signal.freshness))}</span><span class="confidence-tag confidence-${escapeHtml(signal.confidence)}">${escapeHtml(capitalize(signal.confidence))} confidence</span></div></div><h3>${escapeHtml(signal.title)}</h3><p class="signal-summary">${escapeHtml(signal.summary)}</p>${signal.interpretation ? `<div class="interpretation"><div class="interpretation-label">${icon('sparkles', 13)} MARKETMIND INTERPRETATION</div><p>${escapeHtml(signal.interpretation)}</p></div>` : ''}<div class="signal-bottom"><span class="why-label">Why this matters</span><span class="evidence-label">${evidence.length} evidence source${evidence.length === 1 ? '' : 's'}</span></div><div class="signal-evidence">${evidence.length ? evidence.map((source) => `<button type="button" data-source-id="${escapeHtml(source.id)}" aria-label="Review evidence from ${escapeHtml(source.domain || 'this source')}"><span>${escapeHtml(source.domain || 'Source')}</span><small>${escapeHtml(source.publishedAt ? `Published: ${freshnessLabel(source.freshness).toLowerCase()}` : 'Publication date unknown')}</small>${icon('external', 13)}</button>`).join('') : '<span class="signal-no-evidence">No source mapping available</span>'}</div></article>`;
}

function themesSection(themes, sources) {
  return `<section class="themes-section"><div class="signals-heading"><div><div class="eyebrow">EMERGING THEMES</div><h2>Patterns across signals.</h2></div></div><div class="theme-grid">${themes.map((theme) => `<article class="theme-card"><div class="theme-card-top"><span class="theme-index">THEME</span><span class="confidence-tag confidence-${escapeHtml(theme.confidence)}">${escapeHtml(capitalize(theme.confidence))}</span></div><h3>${escapeHtml(theme.title)}</h3><p>${escapeHtml(theme.summary)}</p><div class="theme-sources">${(theme.sourceIds || []).length} supporting sources ${icon('arrow', 13)}</div></article>`).join('')}</div></section>`;
}

function contradictionsSection(items) {
  return `<section class="contradictions-section"><div class="contradictions-mark">!</div><div><div class="eyebrow">CONFLICTING SIGNALS</div><h2>Where the evidence disagrees.</h2><div class="contradiction-list">${items.map((item) => `<div class="contradiction-item"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.summary)}</p><span>${escapeHtml(capitalize(item.confidence))} confidence · ${(item.sourceIds || []).length} sources</span></div>`).join('')}</div></div></section>`;
}

function sourceRow(source) {
  const reasonCount = Array.isArray(source.quality?.reasons) ? source.quality.reasons.length : 0;
  return `<button class="source-row" type="button" data-source-id="${escapeHtml(source.id)}" aria-label="Review source details for ${escapeHtml(source.title)}"><span class="source-domain">${escapeHtml(source.domain || 'unknown')}</span><span class="source-copy"><strong>${escapeHtml(source.title)}</strong><span>${escapeHtml(source.sourceType)} · ${escapeHtml(source.publishedAt ? `Published: ${freshnessLabel(source.freshness).toLowerCase()}` : 'Publication date unknown')}</span></span><span class="source-quality">${escapeHtml(capitalize(source.quality?.confidence || 'low'))}${reasonCount ? `<small>${reasonCount} checks</small>` : ''}</span>${icon('arrow', 14)}</button>`;
}

function sourceModal(source, sources) {
  const actual = sources.find((item) => item.id === (source.id || source)) || source;
  const reasons = Array.isArray(actual.quality?.reasons) ? actual.quality.reasons : [];
  const reasonMarkup = reasons.length ? `<div class="source-trust-grid">${reasons.map((reason) => `<div class="source-trust-check"><span class="trust-check-dot trust-${escapeHtml(reason.level)}"></span><div><strong>${escapeHtml(reason.label)}</strong><span>${escapeHtml(capitalize(reason.level))}</span><p>${escapeHtml(reason.detail)}</p></div></div>`).join('')}</div>` : '';
  return `<div class="modal-backdrop" data-action="close-source"><div class="source-modal" role="dialog" aria-modal="true" aria-labelledby="source-title"><button class="modal-close" type="button" data-action="close-source" aria-label="Close source details">${icon('close', 17)}</button><div class="eyebrow">SOURCE DETAIL · ${escapeHtml(actual.sourceType || 'unknown')}</div><h2 id="source-title">${escapeHtml(actual.title)}</h2><div class="source-modal-domain">${escapeHtml(actual.domain || 'Unknown publisher')} <span>·</span> ${escapeHtml(actual.quality?.confidence || 'low')} confidence</div><div class="modal-detail-grid"><div><span>Published</span><strong>${actual.publishedAt ? formatDateTime(actual.publishedAt) : 'Date not available'}</strong></div><div><span>Retrieved</span><strong>${actual.retrievedAt ? formatDateTime(actual.retrievedAt) : 'Unknown'}</strong></div><div><span>Research angle</span><strong>${escapeHtml(actual.query || 'Market signal')}</strong></div></div><div class="source-snippet"><div class="eyebrow">PROVIDER-SUPPLIED EXCERPT</div><p>${escapeHtml(actual.snippet || 'No excerpt was supplied for this source.')}</p></div>${reasonMarkup}<div class="source-boundary">${icon('lock', 13)} <span>This is a provider excerpt and a quality heuristic, not independent verification. Open the original source before treating it as final evidence.</span></div><a class="source-link" href="${escapeHtml(safeSourceUrl(actual.url) || '#')}" target="_blank" rel="noopener noreferrer">Open original source ${icon('external', 14)}</a></div></div>`;
}

function researchIntegrityNote(research) {
  const dated = research.sources.filter((source) => source.publishedAt).length;
  const excerpted = research.sources.filter((source) => source.excerptType === 'provider-excerpt' && source.snippet).length;
  return `<div class="research-integrity-note" role="note">${icon('lock', 14)}<span>Evidence trail records the search angle, retrieval time, publication date, and provider excerpt for each source. ${dated} of ${research.sources.length} sources have a publication date; ${excerpted} include an excerpt. Quality labels are review aids, not proof.</span></div>`;
}

function researchRunHistorySection(research) {
  const runs = Array.isArray(research.runs) ? [...research.runs].reverse() : [];
  if (!runs.length) return '';
  return `<section class="research-run-history"><div class="signals-heading"><div><div class="eyebrow">RESEARCH RUNS</div><h2>Keep the trail.</h2></div><div class="signal-count">${runs.length} retained</div></div><p class="research-run-note">Previous snapshots stay attached to this strategy so a rerun can be reviewed against the moment it was captured.</p><div class="research-run-list">${runs.map((run) => `<article class="research-run ${researchRunIsCurrent(run, research) ? 'current' : ''}"><div><strong>${researchRunIsCurrent(run, research) ? 'Active snapshot' : 'Archived snapshot'}</strong><span>${run.researchedAt ? escapeHtml(formatDateTime(run.researchedAt)) : 'Timestamp unavailable'} · ${escapeHtml(capitalize(run.depth || 'balanced'))} depth</span></div><div><span>${Number(run.sourceCount || 0)} sources · ${Number(run.signalCount || 0)} signals</span><small>${researchNeedsReview(run.snapshot) ? 'Needs review' : escapeHtml(capitalize(run.aiStatus || 'unknown'))} synthesis · ${escapeHtml(capitalize(run.providerStatus || 'unknown'))} provider</small></div></article>`).join('')}</div></section>`;
}

function researchHistorySection() {
  const history = state.strategies.filter((strategy) => strategy.research?.meta?.researchedAt).slice(0, 4);
  if (!history.length) return '';
  return `<section class="research-history"><div class="eyebrow">RESEARCH HISTORY</div><div class="history-list">${history.map((strategy) => `<button class="history-row" type="button" data-action="open-strategy" data-id="${escapeHtml(strategy.id)}"><span class="history-date">${formatDate(strategy.research.meta.researchedAt)}</span><span><strong>${escapeHtml(strategy.idea)}</strong><small>${escapeHtml(strategy.market || 'Market not specified')} · ${strategy.research.sources.length} sources</small></span>${icon('arrow', 14)}</button>`).join('')}</div></section>`;
}

function labelForType(type) { return ({ news: 'News', audience: 'Audience signal', industry: 'Industry development', culture: 'Cultural signal', competitor: 'Competitor signal', technology: 'Technology signal', events: 'Relevant event' })[type] || 'Market signal'; }
function freshnessLabel(value) { return ({ 'very-recent': 'Very recent', recent: 'Recent', older: 'Older', unknown: 'Date unknown' })[value] || 'Date unknown'; }
function capitalize(value) { return String(value || '').replace(/-/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase()); }
function shortIdea(idea, limit = 60) { const text = String(idea || '').trim(); return text.length > limit ? `${text.slice(0, limit).trimEnd()}...` : text; }
function formatDateTime(value) { return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value)); }

function workspacePage() {
  const workspace = state.workspace;
  const brand = state.brand;
  return `
    <div class="workspace-page page-entrance">
      <div class="page-header workspace-header">
        <div><div class="eyebrow">WORKSPACE</div><h1>Set the context<br><em>for better work.</em></h1><p>Set defaults for new strategies.</p></div>
        <button class="button button-primary" type="submit" form="workspace-form">${icon("check", 17)} Save workspace</button>
      </div>
      <div class="workspace-layout">
        <div class="workspace-main">
          <form id="workspace-form" class="workspace-form">
            <section class="form-card workspace-defaults">
              ${sectionEyebrow("01", "STRATEGY DEFAULTS", "Optional defaults pre-populate new strategy briefs.")}
              <div class="form-grid"><div class="field"><label for="workspace-name">Workspace name</label><input id="workspace-name" name="workspaceName" maxlength="100" value="${escapeHtml(workspace.workspaceName || "")}" placeholder="e.g. Stride"></div><div class="field"><label for="workspace-market">Default market</label><input id="workspace-market" name="defaultMarket" maxlength="100" value="${escapeHtml(workspace.defaultMarket || "")}" placeholder="e.g. India"></div></div>
              <div class="form-grid"><div class="field"><label for="workspace-audience">Default audience</label><input id="workspace-audience" name="defaultAudience" maxlength="180" value="${escapeHtml(workspace.defaultAudience || "")}" placeholder="e.g. First-time founders"></div><div class="field"><label for="workspace-platform">Default platform</label><select id="workspace-platform" name="defaultPlatform"><option value="">No default</option>${["Instagram", "LinkedIn", "YouTube", "TikTok", "Website", "Multi-platform"].map((item) => `<option ${workspace.defaultPlatform === item ? "selected" : ""}>${item}</option>`).join("")}</select></div></div>
              <div class="field"><label for="workspace-objective">Default objective</label><select id="workspace-objective" name="defaultObjective"><option value="">No default</option>${["Awareness", "Engagement", "Consideration", "Conversion", "Retention", "Launch", "Community Building"].map((item) => `<option ${workspace.defaultObjective === item ? "selected" : ""}>${item}</option>`).join("")}</select></div>
            </section>
            <section class="form-card workspace-brand">
              ${sectionEyebrow("02", "BRAND PROFILE", "Your brand context stays separate, reusable, and close at hand.")}
              <div class="workspace-brand-summary"><div class="context-avatar">${escapeHtml(initials(brand.name || workspace.workspaceName))}</div><div><strong>${escapeHtml(brand.name || (brandHasContent(brand) ? "Brand name not set" : "Brand profile not set"))}</strong><span>${escapeHtml(brand.industry || "Add an industry and description in Brand Voice")}</span></div><span class="workspace-ready">${brandHasContent(brand) ? "Active context" : "Needs attention"}</span></div>
              <p class="workspace-brand-copy">${brandHasContent(brand) ? "Brand Voice Studio is ready to shape the tone and context of your next strategy." : "Add your brand context once and let it travel with your research, audience, opportunity, and campaign work."}</p>
              <button class="button button-secondary" type="button" data-route="brand">${icon("message", 16)} Manage Brand Voice</button>
            </section>
          </form>
          <section class="form-card workspace-danger">
            ${sectionEyebrow("03", "ACCOUNT", "Permanent actions need your password and a typed confirmation.")}
            <div class="danger-zone-row"><div><strong>Delete my account</strong><p>Deletes your sign-in, this workspace, brand context, and ${state.strategies.length} saved ${state.strategies.length === 1 ? 'strategy' : 'strategies'} from MarketMind's cloud, plus the local copy on this device.</p></div><button class="button button-danger" type="button" data-action="open-delete-account">Delete my account</button></div>
          </section>
        </div>
        <aside class="workspace-aside"><div class="aside-card workspace-principle"><div class="aside-mark">${icon("settings", 18)}</div><div class="eyebrow">A QUIETER WORKSPACE</div><h3>Set once.<br>Think further.</h3><p>Defaults prefill new briefs, never override your work.</p></div><div class="aside-card workspace-status"><div class="eyebrow">YOUR WORKSPACE</div><div><span>Strategies saved</span><strong>${state.strategies.length}</strong></div><div><span>Brand context</span><strong>${brandHasContent(brand) ? "Ready" : "To set up"}</strong></div></div></aside>
      </div>
    </div>`;
}

function researchPage() {
  if (state.researchRun?.loading) return researchLoadingPage();
  if (!state.strategy?.idea) return researchEmptyPage();
  const research = currentResearch();
  if (!research.meta?.researchedAt && !research.sources?.length) return researchUnavailablePage(research);
  return researchResultsPage();
}

function updateResearchProgress(stage) {
  if (!state.researchRun) return;
  const index = RESEARCH_STAGES.findIndex((item) => item.id === stage.id);
  state.researchRun.current = stage.id;
  state.researchRun.detail = stage.queryCount ? `${stage.queryCount} research angles generated.` : stage.sources ? `${stage.sources} normalized sources ready for synthesis.` : stage.reviewed ? `${stage.reviewed} sources reviewed.` : '';
  state.researchRun.stages = RESEARCH_STAGES.slice(0, Math.max(index, 0));
  render();
}

function generationPaused() {
  return getRuntimeAccess()?.generationEnabled === false;
}

function confirmRun(){
  if(!usage || usage.resetAt<=Date.now() || !getRuntimeAccess()?.compact)return true;
  if(!usage.sharedAvailable || usage.remaining===0){
    showToast('Daily capacity reached. Your saved work and the guided demo are available. Refresh usage to check again.');
    updateMeter(true);
    return false;
  }
  if(usage.remaining===1 || usage.sharedRemaining===1){
    return window.confirm('This step will use the last available AI run '+(usage.sharedRemaining===1?'across the site':'on your account')+'. Continue?');
  }
  return true;
}

function brandRunAllowed() {
  if (generationPaused()) {
    showToast('Generation is paused. You can still review saved work.');
    return false;
  }
  if (brandRunGate({ strategy: state.strategy, savedStrategies: state.strategies, workspaceBrand: state.brand }) === 'ok') return true;
  navigate('strategy');
  showToast(`Choose a brand for this saved brief before new AI runs: pin ${state.brand.name || 'the current Brand Voice'} to it, or update Brand Voice first. Existing results stay untouched.`, 'info');
  return false;
}

async function startResearch() {
  if (activeRequests.has('research') && isCurrentRequest(activeRequests.get('research'))) return;
  if (!state.strategy?.idea) { navigate('strategy'); return; }
  if (!brandRunAllowed()) return;
  state.selectedSource = null;
  state.researchFilter = 'all';
  state.researchRun = { loading: true, current: 'understanding', detail: '', stages: [] };
  navigate('research');
  const requestController = beginRequest('research');
  try {
    window.marketmindTrack?.('Research attempted');
    const response = await authenticatedFetch('/api/research/stream', { method: 'POST', signal: requestController.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: buildStrategyContext({ strategy: state.strategy, brand: currentStrategyBrand(), workspace: state.workspace }) }) });
    if (!response.ok) throw await refusedRequestError(response, 'MarketMind could not start the research service.');
    if (!response.body) throw new Error('The research stream is unavailable right now. Try again shortly.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;
    let streamError = null;
    const consume = (chunk) => {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split('\n\n'); buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = block.match(/event:\s*(\w+)\ndata:\s*(.+)/s);
        if (!event) continue;
        const payload = JSON.parse(event[2]);
        if (!isCurrentRequest(requestController)) return;
        if (event[1] === 'stage') updateResearchProgress(payload);
        if (event[1] === 'result') result = payload;
        if (event[1] === 'error') streamError = payload.message;
      }
    };
    while (true) { const { value, done } = await reader.read(); if (done) break; consume(value); }
    if (buffer.trim()) consume(new Uint8Array());
    if (!isCurrentRequest(requestController)) return;
    if (streamError) throw new Error(streamError);
    if(result)trackGenerationResult(result);
    if (!result) throw new Error('MarketMind received no research result.');
    state.strategy.research = appendResearchRun(state.strategy.research, result);
    window.marketmindTrack?.('Research received');
    if(researchNeedsReview(result)) window.marketmindTrack?.('Research needs review');
    state.strategy.status = result.sources?.length && !researchSourceOnly(result) ? 'researched' : 'draft';
    persistStrategy(state.strategy);
    state.researchRun = null;
    render();
    showToast(researchSourceOnly(result) ? 'Sources saved. AI synthesis unavailable; try refreshing later.' : researchNeedsReview(result) ? 'Research needs review. Downstream analysis is paused.' : result.sources?.length ? 'Research completed. Review the evidence trail.' : result.meta?.warnings?.[0] || 'Live market research is temporarily unavailable. Try again shortly.', result.sources?.length && !researchNeedsReview(result) ? 'success' : 'info');
  } catch (error) {
    if (isAbortError(error) || !isCurrentRequest(requestController)) return;
    window.marketmindTrack?.(error?.status===429?'AI rate limited':error?.refused && error.status<500?'AI request declined':'AI request failed');
    if (error?.refused) {
      state.researchRun = null;
      render();
      notifyStageError(error, 'Market research could not start.');
      return;
    }
    const failed = createEmptyResearch();
    failed.meta = { ...failed.meta, depth: state.strategy.researchDepth || 'balanced', warnings: ['Live market research is temporarily unavailable. Try again shortly.'], providerStatus: 'failed' };
    state.strategy.research = appendResearchRun(state.strategy.research, failed, { preservePrevious: Boolean(state.strategy.research?.sources?.length || state.strategy.research?.meta?.researchedAt) });
    persistStrategy(state.strategy);
    state.researchRun = null;
    render();
    notifyStageError(error, 'Market research failed.');
  } finally {
    finishRequest('research', requestController);
  }
}

function updateAudienceProgress(stage) {
  if (!state.audienceRun) return;
  const index = AUDIENCE_STAGES.findIndex((item) => item.id === stage.id);
  state.audienceRun.current = stage.id;
  state.audienceRun.detail = stage.detail || '';
  state.audienceRun.stages = AUDIENCE_STAGES.slice(0, Math.max(index, 0));
  render();
}

function collectAudienceScope() {
  const form = document.querySelector('#audience-form');
  if (!form) return currentAudienceScope();
  const data = new FormData(form);
  return {
    ...currentAudienceScope(),
    primaryAudience: String(data.get('primaryAudience') || '').trim(),
    market: String(data.get('market') || '').trim(),
    ageRange: String(data.get('ageRange') || '').trim(),
    lifeStage: String(data.get('lifeStage') || '').trim(),
    occupation: String(data.get('occupation') || '').trim(),
    context: String(data.get('context') || '').trim(),
    purchaseRelationship: String(data.get('purchaseRelationship') || 'prospect'),
    analysisDepth: String(data.get('analysisDepth') || 'balanced'),
  };
}

// The server refused the run before any provider work started (signed out,
// no access, daily limit, paused). Not a research failure: nothing is
// recorded in the strategy's run history.
async function refusedRequestError(response, fallback) {
  const error = new Error(await responseErrorMessage(response, fallback));
  error.refused = true;
  error.status = response.status;
  return error;
}

async function responseErrorMessage(response, fallback) {
  let serverMessage = '';
  try {
    const payload = await response.clone().json();
    serverMessage = typeof payload?.error === 'string' ? payload.error.trim() : typeof payload?.message === 'string' ? payload.message.trim() : '';
  } catch { /* Some edge failures return an empty body. */ }
  if (response.status === 401) return serverMessage || 'Your session expired. Refresh the page and sign in again.';
  if (response.status === 403) return serverMessage || 'Verify your email before using this intelligence stage.';
  if (response.status === 503) return serverMessage || 'The intelligence service is temporarily unavailable. Try again shortly.';
  return serverMessage || fallback;
}

async function startAudienceAnalysis() {
  if (activeRequests.has('audience') && isCurrentRequest(activeRequests.get('audience'))) return;
  if (!state.strategy?.idea) { navigate('strategy'); return; }
  if (!brandRunAllowed()) return;
  if (researchNeedsReview(currentResearch())) { navigate('research'); showToast('Research needs review. Downstream analysis is paused.', 'info'); return; }
  const scope = collectAudienceScope();
  if (!scope.primaryAudience || !scope.market) {
    navigate('audience');
    if (!scope.primaryAudience) document.querySelector('#audience-primary-error').textContent = 'Add the primary audience so the analysis has a clear scope.';
    if (!scope.market) document.querySelector('#audience-market-error').textContent = 'Add a market or geography so the analysis stays relevant.';
    return;
  }
  if (!confirmRun()) return;
  state.strategy.audience = scope.primaryAudience;
  state.strategy.market = scope.market;
  state.strategy.audienceScope = scope;
  state.selectedSource = null;
  state.audienceRun = { loading: true, current: 'reading', detail: '', stages: [] };
  navigate('audience');
  const requestController = beginRequest('audience');
  try {
    const base = buildStrategyContext({ strategy: state.strategy, brand: currentStrategyBrand(), workspace: state.workspace });
    const context = { ...base, strategy: { ...base.strategy, id: state.strategy.id }, audienceScope: scope, research: researchForStream(currentResearch()) };
    window.marketmindTrack?.('Audience attempted');
    const response = await authenticatedFetch('/api/audience/stream', { method: 'POST', signal: requestController.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context }) });
    if (!response.ok) throw await refusedRequestError(response, 'MarketMind could not start the audience analysis service.');
    if (!response.body) throw new Error('The audience analysis stream is unavailable right now. Refresh the page and try again.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;
    let streamError = null;
    const consume = (chunk) => {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split('\n\n'); buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = block.match(/event:\s*(\w+)\ndata:\s*(.+)/s);
        if (!event) continue;
        const payload = JSON.parse(event[2]);
        if (!isCurrentRequest(requestController)) return;
        if (event[1] === 'stage') updateAudienceProgress(payload);
        if (event[1] === 'result') result = payload;
        if (event[1] === 'error') streamError = payload.message;
      }
    };
    while (true) { const { value, done } = await reader.read(); if (done) break; consume(value); }
    if (buffer.trim()) consume(new Uint8Array());
    if (!isCurrentRequest(requestController)) return;
    if (streamError) throw new Error(streamError);
    if(result)trackGenerationResult(result);
    if (!result) throw new Error('MarketMind received no audience analysis result.');
    state.strategy.audienceInsights = mergeAudienceReviewState(state.strategy.audienceInsights, result);
    state.strategy.status = 'audience-analyzed';
    persistStrategy(state.strategy);
    state.audienceRun = null;
    render();
    showToast(result.meta?.mode === 'research-light' ? 'Research-light audience intelligence is ready.' : 'Audience intelligence is ready. Review the evidence trail.', 'success');
  } catch (error) {
    if (isAbortError(error) || !isCurrentRequest(requestController)) return;
    window.marketmindTrack?.(error?.status===429?'AI rate limited':error?.refused && error.status<500?'AI request declined':'AI request failed');
    state.audienceRun = null;
    render();
    notifyStageError(error, 'Audience analysis failed.');
  } finally {
    finishRequest('audience', requestController);
  }
}

function updateOpportunityProgress(stage) {
  if (!state.opportunityRun) return;
  const index = OPPORTUNITY_STAGES.findIndex((item) => item.id === stage.id);
  state.opportunityRun.current = stage.id;
  state.opportunityRun.detail = stage.detail || '';
  state.opportunityRun.stages = OPPORTUNITY_STAGES.slice(0, Math.max(index, 0));
  render();
}

function selectedOpportunityLens() {
  return document.querySelector('#radar-form #opportunity-lens')?.value || document.querySelector('#results-opportunity-lens')?.value || currentOpportunityRadar().lens || 'balanced';
}

async function startOpportunityAnalysis(lens = selectedOpportunityLens()) {
  if (activeRequests.has('radar') && isCurrentRequest(activeRequests.get('radar'))) return;
  if (!state.strategy?.idea) { navigate('strategy'); return; }
  if (!brandRunAllowed()) return;
  if (researchNeedsReview(currentResearch())) { navigate('research'); showToast('Research needs review. Downstream analysis is paused.', 'info'); return; }
  const readiness = currentOpportunityReadiness();
  if (readiness.bothMissing) { navigate('radar'); showToast('Research Market and Analyze Audience before opening the radar.', 'info'); return; }
  if (readiness.audienceEligibleCount === 0) { navigate('audience'); showToast('Review and validate at least one audience claim before opening the radar.', 'info'); return; }
  if (!confirmRun()) return;
  state.openOpportunityId = null;
  state.selectedSource = null;
  state.compareOpportunityIds = [];
  state.opportunityRun = { loading: true, current: 'market', detail: '', stages: [], lens };
  navigate('radar');
  const requestController = beginRequest('radar');
  try {
    const previousRadar = currentOpportunityRadar();
    const variation = (Number(previousRadar.meta?.variation) || 0) + 1;
    const previousOpportunities = (previousRadar.opportunities || []).map((item) => ({ title: item.title, strategicThesis: item.strategicThesis }));
    const base = buildStrategyContext({ strategy: state.strategy, brand: currentStrategyBrand(), workspace: state.workspace });
    const context = { ...base, strategy: { ...base.strategy, id: state.strategy.id }, research: currentResearch(), audience: state.strategy.audienceInsights, previousOpportunities, intelligenceStatus: { research: readiness.researchStatus, audience: readiness.audienceStatus } };
    window.marketmindTrack?.('Opportunities attempted');
    const response = await authenticatedFetch('/api/opportunities/stream', { method: 'POST', signal: requestController.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context, lens, variation }) });
    if (!response.ok) throw await refusedRequestError(response, 'MarketMind could not start Opportunity Radar.');
    if (!response.body) throw new Error('The Opportunity Radar stream is unavailable right now. Try again shortly.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;
    let streamError = null;
    const consume = (chunk) => {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split('\n\n'); buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = block.match(/event:\s*(\w+)\ndata:\s*(.+)/s);
        if (!event) continue;
        const payload = JSON.parse(event[2]);
        if (!isCurrentRequest(requestController)) return;
        if (event[1] === 'stage') updateOpportunityProgress(payload);
        if (event[1] === 'result') result = payload;
        if (event[1] === 'error') streamError = payload.message;
      }
    };
    while (true) { const { value, done } = await reader.read(); if (done) break; consume(value); }
    if (buffer.trim()) consume(new Uint8Array());
    if (!isCurrentRequest(requestController)) return;
    if (streamError) throw new Error(streamError);
    if(result)trackGenerationResult(result);
    if (!result) throw new Error('MarketMind received no Opportunity Radar result.');
    state.strategy.opportunityRadar = result;
    state.strategy.selectedOpportunityId = null;
    state.strategy.status = result.opportunities?.length ? 'opportunities-found' : state.strategy.status;
    persistStrategy(state.strategy);
    state.opportunityRun = null;
    render();
    showToast(result.opportunities?.length ? 'Potential opportunities are ready to explore.' : result.meta?.warnings?.[0] || 'More intelligence is needed before opportunities can be identified.', result.opportunities?.length ? 'success' : 'info');
  } catch (error) {
    if (isAbortError(error) || !isCurrentRequest(requestController)) return;
    window.marketmindTrack?.(error?.status===429?'AI rate limited':error?.refused && error.status<500?'AI request declined':'AI request failed');
    state.opportunityRun = null;
    render();
    notifyStageError(error, 'Opportunity Radar failed.');
  } finally {
    finishRequest('radar', requestController);
  }
}

function updateCampaignProgress(stage) {
  if (!state.campaignRun) return;
  const index = CAMPAIGN_UI_STAGES.findIndex((item) => item.id === stage.id);
  state.campaignRun.current = stage.id;
  state.campaignRun.detail = stage.detail || '';
  state.campaignRun.stages = CAMPAIGN_UI_STAGES.slice(0, Math.max(index, 0));
  render();
}

async function startCampaignStrategy(section = 'all') {
  if (activeRequests.has('campaigns') && isCurrentRequest(activeRequests.get('campaigns'))) return;
  if (!state.strategy?.idea) { navigate('strategy'); return; }
  if (!brandRunAllowed()) return;
  if (researchNeedsReview(currentResearch())) { navigate('research'); showToast('Research needs review. Downstream analysis is paused.', 'info'); return; }
  const opportunity = selectedOpportunity();
  if (!opportunity) { navigate('radar'); showToast('Select an opportunity before developing a campaign strategy.', 'info'); return; }
  if (!confirmRun()) return;
  state.selectedSource = null;
  state.campaignRun = { loading: true, current: 'opportunity', detail: '', stages: [], section };
  navigate('campaigns');
  const requestController = beginRequest('campaigns');
  try {
    const base = buildStrategyContext({ strategy: state.strategy, brand: currentStrategyBrand(), workspace: state.workspace });
    const existing = currentCampaignStrategy();
    const context = { ...base, strategy: { ...base.strategy, id: state.strategy.id }, research: currentResearch(), audience: state.strategy.audienceInsights, opportunity, campaignStrategy: existing };
    window.marketmindTrack?.('Campaign attempted');
    const response = await authenticatedFetch('/api/campaign/stream', { method: 'POST', signal: requestController.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context, existing, section }) });
    if (!response.ok) throw await refusedRequestError(response, 'MarketMind could not start Campaign Strategy Studio.');
    if (!response.body) throw new Error('The Campaign Strategy stream is unavailable right now. Try again shortly.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;
    let streamError = null;
    const consume = (chunk) => {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split('\n\n'); buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = block.match(/event:\s*(\w+)\ndata:\s*(.+)/s);
        if (!event) continue;
        const payload = JSON.parse(event[2]);
        if (!isCurrentRequest(requestController)) return;
        if (event[1] === 'stage') updateCampaignProgress(payload);
        if (event[1] === 'result') result = payload;
        if (event[1] === 'error') streamError = payload.message;
      }
    };
    while (true) { const { value, done } = await reader.read(); if (done) break; consume(value); }
    if (buffer.trim()) consume(new Uint8Array());
    if (!isCurrentRequest(requestController)) return;
    if (streamError) throw new Error(streamError);
    if(result)trackGenerationResult(result);
    if (!result) throw new Error('MarketMind received no Campaign Strategy result.');
    state.strategy.campaignStrategy = result;
    if (result.meta?.status === 'ready') window.marketmindTrack?.('Campaign ready');
    state.strategy.status = result.meta?.status === 'ready' ? 'campaign-strategy-ready' : state.strategy.status;
    persistStrategy(state.strategy);
    state.campaignRun = null;
    render();
    showToast(result.meta?.status === 'ready' ? 'Campaign strategy is ready to review.' : result.meta?.warnings?.[0] || 'Campaign strategy needs more intelligence.', result.meta?.status === 'ready' ? 'success' : 'info');
  } catch (error) {
    if (isAbortError(error) || !isCurrentRequest(requestController)) return;
    window.marketmindTrack?.(error?.status===429?'AI rate limited':error?.refused && error.status<500?'AI request declined':'AI request failed');
    state.campaignRun = null;
    render();
    notifyStageError(error, 'Campaign strategy failed.');
  } finally {
    finishRequest('campaigns', requestController);
  }
}

function parseEditorLines(value, existing = []) {
  return String(value || '').split('\n').map((line, index) => {
    const [left, ...rest] = line.split('—');
    const name = left.trim();
    const right = rest.join('—').trim();
    const old = existing[index] || {};
    return { ...old, name: name || old.name || '', purpose: right || old.purpose || '', message: right || old.message || '', platform: name || old.platform || '', role: right || old.role || '', sourceIds: [] };
  }).filter((item) => item.name || item.platform || item.purpose || item.role);
}

function saveCampaignEdits() {
  const campaign = currentCampaignStrategy();
  const platformLines = parseEditorLines(document.querySelector('#editor-platform-roles')?.value, campaign.platformStrategy);
  const pillarLines = parseEditorLines(document.querySelector('#editor-content-pillars')?.value, campaign.contentPillars);
  const overrides = {
    name: document.querySelector('#editor-campaign-name')?.value || '',
    objective: document.querySelector('#editor-objective')?.value || campaign.objective,
    campaignThesis: document.querySelector('#editor-thesis')?.value || '',
    coreMessage: document.querySelector('#editor-core-message')?.value || '',
    primaryCta: document.querySelector('#editor-primary-cta')?.value || '',
    platformRoles: platformLines.map((item) => ({ platform: item.platform, role: item.role, contentType: item.contentType || '', audienceBehavior: item.audienceBehavior || '', primaryKpi: item.primaryKpi || '', sourceIds: [] })),
    contentPillars: pillarLines.map((item) => ({ name: item.name, purpose: item.purpose, message: item.message, audienceNeed: item.audienceNeed || '', contentForms: item.contentForms || [], evidenceType: 'hypothesis', confidence: 'low', sourceIds: [] })),
  };
  const next = applyCampaignOverrides(campaign, overrides);
  next.updatedAt = new Date().toISOString();
  state.strategy.campaignStrategy = next;
  persistStrategy(state.strategy);
  state.campaignEditorOpen = false;
  showToast('Your version is now the source of truth.', 'success');
  render();
}

function attachCampaignEvents() {
  document.querySelector('#campaign-setup-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const existing = currentCampaignStrategy();
    const selectedSecondary = [...document.querySelectorAll('input[name="secondaryPlatforms"]:checked')].map((input) => input.value);
    state.strategy.campaignStrategy = { ...existing, name: String(form.get('name') || '').trim(), duration: String(form.get('duration') || '').trim(), primaryPlatform: String(form.get('primaryPlatform') || '').trim(), secondaryPlatforms: selectedSecondary, scale: String(form.get('scale') || 'standard'), originalObjective: state.strategy.objective || existing.originalObjective || '', objective: state.strategy.objective || existing.objective || '' };
    startCampaignStrategy('all');
  });
  document.querySelectorAll('[data-action="regenerate-campaign"]').forEach((button) => button.addEventListener('click', () => {
    state.confirmRegenerate = { section: button.dataset.section || 'all' };
    render();
  }));
  document.querySelector('[data-action="cancel-regenerate"]')?.addEventListener('click', () => {
    state.confirmRegenerate = null;
    render();
  });
  document.querySelector('[data-action="confirm-regenerate"]')?.addEventListener('click', (event) => {
    event.currentTarget.disabled = true;
    const section = state.confirmRegenerate?.section || 'all';
    state.confirmRegenerate = null;
    startCampaignStrategy(section);
  });
  document.querySelector('[data-action="develop-campaign-concept"]')?.addEventListener('click', () => startCampaignStrategy('concept'));
  document.querySelectorAll('[data-action="select-territory"]').forEach((button) => button.addEventListener('click', () => {
    const campaign = currentCampaignStrategy();
    if (!campaign.creativeTerritories?.some((item) => item.id === button.dataset.id)) return;
    if (campaign.selectedCreativeTerritoryId !== button.dataset.id) campaign.campaignConcept = null;
    campaign.selectedCreativeTerritoryId = button.dataset.id;
    campaign.updatedAt = new Date().toISOString();
    state.strategy.campaignStrategy = campaign;
    persistStrategy(state.strategy);
    showToast('Creative territory selected as the strategy foundation.', 'success');
    render();
  }));
  document.querySelectorAll('[data-action="toggle-territory-compare"]').forEach((button) => button.addEventListener('click', () => {
    const id = button.dataset.id;
    state.compareTerritoryIds = state.compareTerritoryIds.includes(id) ? state.compareTerritoryIds.filter((item) => item !== id) : [...state.compareTerritoryIds, id].slice(-3);
    render();
  }));
  document.querySelector('[data-action="clear-territory-compare"]')?.addEventListener('click', () => { state.compareTerritoryIds = []; render(); });
  document.querySelector('[data-action="toggle-campaign-editor"]')?.addEventListener('click', () => { state.campaignEditorOpen = !state.campaignEditorOpen; render(); });
  document.querySelector('#campaign-editor-form')?.addEventListener('submit', (event) => { event.preventDefault(); saveCampaignEdits(); });
  document.querySelector('[data-action="view-intelligence"]')?.addEventListener('click', () => { const opportunity = selectedOpportunity(); if (opportunity) { state.openOpportunityId = opportunity.id; navigate('radar'); } });
  document.querySelectorAll('[data-campaign-source-id]').forEach((button) => button.addEventListener('click', () => { const source = currentResearch().sources.find((item) => item.id === button.dataset.campaignSourceId); if (source) { state.selectedSource = source; render(); } }));
  document.querySelectorAll('[data-action="close-source"]').forEach((button) => button.addEventListener('click', (event) => { if (event.target === button || button.classList.contains('modal-close')) { state.selectedSource = null; render(); } }));
}

function attachResearchEvents() {
  document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { state.researchFilter = button.dataset.filter; render(); }));
  document.querySelectorAll('[data-source-id]').forEach((button) => button.addEventListener('click', () => { const source = currentResearch().sources.find((item) => item.id === button.dataset.sourceId); if (source) { state.selectedSource = source; render(); } }));
  document.querySelectorAll('[data-action="close-source"]').forEach((button) => button.addEventListener('click', (event) => { if (event.target === button || button.classList.contains('modal-close')) { state.selectedSource = null; render(); } }));
  document.querySelectorAll('[data-action="save-research"]').forEach((button) => button.addEventListener('click', () => { state.strategy.status = 'researched'; persistStrategy(state.strategy); showToast('Research saved to this strategy.', 'success'); render(); }));
  document.querySelectorAll('[data-action="refresh-research"]').forEach((button) => button.addEventListener('click', startResearch));
}

function attachAudienceEvents() {
  document.querySelector('#audience-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const scope = collectAudienceScope();
    if (!scope.primaryAudience) { document.querySelector('#audience-primary-error').textContent = 'Add the primary audience so the analysis has a clear scope.'; return; }
    if (!scope.market) { document.querySelector('#audience-market-error').textContent = 'Add a market or geography so the analysis stays relevant.'; return; }
    document.querySelector('#audience-primary-error').textContent = '';
    document.querySelector('#audience-market-error').textContent = '';
    startAudienceAnalysis();
  });
  document.querySelectorAll('input[name="analysisDepth"]').forEach((input) => input.addEventListener('change', () => document.querySelectorAll('.audience-depth-option').forEach((option) => option.classList.toggle('selected', option.querySelector('input').checked))));
  document.querySelectorAll('[data-audience-source-id]').forEach((button) => button.addEventListener('click', () => { const source = currentResearch().sources.find((item) => item.id === button.dataset.audienceSourceId); if (source) { state.selectedSource = source; render(); } }));
  document.querySelectorAll('[data-action="close-source"]').forEach((button) => button.addEventListener('click', (event) => { if (event.target === button || button.classList.contains('modal-close')) { state.selectedSource = null; render(); } }));
  document.querySelectorAll('[data-action="save-audience"]').forEach((button) => button.addEventListener('click', () => { state.strategy.status = 'audience-analyzed'; persistStrategy(state.strategy); showToast('Audience intelligence saved to this strategy.', 'success'); render(); }));
  document.querySelectorAll('[data-action="reanalyze-audience"], [data-action="update-audience"]').forEach((button) => button.addEventListener('click', startAudienceAnalysis));
  document.querySelectorAll('[data-audience-filter]').forEach((button) => button.addEventListener('click', () => { state.audienceReviewFilter = button.dataset.audienceFilter || 'all'; state.audienceEditingClaimId = null; state.audienceValidationClaimId = null; render(); }));
  document.querySelectorAll('[data-audience-review]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.audienceReview;
    const claimId = button.dataset.claimId;
    if (!claimId) return;
    if (action === 'edit') { state.audienceEditingClaimId = claimId; state.audienceValidationClaimId = null; render(); document.querySelector(`[data-audience-editor-id="${CSS.escape(claimId)}"] textarea`)?.focus(); return; }
    if (action === 'validate') { state.audienceValidationClaimId = claimId; state.audienceEditingClaimId = null; render(); document.querySelector(`[data-audience-validation-id="${CSS.escape(claimId)}"] input`)?.focus(); return; }
    try {
      state.strategy.audienceInsights = applyAudienceClaimReview(state.strategy.audienceInsights, claimId, action);
      persistStrategy(state.strategy);
      state.audienceEditingClaimId = null;
      state.audienceValidationClaimId = null;
      render();
      showToast(action === 'approve' ? 'Claim approved for downstream intelligence.' : action === 'reject' ? 'Claim rejected and retained for audit.' : 'Claim marked for validation.', 'success');
    } catch (error) { showToast(error.message || 'The audience claim could not be updated.', 'error'); }
  }));
  document.querySelectorAll('[data-audience-review-cancel]').forEach((button) => button.addEventListener('click', () => { state.audienceEditingClaimId = null; state.audienceValidationClaimId = null; render(); }));
  document.querySelectorAll('[data-audience-editor-id]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const claimId = form.dataset.audienceEditorId;
    try {
      state.strategy.audienceInsights = applyAudienceClaimReview(state.strategy.audienceInsights, claimId, 'edit', { statement: new FormData(form).get('statement') });
      persistStrategy(state.strategy);
      state.audienceEditingClaimId = null;
      render();
      showToast('Edited claim saved. Revalidate its source before using it in Radar.', 'success');
    } catch (error) { showToast(error.message || 'The edited claim could not be saved.', 'error'); }
  }));
  document.querySelectorAll('[data-audience-validation-id]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const research = currentResearch();
    try {
      state.strategy.audienceInsights = applyAudienceClaimReview(state.strategy.audienceInsights, form.dataset.audienceValidationId, 'validate', {
        sourceIds: data.getAll('sourceIds'),
        allowedSourceIds: (research.sources || []).map((source) => source.id),
        evidenceType: data.get('evidenceType'),
        confidence: data.get('confidence'),
      });
      persistStrategy(state.strategy);
      state.audienceValidationClaimId = null;
      render();
      showToast('Source mapping revalidated. This claim can now contribute to Radar.', 'success');
    } catch (error) { showToast(error.message || 'The claim could not be validated.', 'error'); }
  }));
}

function attachRadarEvents() {
  document.querySelector('[data-action="radar-evidence-only"]')?.addEventListener('click',()=>{
    if(!radarEvidenceStep({research:currentResearch(),audience:state.strategy?.audienceInsights}))return;
    state.evidenceOnlyRadarId=state.strategy.id;
    render();
  });
  document.querySelector('#radar-form')?.addEventListener('submit', (event) => { event.preventDefault(); startOpportunityAnalysis(document.querySelector('#opportunity-lens').value); });
  document.querySelector('#results-opportunity-lens')?.addEventListener('change', (event) => { const radar = currentOpportunityRadar(); radar.lens = event.target.value; });
  document.querySelectorAll('[data-action="find-more-opportunities"]').forEach((button) => button.addEventListener('click', () => startOpportunityAnalysis(selectedOpportunityLens())));
  document.querySelectorAll('[data-action="research-market"]').forEach((button) => button.addEventListener('click', startResearch));
  document.querySelectorAll('[data-action="view-opportunity"]').forEach((button) => button.addEventListener('click', () => { state.openOpportunityId = button.dataset.id; state.selectedSource = null; render(); }));
  document.querySelectorAll('[data-action="back-to-radar"]').forEach((button) => button.addEventListener('click', () => { state.openOpportunityId = null; state.selectedSource = null; render(); }));
  document.querySelectorAll('[data-action="toggle-compare"]').forEach((button) => button.addEventListener('click', () => { const id = button.dataset.id; state.compareOpportunityIds = state.compareOpportunityIds.includes(id) ? state.compareOpportunityIds.filter((item) => item !== id) : [...state.compareOpportunityIds, id]; render(); }));
  document.querySelectorAll('[data-action="clear-compare"]').forEach((button) => button.addEventListener('click', () => { state.compareOpportunityIds = []; render(); }));
  document.querySelectorAll('[data-opportunity-source-id]').forEach((button) => button.addEventListener('click', () => { const source = currentResearch().sources.find((item) => item.id === button.dataset.opportunitySourceId); if (source) { state.selectedSource = source; render(); } }));
  document.querySelectorAll('[data-action="close-source"]').forEach((button) => button.addEventListener('click', (event) => { if (event.target === button || button.classList.contains('modal-close')) { state.selectedSource = null; render(); } }));
  document.querySelectorAll('[data-action="set-opportunity-status"]').forEach((button) => button.addEventListener('click', () => { const radar = currentOpportunityRadar(); const opportunity = radar.opportunities?.find((item) => item.id === button.dataset.id); if (!opportunity) return; opportunity.status = button.dataset.status; state.strategy.selectedOpportunityId = button.dataset.status === 'selected' ? opportunity.id : state.strategy.selectedOpportunityId === opportunity.id ? null : state.strategy.selectedOpportunityId; state.strategy.opportunityRadar = radar; persistStrategy(state.strategy); showToast(button.dataset.status === 'selected' ? 'Opportunity selected for future campaign strategy.' : 'Opportunity marked as rejected.', 'success'); render(); }));
  document.querySelectorAll('[data-action="develop-campaign"]').forEach((button) => button.addEventListener('click', () => { const radar = currentOpportunityRadar(); const opportunity = radar.opportunities?.find((item) => item.id === button.dataset.id); if (!opportunity) return; opportunity.status = 'selected'; state.strategy.selectedOpportunityId = opportunity.id; state.strategy.opportunityRadar = radar; persistStrategy(state.strategy); navigate('campaigns'); }));
}


function openOnboarding(view = 'choice') {
  state.welcomeOffered = true;
  state.onboarding = createOnboardingSession();
  if (view === 'questions') state.onboarding.view = 'questions';
  if (view === 'sample') { state.onboarding.view = 'sample'; state.onboarding.sample = createSampleSession(); }
  render();
}

function closeOnboarding(path) {
  const wasWelcome = state.onboarding?.view === 'choice';
  state.welcomeOffered = true;
  storage.saveOnboarding({ completedAt: new Date().toISOString(), path });
  state.onboarding = null;
  render();
  if (wasWelcome) document.querySelector('.dashboard-first-run .button-primary, [data-onboarding-open="choice"]')?.focus();
}

function completeOnboarding() {
  const answers = state.onboarding?.answers || {};
  const prefill = buildOnboardingPrefill(answers);
  if (prefill.brand.name || prefill.brand.industry || prefill.brand.audience) {
    state.brand = {
      ...state.brand,
      ...(prefill.brand.name ? { name: prefill.brand.name } : {}),
      ...(prefill.brand.industry ? { industry: prefill.brand.industry } : {}),
      ...(prefill.brand.audience ? { audience: prefill.brand.audience } : {}),
    };
    storage.saveBrand(state.brand);
  }
  state.workspace = { ...state.workspace, ...prefill.workspace };
  persistWorkspace();
  // The first brief stays a draft: it is not saved and no research starts
  // until the user chooses to.
  state.strategy = { ...createDefaultStrategy(), ...prefill.strategy };
  storage.saveOnboarding({ completedAt: new Date().toISOString(), path: 'questions' });
  state.onboarding = null;
  navigate('strategy');
  showToast('Your answers filled the brand profile, workspace defaults and this brief. Edit anything.', 'success');
}

function attachOnboardingEvents() {
  document.querySelectorAll('[data-onboarding-open]').forEach((element) => element.addEventListener('click', () => openOnboarding(element.dataset.onboardingOpen)));
  document.querySelectorAll('[data-onboarding-action]').forEach((element) => element.addEventListener('click', (event) => {
    const action = element.dataset.onboardingAction;
    const onboarding = state.onboarding;
    if (!onboarding && action !== 'dismiss') return;
    if (action === 'dismiss' || action === 'choice-own') {
      if (event.target.closest('.feedback-overlay') && event.target !== event.currentTarget && event.currentTarget.classList.contains('feedback-overlay')) return;
      closeOnboarding(action === 'dismiss' ? 'dismissed' : 'own');
      return;
    }
    if (action === 'choice-questions') { onboarding.view = 'questions'; render(); document.querySelector('.onboarding-dialog button')?.focus(); return; }
    if (action === 'choice-sample') { onboarding.view = 'sample'; onboarding.sample = createSampleSession(); render(); document.querySelector('.onboarding-dialog button')?.focus(); return; }
    if (action === 'edit-review') {
      const step = Number(element.dataset.step);
      if (Number.isInteger(step) && step >= 0 && step <= 4) { onboarding.step = step; onboarding.editingReview = true; render(); }
      return;
    }
    if (action === 'return-review') { onboarding.editingReview = false; onboarding.step = 5; render(); return; }
    if (action === 'next') {
      if (onboarding.editingReview) { onboarding.editingReview = false; onboarding.step = 5; }
      else onboarding.step = Math.min(onboarding.step + 1, 5);
      render(); return;
    }
    if (action === 'back') { onboarding.step = Math.max(onboarding.step - 1, 0); render(); return; }
    if (action === 'skip-step') { onboarding.step = Math.min(onboarding.step + 1, 5); render(); return; }
    if (action === 'finish') { completeOnboarding(); return; }
    const sample = onboarding.sample;
    if (!sample) return;
    if (advanceSample(sample,action,element)) { render(); return; }
    if (action === 'sample-leave') { closeOnboarding('example'); }
  }));
  document.querySelectorAll('[data-onboarding-chip]').forEach((element) => element.addEventListener('click', () => {
    const onboarding = state.onboarding;
    if (!onboarding) return;
    const key = element.dataset.onboardingChip;
    onboarding.answers[key] = onboarding.answers[key] === element.dataset.value ? '' : element.dataset.value;
    render();
  }));
  document.querySelectorAll('[data-onboarding-starter]').forEach((element) => element.addEventListener('click', () => {
    const onboarding = state.onboarding;
    if (!onboarding) return;
    onboarding.answers.question = onboarding.answers.question === element.dataset.onboardingStarter ? '' : element.dataset.onboardingStarter;
    render();
  }));
  document.querySelectorAll('[data-onboarding-field]').forEach((element) => element.addEventListener('input', () => {
    const onboarding = state.onboarding;
    if (!onboarding) return;
    onboarding.answers[element.dataset.onboardingField] = element.value;
    // Advance buttons enable as soon as the step has a usable answer.
    const next = document.querySelector('[data-onboarding-action="next"]');
    if (next) next.disabled = !onboardingStepReady(onboarding.answers, onboarding.step);
  }));
}

// Keep the address bar on the page actually shown, so a refresh, a shared
// link or the back button lands where the user is (e.g. after sign-in sends
// a deep link back to the workspace).
function syncHashToPage() {
  const hash = window.location.hash.slice(1);
  if (!state.page || hash === state.page) return;
  if (['how-it-works', 'capabilities', 'evidence', 'pricing'].includes(hash)) return;
  if (state.page === 'landing' && !hash) return;
  if (/[?&=]/.test(hash)) return;
  window.history.replaceState(null, '', `#${state.page}`);
}

function render() {
  teardownLandingMotion();
  if (state.auth.status === 'loading') {
    if(state.page==='landing' && !emailActionParams().get('mode'))return renderPublic();
    root.innerHTML = loadingPage();
    return;
  }
  syncHashToPage();
  if (!state.auth.session || !isVerifiedUser(state.auth.user)) {
    if (state.auth.status === 'signed-in-unverified') state.page = 'verify-email';
    if (!PUBLIC_ROUTES.has(state.page)) state.page = state.auth.session ? 'verify-email' : 'landing';
    renderPublic();
    return;
  }
  if (!WORKSPACE_ROUTES.has(state.page)) state.page = 'dashboard';
  if (state.migration.status === 'pending') {
    root.innerHTML = migrationPage();
    attachMigrationEvents();
    return;
  }
  if (state.page === 'reset-password') {
    renderPublic();
    return;
  }
  if (!state.deleteAccount.open && !state.betaFeedback.open && !state.accessRequest.open && shouldShowWelcomeTour({...state, record: storage.getOnboarding()})) {
    state.welcomeOffered = true;
    state.onboarding = createOnboardingSession();
  }
  const page = { dashboard: dashboardPage, strategy: strategyPage, research: researchPage, audience: audiencePage, brand: brandPage, radar: opportunityPage, campaigns: campaignPage, history: historyPage, workspace: workspacePage }[state.page];
  if (!page) { state.page = 'dashboard'; return render(); }
  renderShell(page());
  if (state.page === 'strategy') attachStrategyEvents();
  if (state.page === 'research') attachResearchEvents();
  if (state.page === 'audience') attachAudienceEvents();
  if (state.page === 'radar') attachRadarEvents();
  if (state.page === 'campaigns') attachCampaignEvents();
  if (state.page === 'brand') attachBrandEvents();
  if (state.page === 'workspace') attachWorkspaceEvents();
  attachDeleteAccountEvents();
}

function navigate(page) {
  const requested = mapHashRoute(page);
  ['research', 'audience', 'radar', 'campaigns'].forEach((key) => {
    if (key !== requested) {
      activeRequests.get(key)?.abort();
      const runKey = { research: 'researchRun', audience: 'audienceRun', radar: 'opportunityRun', campaigns: 'campaignRun' }[key];
      state[runKey] = null;
    }
  });
  if (requested !== state.page) clearStaleAuthFeedback(requested);
  if (isProtectedRoute(requested) && !state.auth.session) {
    state.auth.redirectTo = requested;
    state.auth.feedback = { type: 'info', message: 'Sign in to open your workspace.' };
    state.page = 'sign-in';
    window.location.hash = 'sign-in';
    render();
    return;
  }
  if (isProtectedRoute(requested) && !isVerifiedUser(state.auth.user)) {
    state.auth.redirectTo = requested;
    state.page = 'verify-email';
    window.location.hash = 'verify-email';
    render();
    return;
  }
  state.page = requested;
  window.location.hash = requested;
  render();
  window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function attachGlobalEvents() {
  if (!window.__onboardingEscBound) {
    window.__onboardingEscBound = true;
    document.addEventListener('keydown', (event) => {
      const peekSidebar = document.querySelector('.app-shell.is-workspace-nav-peek .sidebar');
      if (event.key === 'Escape' && !state.onboarding && peekSidebar && !peekSidebar.contains(event.target)) {
        event.preventDefault();
        peekSidebar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        return;
      }
      if (event.key === 'Escape' && !state.onboarding && document.body.classList.contains('menu-open')) {
        event.preventDefault();
        setMobileNavigation(false, true);
        return;
      }
      if (event.key !== 'Escape' || !state.onboarding) return;
      event.preventDefault();
      closeOnboarding(state.onboarding.view === 'sample' ? 'sample-leave' : 'dismissed');
    });
  }
  attachThemeEvents();
  document.querySelectorAll('[data-route]').forEach((element) => element.addEventListener('click', (event) => { if (element.tagName === 'A') event.preventDefault(); setMobileNavigation(false); if (element.dataset.newStrategy === 'true') state.strategy = createDefaultStrategy(); navigate(element.dataset.route); }));
  document.querySelectorAll('[data-action="open-menu"]').forEach((element) => element.addEventListener('click', () => setMobileNavigation(true)));
  document.querySelectorAll('[data-action="close-menu"]').forEach((element) => element.addEventListener('click', () => setMobileNavigation(false, true)));
  const navToggle = document.querySelector('[data-action="toggle-workspace-navigation"]');
  const sidebar = navToggle?.closest('.sidebar');
  const shell = sidebar?.closest('.app-shell');
  if (navToggle && sidebar && shell) attachDesktopWorkspaceNavigation({
    shell, sidebar, button: navToggle, initialHidden: workspaceNavigationHidden,
    onChange: (hidden) => { workspaceNavigationHidden = writeWorkspaceNavigation(workspaceNavigationStorage, hidden); },
    canHover: () => window.matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)').matches,
    getFocus: () => document.activeElement,
  });
  // The guide is the finished example workspace walkthrough: it starts no
  // research and spends nothing, and it never touches the user's own data.
  document.querySelectorAll('[data-action="help"]').forEach((element) => element.addEventListener('click', () => { document.body.classList.remove('menu-open'); openOnboarding('sample'); }));
  document.querySelectorAll('[data-action="open-feedback"]').forEach((element) => element.addEventListener('click', () => {
    state.betaFeedback = { open: true, sending: false, error: null };
    document.body.classList.remove('menu-open');
    render();
    document.querySelector('#feedback-message')?.focus();
  }));
  document.querySelectorAll('[data-action="close-feedback"]').forEach((element) => element.addEventListener('click', (event) => {
    if (event.currentTarget === event.target || event.target.closest('.modal-close')) {
      state.betaFeedback = { open: false, sending: false, error: null };
      render();
    }
  }));
  document.querySelectorAll('[data-action="close-access-request"]').forEach((element) => element.addEventListener('click', (event) => {
    if (element.classList.contains('feedback-overlay') && event.target !== element) return;
    state.accessRequest = { ...state.accessRequest, open: false, sending: false };
    render();
  }));
  document.querySelector('[data-action="submit-access-request"]')?.addEventListener('click', () => { submitAccessRequest(); });
  attachOnboardingEvents();
  document.querySelector('#beta-feedback-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const account = storage.capture();
    const data = new FormData(event.currentTarget);
    state.betaFeedback = { ...state.betaFeedback, sending: true, error: null };
    render();
    try {
      const response = await authenticatedFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: data.get('category'), message: data.get('message'), route: window.location.hash, clientTimestamp: new Date().toISOString() }),
      });
      if (!storage.isCurrent(account)) return;
      if (!response.ok) throw await refusedRequestError(response, 'Feedback could not be sent. Try again shortly.');
      state.betaFeedback = { open: false, sending: false, error: null };
      render();
      showToast('Thanks — your beta feedback was sent.', 'success');
      window.marketmindTrack?.('Feedback sent');
    } catch (error) {
      if (!storage.isCurrent(account)) return;
      state.betaFeedback = { ...state.betaFeedback, sending: false, error: isAbortError(error) ? 'Feedback was cancelled. Try again when ready.' : error.message || 'Feedback could not be sent. Try again shortly.' };
      render();
    }
  });
  document.querySelector('[data-action="retry-cloud"]')?.addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    state.cloud = { ...state.cloud, status: 'idle', error: null };
    await loadCloudWorkspace();
  });
  document.querySelectorAll('[data-auth-action="sign-out"]').forEach((element) => element.addEventListener('click', async () => {
    // An explicit sign-out ends on the public home page, not on Sign in with
    // a "return to the workspace" redirect.
    const previousPage = state.page;
    state.page = 'landing';
    state.auth.redirectTo = null;
    try {
      const { error } = await authService.signOut();
      if (error) throw error;
      await applyAuthState(null, null);
    } catch (error) {
      state.page = previousPage;
      showToast(authErrorMessage(error), 'error');
    }
  }));
  document.querySelectorAll('[data-action="pin-strategy-brand"]').forEach((element) => element.addEventListener('click', async () => {
    if (!state.strategy?.id) return;
    const pinnedName = state.brand.name || 'the workspace Brand Voice';
    state.strategy = pinBrandToStrategy(state.strategy, state.brand);
    const saved = await persistStrategy(state.strategy);
    render();
    showToast(saved.cloudSaved || saved.localSaved ? `Pinned ${pinnedName} to this brief. Future runs stay on it.` : 'The brand could not be pinned. Try saving again when connected.', saved.cloudSaved || saved.localSaved ? 'success' : 'error');
  }));
  document.querySelectorAll('[data-action="open-strategy"], [data-action="resume-strategy"]').forEach((element) => element.addEventListener('click', () => {
    const found = state.strategies.find((item) => item.id === element.dataset.id);
    if (found) { state.strategy = { ...createDefaultStrategy(), ...normalizeStrategyAudience(found) }; navigate(element.dataset.resume || (found.campaignStrategy ? 'campaigns' : found.opportunityRadar ? 'radar' : found.audienceInsights ? 'audience' : found.research ? 'research' : 'strategy')); }
  }));
}

function attachStrategyEvents() {
  const form = document.querySelector('#strategy-form');
  const idea = document.querySelector('#strategy-idea');
  const market = document.querySelector('#strategy-market');
  const updateCount = () => { document.querySelector('#idea-count').textContent = `${idea.value.length} / 600`; form.querySelector('[type="submit"]').disabled = generationPaused() || !idea.value.trim() || !market.value.trim(); };
  idea.addEventListener('input', updateCount);
  market.addEventListener('input', updateCount);
  document.querySelector('[data-action="use-example"]').addEventListener('click', () => { idea.value = 'I want to make running more exciting for Gen Z in India.'; updateCount(); idea.focus(); });
  document.querySelector('#strategy-depth').addEventListener('change', (event) => { const option = RESEARCH_DEPTH_OPTIONS.find((item) => item.id === event.target.value); document.querySelector('#depth-description').textContent = option?.description || ''; });
  const competitorEntry = document.querySelector('#competitor-entry');
  const addCompetitors = () => {
    const values = competitorEntry.value.split(',').map((value) => value.trim()).filter(Boolean);
    if (!values.length) return;
    state.strategy.competitors = [...new Set([...(state.strategy.competitors || []), ...values])].slice(0, 8);
    competitorEntry.value = '';
    document.querySelector('#competitor-tags').innerHTML = state.strategy.competitors.map(competitorTag).join('');
    attachCompetitorRemoveEvents();
  };
  competitorEntry.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addCompetitors(); } });
  // Building tags on blur can move the Save button between pointerdown and click.
  // Commit on Enter, comma, or the existing save, edit and submit handlers.
  attachCompetitorRemoveEvents();
  document.querySelectorAll('[data-action="edit-strategy-brand"]').forEach(button => button.addEventListener('click', () => { addCompetitors(); state.strategy=collectStrategyBrief(state.strategy, new FormData(form)); navigate('brand'); }));
  document.querySelector('[data-action="save-strategy-draft"]').addEventListener('click', async (event) => {
    const account = storage.capture();
    const button = event.currentTarget;
    addCompetitors();
    state.strategy = pinNewStrategyBrief(collectStrategyBrief(state.strategy, new FormData(form)));
    button.disabled = true;
    const saved = await persistStrategy(state.strategy);
    if (!storage.isCurrent(account)) return;
    button.disabled = false;
    if (!saved.localSaved && !saved.cloudSaved) {
      showToast('Draft could not be saved. Keep this page open and try again.', 'error');
      return;
    }
    navigate('dashboard');
    showToast(saved.cloudSaved ? 'Draft saved to your workspace.' : 'Draft saved on this device only. Cloud sync is unavailable; try saving again when connected.', saved.cloudSaved ? 'success' : 'info');
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    if (generationPaused()) return;
    const ideaValue = String(data.get('idea') || '').trim();
    const marketValue = String(data.get('market') || '').trim();
    if (!ideaValue) { document.querySelector('#idea-error').textContent = 'Add a question or goal before researching.'; idea.focus(); return; }
    if (!marketValue) { document.querySelector('#market-error').textContent = 'Add a market or region so the research stays geographically relevant.'; market.focus(); return; }
    document.querySelector('#idea-error').textContent = '';
    document.querySelector('#market-error').textContent = '';
    addCompetitors();
    if (!confirmRun()) return;
    state.strategy = pinNewStrategyBrief({ ...collectStrategyBrief(state.strategy, data), status: 'draft', research: null });
    persistStrategy(state.strategy);
    startResearch();
  });
}

function attachCompetitorRemoveEvents() {
  document.querySelectorAll('[data-action="remove-competitor"]').forEach((button) => button.addEventListener('click', () => { state.strategy.competitors = (state.strategy.competitors || []).filter((item) => item !== button.dataset.competitor); document.querySelector('#competitor-tags').innerHTML = state.strategy.competitors.map(competitorTag).join(''); attachCompetitorRemoveEvents(); }));
}

function collectBrandForm() {
  const form = document.querySelector('#brand-form');
  const data = new FormData(form);
  const examples = [...document.querySelectorAll('[data-example-index]')].map((field) => field.value.trim()).filter(Boolean);
  return { ...state.brand, name: String(data.get('name') || '').trim(), industry: String(data.get('industry') || '').trim(), description: String(data.get('description') || '').trim(), website: String(data.get('website') || '').trim(), audience: String(data.get('audience') || '').trim(), voice: { ...state.brand.voice, tone: document.querySelector('[data-tone].selected')?.dataset.tone || state.brand.voice.tone, personality: [...document.querySelectorAll('[data-trait].selected')].map((button) => button.dataset.trait), communicationStyle: String(data.get('communicationStyle') || '').trim(), preferredWords: String(data.get('preferredWords') || '').trim(), avoidWords: String(data.get('avoidWords') || '').trim(), examples, strictness: document.querySelector('[data-strictness].selected')?.dataset.strictness || state.brand.voice.strictness, additionalGuidelines: String(data.get('additionalGuidelines') || '').trim() } };
}

function attachBrandEvents() {
  document.querySelectorAll('[data-tone]').forEach((button) => button.addEventListener('click', () => { document.querySelectorAll('[data-tone]').forEach((item) => item.classList.remove('selected')); button.classList.add('selected'); updateVoicePreview(); }));
  document.querySelectorAll('[data-trait]').forEach((button) => button.addEventListener('click', () => { const selected = document.querySelectorAll('[data-trait].selected'); if (!button.classList.contains('selected') && selected.length >= 4) { showToast('Choose up to four personality traits.', 'info'); return; } button.classList.toggle('selected'); button.innerHTML = `${button.classList.contains('selected') ? icon('check', 13) : ''}${button.dataset.trait}`; updateVoicePreview(); }));
  document.querySelectorAll('[data-strictness]').forEach((button) => button.addEventListener('click', () => { document.querySelectorAll('[data-strictness]').forEach((item) => item.classList.remove('selected')); button.classList.add('selected'); }));
  document.querySelector('[data-action="add-example"]').addEventListener('click', () => { state.brand.voice.examples.push(''); document.querySelector('#examples-list').innerHTML = state.brand.voice.examples.map(exampleField).join(''); attachExampleEvents(); });
  attachExampleEvents();
  const description = document.querySelector('#brand-description'); description.addEventListener('input', () => { document.querySelector('#description-count').textContent = `${description.value.length} / 400`; });
  document.querySelector('[data-action="save-brand"]').addEventListener('click', saveBrand);
  document.querySelector('#brand-form').addEventListener('submit', (event) => { event.preventDefault(); saveBrand(); });
}

function attachExampleEvents() {
  document.querySelectorAll('[data-action="remove-example"]').forEach((button) => button.addEventListener('click', () => { const index = Number(button.dataset.index); state.brand.voice.examples.splice(index, 1); if (!state.brand.voice.examples.length) state.brand.voice.examples = ['']; document.querySelector('#examples-list').innerHTML = state.brand.voice.examples.map(exampleField).join(''); attachExampleEvents(); }));
}

function updateVoicePreview() {
  const brandName = document.querySelector('#brand-name')?.value || state.brand.name || 'your brand';
  const trait = document.querySelector('[data-trait].selected')?.dataset.trait || 'Distinctive';
  const quote = document.querySelector('.preview-quote'); if (quote) quote.textContent = `“${trait} ideas for ${brandName}.“`;
}

function saveBrand() {
  const nextBrand = collectBrandForm();
  // Empty profiles are valid workspace defaults and must remain clearable.
  state.brand = nextBrand; storage.saveBrand(state.brand); persistWorkspace(); showToast('Brand voice saved.', 'success'); render();
}

async function persistStrategy(strategy = state.strategy) {
  const account = storage.capture();
  if (!storage.isCurrent(account)) return { localSaved: false, cloudSaved: false };
  const repository = state.cloud.repository;
  storage.saveStrategy(strategy);
  const localStrategies = storage.getStrategies();
  const localSaved = localStrategies.some((item) => item.id === strategy.id && JSON.stringify(item) === JSON.stringify(strategy));
  // Keep the current session usable even when browser storage is unavailable.
  state.strategies = [strategy, ...state.strategies.filter((item) => item.id !== strategy.id)];
  if (!repository) return { localSaved, cloudSaved: false };
  try {
    await repository.saveStrategy(strategy);
    if (!storage.isCurrent(account)) return { localSaved, cloudSaved: false };
    return { localSaved, cloudSaved: true };
  } catch {
    if (!storage.isCurrent(account)) return { localSaved, cloudSaved: false };
    if (state.page !== 'strategy') showToast(localSaved ? 'Saved on this device only. Cloud sync is unavailable; try saving again when connected.' : 'Changes could not be saved. Keep this page open and try again.', localSaved ? 'info' : 'error');
    return { localSaved, cloudSaved: false };
  }
}

function persistWorkspace() {
  const account = storage.capture();
  if (!storage.isCurrent(account)) return;
  const localSaved = storage.saveWorkspace(state.workspace);
  if (state.cloud.repository) state.cloud.repository.saveWorkspace({ ...state.workspace, brandProfile: state.brand }).catch(() => { if (storage.isCurrent(account)) showToast(localSaved ? 'Saved on this device only. Cloud sync is unavailable; try saving again when connected.' : 'Changes could not be saved. Keep this page open and try again.', localSaved ? 'info' : 'error'); });
}

async function handleDeleteAccountSubmit(form) {
  const password = form.querySelector('#delete-account-password').value;
  const confirmText = form.querySelector('#delete-account-confirm').value.trim();
  if (confirmText !== 'DELETE') {
    state.deleteAccount.error = 'Type DELETE in capitals to confirm permanent deletion.';
    render();
    return;
  }
  if (!password) {
    state.deleteAccount.error = 'Enter your password to confirm account deletion.';
    render();
    return;
  }
  const userId = state.auth.user?.id;
  if (!userId || state.cloud.repository?.workspaceId !== userId) {
    state.deleteAccount.error = 'Your session changed. Sign in again before deleting your account.';
    render();
    return;
  }
  state.deleteAccount.working = true;
  state.deleteAccount.error = null;
  render();
  try {
    // Order matters: prove identity, then remove cloud data, then the auth
    // record (after which Firestore deletes could no longer be authorized),
    // then this device's local copy. Every step is safe to retry.
    await authService.reauthenticate(password);
  } catch (error) {
    state.deleteAccount.working = false;
    state.deleteAccount.error = /wrong-password|invalid-credential/.test(String(error?.code || ''))
      ? 'That password did not match this account. Nothing was deleted.'
      : authErrorMessage(error);
    render();
    return;
  }
  try {
    await state.cloud.repository.deleteAccountData();
  } catch (error) {
    state.deleteAccount.working = false;
    const stage = error?.deletionStage === 'workspace' ? 'the workspace record' : error?.deletionStage === 'tombstone' ? 'the deletion lock' : 'your saved strategies';
    state.deleteAccount.error = `Deleting ${stage} failed partway (${error?.strategiesDeleted || 0} strategies removed). Your sign-in was not touched - try again to finish the job.`;
    render();
    return;
  }
  if (state.auth.user?.id !== userId) {
    state.deleteAccount.working = false;
    state.deleteAccount.error = 'The signed-in account changed during deletion. Cloud data for the original account was removed; sign in again to finish removing its sign-in.';
    render();
    return;
  }
  try {
    await authService.deleteAuthUser();
  } catch (error) {
    state.deleteAccount.working = false;
    state.deleteAccount.error = 'Your workspace data was deleted, but removing the sign-in failed. Try again - the remaining step only removes the sign-in.';
    render();
    return;
  }
  storage.clearAccountData(userId);
  state.deleteAccount = { open: false, working: false, error: null };
  await applyAuthState(null, null);
  // applyAuthState clears feedback and routes to landing; land on sign-in
  // instead, where the confirmation is actually rendered.
  state.auth.feedback = { type: 'success', message: 'Your MarketMind account and cloud workspace data were deleted, and the copy on this device was removed. Other devices may remain signed in temporarily. Their local copies are not removed by this action.' };
  state.page = 'sign-in';
  window.history.replaceState(null, '', '#sign-in');
  render();
}

function attachDeleteAccountEvents() {
  document.querySelector('[data-action="open-delete-account"]')?.addEventListener('click', () => {
    state.deleteAccount = { open: true, working: false, error: null };
    render();
  });
  document.querySelectorAll('[data-action="close-delete-account"]').forEach((element) => element.addEventListener('click', (event) => {
    // The overlay closes only on a click on itself; inner dialog clicks bubble
    // up to it and must not close the dialog (the submit button included).
    if (element.classList.contains('feedback-overlay') && event.target !== element) return;
    if (state.deleteAccount.working) return;
    state.deleteAccount = { open: false, working: false, error: null };
    render();
  }));
  document.querySelector('#delete-account-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.deleteAccount.working) return;
    handleDeleteAccountSubmit(event.currentTarget);
  });
}

function attachWorkspaceEvents() {
  document.querySelector("#workspace-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    state.workspace = { ...state.workspace, workspaceName: String(data.get("workspaceName") || "").trim(), defaultMarket: String(data.get("defaultMarket") || "").trim(), defaultAudience: String(data.get("defaultAudience") || "").trim(), defaultPlatform: String(data.get("defaultPlatform") || "").trim(), defaultObjective: String(data.get("defaultObjective") || "").trim() };
    persistWorkspace();
    showToast("Workspace defaults saved.", "success");
    render();
  });
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'GOOD MORNING' : hour < 18 ? 'GOOD AFTERNOON' : 'GOOD EVENING';
}

async function submitAccessRequest() {
  const account = storage.capture();
  state.accessRequest = { ...state.accessRequest, sending: true, error: null };
  render();
  try {
    if (!state.cloud.repository) throw new Error('Your workspace is still syncing. Try again in a moment.');
    await state.cloud.repository.requestBetaAccess(state.auth.user?.email || '');
    // Durable record saved; now log the notification trail for the
    // administrator. A logging failure must not undo a saved request, and
    // the confirmation copy only claims the durable queue, so it stays true.
    try {
      await authenticatedFetch('/api/access-request', { method: 'POST' });
    } catch (logError) {
      console.warn('access-request notification log failed', logError);
    }
    if (!storage.isCurrent(account)) return;
    state.accessRequest = { open: true, sending: false, sent: true, error: null };
    render();
  } catch (error) {
    if (!storage.isCurrent(account)) return;
    state.accessRequest = { ...state.accessRequest, sending: false, error: isAbortError(error) ? 'The request was cancelled. Try again when ready.' : error.message || 'The request could not be saved. Try again shortly.' };
    render();
  }
}

function isAccessDeniedError(message) {
  return String(message || '').toLowerCase().includes('invite-only pilot');
}

function trackGenerationResult(result){
  const meta=result.meta || {};
  const failed=meta.providerStatus==='failed'||meta.aiStatus==='failed'||meta.failureReason||meta.status==='failed';
  window.marketmindTrack?.(failed?'AI result failed':'AI result returned');
}

function notifyStageError(error, fallback) {
  if (isAccessDeniedError(error?.message)) {
    state.accessRequest = { open: true, sending: false, sent: false, error: null };
    render();
    return;
  }
  showToast(error?.message || fallback, 'error');
}

function showToast(message, type = 'info') {
  const region = document.querySelector('#toast-region');
  if (!region) return;
  const toast = document.createElement('div'); toast.className = `toast ${type}`; toast.innerHTML = `${type === 'success' ? icon('check', 15) : icon('alert', 15)}<span>${escapeHtml(message)}</span>`; region.append(toast); window.setTimeout(() => toast.remove(), type === 'error' ? 7000 : 3200);
}

window.addEventListener('hashchange', () => {
  if (['how-it-works', 'capabilities', 'evidence', 'pricing'].includes(window.location.hash.slice(1))) return;
  const requested = routeFromHash();
  // navigate() already rendered this route. Avoid wiping its save feedback.
  if (requested === state.page) return;
  if (requested !== state.page) abortActiveRequests();
  if (state.auth.status === 'loading') return;
  if (isProtectedRoute(requested) && !state.auth.session) {
    state.auth.redirectTo = requested;
    state.auth.feedback = { type: 'info', message: 'Sign in to open your workspace.' };
    state.page = 'sign-in';
    window.history.replaceState(null, '', '#sign-in');
    render();
    return;
  }
  if (isProtectedRoute(requested) && state.auth.session && !isVerifiedUser(state.auth.user)) {
    state.auth.redirectTo = requested;
    state.page = 'verify-email';
    window.history.replaceState(null, '', '#verify-email');
    render();
    return;
  }
  if (requested !== state.page) clearStaleAuthFeedback(requested);
  state.page = requested;
  render();
});

async function bootstrap() {
  if (isProtectedRoute(state.page)) {
    // A deep link into the workspace: send signed-out visitors to sign in
    // (not the marketing page) and come back here afterwards. A signed-in
    // session restores the requested route in applyAuthState.
    state.auth.redirectTo = state.page;
    state.page = 'sign-in';
    window.history.replaceState(null, '', '#sign-in');
  }
  render();
  const initial = await authService.init();
  if (initial.actionForwarding) {
    // The browser is being forwarded to Firebase's default action handler to
    // complete an email action this app does not handle itself. Keep the
    // loading page until navigation takes over.
    return;
  }
  state.auth.configured = initial.configured;
  state.auth.error = initial.error || null;
  state.auth.actionError = initial.actionError || null;
  state.auth.actionSuccess = initial.actionSuccess || null;
  const subscription = await authService.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      state.auth.session = session;
      state.auth.user = session?.user || null;
      state.page = 'reset-password';
      window.location.hash = 'reset-password';
      render();
      return;
    }
    if (event === 'SIGNED_OUT') applyAuthState(null, null);
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') applyAuthState(session, session?.user || null);
  });
  state.auth.subscription = subscription?.data?.subscription || subscription?.subscription || null;
  await applyAuthState(initial.session, initial.user);
}

bootstrap();
