// R57 generator: AI draft adapter (Edge side only). OFF until the owner approves: GIVEMITZ_GENERATOR_AI_ENABLED must be
// 'true' AND a provider URL and key must be set as Edge secrets. No key is in code, in the client or in any response.
// The model never touches the database: its output is only a candidate blueprint that passes validateBlueprintShape()
// here, then the client's full validator, plan limits and the normal create path with server permissions.
export const AI_FLAG = 'GIVEMITZ_GENERATOR_AI_ENABLED';
const BLUEPRINT_KEYS = new Set(['schema','source','templateId','name','description','occasion','audience','orgKind','theme','palette','competition','groupWord',
  'groups','goal','personalGoal','days','tasks','reporting','levels','boxes','daily','doubleHours','prizes','rules','messages','flyers','certificate','notes','modules']);
const TASK_KINDS = new Set(['tehillim','torah','good-deed','volunteer','quiz','group','event','custom']);
const COMPETITION = new Set(['none','group','personal','both']);
const PLAIN_BAD = /[<>]|https?:|www\.|javascript:|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** True only when the owner switched the adapter on AND both secrets exist (values are never returned). */
export function aiDraftEnabled(env) {
  const get = (k) => (typeof env?.get === 'function' ? env.get(k) : env?.[k]);
  return get(AI_FLAG) === 'true' && !!get('GIVEMITZ_GENERATOR_AI_URL') && !!get('GIVEMITZ_GENERATOR_AI_KEY');
}

/** Structural check shared with the client validator (src/features/generator/validate.ts adds every product limit). */
export function validateBlueprintShape(bp) {
  const errors = [];
  if (!bp || typeof bp !== 'object' || Array.isArray(bp)) return ['not_object'];
  let text;
  try { text = JSON.stringify(bp) } catch { return ['not_json'] }
  if (new TextEncoder().encode(text).length > 48000) errors.push('too_large');
  if (PLAIN_BAD.test(text)) errors.push('not_plain_text');
  if (bp.schema !== 1) errors.push('schema');
  for (const k of Object.keys(bp)) if (!BLUEPRINT_KEYS.has(k)) errors.push('key:' + k);
  if (typeof bp.name !== 'string' || bp.name.trim().length < 3 || bp.name.length > 100) errors.push('name');
  if (!COMPETITION.has(bp.competition)) errors.push('competition');
  if (!Number.isSafeInteger(bp.days) || bp.days < 1 || bp.days > 30) errors.push('days');
  if (!Array.isArray(bp.tasks) || bp.tasks.length < 1 || bp.tasks.length > 12) errors.push('tasks');
  else bp.tasks.forEach((t, i) => {
    if (!t || typeof t !== 'object' || !TASK_KINDS.has(t.kind) || typeof t.title !== 'string' || !t.title.trim() || t.title.length > 120
      || !Number.isSafeInteger(t.points) || t.points < 0 || t.points > 1000 || !['once','daily','unlimited'].includes(t.repeat) || !['auto','manual'].includes(t.approval))
      errors.push('task:' + i);
  });
  if (!Array.isArray(bp.groups) || bp.groups.length > 40) errors.push('groups');
  if ((bp.competition === 'group' || bp.competition === 'both') && (!Array.isArray(bp.groups) || bp.groups.length < 2)) errors.push('groups_needed');
  return errors;
}

/**
 * Ask the configured provider for a draft. Server-side only; the prompt is the manager's own text (≤ 600 chars) and
 * carries nothing else (no campaign data, no participant data). Returns {blueprint} or throws {code}.
 */
export async function requestAiDraft({ prompt, env, fetchImpl = fetch }) {
  if (!aiDraftEnabled(env)) throw { code: 'MODULE_LOCKED' };
  if (typeof prompt !== 'string' || prompt.trim().length < 4 || prompt.length > 600) throw { code: 'INVALID_INPUT' };
  const get = (k) => (typeof env?.get === 'function' ? env.get(k) : env?.[k]);
  const res = await fetchImpl(get('GIVEMITZ_GENERATOR_AI_URL'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${get('GIVEMITZ_GENERATOR_AI_KEY')}` },
    body: JSON.stringify({ task: 'givemitz-campaign-blueprint-v1', prompt: prompt.trim() }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw { code: 'UNAVAILABLE' };
  let out;
  try { out = await res.json() } catch { throw { code: 'INVALID_AI_OUTPUT' } }
  const bp = out && typeof out === 'object' ? { ...out.blueprint, source: 'ai' } : null;
  if (!bp || validateBlueprintShape(bp).length) throw { code: 'INVALID_AI_OUTPUT' };
  return { blueprint: bp };
}
