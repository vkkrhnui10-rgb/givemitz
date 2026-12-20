// בדיקת עומס קריאה על דף הקמפיין (חלק ד), מול CDN מדומה מקומי בלבד (loadtest/mock-cdn.mjs).
// אין כאן כתובת של שרת אמיתי, מפתח או סוד, והסקריפט עוצר אם היעד אינו המחשב המקומי.
//
// שני תרחישים שרצים יחד:
//   visitors      מבקרים חדשים בקצב קבוע: כל אחד טוען את דף הקמפיין "קר" (index.html, כל קובצי ה-JS/CSS
//                 של המסך והגופן) ואת תמונת המצב הציבורית. זה העומס של קישור שנשלח לקבוצת וואטסאפ גדולה.
//   participants  משתתפים שהדף פתוח אצלם (בהדגמה הכול מקומי, ולכן העומס היחיד הוא קריאה): כל אחד טוען את הדף
//                 פעם אחת ואחר כך קורא את תמונת המצב שוב ושוב עם If-None-Match, בקצב של שלב הסיום
//                 (10 עד 15 שניות, לפי public-snapshot-client.mjs), והנכסים נשמרים במטמון כמו בדפדפן.
//
// k6 run --no-usage-report loadtest/read-campaign.js                (ברירת מחדל: http://127.0.0.1:8787)
// k6 run --no-usage-report -e VISITORS_PER_S=50 -e PARTICIPANTS=500 -e DURATION=2m loadtest/read-campaign.js
import http from 'k6/http'
import { check, sleep } from 'k6'
import exec from 'k6/execution'
import { Counter, Trend } from 'k6/metrics'

const TARGET = (__ENV.TARGET || 'http://127.0.0.1:8787').replace(/\/$/, '')
const host = /^https?:\/\/([^/:]+)(:\d+)?$/.exec(TARGET)
if (!host || !['127.0.0.1', 'localhost', '[::1]'].includes(host[1])) throw new Error(`היעד חייב להיות המחשב המקומי (CDN מדומה), לא ${TARGET}`)
const SLUG = __ENV.SLUG || 'demo-load'
const DURATION = __ENV.DURATION || '60s'
const VISITORS_PER_S = Number(__ENV.VISITORS_PER_S || 10)
const PARTICIPANTS = Number(__ENV.PARTICIPANTS || 300)
const POLL_S = Number(__ENV.POLL_S || 12)
const RAMP_S = Number(__ENV.RAMP_S || 20)

