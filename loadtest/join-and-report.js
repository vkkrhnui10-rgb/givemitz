// GiveMitz: בדיקת עומס של הצטרפות משתתפים ודיווח משימות (k6).
// להרצה ידנית בלבד, ורק מול סביבת בדיקה (staging). אין כאן שום כתובת, מפתח או סוד: הכול מגיע ממשתני סביבה.
// הוראות מלאות: loadtest/README.md
//
//   k6 run loadtest/join-and-report.js \
//     -e TARGET_URL=https://<ref>.supabase.co/functions/v1/campaign-api \
//     -e CONFIRM_TARGET=<ref>.supabase.co -e PUBLISHABLE_KEY=sb_publishable_... -e ORIGIN=https://<allowed-origin> \
//     -e CAMPAIGN_ID=<uuid> -e RUN_ID=<uuid> -e MISSION_IDS=<uuid>,<uuid> -e TURNSTILE_TOKEN=<token>
import http from 'k6/http'
import exec from 'k6/execution'
import { check, sleep } from 'k6'
import { randomBytes } from 'k6/crypto'
import { Counter, Trend } from 'k6/metrics'

const E = __ENV
const num = (v, d, min, max) => { const n = Number(v ?? d); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d }
const list = (v) => String(v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const PARTICIPANTS = num(E.PARTICIPANTS, 300, 1, 2000)          // כמה משתתפים מצטרפים
const REPORTS = num(E.REPORTS_PER_PARTICIPANT, 3, 0, 50)        // כמה דיווחים כל משתתף שולח
const RAMP_S = num(E.RAMP_SECONDS, 120, 0, 3600)                // על פני כמה שניות ההצטרפויות מתפזרות
const THINK_MIN_S = num(E.THINK_MIN_SECONDS, 5, 0, 600)         // הפסקה בין דיווחים (מינימום)
const THINK_MAX_S = num(E.THINK_MAX_SECONDS, 20, 0, 600)        // הפסקה בין דיווחים (מקסימום)

export const options = {
  scenarios: {
    participants: {
      executor: 'per-vu-iterations',
      vus: PARTICIPANTS,
      iterations: 1,
      maxDuration: `${RAMP_S + REPORTS * (THINK_MAX_S + 15) + 120}s`,
    },
  },
  // 429 הוא תשובה צפויה של מגבלת השימוש (R62), ונספר בנפרד במדד rate_limited ולא ככישלון
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.95'],
    'gm_enroll_ms': ['p(95)<3000'],
    'gm_report_ms': ['p(95)<1500'],
  },
  noCookiesReset: false,
  userAgent: 'givemitz-loadtest-k6',
}
http.setResponseCallback(http.expectedStatuses(200, 201, 429))

const enrollMs = new Trend('gm_enroll_ms', true)
const reportMs = new Trend('gm_report_ms', true)
const enrolled = new Counter('gm_enrolled')
const accepted = new Counter('gm_reports_accepted')
const rejected = new Counter('gm_reports_rejected')
const retried = new Counter('gm_reports_retry')
const limited = new Counter('gm_rate_limited')

const hex = (n) => Array.from(new Uint8Array(randomBytes(n)), (b) => b.toString(16).padStart(2, '0')).join('')
function uuid4() {
  const h = hex(16).split('')
  h[12] = '4'
  h[16] = '89ab'[parseInt(h[16], 16) & 3]
  const s = h.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
}

function fail(msg) { exec.test.abort(`[GiveMitz loadtest] ${msg}`) }

