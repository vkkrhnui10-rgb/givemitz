import { randomBytes, randomUUID } from 'node:crypto'
import { request, type APIRequestContext } from '@playwright/test'
import { HOST, sql } from './fixtures'

/**
 * "הקהל" של סימולציית יום בחיי קמפיין (בדיקה 50): עשרות ילדים שלא עוקבים אחריהם במסך, ופועלים דרך אותן קריאות ציבוריות
 * שהאפליקציה שולחת מהטלפון (הצטרפות ודיווח, כמו scripts/load/stack-lib.mjs). כך העומס והמספרים אמיתיים, ורק האנשים
 * שאת החוויה שלהם בודקים (מנהל, מדריכים, כמה ילדים) עובדים בדפדפן.
 * רק המערכת המקומית: השער gmlocal…supabase.co והמפתח הציבורי המקומי. אין כאן סוד.
 */
const BASE = `https://${HOST}`
const KEY = 'sb_publishable_local'

export type CrowdCampaign = { cid: string; run: string; groups: Record<string, string>; missions: Record<string, string> }
export type Kid = { alias: string; group: string; profile: string; token: string; ip: string }

let ctx: APIRequestContext | null = null
async function client() {
  ctx ??= await request.newContext({ ignoreHTTPSErrors: true })
  return ctx
}
export async function closeCrowd() { await ctx?.dispose(); ctx = null }

/** קריאה אחת לפונקציה, כמו מהטלפון. ip: כתובת הרשת שהשער המקומי מעביר (x-test-ip), למשל ה-WiFi של הסניף. */
async function call(fn: string, body: Record<string, unknown>, ip: string) {
  const r = await (await client()).post(`${BASE}/functions/v1/${fn}`, {
    headers: { apikey: KEY, origin: 'https://localhost', 'content-type': 'application/json', 'x-test-ip': ip }, data: body,
  })
  let json: Record<string, any> | null = null
  try { json = await r.json() } catch { /* לא JSON */ }
  return { status: r.status(), json }
}

/** המזהים של הקמפיין מהמסד של הג'וב: הריצה הפעילה, הקבוצות והמשימות לפי שם. */
export async function crowdCampaign(slug: string): Promise<CrowdCampaign> {
  const [c] = await sql<{ id: string }>('select id from campaigns where slug = $1', [slug])
  const [r] = await sql<{ id: string }>(`select id from campaign_runs where campaign_id = $1 and status = 'ACTIVE' order by created_at desc limit 1`, [c.id])
  const g = await sql<{ id: string; name: string }>('select id, name from campaign_groups where campaign_id = $1', [c.id])
  const m = await sql<{ id: string; title: string }>('select id, title from missions where campaign_id = $1 and is_active', [c.id])
  return { cid: c.id, run: r.id, groups: Object.fromEntries(g.map((x) => [x.name, x.id])), missions: Object.fromEntries(m.map((x) => [x.title, x.id])) }
}

/** ילד מצטרף. מחזיר את הילד, או את קוד השגיאה של השרת (למשל CAPACITY_FULL). */
export async function enrollKid(c: CrowdCampaign, alias: string, group: string, ip: string): Promise<Kid | { error: string }> {
  const r = await call('campaign-api', {
    action: 'enroll-participant', campaign_id: c.cid, run_id: c.run, alias, group_id: c.groups[group],
    challenge: `local-test-token-${Date.now()}`, enrollment_key: randomBytes(32).toString('hex'),
  }, ip)
  if (r.status !== 201 && r.status !== 200) return { error: `${r.status} ${r.json?.code ?? ''}` }
  return { alias, group, profile: r.json!.profile_id, token: r.json!.device_token, ip }
}

/** דיווח אחד על משימה. מחזיר accepted, או את הקוד (למשל DAILY_LIMIT_REACHED). */
export async function reportKid(c: CrowdCampaign, k: Kid, mission: string): Promise<string> {
  const r = await call('campaign-api', {
    action: 'submit-report-batch',
    reports: [{ campaign_id: c.cid, run_id: c.run, mission_id: c.missions[mission], profile_id: k.profile, device_token: k.token, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 } }],
  }, k.ip)
  const x = r.json?.results?.[0]
  return r.status === 200 && x?.status === 'accepted' ? 'accepted' : `${r.status} ${x?.code ?? r.json?.code ?? ''}`
}

