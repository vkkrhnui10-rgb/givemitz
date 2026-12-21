// מבחן עומס 2: הגרלה סופית על מאגר של מיליון משקלים (כרטיסים), דרך הפונקציות האמיתיות:
// gm_r37_raffle_entries (המאגר), gm_raffle_pick_entry (בחירה אחת), gm_r36_final_draw (ההגרלה הסופית של הבעלים, כולל חזרה על אותה בקשה),
// ו-gm_r78_my_tickets (מסך "יש לך X כרטיסים" שכל משתתף פותח, במקביל).
// המאגר שקול: שורה לכל מענק, אף פעם לא שורה לכל כרטיס.
// חצי מהכרטיסים מדיווחים מאושרים (5 דיווחים, כרטיסי משימה) וחצי ממענקי מנהל. LOAD_BACKGROUND=קמפיינים מוסיף נפח רקע (ברירת מחדל 100).
// שימוש: node scripts/load/final-raffle.mjs [משתתפים=10000] [כרטיסים לכל משתתף=100] [מקביליות=20]
import { localPool, runConcurrent, summary, printTable, topStatements, resetStatements, seedCampaign, seedBackground, approvedReports, sha, uuid } from './lib.mjs'
import { performance } from 'node:perf_hooks'

const N = Number(process.argv[2] ?? 10000), T = Number(process.argv[3] ?? 100), C = Number(process.argv[4] ?? 20)
const pool = localPool(C + 2)
const BG = Number(process.env.LOAD_BACKGROUND ?? 100)
if (BG) await seedBackground(pool, { campaigns: BG, people: 400, reports: 5 })
const s = await seedCampaign(pool, { groups: 0 })
const cl = await pool.connect()
const rules = 'חוקי ההגרלה\nFINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS'
try {
  await cl.query('begin')
  // ריצה שהסתיימה לפני דקה (ההגרלה הסופית רק אחרי הסוף)
  await cl.query(`update public.campaign_runs set starts_at=now()-interval '31 days', ends_at=now()-interval '1 minute' where id=$1`, [s.run])
  // מודול ההגרלה נפתח לבד כשיש אישור R27 (gm_effective_campaign_modules), אין דרך אחרת
  await cl.query(`insert into public.gm_campaign_story(campaign_id,rules_text,updated_by) values($1,$2,$3) on conflict(campaign_id) do update set rules_text=excluded.rules_text`, [s.camp, rules, s.owner])
  await cl.query(`insert into public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by) values($1,'פרס',encode(extensions.digest(convert_to($2,'UTF8'),'sha256'),'hex'),$3)`, [s.camp, rules, s.owner])
  await cl.query(`insert into public.gm_r36_final_plans(campaign_id,prizes,approved_by) values($1,'["פרס א","פרס ב","פרס ג"]',$2)`, [s.camp, s.owner])
  await cl.query('commit')
} catch (e) { await cl.query('rollback'); throw e } finally { cl.release() }
// N משתתפים: 5 דיווחים מאושרים לכל אחד (T/10 כרטיסי משימה בכל דיווח), ועוד T/2 כרטיסים ממענקי מנהל
await approvedReports(pool, s, { people: N, reports: 5, tickets: Math.max(1, Math.round(T / 10)) })
await pool.query(`insert into public.profile_credentials(profile_id,token_hash,expires_at) select id, encode(extensions.digest(convert_to('cred'||id::text,'UTF8'),'sha256'),'hex'), now()+interval '1 day' from public.participant_profiles where campaign_id=$1`, [s.camp])
await pool.query(`insert into public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by,created_at)
  select $1,$2,p.id,gen_random_uuid(),$3,'מאגר עומס',$4,now()-interval '1 day' from public.participant_profiles p where p.campaign_id=$1`, [s.camp, s.run, Math.max(1, Math.round(T / 2)), s.owner])
await pool.query('analyze')

const rows = []
await resetStatements(pool)
const pool0 = (await pool.query(`select count(*)::int n, coalesce(sum(weight),0)::bigint w from public.gm_r37_raffle_entries($1,$2,null,array[]::uuid[])`, [s.camp, s.run])).rows[0]

const entries = await runConcurrent(Array.from({ length: 10 }, () => async () => { await pool.query(`select count(*), sum(weight) from public.gm_r37_raffle_entries($1,$2,null,array[]::uuid[])`, [s.camp, s.run]) }), 1)
rows.push(summary('בניית המאגר (gm_r37_raffle_entries)', entries))
const pick = await runConcurrent(Array.from({ length: 10 }, () => async () => { await pool.query(`select * from public.gm_raffle_pick_entry($1,$2,null,array[]::uuid[])`, [s.camp, s.run]) }), 1)
rows.push(summary('בחירת זוכה אחד (gm_raffle_pick_entry)', pick))

const req = uuid()
let t = performance.now()
const draw = (await pool.query(`select public.gm_r36_final_draw($1,$2,$3,$4) r`, [s.owner, s.camp, s.run, req])).rows[0].r
const drawMs = performance.now() - t
t = performance.now()
const again = (await pool.query(`select public.gm_r36_final_draw($1,$2,$3,$4) r`, [s.owner, s.camp, s.run, req])).rows[0].r
const replayMs = performance.now() - t
rows.push({ step: 'הגרלה סופית, 3 פרסים (gm_r36_final_draw)', calls: 1, p50: drawMs.toFixed(1), p95: '-', p99: '-', max: drawMs.toFixed(1), perSec: null, errors: {} })
rows.push({ step: 'אותה בקשה שוב (חזרה, בלי הגרלה חדשה)', calls: 1, p50: replayMs.toFixed(1), p95: '-', p99: '-', max: replayMs.toFixed(1), perSec: null, errors: again.already_drawn === true ? {} : { 'לא חזרה': 1 } })

const people = (await pool.query(`select id from public.participant_profiles where campaign_id=$1 order by random() limit 1000`, [s.camp])).rows.map((r) => r.id)
const mine = await runConcurrent(people.map((pid) => async () => { await pool.query(`select public.gm_r78_my_tickets($1,$2,$3,$4)`, [s.camp, s.run, pid, sha('cred' + pid)]) }), C)
rows.push(summary(`"יש לך X כרטיסים" (gm_r78_my_tickets, ${C} במקביל)`, mine))

console.log(`\n## הגרלה סופית: ${N} משתתפים × ${T} כרטיסים = ${pool0.w} משקלים ב-${pool0.n} שורות של מאגר\n`)
printTable(rows)
console.log(`\nזוכים: ${draw.awards.map((a) => a.state).join(', ')}. חזרה על אותה בקשה: already_drawn=${again.already_drawn}.`)
console.log('\nשאילתות כבדות (pg_stat_statements, לפי זמן כולל):')
for (const q of await topStatements(pool, 10)) console.log(`- ${q.calls} קריאות, ממוצע ${q.mean_ms} מ"ש, מקסימום ${q.max_ms}: ${q.q}`)
if (process.env.LOAD_JSON) (await import('node:fs')).writeFileSync(process.env.LOAD_JSON, JSON.stringify({ N, T, C, pool: pool0, rows }, null, 1))
await pool.end()
