#!/usr/bin/env node
/**
 * חלק 8: הרבה משתתפים מצטרפים ומדווחים "באותה שעה", על המערכת המקומית המלאה, במסע של המשתתף כמו בחלק 4 (journey-calls):
 * צפייה בדף (הקובץ הציבורי + חידונים קרובים), הצטרפות, משימות והתקדמות, דיווחים, ואזור אישי (הישגים ומקום).
 * השעה דחוסה: כל משתתף מגיע ברגע אקראי בתוך חלון של W שניות (360 = שעה פי 10), וההפסקה בין דיווחים 2 עד 20 שניות.
 * צוות של מנהלים מאשר כל 5 שניות, עד 20 דיווחים בכל קריאה (המקסימום של השרת), עד 4 קריאות במקביל.
 * הלוח הציבורי נבדק כל 2 שניות כדי למדוד כמה זמן עובר מאישור עד שהנקודות מופיעות לכולם.
 *
 *   NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem node scripts/load/stack-reports.mjs [משתתפים=2000] [חלון בשניות=360] [דיווחים=3] [קמפיינים=1]
 * עם יותר מקמפיין אחד המשתתפים מתחלקים ביניהם (למשל 2000 על 50 קמפיינים = 40 בכל אחד, כולם באותו חלון).
 */
import { refuseNonLocal, newCampaign, api, req, ok, sleep, rand, testIp, psql, pssSnap, pssDiff, pgLogMark, pgLogSince, cpuSampler, gatewayLog,
  clientTable, gatewayTable, printPss, printCpu, callsBy, snapPath, randomUUID, randomBytes } from './stack-lib.mjs'
import { pct } from './stats.mjs'

const [N = 2000, W = 360, R = 3, K = 1] = process.argv.slice(2).map(Number)
await refuseNonLocal()
console.log(`# ${N} משתתפים ב-${K} קמפיינים, ${R} דיווחים לכל אחד, שעה דחוסה ל-${W} שניות (פי ${(3600 / W).toFixed(0)})`)

// ---------- הכנה: K מנהלים וקמפיינים (נמדד בנפרד) ----------
const camps = []
for (let i = 0; i < K; i += 10) camps.push(...(await Promise.all(Array.from({ length: Math.min(10, K - i) }, () => newCampaign({ limit: Math.ceil(N / K) + 20, tag: 'עומס דיווחים', ip: testIp(60000 + camps.length) })))))
for (const c of camps) { c.pending = []; c.approved = 0; c.timeline = [[Date.now(), 0]]; c.samples = []; c.subs = 0 }
console.log(`קמפיינים מוכנים: ${camps.length}`)

// ---------- מדידה ----------
const pss0 = pssSnap(), mark = pgLogMark(), cpu = cpuSampler(), T0 = Date.now()
let stop = false, stopWhy = ''
const guard = setInterval(() => { const l = pgLogSince(mark); if (l && l.s40001 > 0 && !stop) { stop = true; stopWhy = `40001 ביומן המסד (${l.s40001}): עוצרים` } }, 3000)
const out = { enrolled: 0, enrollFail: {}, reports: 0, accepted: 0, reportFail: {}, approveFail: {} }
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1 }