export const options = {
  scenarios: {
    visitors: { executor: 'constant-arrival-rate', rate: VISITORS_PER_S, timeUnit: '1s', duration: DURATION, preAllocatedVUs: Math.max(20, VISITORS_PER_S * 2), maxVUs: Math.max(100, VISITORS_PER_S * 10), exec: 'visitor', tags: { scenario: 'visitors' } },
    participants: { executor: 'constant-vus', vus: PARTICIPANTS, duration: DURATION, exec: 'participant', tags: { scenario: 'participants' } },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'gm_page_load_ms': ['p(95)<3000'],
    'http_req_duration{kind:snapshot}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
}

const pageLoad = new Trend('gm_page_load_ms', true)
const snap304 = new Counter('gm_snapshot_304')

export function setup() {
  const r = http.get(`${TARGET}/__routes.json`)
  if (r.status !== 200) throw new Error('ה-CDN המדומה לא עונה או הופעל בלי --weight. ראו loadtest/README.md')
  const files = (r.json().campaign || []).filter((f) => f !== 'index.html')
  if (!files.length) throw new Error('אין רשימת קבצים לדף הקמפיין')
  return { files }
}

const SNAP = `/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${SLUG}.json`
const GZ = { headers: { 'Accept-Encoding': 'gzip' } }

// טעינה "קרה" של דף הקמפיין: index.html, ואז כל הקבצים במקביל (כמו דפדפן עם modulepreload), ותמונת המצב.
function coldLoad(files) {
  const t0 = Date.now()
  const html = http.get(`${TARGET}/`, { ...GZ, tags: { kind: 'html' } })
  const res = http.batch([...files.map((f) => ['GET', `${TARGET}/${f}`, null, { ...GZ, tags: { kind: 'asset' } }]), ['GET', TARGET + SNAP, null, { ...GZ, tags: { kind: 'snapshot' } }]])
  pageLoad.add(Date.now() - t0)
  const all = [html, ...res]
  check(all, { 'כל קובצי הדף נטענו (200)': (xs) => xs.every((r) => r.status === 200) })
  return res[res.length - 1].headers.Etag || res[res.length - 1].headers.ETag || null
}

export function visitor(data) { coldLoad(data.files) }

const etags = {}
export function participant(data) {
  const vu = exec.vu.idInTest
  if (exec.vu.iterationInScenario === 0) {
    // המשתתפים לא פותחים את הדף באותה מילישנייה: הפתיחה מתפזרת על פני RAMP_S השניות הראשונות.
    sleep(Math.random() * RAMP_S)
    etags[vu] = coldLoad(data.files)
    sleep(Math.random() * POLL_S)
    return
  }
  const r = http.get(TARGET + SNAP, { headers: { 'Accept-Encoding': 'gzip', ...(etags[vu] ? { 'If-None-Match': etags[vu] } : {}) }, tags: { kind: 'snapshot' } })
  check(r, { 'תמונת המצב עונה (200 או 304)': (x) => x.status === 200 || x.status === 304 })
  if (r.status === 304) snap304.add(1)
  else etags[vu] = r.headers.Etag || r.headers.ETag || etags[vu]
  sleep(POLL_S * (0.85 + Math.random() * 0.3))
}

export function handleSummary(d) {
  const m = (k, s) => (d.metrics[k] && d.metrics[k].values[s] !== undefined ? d.metrics[k].values[s] : null)
  const fmt = (v, u = '') => (v === null ? '-' : `${Math.round(v)}${u}`)
  const failed = Object.values(d.metrics).some((x) => x.thresholds && Object.values(x.thresholds).some((t) => !t.ok))
  const lines = [
    '',
    `בדיקת עומס קריאה על דף הקמפיין (CDN מדומה מקומי, ${TARGET})`,
    `משך ${DURATION}: ${VISITORS_PER_S} מבקרים חדשים בשנייה ו-${PARTICIPANTS} משתתפים עם הדף פתוח (קריאה כל ${POLL_S} שניות בערך)`,
    `בקשות: ${fmt(m('http_reqs', 'count'))} (${fmt(m('http_reqs', 'rate'))} בשנייה), שגיאות: ${((m('http_req_failed', 'rate') || 0) * 100).toFixed(2)}%`,
    `טעינת דף קרה: חציון ${fmt(m('gm_page_load_ms', 'p(50)'), 'ms')}, p95 ${fmt(m('gm_page_load_ms', 'p(95)'), 'ms')}, p99 ${fmt(m('gm_page_load_ms', 'p(99)'), 'ms')}`,
    `תמונת מצב: p95 ${fmt(m('http_req_duration{kind:snapshot}', 'p(95)'), 'ms')}, תשובות 304: ${fmt(m('gm_snapshot_304', 'count'))}`,
    `נתונים שהתקבלו: ${((m('data_received', 'count') || 0) / 1048576).toFixed(1)} MB (${((m('data_received', 'rate') || 0) / 1048576).toFixed(1)} MB בשנייה, אחרי gzip)`,
    failed ? 'FAIL: לפחות סף אחד נכשל' : 'PASS: כל הספים עברו',
    '',
  ]
  const out = { stdout: lines.join('\n') }
  if (__ENV.SUMMARY_JSON) out[__ENV.SUMMARY_JSON] = JSON.stringify(d, null, 1)
  return out
}
