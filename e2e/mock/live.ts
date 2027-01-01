import type { BrowserContext, Page, Route } from '@playwright/test'

/**
 * שרת Supabase מדומה, כולו בתוך הדפדפן של הבדיקה (page.route). שום בקשה לא יוצאת לרשת.
 * שרת הפיתוח השני (פורט 5198) נבנה עם כתובת פרויקט מומצאת (MOCK_PROJECT), וכל בקשה אליה נענית כאן.
 * המצב נשמר בזיכרון של הבדיקה בלבד. אין כאן שום מפתח אמיתי: המפתח הציבורי הוא מחרוזת דמה שמתחילה ב-sb_publishable_.
 */
export const LIVE_PORT = Number(process.env.E2E_LIVE_PORT ?? 5198)
export const LIVE = `http://localhost:${LIVE_PORT}`
export const MOCK_HOST = 'e2emockproject00000000.supabase.co'
export const MOCK_PROJECT = `https://${MOCK_HOST}/`
export const MOCK_KEY = 'sb_publishable_e2e_mock_not_a_real_key'

const C = '5a1e2c3d-4b5a-4c6d-8e7f-000000000c01'
const RUN = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000a1'
const G1 = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000b1'
const USER = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000e1'
const SESSION = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000e2'
const MISSION = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000d1'
const pid = (n: number) => `5a1e2c3d-4b5a-4c6d-8e7f-0000000001${String(n).padStart(2, '0')}`

export const STAFF = { campaignId: C, runId: RUN, campaign: 'קמפיין בדיקה חי', slug: 'mivtza-bdika', group: 'אלונים', guide: 'מדריכה לבדיקה', task: 'שעת התנדבות' }
export const STUDENTS = ['דנה בדיקה', 'יואב בדיקה', 'נועה בדיקה']

