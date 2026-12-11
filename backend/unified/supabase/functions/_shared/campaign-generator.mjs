// R57 campaign-api actions: generator plan, owner templates, advanced duplication, AI draft adapter (off).
// Called by campaign-api/index.ts AFTER the caller's Supabase Auth token was verified; every RPC is owner-checked again in
// the database (R57 functions). Unknown actions return null so the main router continues. Database errors are rethrown
// to the router's own failure() mapping, which never leaks SQL text.
import { aiDraftEnabled, requestAiDraft } from './generator-ai.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid = (x) => (typeof x === 'string' && UUID_RE.test(x) ? x.toLowerCase() : null);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
const COMPONENTS = ['tasks','groups','points','rules','levels','goals','automations','boxes','gamification','prizes','shop','design','flyers','messages'];
export const GENERATOR_ACTIONS = ['generator-capabilities','generator-ai-draft','plan-read','plan-save','template-list','template-get','template-save',
  'template-delete','template-from-campaign','duplicate-preview','duplicate-campaign'];

const bad = () => ({ status: 400, body: { code: 'INVALID_INPUT' } });
const locked = () => ({ status: 409, body: { code: 'MODULE_LOCKED' } });

async function call(rpc, fn, args) {
  const { data, error } = await rpc(fn, args);
  if (error) {
    const code = error.code;
    // The candidate is not applied on this database: the feature is unavailable, never a success.
    if (code === 'PGRST202' || code === '42883') return { locked: true };
    // Staff / participants are never copied (no permission path): an explicit request is refused.
    if (code === '0A000') return { refused: true };
    throw error;
  }
  return { data };
}

