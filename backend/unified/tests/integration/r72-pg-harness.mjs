// Run against a DISPOSABLE Postgres only (see README.md here). PGHOST/PGPORT/PGUSER/PGDATABASE override the defaults.
// Integration harness: the real campaign-api live-quiz routes (live-quiz.mjs) against the real R72 SQL on a local, disposable Postgres.
import pg from 'pg'
import { createHash, randomUUID } from 'node:crypto'
export const pool = new pg.Pool({ host: process.env.PGHOST ?? '/tmp/pgq', port: Number(process.env.PGPORT ?? 5499), user: process.env.PGUSER ?? 'postgres', database: process.env.PGDATABASE ?? 'gm', max: 40 })
const sigs = new Map()
async function sig(name) {
  if (sigs.has(name)) return sigs.get(name)
  const r = await pool.query(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [name])
  if (!r.rows.length) return null
  const args = r.rows[0].a.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [n, ...t] = x.split(' '); return { n, t: t.join(' ').replace(/ DEFAULT .*/, '') } })
  sigs.set(name, args); return args
}
export async function rpc(name, a) {
  const args = await sig(name)
  if (!args) return { data: null, error: { code: 'PGRST202', message: 'missing' } }
  const used = args.filter((x) => x.n in a)
  const sql = `select public.${name}(${used.map((x, i) => `${x.n} := $${i + 1}::${x.t}`).join(',')}) as r`
  const vals = used.map((x) => { const v = a[x.n]; return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : Array.isArray(v) && x.t.endsWith('[]') ? v : Array.isArray(v) ? JSON.stringify(v) : v })
  try { const r = await pool.query(sql, vals); return { data: r.rows[0].r, error: null } }
  catch (e) { return { data: null, error: { code: e.code, message: e.message } } }
}
export const tokenHash = async (t) => createHash('sha256').update(t).digest('hex')
export function ctx(env = {}) {
  return { rpc, tokenHash, respond: (d, st) => ({ status: st, body: d }), env: (k) => env[k], fetch: globalThis.fetch }
}
export async function seed(n = 30, { status = 'LIVE' } = {}) {
  const owner = randomUUID(), other = randomUUID()
  await pool.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'o@x.test',now()),($2,'p@x.test',now())`, [owner, other])
  const org = (await pool.query(`insert into public.organizations(owner_id,name) values($1,'Org') returning id`, [owner]).catch(async () => pool.query(`insert into public.organizations(owner_id) values($1) returning id`, [owner]))).rows[0].id
  const slug = 'live-' + randomUUID().slice(0, 8)
  const camp = (await pool.query(`insert into public.campaigns(organization_id,slug,name,org_kind,status) values($1,$2,'Quiz campaign','school',$3) returning id`, [org, slug, status])).rows[0].id
  const g1 = (await pool.query(`insert into public.campaign_groups(campaign_id,name) values($1,'כיתה א') returning id`, [camp])).rows[0].id
  const g2 = (await pool.query(`insert into public.campaign_groups(campaign_id,name) values($1,'כיתה ב') returning id`, [camp])).rows[0].id
  const crun = (await pool.query(`insert into public.campaign_runs(campaign_id,mode,ends_at,participant_limit) values($1,'LIVE',now()+interval '30 days',100000) returning id`, [camp])).rows[0].id
  const players = []
  for (let i = 0; i < n; i++) {
    const pid = (await pool.query(`insert into public.participant_profiles(campaign_id,alias,group_id) values($1,$2,$3) returning id`, [camp, `תלמיד ${i + 1}`, i % 2 ? g1 : g2])).rows[0].id
    const tok = createHash('sha256').update(randomUUID()).digest('hex')
    await pool.query(`insert into public.profile_credentials(profile_id,token_hash,expires_at) values($1,$2,now()+interval '30 days')`, [pid, await tokenHash(tok)])
    await pool.query(`insert into public.participations(run_id,profile_id,campaign_id) values($1,$2,$3)`, [crun, pid, camp])
    players.push({ pid, tok })
  }
  return { owner, other, org, camp, slug, crun, players }
}