/** בדיקות לפני שנשלחת בקשה אחת: כתובת, אישור יעד, מזהים. */
function config() {
  let u
  try { u = new URL(String(E.TARGET_URL ?? '')) } catch { fail('TARGET_URL חסר או לא תקין (למשל https://<ref>.supabase.co/functions/v1/campaign-api)') }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (!(u.protocol === 'https:' || (local && u.protocol === 'http:'))) fail('TARGET_URL חייב להיות https (או http ל-localhost)')
  if (!u.pathname.endsWith('/functions/v1/campaign-api') || u.search || u.hash || u.username || u.password) fail('TARGET_URL חייב להסתיים ב-/functions/v1/campaign-api, בלי פרמטרים')
  if (String(E.CONFIRM_TARGET ?? '').toLowerCase() !== u.host.toLowerCase()) fail(`לאישור ההרצה הגדירו CONFIRM_TARGET=${u.host} (הגנה מהרצה בטעות מול שרת אחר)`)
  const key = String(E.PUBLISHABLE_KEY ?? '')
  if (!key.startsWith('sb_publishable_')) fail('PUBLISHABLE_KEY חסר (המפתח הציבורי sb_publishable_...; לעולם לא service role)')
  let origin
  try { origin = new URL(String(E.ORIGIN ?? '')).origin } catch { fail('ORIGIN חסר: כתובת אתר שמופיעה ברשימת המקורות המותרים של השרת') }
  const campaign = String(E.CAMPAIGN_ID ?? '').toLowerCase(), run = String(E.RUN_ID ?? '').toLowerCase()
  const missions = list(E.MISSION_IDS), groups = list(E.GROUP_IDS)
  if (!UUID.test(campaign) || !UUID.test(run)) fail('CAMPAIGN_ID ו-RUN_ID חייבים להיות מזהי UUID של קמפיין פעיל וההרצה הפעילה שלו')
  if (REPORTS > 0 && (!missions.length || !missions.every((m) => UUID.test(m)))) fail('MISSION_IDS: רשימת מזהי משימות פעילות, מופרדים בפסיק')
  if (!groups.every((g) => UUID.test(g))) fail('GROUP_IDS: מזהי קבוצות מופרדים בפסיק, או ריק')
  const challenge = String(E.TURNSTILE_TOKEN ?? '')
  if (challenge.length < 10) fail('TURNSTILE_TOKEN חסר: השרת דורש אימות Turnstile בכל הצטרפות (ראו README)')
  if (THINK_MAX_S < THINK_MIN_S) fail('THINK_MAX_SECONDS קטן מ-THINK_MIN_SECONDS')
  return { url: u.href, key, origin, campaign, run, missions, groups, challenge }
}

export function setup() {
  const c = config()
  console.log(`GiveMitz loadtest → ${new URL(c.url).host}: ${PARTICIPANTS} משתתפים, ${REPORTS} דיווחים לכל אחד, פיזור הצטרפות ${RAMP_S} שניות`)
  return c
}

function post(c, body, tag) {
  return http.post(c.url, JSON.stringify(body), {
    headers: { 'content-type': 'application/json', apikey: c.key, origin: c.origin },
    tags: { action: tag },
    timeout: '20s',
  })
}
const retryAfter = (r) => { const s = Number(r.headers['Retry-After'] ?? r.headers['retry-after']); return Number.isFinite(s) && s > 0 ? Math.min(s, 120) : 30 }

export default function (c) {
  // ההצטרפויות מתפזרות על פני RAMP_SECONDS, כמו משתתפים שנכנסים מקישור בוואטסאפ
  sleep(Math.random() * RAMP_S)
  const alias = `בדיקת עומס ${exec.vu.idInTest}`
  const group = c.groups.length ? c.groups[(exec.vu.idInTest - 1) % c.groups.length] : null
  const enrollmentKey = hex(32)
  let r = post(c, { action: 'enroll-participant', campaign_id: c.campaign, run_id: c.run, alias, group_id: group, challenge: c.challenge, enrollment_key: enrollmentKey }, 'enroll')
  enrollMs.add(r.timings.duration)
  if (r.status === 429) { limited.add(1); return }
  let me = null
  try { me = r.json() } catch { me = null }
  const ok = check(r, {
    'הצטרפות: 201': (x) => x.status === 201,
    'הצטרפות: פרופיל ואסימון': () => !!me && UUID.test(String(me.profile_id ?? '').toLowerCase()) && /^[0-9a-f]{64}$/i.test(String(me.device_token ?? '')),
  })
  if (!ok) return
  enrolled.add(1)

  for (let i = 0; i < REPORTS; i++) {
    sleep(THINK_MIN_S + Math.random() * (THINK_MAX_S - THINK_MIN_S))
    const report = {
      campaign_id: c.campaign, run_id: String(me.run_id ?? c.run).toLowerCase(), mission_id: c.missions[i % c.missions.length],
      profile_id: String(me.profile_id).toLowerCase(), client_request_id: uuid4(), device_token: me.device_token, quantity: 1, answers: {},
    }
    r = post(c, { action: 'submit-report-batch', reports: [report] }, 'report')
    reportMs.add(r.timings.duration)
    if (r.status === 429) { limited.add(1); sleep(retryAfter(r)); continue }
    let ack = null
    try { ack = r.json()?.results?.[0] ?? null } catch { ack = null }
    check(r, {
      'דיווח: 200': (x) => x.status === 200,
      'דיווח: תשובה לכל דיווח': () => !!ack && ack.client_request_id === report.client_request_id && ['accepted', 'rejected', 'retry'].includes(ack.status),
    })
    if (ack?.status === 'accepted') accepted.add(1)
    else if (ack?.status === 'rejected') rejected.add(1, { code: String(ack.code ?? '') })
    else if (ack?.status === 'retry') retried.add(1)
  }
}