async function participant(i) {
  const c = camps[i % K], ip = testIp(i + 1), who = i, P = { ip, who }
  await sleep(Math.random() * W * 1000)
  if (stop) return
  await req('GET', snapPath(c.slug), { label: 'snapshot GET', ip, who })
  await api({ action: 'public-live-teasers', campaign_id: c.cid }, P)
  const e = await api({ action: 'enroll-participant', campaign_id: c.cid, run_id: c.run, alias: `מדווח ${i + 1} ${randomUUID().slice(0, 4)}`, group_id: c.groups[i % c.groups.length].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: randomBytes(32).toString('hex') }, P)
  if (e.status !== 200 && e.status !== 201) return bump(out.enrollFail, `${e.status} ${e.json?.code ?? e.error ?? ''}`)
  out.enrolled++
  const me = { run_id: c.run, profile_id: e.json.profile_id, device_token: e.json.device_token }
  await api({ action: 'participant-missions', ...me }, P)
  await api({ action: 'participant-progress', ...me }, P)
  for (let k = 0; k < R && !stop; k++) {
    await sleep(rand(2000, 20000))
    out.reports++
    const r = await api({ action: 'submit-report-batch', reports: [{ campaign_id: c.cid, run_id: c.run, mission_id: c.mission.id, profile_id: me.profile_id, device_token: me.device_token, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 } }] }, P)
    const sid = r.json?.results?.[0]?.submission_id
    if (r.status === 200 && sid) { out.accepted++; c.pending.push(sid); c.subs++ } else bump(out.reportFail, `${r.status} ${r.json?.results?.[0]?.code ?? r.json?.code ?? r.error ?? ''}`)
  }
  await api({ action: 'participant-achievements', ...me }, P)
  await api({ action: 'participant-private-rank', ...me }, P)
}

// צוות האישור: כל 5 שניות, לכל קמפיין, עד 20 בכל קריאה, עד 4 קריאות במקביל לקמפיין
let approving = true
async function approver(c) {
  while (approving && !stop) {
    await sleep(5000)
    while (c.pending.length && !stop) {
      const waves = []
      for (let w = 0; w < 4 && c.pending.length; w++) {
        const ids = c.pending.splice(0, 20)
        waves.push(api({ action: 'approve-submissions-batch', submission_ids: ids }, { token: c.owner, ip: testIp(60000 + camps.indexOf(c)) }).then((r) => {
          if (r.status === 200) { const n = (r.json?.results ?? []).filter((x) => x.ok !== false && !x.error && !x.code).length || ids.length; c.approved += n; c.timeline.push([Date.now(), c.approved * 10]) } else { bump(out.approveFail, `${r.status} ${r.json?.code ?? ''}`); c.pending.push(...ids) }
        }))
      }
      await Promise.all(waves)
    }
  }
}
// הלוח הציבורי: כל 2 שניות לכל קמפיין (בשרת אמיתי זה CDN; כאן השער מגיש מהזיכרון)
let watching = true
async function watcher(c) {
  while (watching) {
    const r = await req('GET', snapPath(c.slug), { label: 'snapshot (מדידת השהיה)' })
    if (r.status === 200) c.samples.push([Date.now(), (r.json?.groups ?? []).reduce((a, g) => a + (g.points ?? 0), 0)])
    await sleep(2000)
  }
}
const ws = camps.map(watcher), aps = camps.map(approver)
await Promise.all(Array.from({ length: N }, (_, i) => participant(i)))
const T_REPORTED = Date.now()
// מחכים שהאישורים ייגמרו ושהלוח יראה את כל הנקודות (עד 5 דקות)
const until = Date.now() + 300_000
while (Date.now() < until && !stop && camps.some((c) => c.pending.length || (c.samples.at(-1)?.[1] ?? -1) < c.approved * 10)) await sleep(1000)
approving = false; watching = false; await Promise.all([...ws, ...aps])
clearInterval(guard)
const T1 = Date.now()
const cpuOut = cpu.stop(), pss1 = pssSnap(), logOut = pgLogSince(mark)

// ---------- השהיית הלוח הציבורי: לכל אישור, מתי הנקודות שלו הופיעו בקובץ ----------
const lag = []; let notShown = 0
for (const c of camps) for (const [ta, cum] of c.timeline.slice(1)) { const s = c.samples.find(([ts, p]) => ts >= ta && p >= cum); if (s) lag.push(s[0] - ta); else notShown++ }
const dbCheck = psql(`select count(*) filter (where s.status='APPROVED'), count(*) from public.submissions s where s.campaign_id in (${camps.map((c) => `'${c.cid}'`).join(',')})`).split('\t').map(Number)
const pubs = psql(`select count(*) from public.gm_public_snapshot_jobs where campaign_id in (${camps.map((c) => `'${c.cid}'`).join(',')}) and published_at>=to_timestamp(${T0 / 1000})`)