/** כמה במקביל, בלי להציף: n משימות, עד width בבת אחת. */
export async function inWaves<T>(n: number, width: number, f: (i: number) => Promise<T>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < n; i += width) out.push(...(await Promise.all(Array.from({ length: Math.min(width, n - i) }, (_, j) => f(i + j)))))
  return out
}

/**
 * השעון המואץ: "עובר יום" בקמפיין אחד בלבד. כל הזמנים של הקמפיין הזה במסד של הג'וב זזים n ימים אחורה
 * (הריצה, הדיווחים, ההצטרפויות והפתעות היום), כך שמה שקרה "היום" נהיה "אתמול", וההגבלות היומיות מתחילות מחדש.
 * זו כתיבה למסד הזמני של GitHub Actions בלבד, ורק לשורות של הקמפיין של הבדיקה (לפי המזהה שלו). הטריגרים פועלים כרגיל.
 */
export async function passDays(c: CrowdCampaign, n: number) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  if (!UUID.test(c.cid) || !UUID.test(c.run) || !Number.isInteger(n) || n < 1 || n > 30) throw new Error('passDays: ערכים לא תקינים')
  const i = `interval '${n} days'`, cid = `'${c.cid}'`
  // טרנזקציה אחת. ספר הנקודות (score_ledger) מוגן מעדכון בטריגר ("append-only"); session_replication_role עוקף אותו
  // רק בטרנזקציה הזאת, רק לשורות של הקמפיין הזה, ורק כדי להזיז את התאריך (הסכומים לא משתנים)
  await sql(`begin;
    update campaign_runs set starts_at = starts_at - ${i}, ends_at = ends_at - ${i}, scheduled_end_at = scheduled_end_at - ${i},
      entitlement_activated_at = entitlement_activated_at - ${i}, entitlement_deadline_at = entitlement_deadline_at - ${i}, created_at = created_at - ${i}
      where id = '${c.run}' and campaign_id = ${cid};
    update submissions set created_at = created_at - ${i}, decided_at = decided_at - ${i} where campaign_id = ${cid};
    update participations set created_at = created_at - ${i} where campaign_id = ${cid};
    update participant_profiles set created_at = created_at - ${i} where campaign_id = ${cid};
    update gm_daily_surprise_claims set campaign_day = campaign_day - ${n} where campaign_id = ${cid};
    -- בית ספר (מועמד R63): הסימונים של המורה נשמרים גם לפי יום. אם הטבלה קיימת, גם הם זזים
    do $$ begin if to_regclass('public.gm_r63_marks') is not null then
      execute format('update public.gm_r63_marks set day = day - %s, marked_at = marked_at - make_interval(days => %s), undone_at = undone_at - make_interval(days => %s) where campaign_id = %L', ${n}, ${n}, ${n}, ${cid});
      execute format('update public.gm_r63_bonuses set day = day - %s where campaign_id = %L', ${n}, ${cid});
    end if; end $$;
    set local session_replication_role = replica;
    update score_ledger set created_at = created_at - ${i} where campaign_id = ${cid};
    update gm_score_adjustments set created_at = created_at - ${i} where campaign_id = ${cid};
    set local session_replication_role = origin;
    update gm_public_snapshot_jobs set next_due_at = '-infinity', published_at = null where campaign_id = ${cid};
    commit;`)
}

/**
 * "המנהל קנה חבילה רגילה" (80 משתתפים, שבוע). אין ספק תשלום במערכת המקומית (חלק 10 בודק את הרכישה עצמה מול ספק מדומה),
 * ולכן כאן רק התוצאה של רכישה שאושרה: הריצה הקיימת עוברת למסלול בתשלום, כמו scripts/load/stack-lib.mjs. רק הקמפיין הזה.
 */
