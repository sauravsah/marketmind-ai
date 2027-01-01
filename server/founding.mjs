// Only reviewed Firebase registrations can enter this private, ordered roster.
// Never derive rank from a login, client field, analytics hit or request order.
export async function memberKey(uid) {
  if (!uid || typeof uid !== 'string') throw Error('Missing account');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('marketmind:founding:v1:'+uid));
  return Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function roster(value) {
  if (!value) return [];
  const keys = value.split(',');
  if (keys.length>50 || new Set(keys).size!==keys.length || keys.some(k=>!/^[a-f0-9]{64}$/.test(k))) {
    throw Error('Invalid Founding 50 roster');
  }
  return keys;
}

export async function foundingBenefit(env,user) {
  if (!user?.uid || !user.emailVerified || !env.MM_FOUNDING_50) return null;
  let keys;
  try { keys=roster(env.MM_FOUNDING_50); } catch { return null; }
  const index=keys.indexOf(await memberKey(user.uid));
  if(index<0)return null;
  return {number:index+1,discountPercent:50,paidMonths:3,earlyAccess:true,priorityFeedback:true};
}
