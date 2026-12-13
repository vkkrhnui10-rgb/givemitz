// R57 Edge module: generator plan / templates / duplication router and the AI draft adapter (off by default).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generatorAction, GENERATOR_ACTIONS } from '../supabase/functions/_shared/campaign-generator.mjs';
import { aiDraftEnabled, requestAiDraft, validateBlueprintShape } from '../supabase/functions/_shared/generator-ai.mjs';

const OWNER = 'c5700000-0000-4000-8000-000000000001';
const CAMP = 'c5700000-0000-4000-8000-0000000000aa';
const REQ = 'c5700000-0000-4000-8000-0000000000bb';
const fakeRpc = (impl) => { const calls = []; const rpc = async (fn, args) => { calls.push({ fn, args }); return impl(fn, args) }; rpc.calls = calls; return rpc };
const bp = { schema: 1, source: 'rules', name: 'מבצע חנוכה', competition: 'group', days: 8, groups: [{ name: 'א', color: 'spark' }, { name: 'ב', color: 'sky' }],
  tasks: [{ kind: 'torah', title: 'חצי שעה לימוד', points: 20, repeat: 'daily', approval: 'auto' }] };

test('unknown actions fall through to the main router', async () => {
  assert.equal(await generatorAction({ action: 'create-campaign' }, OWNER, fakeRpc(() => ({})), {}, fetch), null);
  assert.equal(await generatorAction(null, OWNER, fakeRpc(() => ({})), {}, fetch), null);
  assert.ok(GENERATOR_ACTIONS.includes('duplicate-campaign'));
});

test('campaign-api routes generator actions after the verified caller only', () => {
  const src = readFileSync(new URL('../supabase/functions/campaign-api/index.ts', import.meta.url), 'utf8');
  const at = src.indexOf('generatorAction(b,user.id');
  assert.ok(at > 0 && at > src.indexOf('const user=await callerUser(req);'), 'generator router must run after callerUser');
});

test('duplicate forwards only name/start/components: never staff or participants from the browser', async () => {
  const rpc = fakeRpc(() => ({ data: { campaign_id: CAMP, replayed: false } }));
  const out = await generatorAction({ action: 'duplicate-campaign', campaign_id: CAMP, client_request_id: REQ, options: { name: 'עותק', start: '2027-01-02', components: { tasks: true }, staff: true, participants: true } }, OWNER, rpc, {}, fetch);
  assert.equal(out.status, 200);
  assert.deepEqual(rpc.calls[0], { fn: 'gm_r57_duplicate_campaign', args: { p_owner: OWNER, p_source: CAMP, p_request: REQ, p_options: { components: { tasks: true }, name: 'עותק', start: '2027-01-02' } } });
  for (const o of [{ components: { staff: true } }, { components: { tasks: 'yes' } }, { start: '2.1.2027' }, { name: 'x' }])
    assert.equal((await generatorAction({ action: 'duplicate-campaign', campaign_id: CAMP, client_request_id: REQ, options: o }, OWNER, rpc, {}, fetch)).status, 400);
  assert.equal((await generatorAction({ action: 'duplicate-campaign', campaign_id: 'x', client_request_id: REQ, options: {} }, OWNER, rpc, {}, fetch)).status, 400);
});

test('owner id comes from the verified token, never the body', async () => {
  const rpc = fakeRpc(() => ({ data: { templates: [] } }));
  await generatorAction({ action: 'template-list', p_owner: 'c5700000-0000-4000-8000-000000000009', owner_id: 'c5700000-0000-4000-8000-000000000009' }, OWNER, rpc, {}, fetch);
  assert.equal(rpc.calls[0].args.p_owner, OWNER);
  assert.equal((await generatorAction({ action: 'template-list' }, 'not-a-uuid', rpc, {}, fetch)).status, 401);
});