/** @returns {Promise<null|{status:number, body:unknown}>} */
export async function generatorAction(b, userId, rpc, env, fetchImpl) {
  if (!isObj(b) || !GENERATOR_ACTIONS.includes(b.action)) return null;
  const owner = uuid(userId);
  if (!owner) return { status: 401, body: { code: 'UNAUTHENTICATED' } };
  const r = async (fn, args, check) => {
    const x = await call(rpc, fn, args);
    if (x.locked) return locked();
    if (x.refused) return { status: 409, body: { code: 'CONFLICT' } };
    if (!check(x.data)) throw new Error('Invalid R57 acknowledgment');
    return { status: 200, body: x.data };
  };
  switch (b.action) {
    case 'generator-capabilities': {
      const x = await call(rpc, 'gm_r57_capabilities', {});
      // ai is decided here, on the Edge, by the owner's flag; the database never sees a provider.
      if (x.locked || !isObj(x.data)) return { status: 200, body: { plan: false, templates: false, duplicate: false, ai: false } };
      return { status: 200, body: { plan: x.data.plan === true, templates: x.data.templates === true, duplicate: x.data.duplicate === true,
        template_limit: Number.isSafeInteger(x.data.template_limit) ? x.data.template_limit : 50, ai: aiDraftEnabled(env) } };
    }
    case 'generator-ai-draft': {
      if (!aiDraftEnabled(env)) return locked();
      try { return { status: 200, body: await requestAiDraft({ prompt: b.prompt, env, fetchImpl }) } } catch (e) {
        const code = e?.code === 'INVALID_INPUT' ? 'INVALID_INPUT' : e?.code === 'MODULE_LOCKED' ? 'MODULE_LOCKED' : 'UNAVAILABLE';
        return { status: code === 'INVALID_INPUT' ? 400 : code === 'MODULE_LOCKED' ? 409 : 503, body: { code } };
      }
    }
    case 'plan-read': {
      const c = uuid(b.campaign_id); if (!c) return bad();
      return r('gm_r57_plan', { p_owner: owner, p_campaign: c, p_action: 'read', p_version: 0, p_plan: null },
        (d) => isObj(d) && d.campaign_id === c && Number.isSafeInteger(d.version) && (d.plan === null || isObj(d.plan)));
    }
    case 'plan-save': {
      const c = uuid(b.campaign_id), v = b.expected_version;
      if (!c || !Number.isSafeInteger(v) || v < 0 || v > 2147483645 || !isObj(b.plan) || b.plan.schema !== 1 || bytes(b.plan) > 15000) return bad();
      return r('gm_r57_plan', { p_owner: owner, p_campaign: c, p_action: 'save', p_version: v, p_plan: b.plan },
        (d) => isObj(d) && d.campaign_id === c && Number.isSafeInteger(d.version) && typeof d.changed === 'boolean' && typeof d.double_hours === 'string');
    }
    case 'template-list':
      return r('gm_r57_template_list', { p_owner: owner }, (d) => isObj(d) && Array.isArray(d.templates) && d.templates.length <= 50);
    case 'template-get': {
      const id = uuid(b.template_id); if (!id) return bad();
      return r('gm_r57_template_get', { p_owner: owner, p_id: id }, (d) => isObj(d) && d.id === id && isObj(d.blueprint) && Number.isSafeInteger(d.version));
    }
    case 'template-save': {
      const id = uuid(b.template_id), v = b.expected_version;
      if (!id || !Number.isSafeInteger(v) || v < 0 || v > 2147483645 || typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 60
        || (b.description != null && (typeof b.description !== 'string' || b.description.length > 300)) || !isObj(b.blueprint) || bytes(b.blueprint) > 15000) return bad();
      return r('gm_r57_template_save', { p_owner: owner, p_id: id, p_version: v, p_name: b.name.trim(), p_description: (b.description ?? '').trim(), p_blueprint: b.blueprint, p_kind: 'generator' },
        (d) => isObj(d) && d.id === id && Number.isSafeInteger(d.version) && typeof d.changed === 'boolean');
    }
    case 'template-delete': {
      const id = uuid(b.template_id), v = b.expected_version; if (!id || !Number.isSafeInteger(v) || v < 1) return bad();
      return r('gm_r57_template_delete', { p_owner: owner, p_id: id, p_version: v }, (d) => isObj(d) && d.id === id && typeof d.deleted === 'boolean');
    }
    case 'template-from-campaign': {
      const c = uuid(b.campaign_id), id = uuid(b.template_id);
      if (!c || !id || typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 60) return bad();
      return r('gm_r57_template_from_campaign', { p_owner: owner, p_campaign: c, p_id: id, p_name: b.name.trim() },
        (d) => isObj(d) && d.id === id && Number.isSafeInteger(d.version));
    }
    case 'duplicate-preview': {
      const c = uuid(b.campaign_id); if (!c) return bad();
      return r('gm_r57_duplicate_preview', { p_owner: owner, p_source: c }, (d) => isObj(d) && d.campaign_id === c && isObj(d.components));
    }
    case 'duplicate-campaign': {
      const c = uuid(b.campaign_id), req = uuid(b.client_request_id), o = b.options;
      if (!c || !req || !isObj(o) || bytes(o) > 2000) return bad();
      const comp = o.components ?? {};
      if (!isObj(comp) || Object.entries(comp).some(([k, v]) => !COMPONENTS.includes(k) || typeof v !== 'boolean')) return bad();
      if (o.name != null && (typeof o.name !== 'string' || o.name.trim().length < 3 || o.name.length > 100)) return bad();
      if (o.start != null && o.start !== 'now' && !/^\d{4}-\d{2}-\d{2}$/.test(o.start)) return bad();
      // Only these keys are forwarded: never a staff / participants flag from the browser.
      const options = { components: comp, ...(o.name != null ? { name: o.name.trim() } : {}), ...(o.start != null ? { start: o.start } : {}) };
      return r('gm_r57_duplicate_campaign', { p_owner: owner, p_source: c, p_request: req, p_options: options },
        (d) => isObj(d) && uuid(d.campaign_id) && typeof d.replayed === 'boolean');
    }
  }
  return null;
}
