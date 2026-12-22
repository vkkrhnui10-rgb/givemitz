// מבחני עומס מקומיים: חיבור, מדידה וסיכום. רץ רק מול Postgres מקומי (127.0.0.1, localhost או socket).
// התלות היחידה היא `pg` (התקנה בלי שמירה: npm i --no-save pg@8), כמו ב-backend/unified/tests/integration.
import { createHash, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { isLocalHost, pct } from './stats.mjs'
export { pct }

let pg
try { pg = (await import('pg')).default } catch { console.error('חסר pg. התקינו בלי שמירה: npm i --no-save pg@8'); process.exit(2) }

export function localPool(max = 20) {
  const host = process.env.PGHOST ?? '127.0.0.1'
  if (!isLocalHost(host)) { console.error(`מסרב: PGHOST=${host} אינו מקומי. מבחני העומס רצים רק על מסד זמני (scripts/load/db.sh).`); process.exit(2) }
  const database = process.env.PGDATABASE ?? 'gm_chain'
  return new pg.Pool({ host, port: Number(process.env.PGPORT ?? 54398), user: process.env.PGUSER ?? 'postgres', database, max })
}

export const sha = (s) => createHash('sha256').update(s).digest('hex')
export const uuid = () => randomUUID()

/** מריץ jobs עם מקביליות קבועה, ומודד כל קריאה. מחזיר זמנים במילישניות ושגיאות לפי קוד. */
export async function runConcurrent(jobs, concurrency) {
  const times = []; const errors = {}; let i = 0
  const t0 = performance.now()
  async function worker() {
    while (i < jobs.length) {
      const job = jobs[i++]
      const s = performance.now()
      try { await job() } catch (e) { const k = `${e.code ?? 'ERR'} ${String(e.message).slice(0, 60)}`; errors[k] = (errors[k] ?? 0) + 1 }
      times.push(performance.now() - s)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker))
  return { times, errors, wallMs: performance.now() - t0 }
}

export function summary(name, r) {
  const f = (x) => (x == null ? '-' : x.toFixed(1))
  return { step: name, calls: r.times.length, p50: f(pct(r.times, 50)), p95: f(pct(r.times, 95)), p99: f(pct(r.times, 99)), max: f(r.times.length ? Math.max(...r.times) : null),
    perSec: r.wallMs ? Math.round((r.times.length / r.wallMs) * 1000) : null, errors: r.errors }
}
export function printTable(rows) {
  console.log('| שלב | קריאות | p50 (מ"ש) | p95 | p99 | מקסימום | לשנייה | שגיאות |')
  console.log('|---|---|---|---|---|---|---|---|')
  for (const r of rows) console.log(`| ${r.step} | ${r.calls} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.max} | ${r.perSec ?? '-'} | ${Object.keys(r.errors).length ? Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join('; ') : '0'} |`)
}

/** השאילתות הכבדות לפי pg_stat_statements (כולל שאילתות בתוך פונקציות). */
export async function topStatements(pool, limit = 12) {
  const { rows } = await pool.query(`select calls, round(total_exec_time::numeric,1) total_ms, round(mean_exec_time::numeric,3) mean_ms,
      round(max_exec_time::numeric,2) max_ms, rows, regexp_replace(left(query,160),'\\s+',' ','g') q
    from pg_stat_statements where query !~* '^(select pg_stat_statements_reset|explain|begin|commit|set |show )'
    order by total_exec_time desc limit $1`, [limit])
  return rows
}
export const resetStatements = (pool) => pool.query('select pg_stat_statements_reset()')

/** בעלים, ארגון, קמפיין חי, ריצה פתוחה ומשימה אחת. */
export async function seedCampaign(pool, { limit = 100000, groups = 2, kind = 'school', verify = 'MANUAL', days = 30 } = {}) {
  const owner = uuid()
  await pool.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [owner, `owner-${owner.slice(0, 8)}@load.test`])
  const org = (await pool.query(`insert into public.organizations(owner_id,display_name) values($1,'עומס') returning id`, [owner]).catch(() => pool.query(`insert into public.organizations(owner_id) values($1) returning id`, [owner]))).rows[0].id
  const slug = 'load-' + owner.slice(0, 8)
  const camp = (await pool.query(`insert into public.campaigns(organization_id,slug,name,org_kind,status,strategy) values($1,$2,'קמפיין עומס',$3,'LIVE',$4) returning id`, [org, slug, kind, groups ? 'competition' : 'together'])).rows[0].id
  const gids = []
  for (let g = 0; g < groups; g++) gids.push((await pool.query(`insert into public.campaign_groups(campaign_id,name) values($1,$2) returning id`, [camp, `קבוצה ${g + 1}`])).rows[0].id)
  const run = (await pool.query(`insert into public.campaign_runs(campaign_id,mode,ends_at,participant_limit) values($1,'LIVE',now()+make_interval(days=>$2),$3) returning id`, [camp, days, limit])).rows[0].id
  const mission = (await pool.query(`insert into public.missions(campaign_id,title,activity_key,points_per_step,entries_per_step,verify_mode) values($1,'מעשה טוב','custom',10,1,$2) returning id`, [camp, verify])).rows[0].id
  return { owner, org, camp, slug, gids, run, mission }
}

