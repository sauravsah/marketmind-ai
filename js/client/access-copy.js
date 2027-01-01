// Browser copy that depends on the server's generation access mode, read from
// the public runtime config ({ mode, generationEnabled, dailyLimit }). Returns
// '' until the config has loaded so the page never shows the wrong promise.
export function signUpAccessNote(access) {
  if (!access || typeof access !== 'object') return '';
  if (access.generationEnabled === false) return 'Research and generation are paused for maintenance right now. You can still create an account and set up your workspace.';
  if (access.mode === 'public') {
    const limit = Number(access.dailyLimit);
    return Number.isFinite(limit) && limit > 0
      ? `Free accounts include up to ${limit} research and generation runs a day. ${access.sharedLimit ? 'The whole site shares '+Number(access.sharedLimit)+' daily runs. ' : ''}You can explore the example without using a run.`
      : 'Free accounts include a daily allowance of research and generation runs.';
  }
  return 'MarketMind is in an invite-only pilot. Creating an account does not include research or generation access yet. Access is added by hand in small waves as pilot seats open.';
}