type J = Record<string, any>
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
/** טוקן במבנה JWT בלי חתימה אמיתית. השרת המדומה לא בודק אותו; האפליקציה קוראת ממנו רק את session_id. */
const fakeJwt = () => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: USER, session_id: SESSION, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.bW9jaw`

/** מכניסים לדפדפן משתמש מחובר (כמו אחרי התחברות), לפני שהדף נטען. */
export async function signedIn(context: BrowserContext) {
  const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'guide@example.com', email_confirmed_at: new Date().toISOString(), user_metadata: { full_name: STAFF.guide }, app_metadata: {}, created_at: new Date().toISOString() }
  const session = { access_token: fakeJwt(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'mock-refresh', user }
  await context.addInitScript(([s]) => { try { if (!localStorage.getItem('gm-live-auth')) localStorage.setItem('gm-live-auth', s) } catch { /* ignore */ } }, [JSON.stringify(session)])
  return user
}

export type Fault = 'offline' | 'slow' | 'server500' | 'shape' | 'garbage'
export interface MockState {
  calls: string[]
  /** פעולות שאין להן תשובה מדומה. בדיקה תקינה משאירה את הרשימה ריקה. */
  unmocked: string[]
  /** תקלה שחלה על כל בקשה לשרת המדומה (או רק על פעולות שמתאימות ל-faultMatch), עד שמחזירים null. */
  fault: Fault | null
  faultMatch: RegExp | null
  slowMs: number
  queue: J[]
  approved: string[]
  tickets: Map<string, number>
  givenToday: number
  marks: Set<string>
  bonus: number
  /** true: המשתמש המחובר הוא בעל הקמפיין (דשבורד, "הקמפיינים שלי"). false: מדריכה. */
  owner: boolean
}

export function newState(): MockState {
  return {
    calls: [], unmocked: [], fault: null, faultMatch: null, slowMs: 8000,
    queue: [{ id: '5a1e2c3d-4b5a-4c6d-8e7f-0000000002f1', mission_title: STAFF.task, participant_alias: STUDENTS[0], group_id: G1, quantity: 1, created_at: new Date(Date.now() - 5 * 60_000).toISOString() }],
    approved: [], tickets: new Map(), givenToday: 0, marks: new Set(), bonus: 0, owner: false,
  }
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })

function teamDashboard(s: MockState) {
  return { id: C, name: STAFF.campaign, slug: STAFF.slug, role: 'guide', group_id: G1, permissions: ['view', 'review'], run_id: RUN, status: 'RUNNING', starts_at: new Date(Date.now() - 864e5).toISOString(), ends_at: new Date(Date.now() + 5 * 864e5).toISOString(), participants: STUDENTS.length, pending: s.queue.length, points: 40 * s.approved.length, impact: {} }
}

const G2 = '5a1e2c3d-4b5a-4c6d-8e7f-0000000000b2'
/** רשומת הקמפיין כפי שהשרת מחזיר לבעלים (get-admin-campaign / list-my-campaigns). */
const record = () => ({ id: C, slug: STAFF.slug, name: STAFF.campaign, status: 'LIVE', org_kind: 'youth', plan_code: 'free', goal_unit: 'מעשים טובים', goal_amount: 1000, competition: 'group', theme_key: 'branch', description: '', name_privacy: 'hidden', version: 3, created_at: '2026-12-01T10:00:00Z', duration_hours: 72,
  groups: [{ id: G1, name: STAFF.group, color: 'spark' }, { id: G2, name: 'ארזים', color: 'sky' }],
  entitlement: { plan_code: 'free', participant_limit: 10, starts_at: new Date(Date.now() - 864e5).toISOString(), ends_at: new Date(Date.now() + 5 * 864e5).toISOString(), run_id: RUN, run_status: 'ACTIVE' } })
/** תמונת המצב הציבורית (CDN) בגרסה 2. */
export const snapshot = () => ({ version: 2, slug: STAFF.slug, generated_at: new Date(Date.now() - 30_000).toISOString(),
  campaign: { id: C, name: STAFF.campaign, status: 'RUNNING', theme_key: 'goodday', starts_at: new Date(Date.now() - 3600_000).toISOString(), end_at: new Date(Date.now() + 20 * 3600_000).toISOString(), goal: 1000, goal_unit: 'מעשים טובים', name_privacy: 'hidden' },
  totals: { participants: 3, points: 120, approved_reports: 6, goal_impact: 6 },
  groups: [{ id: G1, name: STAFF.group, color: 'spark', points: 80 }, { id: G2, name: 'ארזים', color: 'sky', points: 40 }],
  missions: [{ id: MISSION, title: STAFF.task, task_kind: 'volunteer', repeat_mode: 'unlimited', daily_limit: null, verify_mode: 'MANUAL' }],
  feed: [{ mission: STAFF.task, points: 40, group_id: G1, minute: new Date(Date.now() - 300_000).toISOString() }], people: [],
  modules: { goal_progress: true, group_leaderboard: true, raffle_tickets: false } })

function campaignApi(s: MockState, a: string, body: J): [number, unknown] {
  if (s.owner) switch (a) {
    case 'get-admin-campaign': return [200, { campaign: record() }]
    case 'admin-mission-catalog': return [200, { catalog: { campaign_id: C, editable: true, missions: [{ id: MISSION, title: STAFF.task, points_per_step: 40, verify_mode: 'MANUAL', is_active: true, version: 2, task_kind: 'volunteer', repeat_mode: 'UNLIMITED', daily_limit: null, is_special: false, description: '' }] } }]
    case 'admin-get-story': return [200, { story: null }]
    case 'list-my-campaigns': return [200, { campaigns: [record()] }]
  }
  switch (a) {
    case 'list-my-campaigns': return [200, { campaigns: [] }]
    case 'approve-submissions-batch': {
      const ids: string[] = body.submission_ids ?? []
      s.queue = s.queue.filter((q) => !ids.includes(q.id)); s.approved.push(...ids)
      return [200, { results: ids.map((id) => ({ submission_id: id, status: 'APPROVED' })) }]
    }
    case 'reject-submissions-batch': {
      const ids: string[] = body.submission_ids ?? []
      s.queue = s.queue.filter((q) => !ids.includes(q.id))
      return [200, { results: ids.map((id) => ({ submission_id: id, status: 'REJECTED' })) }]
    }
    case 'staff-tickets':
      return [200, { enabled: true, group_id: G1, given_today: s.givenToday, left_today: 30 - s.givenToday, per_student_day: 5, per_grant: 5,
        rows: STUDENTS.map((name, i) => ({ profile_id: pid(i + 1), name, manual: s.tickets.get(pid(i + 1)) ?? 0, mine_today: s.tickets.get(pid(i + 1)) ?? 0 })) }]
    case 'staff-tickets-grant': {
      const n = Number(body.tickets) || 1
      s.tickets.set(body.profile_id, (s.tickets.get(body.profile_id) ?? 0) + n); s.givenToday += n
      return [200, { tickets: n, left_today: 30 - s.givenToday, already_granted: false }]
    }
    // נתוני ניהול הקמפיין (בעלים בלבד): המדריכה מקבלת 403, כמו בשרת האמיתי
    case 'get-admin-campaign': case 'admin-mission-catalog': case 'admin-get-story':
      return [403, { code: 'FORBIDDEN', error: 'אין הרשאה' }]
    case 'school-teacher': {
      const op = body.op, args = body.args ?? {}
      if (op === 'roster') return [200, {
        day: new Date().toISOString().slice(0, 10), scope: { role: 'teacher', group_id: G1, can_mark: true, can_bonus: true },
        settings: { bonus_student_daily: 20, bonus_teacher_daily: 200, undo_minutes: 10 },
        classes: [{ id: G1, name: STAFF.group }], group_id: G1,
        tasks: [{ id: MISSION, title: 'נוכחות בשיעור', mode: 'teacher', points: 10, window_start: null, window_end: null, open: true }],
        students: STUDENTS.map((alias, i) => ({ id: pid(i + 1), alias, group_id: G1, claimed: true, card_issued: false, bonus_today: 0,
          marks: s.marks.has(pid(i + 1)) ? [{ mission_id: MISSION, marked_at: new Date().toISOString(), source: 'teacher', undo_until: new Date(Date.now() + 600_000).toISOString() }] : [] })),
        my_bonus_today: s.bonus,
      }]
      if (op === 'mark') { const items: J[] = args.items ?? []; items.forEach((m) => s.marks.add(m.profile_id)); return [200, { results: items.map((m) => ({ mission_id: m.mission_id, profile_id: m.profile_id, state: 'MARKED' })) }] }
      if (op === 'unmark') { s.marks.delete(args.profile_id); return [200, { state: 'UNDONE' }] }
      if (op === 'bonus') { s.bonus += Number(args.points) || 0; return [200, { replayed: false, points: Number(args.points) || 1 }] }
      return [404, { code: 'NOT_MOCKED' }]
    }
  }
  return [-1, null]
}

function workspaceApi(s: MockState, a: string): [number, unknown] {
  switch (a) {
    case 'team-dashboard': return [200, teamDashboard(s)]
    case 'team-queue': return [200, s.queue]
    case 'team-participants': return [200, STUDENTS.map((alias, i) => ({ id: pid(i + 1), alias, group_id: G1, created_at: new Date(Date.now() - i * 60_000).toISOString() }))]
    case 'my-campaigns': return [200, s.owner ? [] : [{ id: C, name: STAFF.campaign, slug: STAFF.slug, role: 'guide', group_id: G1, permissions: ['view', 'review'] }]]
  }
  return [-1, null]
}

/** מפעיל את השרת המדומה על הדף. */
export async function mockLive(page: Page, s: MockState = newState()) {
  await page.route(`https://${MOCK_HOST}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' } })
    let body: J = {}
    try { body = req.postDataJSON() ?? {} } catch { body = {} }
    const name = url.pathname.startsWith('/functions/v1/') ? `${url.pathname.slice(14)}:${body.action ?? ''}` : url.pathname
    s.calls.push(name)
    if (s.fault && (!s.faultMatch || s.faultMatch.test(name))) {
      if (s.fault === 'offline') return route.abort('internetdisconnected')
      if (s.fault === 'server500') return json(route, 500, { code: 'INTERNAL', error: 'שגיאת שרת מדומה' })
      // shape: JSON תקין במבנה שהלקוח לא מצפה לו. garbage: JSON שבור.
      if (s.fault === 'shape') return json(route, 200, { unexpected: true, items: 'לא רשימה', campaign: 7 })
      if (s.fault === 'garbage') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"unexpected":[1,2,', headers: { 'access-control-allow-origin': '*' } })
      if (s.fault === 'slow') await new Promise((r) => setTimeout(r, s.slowMs))
    }
    if (url.pathname.startsWith('/auth/v1/')) {
      if (url.pathname === '/auth/v1/user') return json(route, 200, { id: USER, aud: 'authenticated', role: 'authenticated', email: 'guide@example.com', user_metadata: { full_name: STAFF.guide } })
      if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
      if (url.pathname.startsWith('/auth/v1/factors')) return json(route, 200, { all: [], totp: [], phone: [] })
      s.unmocked.push(name); return json(route, 404, { code: 'NOT_MOCKED' })
    }
    if (url.pathname.startsWith('/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/')) {
      return url.pathname.endsWith(`/${STAFF.slug}.json`) ? json(route, 200, snapshot()) : json(route, 400, { statusCode: '404', error: 'not_found', message: 'Object not found', code: 'NoSuchKey' }) // כך עונה Supabase Storage באמת
    }
    const action = String(body.action ?? '')
    const [st, out] = url.pathname === '/functions/v1/campaign-api' ? campaignApi(s, action, body)
      : url.pathname === '/functions/v1/campaign-workspace' ? workspaceApi(s, action) : [-1, null]
    if (st === -1) { s.unmocked.push(name); return json(route, 404, { code: 'NOT_FOUND', error: 'לא קיים בשרת המדומה' }) }
    return json(route, st, out)
  })
  return s
}
