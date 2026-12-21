// מבחן עומס 1: 2,000 משתתפים מצטרפים, מדווחים ומאושרים בקמפיין אחד, דרך פונקציות ה-SQL האמיתיות
// שהשרת קורא להן (campaign-api): gm_enroll_idempotent, gm_submit, gm_participant_progress, gm_approve.
// שימוש: node scripts/load/join-report-approve.mjs [משתתפים=2000] [מקביליות=20]
import { localPool, runConcurrent, summary, printTable, topStatements, resetStatements, seedCampaign, sha, uuid } from './lib.mjs'

const N = Number(process.argv[2] ?? 2000), C = Number(process.argv[3] ?? 20)
const pool = localPool(C + 2)
const s = await seedCampaign(pool, { groups: 4 })
const people = Array.from({ length: N }, (_, i) => ({ alias: `משתתף ${i + 1}`, group: s.gids[i % s.gids.length], req: sha('req' + uuid()), cred: sha('cred' + uuid()), rec: sha('rec' + uuid()) }))
const rows = []
await resetStatements(pool)

const join = await runConcurrent(people.map((p) => async () => {
  const r = await pool.query(`select public.gm_enroll_idempotent($1,$2,$3,$4,$5,$6,$7) r`, [s.camp, s.run, p.alias, p.group, p.req, sha(p.cred), sha(p.rec)])
  p.pid = r.rows[0].r.profile_id
}), C)
rows.push(summary('הצטרפות (gm_enroll_idempotent)', join))

const joined = people.filter((p) => p.pid)
const submit = await runConcurrent(joined.map((p) => async () => {
  const r = await pool.query(`select public.gm_submit($1,$2,$3,$4,$5,$6,1,'{"quantity":1}'::jsonb) r`, [s.camp, s.run, s.mission, p.pid, sha(p.cred), uuid()])
  p.sub = r.rows[0].r?.submission_id ?? r.rows[0].r?.id ?? r.rows[0].r
}), C)
rows.push(summary('דיווח (gm_submit)', submit))

const progress = await runConcurrent(joined.map((p) => async () => {
  await pool.query(`select public.gm_participant_progress($1,$2,$3) r`, [s.run, p.pid, sha(p.cred)])
}), C)
rows.push(summary('מסך המשתתף (gm_participant_progress)', progress))

// המנהל מאשר: אחד אחד (כמו לחיצה על "אישור"), ב-4 חלונות במקביל
const subs = (await pool.query(`select id from public.submissions where campaign_id=$1 and status='PENDING' order by created_at`, [s.camp])).rows.map((r) => r.id)
const approve = await runConcurrent(subs.map((id) => async () => { await pool.query(`select public.gm_approve($1,$2)`, [s.owner, id]) }), 4)
rows.push(summary('אישור דיווח (gm_approve, 4 חלונות)', approve))

const totals = (await pool.query(`select (select count(*) from public.participant_profiles where campaign_id=$1) profiles,
  (select count(*) from public.submissions where campaign_id=$1 and status='APPROVED') approved,
  (select coalesce(sum(amount),0) from public.score_ledger where campaign_id=$1) points`, [s.camp])).rows[0]

console.log(`\n## הצטרפות, דיווח ואישור: ${N} משתתפים, מקביליות ${C}\n`)
printTable(rows)
console.log(`\nבמסד: ${totals.profiles} פרופילים, ${totals.approved} דיווחים מאושרים, ${totals.points} נקודות.`)
console.log('\nשאילתות כבדות (pg_stat_statements, לפי זמן כולל):')
for (const q of await topStatements(pool, 10)) console.log(`- ${q.calls} קריאות, ממוצע ${q.mean_ms} מ"ש, מקסימום ${q.max_ms}: ${q.q}`)
if (process.env.LOAD_JSON) (await import('node:fs')).writeFileSync(process.env.LOAD_JSON, JSON.stringify({ N, C, rows, totals }, null, 1))
await pool.end()
