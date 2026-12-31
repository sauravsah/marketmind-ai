import test from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { handleWorkerRequest, resetStreamRateLimitsForTests } from '../server/worker.mjs';
import { resetFirebaseCertificateCache } from '../server/firebase-auth.mjs';
import {
  accessMode,
  checkGenerationAccess,
  consumeGenerationQuota,
  createMemoryQuotaStore,
  createRedisQuotaStore,
  decideGenerationAccess,
  publicAccessSummary,
  publicLimits,
  quotaStoreFor,
  resetUsageLimitsForTests,
  secondsUntilUtcMidnight,
} from '../server/usage-limits.mjs';

const projectId = 'public-mode-test';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'public-key', alg: 'RS256', use: 'sig' }] };
const originalFetch = globalThis.fetch;
const approved = {BETA_ACCESS_MODE:'public',PUBLIC_GENERATION_ENABLED:'true',AI_API_KEY:'synthetic-ai',SEARCH_API_KEY:'synthetic-search'};
const redis = {UPSTASH_REDIS_REST_URL:'https://quota.example.invalid',UPSTASH_REDIS_REST_TOKEN:'synthetic-quota'};
const counters=new Map();
function fakeDurableStore() {
  return {...createMemoryQuotaStore(), durable:true};
}
globalThis.fetch = async (url,init) => {
  if (String(url).startsWith('https://www.googleapis.com/service_accounts/')) return Response.json(jwks);
  if(String(url)==='https://quota.example.invalid/pipeline'){
    const [[command,key,delta]]=JSON.parse(init?.body||'[]');
    const value=(counters.get(key)||0)+(command==='DECRBY'?-1:1)*Number(delta);counters.set(key,value);
    return Response.json([{result:value},{result:1}]);
  }
  if(String(url)==='https://google.serper.dev/search')return Response.json({organic:[]});
  throw new Error(`Unexpected network request: ${url}`);
};
test.after(() => { globalThis.fetch = originalFetch; });