test('missing candidate = MODULE_LOCKED (never success); refused staff copy = CONFLICT; other errors rethrow', async () => {
  const missing = fakeRpc(() => ({ error: { code: 'PGRST202' } }));
  assert.deepEqual(await generatorAction({ action: 'plan-read', campaign_id: CAMP }, OWNER, missing, {}, fetch), { status: 409, body: { code: 'MODULE_LOCKED' } });
  const caps = await generatorAction({ action: 'generator-capabilities' }, OWNER, missing, {}, fetch);
  assert.deepEqual(caps.body, { plan: false, templates: false, duplicate: false, ai: false });
  const refused = fakeRpc(() => ({ error: { code: '0A000' } }));
  assert.equal((await generatorAction({ action: 'duplicate-campaign', campaign_id: CAMP, client_request_id: REQ, options: {} }, OWNER, refused, {}, fetch)).body.code, 'CONFLICT');
  const forbidden = fakeRpc(() => ({ error: { code: '42501', message: 'Forbidden' } }));
  await assert.rejects(generatorAction({ action: 'duplicate-preview', campaign_id: CAMP }, OWNER, forbidden, {}, fetch), (e) => e.code === '42501');
  const malformed = fakeRpc(() => ({ data: { campaign_id: 'other' } }));
  await assert.rejects(generatorAction({ action: 'duplicate-preview', campaign_id: CAMP }, OWNER, malformed, {}, fetch), /Invalid R57 acknowledgment/);
});

test('plan and template bodies stay under the router request limit', async () => {
  const rpc = fakeRpc(() => ({ data: { campaign_id: CAMP, version: 1, changed: true, double_hours: 'none' } }));
  const big = { schema: 1, notes: ['א'.repeat(9000)] };
  assert.equal((await generatorAction({ action: 'plan-save', campaign_id: CAMP, expected_version: 0, plan: big }, OWNER, rpc, {}, fetch)).status, 400);
  assert.equal((await generatorAction({ action: 'plan-save', campaign_id: CAMP, expected_version: 0, plan: { schema: 2 } }, OWNER, rpc, {}, fetch)).status, 400);
  assert.equal((await generatorAction({ action: 'plan-save', campaign_id: CAMP, expected_version: 0, plan: { schema: 1 } }, OWNER, rpc, {}, fetch)).status, 200);
  assert.equal((await generatorAction({ action: 'template-save', template_id: REQ, expected_version: 0, name: 'x', blueprint: bp }, OWNER, rpc, {}, fetch)).status, 400);
});

test('AI adapter is OFF unless the owner flag AND both secrets exist; it is never reachable while off', async () => {
  assert.equal(aiDraftEnabled({}), false);
  assert.equal(aiDraftEnabled({ GIVEMITZ_GENERATOR_AI_ENABLED: 'true' }), false);
  assert.equal(aiDraftEnabled({ GIVEMITZ_GENERATOR_AI_ENABLED: 'true', GIVEMITZ_GENERATOR_AI_KEY: 'k' }), true); // URL optional: Anthropic default
  assert.equal(aiDraftEnabled({ GIVEMITZ_GENERATOR_AI_ENABLED: 'false', GIVEMITZ_GENERATOR_AI_URL: 'u', GIVEMITZ_GENERATOR_AI_KEY: 'k' }), false);
  let fetched = 0;
  const off = await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע חנוכה' }, OWNER, fakeRpc(() => ({})), {}, async () => { fetched++; return new Response('{}') });
  assert.deepEqual(off, { status: 409, body: { code: 'MODULE_LOCKED' } });
  assert.equal(fetched, 0);
  await assert.rejects(requestAiDraft({ prompt: 'מבצע חנוכה', env: {} }), (e) => e.code === 'MODULE_LOCKED');
});