export async function asIfPaid(c: CrowdCampaign, seats: number, days: number) {
  // כמו gm_apply_verified_order בשדרוג של ריצה פעילה: אותה ריצה עוברת ל-LIVE, זכאות בתשלום ל-30 יום מעכשיו, והסוף לפי מה שבחרו
  await sql(`update campaigns set status = 'LIVE', plan_code = 'regular' where id = $1 and status = 'FREE_ACTIVE'`, [c.cid])
  await sql(`update campaign_runs set mode = 'LIVE', participant_limit = $2, entitlement_kind = 'PAID', entitlement_activated_at = now(),
      entitlement_deadline_at = now() + interval '30 days', ends_at = starts_at + $3::interval, scheduled_end_at = starts_at + $3::interval, policy_version = 2
    where id = $1`, [c.run, seats, `${days} days`])
  await sql(`update gm_public_snapshot_jobs set next_due_at = '-infinity', published_at = null where campaign_id = $1`, [c.cid])
}

/* ---------- בית ספר (בדיקה 51): תלמיד נכנס עם קוד הכיתה ובוחר את השם שלו, כמו src/features/schools/ClaimPage.tsx ---------- */

/** מה רואה תלמיד שמקליד את קוד הכיתה: שם הכיתה והשמות שעוד לא נבחרו (או קוד השגיאה). */
export async function classList(c: CrowdCampaign, code: string, ip: string): Promise<{ group: string; names: { id: string; alias: string }[] } | { error: string }> {
  const r = await call('campaign-api', { action: 'participant-school-class', campaign_id: c.cid, class_code: code }, ip)
  if (r.status !== 200) return { error: `${r.status} ${r.json?.code ?? ''}` }
  return { group: String(r.json!.group_name ?? ''), names: r.json!.students as { id: string; alias: string }[] }
}

/** תלמיד בוחר את השם שלו מהרשימה. מחזיר את התלמיד כ-Kid (אפשר לדווח בשמו עם reportKid), או את קוד השגיאה. */
export async function claimStudent(c: CrowdCampaign, code: string, alias: string, ip: string): Promise<Kid | { error: string }> {
  const list = await classList(c, code, ip)
  if ('error' in list) return list
  const s = list.names.find((x) => x.alias === alias)
  if (!s) return { error: 'NOT_IN_LIST' }
  const r = await call('campaign-api', {
    action: 'participant-school-claim', campaign_id: c.cid, class_code: code, profile_id: s.id,
    claim_key: randomBytes(32).toString('hex'), challenge: `local-test-token-${Date.now()}`,
  }, ip)
  if (r.status !== 201 && r.status !== 200) return { error: `${r.status} ${r.json?.code ?? ''}` }
  return { alias, group: list.group, profile: s.id, token: String(r.json!.device_token), ip }
}

/* ---------- חידון חי (בדיקה 53): שחקנים מהקהל, כמו src/features/quiz/PlayPage.tsx (src/api/live/quiz.ts) ---------- */

const live = (c: CrowdCampaign, k: Kid, rid: string, action: string, extra: Record<string, unknown> = {}) =>
  call('campaign-api', { action, campaign_id: c.cid, run_id: c.run, profile_id: k.profile, device_token: k.token, live_run_id: rid, ...extra }, k.ip)

/** שחקן נכנס לחדר (אחרי שסרק את הקוד). מחזיר ok או את קוד השגיאה. */
export async function quizJoin(c: CrowdCampaign, k: Kid, rid: string): Promise<string> {
  const r = await live(c, k, rid, 'participant-live-join', { avatar: 'fox.1.1' })
  return r.status === 200 ? 'ok' : `${r.status} ${r.json?.code ?? ''}`
}

/** שחקן קורא את המצב, ואם יש שאלה פתוחה עונה את התשובה שהטקסט שלה נבחר. מחזיר accepted, או מה שמנע תשובה. */
export async function quizAnswer(c: CrowdCampaign, k: Kid, rid: string, text: string): Promise<string> {
  const s = await live(c, k, rid, 'participant-live-state')
  const v = s.json?.view
  if (s.status !== 200 || v?.state !== 'QUESTION_OPEN' || !v.question) return `state ${s.status} ${v?.state ?? s.json?.code ?? ''}`
  const opt = (v.question.options as { id: string; text: string }[] | undefined)?.find((o) => o.text === text)
  if (!opt) return 'NO_OPTION'
  const r = await live(c, k, rid, 'participant-live-answer', { q: v.question.index, choice: [opt.id] })
  return r.status === 200 && r.json?.accepted ? 'accepted' : `${r.status} ${r.json?.code ?? ''}`
}