function token(sub, email) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({ alg: 'RS256', kid: 'public-key' })}.${encode({ aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub, email, email_verified: true, iat: now, exp: now + 3600 })}`;
  const signer = createSign('RSA-SHA256'); signer.update(input); signer.end();
  return `${input}.${signer.sign(privateKey).toString('base64url')}`;
}

function streamCall(sub, email, env, body = '{"context":null}') {
  return handleWorkerRequest(
    new Request('https://test.invalid/api/research/stream', { method: 'POST', headers: { Authorization: `Bearer ${token(sub, email)}` }, body }),
    { FIREBASE_PROJECT_ID: projectId, ...env },
  );
}

function resetAll() {
  resetStreamRateLimitsForTests();
  resetFirebaseCertificateCache();
  resetUsageLimitsForTests();
}

test('invite-only is the default mode and public must be explicit', () => {
  assert.equal(accessMode({}), 'invite-only');
  assert.equal(accessMode({ BETA_ACCESS_MODE: 'Public ' }), 'public');
  assert.equal(accessMode({ BETA_ACCESS_MODE: 'open' }), 'invite-only');
});

test('public limits default to conservative caps and accept env overrides', () => {
  assert.deepEqual(publicLimits({}), { perUser: 12, global: 150 });
  assert.deepEqual(publicLimits({ PUBLIC_DAILY_USER_LIMIT: '3', PUBLIC_DAILY_GLOBAL_LIMIT: '40' }), { perUser: 3, global: 40 });
  assert.deepEqual(publicLimits({ PUBLIC_DAILY_USER_LIMIT: 'lots', PUBLIC_DAILY_GLOBAL_LIMIT: '-5' }), { perUser: 12, global: 150 });
});

test('public access summary never exposes the allowlist or store details', () => {
  const summary = publicAccessSummary({ BETA_ACCESS_MODE: 'public', BETA_ALLOWED_EMAILS: 'owner@example.com', UPSTASH_REDIS_REST_TOKEN: 'secret-token', PUBLIC_DAILY_USER_LIMIT: '5' });
  assert.deepEqual(summary, { mode: 'public', generationEnabled: false, dailyLimit: 5 });
  assert.doesNotMatch(JSON.stringify(summary), /owner@|secret-token/);
  assert.deepEqual(publicAccessSummary({}), { mode: 'invite-only', generationEnabled: true });
});

test('kill switch blocks everyone, including allowlisted accounts', () => {
  const decision = checkGenerationAccess({ email: 'owner@example.com', env: { GENERATION_DISABLED: 'true', BETA_ALLOWED_EMAILS: 'owner@example.com', BETA_ACCESS_MODE: 'public' } });
  assert.equal(decision.allowed, false);
  assert.equal(decision.status, 503);
});

test('public generation requires explicit approval, exact provider and durable caps even for allowlisted users', async () => {
  const store = fakeDurableStore(), email='owner@example.com';
  const limits={PUBLIC_DAILY_USER_LIMIT:'1',PUBLIC_DAILY_GLOBAL_LIMIT:'1',BETA_ALLOWED_EMAILS:email};
  for(const env of [{BETA_ACCESS_MODE:'public'}, {...approved,AI_API_KEY:''},{...approved,AI_PROVIDER:'gemini-native'},{...approved,AI_BASE_URL:'https://different.example.invalid/v1'}]) {
    assert.equal(checkGenerationAccess({email,env:{...limits,...env},store}).code,'public-not-enabled');
  }
  assert.equal(checkGenerationAccess({email,env:{...approved,...limits,PUBLIC_ALLOW_MEMORY_QUOTA:'true'},store:createMemoryQuotaStore()}).code,'quota-store-missing');
  const env={...approved,...limits};
  assert.equal((await decideGenerationAccess({email,uidKey:'owner',env,store})).allowed,true);
  assert.equal((await decideGenerationAccess({email,uidKey:'owner',env,store})).code,'daily-user-limit');
  assert.equal(publicAccessSummary({...approved,...redis}).generationEnabled,true);
  assert.equal(publicAccessSummary({...approved,...redis,PUBLIC_DAILY_GLOBAL_LIMIT:'0'}).generationEnabled,false);
});

test('public users get exactly the per-user daily limit, then a 429 until UTC midnight', async () => {
  const store = fakeDurableStore();
  const env = { ...approved, PUBLIC_DAILY_USER_LIMIT: '3', PUBLIC_DAILY_GLOBAL_LIMIT: '100' };
  const now = Date.parse('2026-12-16T22:00:00.000Z');
  for (let index = 0; index < 3; index += 1) assert.equal((await decideGenerationAccess({ email: 'a@example.com', uidKey: 'a', env, store, now })).allowed, true);
  const blocked = await decideGenerationAccess({ email: 'a@example.com', uidKey: 'a', env, store, now });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.code, 'daily-user-limit');
  assert.equal(blocked.retryAfterSeconds, 2 * 60 * 60);
  // Another user is unaffected, and the next UTC day starts fresh.
  assert.equal((await decideGenerationAccess({ email: 'b@example.com', uidKey: 'b', env, store, now })).allowed, true);
  assert.equal((await decideGenerationAccess({ email: 'a@example.com', uidKey: 'a', env, store, now: now + 3 * 60 * 60 * 1000 })).allowed, true);
});

test('the global cap stops all public users and does not burn their personal allowance', async () => {
  const store = fakeDurableStore();
  const env = { ...approved, PUBLIC_DAILY_USER_LIMIT: '5', PUBLIC_DAILY_GLOBAL_LIMIT: '2' };
  assert.equal((await decideGenerationAccess({ email: 'a@example.com', uidKey: 'a', env, store })).allowed, true);
  assert.equal((await decideGenerationAccess({ email: 'b@example.com', uidKey: 'b', env, store })).allowed, true);
  const blocked = await decideGenerationAccess({ email: 'c@example.com', uidKey: 'c', env, store });
  assert.equal(blocked.code, 'daily-global-limit');
  assert.equal(blocked.status, 429);
});

test('a zero cap closes public generation', () => {
  const store = createMemoryQuotaStore();
  const decision = checkGenerationAccess({ email: 'a@example.com', env: { ...approved, PUBLIC_DAILY_GLOBAL_LIMIT: '0' }, store });
  assert.equal(decision.allowed, false);
  assert.equal(decision.code, 'public-closed');
});

test('a failing usage store fails closed instead of allowing unmetered spend', async () => {
  const broken = { durable: true, increment: async () => { throw new Error('down'); } };
  const decision = await consumeGenerationQuota({ email: 'a@example.com', uidKey: 'a', env: { BETA_ACCESS_MODE: 'public' }, store: broken });
  assert.equal(decision.allowed, false);
  assert.equal(decision.status, 503);
});

test('redis store uses the Upstash REST pipeline with INCRBY and a TTL', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return Response.json([{ result: 4 }, { result: 1 }]);
  };
  const store = createRedisQuotaStore({ url: 'https://example.upstash.io', token: 't0ken' }, fakeFetch);
  assert.equal(await store.increment('k', 1), 4);
  assert.equal(calls[0].url, 'https://example.upstash.io/pipeline');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t0ken');
  const commands = JSON.parse(calls[0].init.body);
  assert.deepEqual(commands[0], ['INCRBY', 'k', '1']);
  assert.equal(commands[1][0], 'EXPIRE');
  await assert.rejects(createRedisQuotaStore({ url: 'https://x', token: 't' }, async () => new Response('no', { status: 500 })).increment('k'));
});

test('quotaStoreFor picks Redis only when both URL and token are set (Upstash or Vercel KV names)', () => {
  assert.equal(quotaStoreFor({}).durable, false);
  assert.equal(quotaStoreFor({ UPSTASH_REDIS_REST_URL: 'https://a.upstash.io' }).durable, false);
  assert.equal(quotaStoreFor({ UPSTASH_REDIS_REST_URL: 'https://a.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' }).durable, true);
  assert.equal(quotaStoreFor({ KV_REST_API_URL: 'https://a.upstash.io', KV_REST_API_TOKEN: 't' }).durable, true);
  assert.equal(quotaStoreFor({ KV_REST_API_URL: 'http://insecure', KV_REST_API_TOKEN: 't' }).durable, false);
});

test('secondsUntilUtcMidnight counts to the next UTC day', () => {
  assert.equal(secondsUntilUtcMidnight(Date.parse('2026-12-16T23:59:00.000Z')), 60);
});

test('worker: public mode meters strangers end to end and answers with Retry-After', async () => {
  resetAll();
  const env = { ...approved, ...redis, PUBLIC_DAILY_USER_LIMIT: '2', PUBLIC_DAILY_GLOBAL_LIMIT: '50' };
  // A request with no strategy context is rejected before it is counted.
  const invalid = await streamCall('meter-user', 'meter@example.com', env, '{}');
  assert.equal(invalid.status, 400);
  const body = JSON.stringify({ context: { strategy: { idea: '' } } });
  for (let index = 0; index < 2; index += 1) {
    const ok = await streamCall('meter-user', 'meter@example.com', env, body);
    assert.equal(ok.status, 200);
    await ok.text();
  }
  const limited = await streamCall('meter-user', 'meter@example.com', env, body);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const payload = await limited.json();
  assert.equal(payload.code, 'daily-user-limit');
  assert.match(payload.error, /2 free research and generation runs/);
});

test('worker: public runtime config reports access mode without secrets', async () => {
  const response = await handleWorkerRequest(new Request('https://test.invalid/api/public-runtime-config'), { BETA_ACCESS_MODE: 'public', BETA_ALLOWED_EMAILS: 'owner@example.com', AI_API_KEY: 'sk-test' });
  const payload = await response.json();
  assert.equal(payload.access.mode, 'public');
  assert.doesNotMatch(JSON.stringify(payload), /owner@example.com|sk-test/);
});

test('worker: feedback and access-request routes are rate limited per account', async () => {
  resetAll();
  const env = { FIREBASE_PROJECT_ID: projectId };
  const send = () => handleWorkerRequest(new Request('https://test.invalid/api/feedback', { method: 'POST', headers: { Authorization: `Bearer ${token('fb-user', 'fb@example.com')}` }, body: JSON.stringify({ category: 'bug', message: 'Something broke here' }) }), env);
  for (let index = 0; index < 10; index += 1) assert.equal((await send()).status, 201);
  const limited = await send();
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));
  const request = () => handleWorkerRequest(new Request('https://test.invalid/api/access-request', { method: 'POST', headers: { Authorization: `Bearer ${token('ar-user', 'ar@example.com')}` } }), env);
  for (let index = 0; index < 5; index += 1) assert.equal((await request()).status, 201);
  assert.equal((await request()).status, 429);
});

test('deployment previews stay non-spending before counters even with activation flags, provider config, and an allowlist', async () => {
  for (const marker of [{VERCEL_ENV:'preview'},{VERCEL_TARGET_ENV:'preview'}]) {
    for (const mode of ['public','invite-only']) {
      const env={...approved,...redis,...marker,BETA_ACCESS_MODE:mode,BETA_ALLOWED_EMAILS:'preview@example.com',PREVIEW_GENERATION_ENABLED:'true'};
      assert.equal(publicAccessSummary(env).generationEnabled,false);
      assert.equal(checkGenerationAccess({email:'preview@example.com',env}).code,'preview-generation-disabled');
      const result=await streamCall('preview-user','preview@example.com',env,'{"context":{"strategy":{"idea":"test"}}}');
      assert.equal(result.status,503);
      assert.equal((await result.json()).code,'preview-generation-disabled');
    }
  }
});

test('production invite-only decisions are unchanged by the preview lock', () => {
  const env={VERCEL_ENV:'production',VERCEL_TARGET_ENV:'production',BETA_ALLOWED_EMAILS:'owner@example.com'};
  assert.equal(publicAccessSummary(env).generationEnabled,true);
  assert.deepEqual(checkGenerationAccess({email:'owner@example.com',env}),{allowed:true,metered:false,reason:'allowlisted'});
});

test('public generation stops on invalid Redis counts or missing expiry confirmation', async () => {
  for (const response of [[{result:null},{result:1}], [{result:0},{result:1}], [{result:1}], [{result:1},{error:'expired'}], [{result:1},{result:0}]]) {
    const store = createRedisQuotaStore({url:'https://quota.example.invalid',token:'fixture'}, async () => Response.json(response));
    const decision = await decideGenerationAccess({email:'qa@example.invalid',env:approved,store});
    assert.equal(decision.status,503);
    assert.equal(decision.code,'quota-store-unavailable');
  }
});

test('insufficient compact research stops downstream routes before daily quota is consumed', async () => {
  resetAll();
  const before = [...counters.entries()];
  const context = {research:{meta:{synthesisScope:'compact-research'},audienceSignals:[]}};
  for (const stage of ['audience','opportunities','campaign']) {
    const request = new Request('https://test.invalid/api/'+stage+'/stream', {
      method:'POST', headers:{Authorization:'Bearer '+token('coffee-test','qa@example.invalid')},
      body:JSON.stringify({context}),
    });
    const result = await handleWorkerRequest(request,{FIREBASE_PROJECT_ID:projectId,...approved,...redis});
    assert.equal(result.status,422);
    assert.equal((await result.json()).code,'research-needs-review');
  }
  assert.deepEqual([...counters.entries()],before);
});