test('AI output is validated by the shared schema before it leaves the Edge; the key never does', async () => {
  const env = { GIVEMITZ_GENERATOR_AI_ENABLED: 'true', GIVEMITZ_GENERATOR_AI_URL: 'https://provider.invalid/v1', GIVEMITZ_GENERATOR_AI_KEY: 'test-only-not-a-key' };
  let seen;
  const good = async (url, init) => { seen = init; return new Response(JSON.stringify({ blueprint: bp })) };
  const quota = () => fakeRpc((fn) => (fn === 'gm_r57_ai_draft_take' ? { data: { allowed: true, used: 1, limit: 20 } } : {}));
  const out = await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע חנוכה לסניף' }, OWNER, quota(), env, good);
  assert.equal(out.status, 200);
  assert.equal(out.body.blueprint.source, 'ai');
  assert.ok(!JSON.stringify(out).includes('test-only-not-a-key'));
  assert.equal(JSON.parse(seen.body).prompt, 'מבצע חנוכה לסניף');
  const evil = async () => new Response(JSON.stringify({ blueprint: { ...bp, rules: 'לחצו https://evil.example' } }));
  assert.equal((await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע' + ' חנוכה' }, OWNER, quota(), env, evil)).status, 503);
  const extra = async () => new Response(JSON.stringify({ blueprint: { ...bp, sql: 'drop table' } }));
  assert.equal((await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע חנוכה' }, OWNER, quota(), env, extra)).status, 503);
  assert.equal((await generatorAction({ action: 'generator-ai-draft', prompt: 'x' }, OWNER, fakeRpc(() => ({})), env, good)).status, 400);
});

test('AI draft: one unit of the caller\'s daily quota is taken BEFORE any provider call (review P2-R1-13)', async () => {
  const env = { GIVEMITZ_GENERATOR_AI_ENABLED: 'true', GIVEMITZ_GENERATOR_AI_URL: 'https://provider.invalid/v1', GIVEMITZ_GENERATOR_AI_KEY: 'test-only-not-a-key', GIVEMITZ_GENERATOR_AI_DAILY_LIMIT: '3' };
  let fetched = 0; const provider = async () => { fetched++; return new Response(JSON.stringify({ blueprint: bp })) };
  const spent = fakeRpc((fn) => (fn === 'gm_r57_ai_draft_take' ? { data: { allowed: false, used: 3, limit: 3, resets_at: '2026-12-12T00:00:00Z' } } : {}));
  const r = await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע חנוכה' }, OWNER, spent, env, provider);
  assert.equal(r.status, 429); assert.equal(r.body.code, 'QUOTA_EXCEEDED'); assert.equal(fetched, 0);
  assert.deepEqual(spent.calls[0], { fn: 'gm_r57_ai_draft_take', args: { p_actor: OWNER, p_daily_limit: 3 } });
  // without the quota function on the database nothing is called (fail closed)
  const absent = fakeRpc(() => ({ error: { code: 'PGRST202' } }));
  assert.equal((await generatorAction({ action: 'generator-ai-draft', prompt: 'מבצע חנוכה' }, OWNER, absent, env, provider)).status, 409);
  // an invalid prompt costs no quota
  const none = fakeRpc(() => ({}));
  assert.equal((await generatorAction({ action: 'generator-ai-draft', prompt: 'x' }, OWNER, none, env, provider)).status, 400);
  assert.equal(none.calls.length, 0); assert.equal(fetched, 0);
});

test('shape validator: names, tasks, competition and plain text', () => {
  assert.deepEqual(validateBlueprintShape(bp), []);
  assert.ok(validateBlueprintShape({ ...bp, tasks: [] }).includes('tasks'));
  assert.ok(validateBlueprintShape({ ...bp, groups: [{ name: 'א' }] }).includes('groups_needed'));
  assert.ok(validateBlueprintShape({ ...bp, name: '<b>' }).includes('not_plain_text'));
  assert.ok(validateBlueprintShape({ ...bp, tasks: [{ ...bp.tasks[0], points: 99999 }] }).includes('task:0'));
});

test('through campaign-api: unauthenticated generator calls never reach an RPC; authenticated ones get the token owner', async () => {
  const { stripTypeScriptTypes } = await import('node:module');
  const { runInNewContext } = await import('node:vm');
  const { webcrypto } = await import('node:crypto');
  const shopCore = await import('../supabase/functions/_shared/reward-shop.mjs');
  const { finalTicketEntries } = await import('../supabase/functions/_shared/final-ticket-wallet.mjs');
  const src = readFileSync(new URL('../supabase/functions/campaign-api/index.ts', import.meta.url), 'utf8');
  const js = stripTypeScriptTypes(src.replace(/^import .*;$/gm, ''), { mode: 'strip' });
  const origin = 'https://app.example.test', calls = [];
  const env = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fake', GIVEMITZ_ALLOWED_ORIGINS: origin };
  const api = { auth: { getUser: async () => ({ data: { user: { id: OWNER } }, error: null }) }, rpc: async (name, args) => { if (name === 'gm_s46_actor_allowed') return { data: true }; calls.push({ name, args }); return { data: { templates: [] } } } };
  let handle;
  runInNewContext(js, { ...shopCore, finalTicketEntries, generatorAction, Deno: { env: { get: (k) => env[k] }, serve: (h) => (handle = h) }, createClient: () => api, Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, atob, crypto: webcrypto, console, AbortSignal, fetch });
  const bearer = 'Bearer a.' + Buffer.from(JSON.stringify({ sub: OWNER, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url') + '.b';
  const req = (body, auth) => handle(new Request('https://project.supabase.co/functions/v1/campaign-api', { method: 'POST', headers: { origin, 'content-type': 'application/json', ...(auth ? { authorization: bearer } : {}) }, body: JSON.stringify(body) }));
  const anon = await req({ action: 'template-list' }, false);
  assert.equal(anon.status, 401);
  assert.equal(calls.length, 0);
  const ok = await req({ action: 'template-list', p_owner: 'c5700000-0000-4000-8000-000000000009' }, true);
  assert.equal(ok.status, 200);
  assert.deepEqual(calls, [{ name: 'gm_r57_template_list', args: { p_owner: OWNER } }]);
});

test('AI adapter speaks the Anthropic Messages API when no gateway URL is set, and still validates the output', async () => {
  const env = { GIVEMITZ_GENERATOR_AI_ENABLED: 'true', GIVEMITZ_GENERATOR_AI_KEY: 'test-only-not-a-key' };
  const bp = { schema: 1, name: 'מבצע חנוכה', competition: 'none', days: 8, groups: [], tasks: [{ kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'daily', approval: 'auto' }] };
  let seen;
  const f = async (u, init) => { seen = { u, init }; return new Response(JSON.stringify({ content: [{ type: 'text', text: 'הנה:\n' + JSON.stringify(bp) }] })) };
  const r = await requestAiDraft({ prompt: 'מבצע חנוכה לסניף', env, fetchImpl: f });
  assert.equal(r.blueprint.source, 'ai');
  assert.equal(seen.u, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.init.headers['x-api-key'], 'test-only-not-a-key');
  assert.equal(JSON.parse(seen.init.body).model, 'claude-haiku-5-5');
  const bad = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'no json here' }] }));
  await assert.rejects(requestAiDraft({ prompt: 'מבצע חנוכה לסניף', env, fetchImpl: bad }), (e) => e.code === 'INVALID_AI_OUTPUT');
});

test('AI assistant: quota first, only known feature ids and plain text survive, never reachable while off', async () => {
  const env = { GIVEMITZ_GENERATOR_AI_ENABLED: 'true', GIVEMITZ_GENERATOR_AI_KEY: 'test-only-not-a-key' };
  const ok = fakeRpc((fn) => (fn === 'gm_r57_ai_draft_take' ? { data: { allowed: true, used: 1, limit: 20, resets_at: 'x' } } : {}));
  const reply = { reply: 'אפשר להוסיף קופסאות הפתעה.', ideas: ['יום חסד משפחתי', 'x https://evil.example'], features: [{ id: 'boxes', why: 'מוסיף חגיגה' }, { id: 'hack', why: 'לא קיים' }] };
  const f = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(reply) }] }));
  const r = await generatorAction({ action: 'generator-ai-assist', message: 'מה כדאי להוסיף?', draft: { name: 'חנוכה' } }, OWNER, ok, env, f);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.ideas, ['יום חסד משפחתי']);
  assert.deepEqual(r.body.features, [{ id: 'boxes', why: 'מוסיף חגיגה' }]);
  assert.equal(ok.calls[0].fn, 'gm_r57_ai_draft_take');
  let fetched = 0;
  const off = await generatorAction({ action: 'generator-ai-assist', message: 'מה כדאי?' }, OWNER, fakeRpc(() => ({})), {}, async () => { fetched++; return new Response('{}') });
  assert.equal(off.status, 409); assert.equal(fetched, 0);
  const spent = fakeRpc(() => ({ data: { allowed: false, used: 20, limit: 20, resets_at: 'x' } }));
  assert.equal((await generatorAction({ action: 'generator-ai-assist', message: 'מה כדאי?' }, OWNER, spent, env, f)).status, 429);
  assert.equal((await generatorAction({ action: 'generator-ai-assist', message: 'x' }, OWNER, ok, env, f)).status, 400);
});
