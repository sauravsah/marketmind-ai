// Generation access policy and durable usage caps.
//
// Every provider-spending stream request passes through decideGenerationAccess
// after the Firebase token is verified. The policy is driven entirely by env:
//
//   BETA_ACCESS_MODE=invite-only (default)  only BETA_ALLOWED_EMAILS may generate.
//   BETA_ACCESS_MODE=public                  any verified account may generate,
//                                            within per-user and global daily caps.
//   GENERATION_DISABLED=true                 kill switch: nobody may generate.
//
// Public generation requires explicit activation and durable counters.
// In public mode every account is metered, including the beta allowlist.
// Vercel previews cannot generate even when credentials are present.

import { decideBetaAccess, parseAllowedEmails, normalizeEmail } from '../functions/access.mjs';

import {getInternalProviderConfig} from './config.mjs';

export const DEFAULT_PUBLIC_DAILY_USER_LIMIT = 12;
export const DEFAULT_PUBLIC_DAILY_GLOBAL_LIMIT = 150;
const COUNTER_TTL_SECONDS = 60 * 60 * 48;

function envValue(env, name) {
  return String(env?.[name] ?? '').trim();
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(String(value || '').trim());
}

function positiveInteger(value, fallback) {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

export function accessMode(env = {}) {
  return envValue(env, 'BETA_ACCESS_MODE').toLowerCase() === 'public' ? 'public' : 'invite-only';
}

export function publicLimits(env = {}) {
  if (envValue(env,'MM_FREE_PROFILE')) return {
    perUser: Math.min(4, positiveInteger(env.PUBLIC_DAILY_USER_LIMIT,4)),
    global: Math.min(8, positiveInteger(env.PUBLIC_DAILY_GLOBAL_LIMIT,8))
  };
  return {
    perUser: positiveInteger(env?.PUBLIC_DAILY_USER_LIMIT, DEFAULT_PUBLIC_DAILY_USER_LIMIT),
    global: positiveInteger(env?.PUBLIC_DAILY_GLOBAL_LIMIT, DEFAULT_PUBLIC_DAILY_GLOBAL_LIMIT),
  };
}

// Public provider access is a separate, explicitly approved release decision.
// The unpaid native Gemini pilot does not grant permission to accept public inputs.
function publicProvidersApproved(env) {
  if (!truthy(env?.PUBLIC_GENERATION_ENABLED)) return false;
  const {ai,search}=getInternalProviderConfig(env);
  if (envValue(env,'MM_FREE_PROFILE')) {
    return envValue(env,'MM_FREE_PROFILE') === 'groq-tavily' &&
      ai.endpoint === 'https://api.groq.com/openai/v1/chat/completions' &&
      ai.apiKey.startsWith('gsk_') && search.apiKey.startsWith('tvly-') &&
      search.provider === 'Tavily' && search.compact === true;
  }
  if (envValue(env,'VERCEL_ENV') === 'production' || envValue(env,'VERCEL_TARGET_ENV') === 'production') return false;
  if (!ai.apiKey || !ai.model || !search.apiKey || search.provider.toLowerCase()!=='serper' ||
      ai.provider.toLowerCase()!=='openai-compatible') return false;
  if (!ai.endpoint) return true; // the adapter's fixed OpenAI default endpoint
  try {
    const url = new URL(ai.endpoint);
    return url.href==='https://api.openai.com/v1/chat/completions';
  } catch { return false; }
}

// PR deployments are non-spending. Do not inherit an invite-only owner
// bypass, a public activation flag, or a provider configuration into preview.
function isDeploymentPreview(env) {
  return envValue(env, 'VERCEL_ENV')==='preview' || envValue(env, 'VERCEL_TARGET_ENV')==='preview';
}

// Browser-safe summary for the public runtime config. No emails, no store
// details, no counts.
export function publicAccessSummary(env = {}) {
  const mode = accessMode(env);
  return {
    mode,
    ...(envValue(env,'MM_FREE_PROFILE') ? {compact:true, ...(mode==='public' ? {sharedLimit:publicLimits(env).global} : {})} : {}),
    generationEnabled: !isDeploymentPreview(env) && !truthy(env?.GENERATION_DISABLED) &&
      (mode!=='public'||(publicProvidersApproved(env)&&!!redisCredentials(env)&&publicLimits(env).perUser>0&&publicLimits(env).global>0)),
    ...(mode === 'public' ? { dailyLimit: publicLimits(env).perUser } : {}),
  };
}

export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(now = Date.now()) {
  const day = utcDay(now);
  return Math.max(1, Math.ceil((Date.parse(`${day}T00:00:00.000Z`) + 86400000 - now) / 1000));
}

function redisCredentials(env = {}) {
  const url = envValue(env, 'UPSTASH_REDIS_REST_URL') || envValue(env, 'KV_REST_API_URL');
  const token = envValue(env, 'UPSTASH_REDIS_REST_TOKEN') || envValue(env, 'KV_REST_API_TOKEN');
  if (!url || !token || !/^https:\/\//i.test(url)) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function createMemoryQuotaStore() {
  const counters = new Map();
  return {
    kind: 'memory',
    durable: false,
    async increment(key, by = 1) {
      const next = (counters.get(key) || 0) + by;
      counters.set(key, next);
      if (counters.size > 20000) {
        const today = utcDay();
        for (const existing of counters.keys()) if (!existing.includes(today)) counters.delete(existing);
      }
      return next;
    },
    reset() { counters.clear(); },
  };
}

export function createRedisQuotaStore({ url, token }, fetchImpl = globalThis.fetch) {
  return {
    kind: 'redis',
    durable: true,
    async increment(key, by = 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const response = await fetchImpl(`${url}/pipeline`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify([
            by >= 0 ? ['INCRBY', key, String(by)] : ['DECRBY', key, String(-by)],
            ['EXPIRE', key, String(COUNTER_TTL_SECONDS)],
          ]),
          signal: controller.signal,
        });
        if (!response.ok) throw Object.assign(new Error('Usage store rejected the request.'), { code: 'QUOTA_STORE_UNAVAILABLE' });
        const payload = await response.json();
        const value = Array.isArray(payload) ? payload[0]?.result : undefined;
        if (!Number.isSafeInteger(value) || value < (by > 0 ? 1 : 0) ||
            payload[0]?.error || payload[1]?.error || payload[1]?.result !== 1) {
          throw Object.assign(new Error('Usage store did not confirm the counter and expiry.'), { code: 'QUOTA_STORE_UNAVAILABLE' });
        }
        return value;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

const sharedMemoryStore = createMemoryQuotaStore();

export function resetUsageLimitsForTests() {
  sharedMemoryStore.reset();
}

export function quotaStoreFor(env = {}, fetchImpl = globalThis.fetch) {
  const credentials = redisCredentials(env);
  if (credentials) return createRedisQuotaStore(credentials, fetchImpl);
  return sharedMemoryStore;
}

const MESSAGES = {
  disabled: 'Research and generation are paused for maintenance right now. Your workspace and saved work are still available. Please try again later.',
  notAllowlisted: 'MarketMind is in an invite-only pilot. Your account is registered, but research and generation access is not turned on for it yet. Access is added by hand in small waves as seats open.',
  publicUnavailable: 'Free research and generation are not available right now. Your workspace and saved work are still available. Please try again later.',
  userLimit: (limit) => `You have used today's ${limit} free research and generation runs. Your limit resets at 00:00 UTC. Your saved work is still available.`,
  globalLimit: 'MarketMind has reached today\'s free usage limit for all accounts. It resets at 00:00 UTC. Your saved work is still available.',
};

// Phase 1, before the request body is read: decides whether this account may
// generate at all. Never touches the usage counters.
// Returns { allowed: true, metered: boolean } or
// { allowed: false, status, code, message }.
export function checkGenerationAccess({ email = '', env = {}, store } = {}) {
  if (isDeploymentPreview(env)) {
    return { allowed: false, status: 503, code: 'preview-generation-disabled', message: MESSAGES.disabled };
  }
  if (truthy(env?.GENERATION_DISABLED)) {
    return { allowed: false, status: 503, code: 'generation-disabled', message: MESSAGES.disabled };
  }
  const allowlisted = decideBetaAccess({ email, mode: 'invite-only', allowlist: env?.BETA_ALLOWED_EMAILS }).allowed;
  if (accessMode(env) !== 'public') {
    if (envValue(env,'MM_FREE_PROFILE')) return {allowed:false,status:503,code:'public-not-enabled',message:MESSAGES.publicUnavailable};
    return allowlisted ? { allowed: true, metered: false, reason: 'allowlisted' }
      : { allowed: false, status: 403, code: 'not-allowlisted', message: MESSAGES.notAllowlisted };
  }
  if (!publicProvidersApproved(env)) {
    return { allowed: false, status: 503, code: 'public-not-enabled', message: MESSAGES.publicUnavailable };
  }

  const normalized = normalizeEmail(email);
  if (!normalized || !parseAllowedEmails(normalized).length) {
    return { allowed: false, status: 403, code: 'invalid-email', message: MESSAGES.publicUnavailable };
  }

  const limits = publicLimits(env);
  if (limits.perUser === 0 || limits.global === 0) {
    return { allowed: false, status: 503, code: 'public-closed', message: MESSAGES.publicUnavailable };
  }

  const quotaStore = store || quotaStoreFor(env);
  if (!quotaStore.durable) {
    // Serverless memory cannot cap total spend, so public generation stays
    // closed until a durable usage store is configured.
    return { allowed: false, status: 503, code: 'quota-store-missing', message: MESSAGES.publicUnavailable };
  }
  return { allowed: true, metered: true, reason: 'public' };
}

// Phase 2, after the body is valid and right before provider spend: counts the
// run against the per-user and global daily caps for metered (public) users.
export async function consumeGenerationQuota({ email = '', uidKey = '', env = {}, now = Date.now(), store } = {}) {
  const limits = publicLimits(env);
  const quotaStore = store || quotaStoreFor(env);
  const day = utcDay(now);
  const retryAfterSeconds = secondsUntilUtcMidnight(now);
  const userKey = `mm:usage:${day}:user:${uidKey || normalizeEmail(email)}`;
  const globalKey = `mm:usage:${day}:global`;
  try {
    const userCount = await quotaStore.increment(userKey, 1);
    if (userCount > limits.perUser) {
      // A rejected retry must not cancel a pending failure refund.
      await quotaStore.increment(userKey, -1).catch(() => {});
      return { allowed: false, status: 429, code: 'daily-user-limit', message: MESSAGES.userLimit(limits.perUser), retryAfterSeconds, limit: limits.perUser };
    }
    let globalCount;
    try { globalCount = await quotaStore.increment(globalKey, 1); }
    catch (error) {
      await quotaStore.increment(userKey, -1).catch(() => {});
      throw error;
    }
    if (globalCount > limits.global) {
      await quotaStore.increment(globalKey, -1).catch(() => {});
      await quotaStore.increment(userKey, -1).catch(() => {});
      return { allowed: false, status: 429, code: 'daily-global-limit', message: MESSAGES.globalLimit, retryAfterSeconds };
    }
    return { allowed: true, remaining: Math.max(0, limits.perUser - userCount), limit: limits.perUser };
  } catch {
    // A usage store outage must never turn into unmetered public spend.
    return { allowed: false, status: 503, code: 'quota-store-unavailable', message: MESSAGES.publicUnavailable };
  }
}

// Convenience for callers and tests that want both phases at once.
export async function decideGenerationAccess(options = {}) {
  const access = checkGenerationAccess(options);
  if (!access.allowed || !access.metered) return access.allowed ? { ...access, counted: false } : access;
  const quota = await consumeGenerationQuota(options);
  return quota.allowed ? { ...access, ...quota, counted: true } : quota;
}

// Read counters without extending their lifetime. Never return account keys.
export async function usageSnapshot(env, user, now=Date.now(), fetchImpl=globalThis.fetch) {
  const credentials=redisCredentials(env);
  if(!credentials || !user) throw Error('Usage unavailable');
  const day=utcDay(now);
  const res=await fetchImpl(credentials.url.replace(/\/+$/,'')+'/',{
    method:'POST',headers:{Authorization:'Bearer '+credentials.token,'Content-Type':'application/json'},
    body:JSON.stringify(['MGET','mm:usage:'+day+':user:'+user,'mm:usage:'+day+':global']),
    signal:AbortSignal.timeout(3500)
  });
  if(!res.ok) throw Error('Usage unavailable');
  const {result}=await res.json();
  if(!Array.isArray(result)||result.length!==2||!result.every(x=>x===null||/^\d+$/.test(String(x)))) throw Error('Invalid counters');
  const {perUser,global}=publicLimits(env);
  return {remaining:Math.max(0,perUser-Number(result[0])),sharedRemaining:Math.max(0,global-Number(result[1])),sharedAvailable:Number(result[1])<global,resetAt:Date.parse(day+'T00:00:00Z')+86400000};
}

// Only restore the personal allowance. Shared provider spend is never refunded.
export async function runMetered(run,store,user,now){
  let restored=false;
  const restore=async()=>{
    if(restored)return;
    restored=true;
    try{await store.increment('mm:usage:'+utcDay(now)+':user:'+user,-1)}
    catch{console.warn('Personal run credit unavailable')}
  };
  let result;
  try{result=await run()}catch(error){await restore();throw error}
  const meta=result?.meta;
  if(meta?.providerStatus==='failed'||meta?.aiStatus==='failed'||meta?.failureReason||meta?.status==='failed')await restore();
  return result;
}