/** נפח רקע: קמפיינים אחרים עם משתתפים, דיווחים מאושרים ונקודות, כדי שהטבלאות יהיו בגודל אמיתי
 *  (על טבלה קטנה המתכנן בוחר סריקה מלאה, והתוצאות מטעות). הכנסה ישירה ב-SQL, בלי הפונקציות: זה רק רקע. */
export async function seedBackground(pool, { campaigns = 100, people = 200, reports = 5 } = {}) {
  for (let i = 0; i < campaigns; i++) {
    const s = await seedCampaign(pool, { groups: 0 })
    await approvedReports(pool, s, { people, reports, tickets: 1 })
  }
}

/** משתתפים עם דיווחים מאושרים, נקודות וכרטיסי משימה (reward_ledger), בהכנסה ישירה. מחזיר את מספר הדיווחים. */
export async function approvedReports(pool, s, { people, reports, tickets, daysAgo = 2 }) {
  await pool.query(`update public.missions set entries_per_step=$2 where id=$1`, [s.mission, tickets])
  const snap = JSON.stringify({ step_size: 1, points_per_step: 10, entries_per_step: tickets, impact_unit: 'פעולות', verify_mode: 'MANUAL' })
  await pool.query(`with p as (insert into public.participant_profiles(campaign_id,alias) select $1,'רקע '||k from generate_series(1,$3) k returning id)
    insert into public.participations(run_id,profile_id,campaign_id) select $2,id,$1 from p`, [s.camp, s.run, people])
  const { rowCount } = await pool.query(`insert into public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status,created_at)
    select $1,$2,$3,p.id,gen_random_uuid(),$4::jsonb,1,'APPROVED',now()-make_interval(days=>$6)+make_interval(mins=>r)
    from public.participant_profiles p, generate_series(1,$5) r where p.campaign_id=$1 and p.alias like 'רקע %'`, [s.camp, s.run, s.mission, snap, reports, daysAgo])
  await pool.query(`insert into public.score_ledger(submission_id,campaign_id,run_id,profile_id,amount,created_at) select id,campaign_id,run_id,profile_id,10,created_at from public.submissions where campaign_id=$1 and status='APPROVED' and not exists(select 1 from public.score_ledger l where l.submission_id=submissions.id)`, [s.camp])
  await pool.query(`insert into public.reward_ledger(submission_id,campaign_id,run_id,profile_id,amount,created_at) select id,campaign_id,run_id,profile_id,$2,created_at from public.submissions where campaign_id=$1 and status='APPROVED' and not exists(select 1 from public.reward_ledger l where l.submission_id=submissions.id)`, [s.camp, tickets])
  return rowCount
}

/** קריאה לפונקציית SQL לפי שמות הפרמטרים, כמו supabase-js rpc (לקוד של פונקציות השרת שרץ כאן בלי Edge). */
export function rpcFor(pool) {
  const sigs = new Map()
  async function sig(name) {
    if (sigs.has(name)) return sigs.get(name)
    const r = await pool.query(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [name])
    const args = r.rows.length ? r.rows[0].a.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [n, ...t] = x.split(' '); return { n, t: t.join(' ').replace(/ DEFAULT .*/, '') } }) : null
    sigs.set(name, args); return args
  }
  return async function rpc(name, a) {
    const args = await sig(name)
    if (!args) return { data: null, error: { code: 'PGRST202', message: 'missing' } }
    const used = args.filter((x) => x.n in a)
    const sql = `select public.${name}(${used.map((x, i) => `${x.n} := $${i + 1}::${x.t}`).join(',')}) as r`
    const vals = used.map((x) => { const v = a[x.n]; return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : Array.isArray(v) && x.t.endsWith('[]') ? v : Array.isArray(v) ? JSON.stringify(v) : v })
    try { const r = await pool.query(sql, vals); return { data: r.rows[0].r, error: null } } catch (e) { return { data: null, error: { code: e.code, message: e.message } } }
  }
}