console.log(`\n## תוצאה${stopWhy ? ` **${stopWhy}**` : ''}`)
console.log(`- הצטרפו ${out.enrolled}/${N}; כישלונות: ${JSON.stringify(out.enrollFail)}`)
console.log(`- דיווחים: נשלחו ${out.reports}, התקבלו ${out.accepted}; נדחו: ${JSON.stringify(out.reportFail)}. במסד: ${dbCheck[1]} דיווחים, ${dbCheck[0]} מאושרים. כישלונות אישור: ${JSON.stringify(out.approveFail)}`)
console.log(`- משך: מסעות המשתתפים ${((T_REPORTED - T0) / 1000).toFixed(0)} שניות, כולל סיום האישורים והלוח ${((T1 - T0) / 1000).toFixed(0)} שניות`)
console.log(`- מאישור עד שהנקודות בלוח הציבורי: p50 ${((pct(lag, 50) ?? 0) / 1000).toFixed(1)}, p95 ${((pct(lag, 95) ?? 0) / 1000).toFixed(1)}, מקסימום ${((lag.length ? Math.max(...lag) : 0) / 1000).toFixed(1)} שניות (${lag.length} אישורים${notShown ? `, ${notShown} לא הופיעו עד הסוף` : ''}). קמפיינים שפורסמו בזמן הריצה: ${pubs}/${K}`)
const per = Array.from({ length: N }, (_, i) => callsBy.get(i) ?? 0).filter(Boolean)
console.log(`- קריאות למשתתף (Edge + הקובץ הציבורי): ממוצע ${(per.reduce((a, b) => a + b, 0) / Math.max(1, per.length)).toFixed(1)}`)
console.log(`- יומן המסד: ${logOut ? `${logOut.errors} שגיאות, 40001/Version ${logOut.s40001}, deadlock ${logOut.deadlock}. דוגמאות: ${logOut.sample.join(' ; ')}` : 'לא נקרא'}`)
clientTable('דיווחים')
const gl = await gatewayLog(T0, T1)
console.log(`\nיומן השער: הותאמו ${gl.matched} מתוך ${gl.wanted} קריאות שלי לפונקציות; באותו זמן עוד ${gl.other} קריאות של אחרים.`)
gatewayTable('דיווחים', gl.mine)
// המפרסם: מחזורים, כמה קמפיינים בכל מחזור, וזמן התביעה
const raw = (await req('GET', 'https://localhost/__log', { label: '__log2' })).json ?? []
const pubRows = raw.filter((x) => x.t >= T0 && x.t <= T1 && /gm_claim_public_snapshots|gm_complete_public_snapshot|gm_public_snapshot_payload_v2$/.test(String(x.p)))
const cl = pubRows.filter((x) => /gm_claim_public_snapshots/.test(x.p)).map((x) => x.ms), done = pubRows.filter((x) => /gm_complete_public_snapshot/.test(x.p)).length
console.log(`\n### המפרסם בזמן הריצה\n- ${cl.length} מחזורים (השער המקומי קורא לו כל 1.5 שניות; ב-Supabase פעם בדקה), ${done} פרסומים (כל הקמפיינים, גם של אחרים), ${(done / ((T1 - T0) / 60000)).toFixed(0)} בדקה.`)
console.log(`- תביעת עבודות (gm_claim_public_snapshots) בשער: p50 ${pct(cl, 50)}, p95 ${pct(cl, 95)}, מקסימום ${cl.length ? Math.max(...cl) : '-'} מ"ש. מטען v2: p50 ${pct(pubRows.filter((x) => /payload_v2$/.test(x.p)).map((x) => x.ms), 50)} מ"ש.`)
printPss(pssDiff(pss0, pss1)); printCpu(cpuOut)
console.log(`\nJSON ${JSON.stringify({ N, W, R, K, enrolled: out.enrolled, accepted: out.accepted, approvedDb: dbCheck[0], lagP50: pct(lag, 50), lagP95: pct(lag, 95), stopWhy, campaigns: camps.map((c) => c.cid) })}`)
process.exit(0)
