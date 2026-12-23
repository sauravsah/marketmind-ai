const KEY = 'marketmind:workspace-navigation-hidden';

export function readWorkspaceNavigation(storage) {
  try { return storage()?.getItem(KEY) === 'true'; } catch { return false; }
}

export function writeWorkspaceNavigation(storage, hidden) {
  try { storage()?.setItem(KEY, String(hidden)); } catch { /* local preference may be unavailable */ }
  return hidden;
}

export function workspaceNavigationLabel(hidden) {
  return hidden ? 'Pin navigation open' : 'Collapse navigation';
}

export function applyWorkspaceNavigation(shell, button, hidden, peeking = false) {
  const preview = hidden && peeking;
  shell.classList.toggle('is-workspace-nav-hidden', hidden);
  shell.classList.toggle('is-workspace-nav-peek', preview);
  button.setAttribute('aria-expanded', String(!hidden || preview));
  button.setAttribute('aria-label', workspaceNavigationLabel(hidden));
  button.title = workspaceNavigationLabel(hidden);
}

export function attachDesktopWorkspaceNavigation({shell, sidebar, button, initialHidden, onChange, canHover, getFocus, schedule = setTimeout, cancel = clearTimeout}) {
  let hidden = initialHidden, over = false, peeking = false, suppressed = false, leaveTimer = null;
  const cancelLeave = () => { if (leaveTimer !== null) cancel(leaveTimer); leaveTimer = null; };
  const paint = () => applyWorkspaceNavigation(shell, button, hidden, peeking);
  const insidePanel = (element) => Boolean(element && element !== button && sidebar.contains(element));
  paint();
  sidebar.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse' || !canHover()) return;
    cancelLeave();
    over = true;
    if (hidden && !suppressed) { peeking = true; paint(); }
  });
  sidebar.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    over = false;
    suppressed = false;
    if (peeking && !insidePanel(getFocus())) {
      cancelLeave();
      leaveTimer = schedule(() => {
        leaveTimer = null;
        if (!over && !insidePanel(getFocus())) { peeking = false; paint(); }
      }, 110);
    }
  });
  sidebar.addEventListener('focusout', (event) => {
    if (!over && !insidePanel(event.relatedTarget)) { cancelLeave(); peeking = false; paint(); }
  });
  sidebar.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !peeking) return;
    event.preventDefault();
    cancelLeave();
    suppressed = over;
    peeking = false;
    if (insidePanel(getFocus()) || getFocus() === button) button.focus();
    paint();
  });
  button.addEventListener('click', () => {
    cancelLeave();
    hidden = !hidden;
    peeking = false;
    suppressed = hidden && over;
    onChange(hidden);
    paint();
  });
}

export function firstWorkspaceAction({ strategies = [], strategy = {}, brand = {}, workspace = {} } = {}) {
  if (strategies.length) return 'existing';
  if (strategy.idea?.trim()) return 'resume-brief';
  if ([brand.name, brand.description, brand.industry, brand.audience, workspace.defaultMarket, workspace.defaultObjective, workspace.defaultAudience].some(value => String(value || '').trim())) return 'start-brief';
  return 'set-up-brand';
}

export function shouldShowWelcomeTour({page,cloud,migration,auth,onboarding,welcomeOffered,strategies,brand={},workspace={},strategy={},record}={}) {
  const hasText = value => String(value || '').trim();
  const v = brand.voice || {};
  const hasCustomVoice = [v.preferredWords,v.avoidWords,v.additionalGuidelines,...(v.examples || [])].some(hasText)
    || (v.tone && v.tone !== 'Friendly & Conversational')
    || (v.strictness && v.strictness !== 'balanced')
    || (v.communicationStyle && v.communicationStyle !== 'Clear, human, and useful. Lead with the insight, then make the next step feel easy.')
    || (Array.isArray(v.personality) && v.personality.join('|') !== 'Intelligent|Warm|Direct');
  const scope = strategy.audienceScope || {};
  return page === 'dashboard' && cloud?.status === 'ready' && migration?.status === 'ready'
    && auth?.status === 'signed-in' && !onboarding && !welcomeOffered && !record && !hasCustomVoice
    && firstWorkspaceAction({strategies:strategies||[],brand,workspace,strategy}) === 'set-up-brand'
    && ![workspace.workspaceName,workspace.defaultPlatform,brand.website,strategy.audience,strategy.market,strategy.objective,...(strategy.platforms||[]),...(strategy.competitors||[]),scope.primaryAudience,scope.market,scope.ageRange,scope.lifeStage,scope.occupation,scope.context].some(hasText);
}
