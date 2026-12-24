// @vitest-environment node
/**
 * Contract between the web app and the Edge functions (finish-2, part ו).
 *
 * Every call the app can make goes through the REAL live adapter and the REAL vendored runtime to the REAL Edge handler
 * (campaign-api, campaign-workspace, commerce-api, platform-admin, studio-editor, grow-make-billing, campaign-proof),
 * loaded by edge-harness.ts. Only the database is a fixture: fixtures.ts answers each SQL function with the JSON keys that
 * its SQL builds. So one test checks both directions at once:
 *   client request  → the server's validator accepts the exact body the client sends (no 400),
 *   server answer   → the server's allowlist accepts the SQL shape (no 5xx) and the client's mapper reads it (no INVALID_ACK),
 *   field names     → for mappers that quietly fall back to 0 / '' / null, the mapped values are the fixture's values.
 * A coverage check makes sure no action the client sends is left out, and a static check that no error code a route
 * module sends is replaced by a generic one on the way out of campaign-api.
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { liveClient } from './client'
import { C, CALLS, CITY, G, M, ORDER, P, Q, R, X, seedProfile, type Call } from './calls'
import { FIXTURES } from './fixtures'

// the fixtures live in one week of December 2026: the clock stands there too, so a campaign in them never ends by itself
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T10:00:00Z') })

const DEFAULT_ACCEPTED = 'ops-analytics,ops-automations,ops-org,mcp-drafts'
const ROOT = path.resolve(__dirname, '../..')

/** Calls that cannot run in node, each with the reason and where it is covered instead. */
const EXCLUDED: Record<string, string> = {
  'media.upload': 'shrinks the photo on a browser canvas before asking for an upload URL; covered by tests/media*.test.ts and the e2e upload flow',
}

/** Calls whose correct answer is a refusal with this exact code (the feature is off or the quota is used up in the fixture). */
const EXPECT_ERROR: Record<string, string> = {
  // live media is switched off in the harness env: the player must learn that, not get a generic conflict
  'quiz.listenMedia.listen': 'MEDIA_OFF',
  // the AI quota fixture says "used up": the organiser must see the daily quota, not "too many requests"
  'generator.aiDraft': 'QUOTA_EXCEEDED',
  'generator.aiAssist': 'QUOTA_EXCEEDED',
}

/**
 * Mapped values for the lenient mappers (they fall back to 0 / '' instead of failing). Each value comes from the fixture,
 * which uses the key names of the SQL function, so a renamed key on either side fails here.
 */
const EXPECT: Record<string, unknown> = {
  'ops.analytics': { available: true, totals: { participants: 31, activeParticipants: 22, reports: 140, pending: 6, approved: 120, rejected: 14, points: 1980, lastReportAt: '2026-12-20T10:00:00.000Z', dormantParticipants: 4 },
    goal: { unit: 'מעשים טובים', amount: 1000, progress: 412, scope: 'campaign' }, impact: [{ unit: 'מעשים טובים', amount: 412 }],
    byDay: [{ date: '2026-12-20', reports: 12, approved: 9, rejected: 1, pending: 2, active: 8, new: 3, returning: 5 }],
    groups: [{ id: G, name: 'שבט אריה', participants: 15, active: 9, reports: 30, approved: 26, points: 210 }],
    tasks: [{ id: M, title: 'לעזור בבית', kind: 'regular', reports: 20, approved: 17, rejected: 1, participants: 11 }],
    trend: { days: ['2026-12-20'], series: [{ groupId: G, points: [210] }] }, shop: { orders: 4, reserved: 1, fulfilled: 2, cancelled: 1, pointsSpent: 90, buyers: 3, topItems: [{ name: 'כרטיס לסרט', orders: 2 }] } },
  'ops.analyticsLegacy': { partial: true, totals: { participants: 12, reports: 40, pending: 3, approved: 35, rejected: 2, points: 900 }, byDay: [{ date: '2026-12-20', approved: 9 }], tasks: [{ id: M, title: 'לעזור בבית', approved: 17 }], impact: [{ unit: 'מעשים', amount: 35 }] },
  'ops.participants': { rows: [{ profileId: P, alias: 'דני', groupId: G, points: 120, reports: 14, approved: 12, rejected: 1, pending: 1, rank: 3 }], total: 31 },
  'ops.read': { role: 'owner', rules: [{ id: X, name: 'פתיחה', trigger: 'campaign_start', action: 'show_banner', actionParams: { text: 'ברוכים הבאים' }, version: 1, firedCount: 2 }],
    upcoming: [{ ruleId: X, key: 'start', kind: 'fire' }], runs: [{ ruleName: 'פתיחה', status: 'done', via: 'manual' }], drafts: [{ kind: 'whatsapp', title: 'הודעה לקבוצה', body: 'יאללה מתחילים' }],
    doubleHour: { used: 1, max: 5 }, caps: { grantBox: true, ownerActions: true, levels: 3, goal: true, groups: true }, schedulerAt: '2026-12-20T10:00:00.000Z' },
  'ops.fire': { status: 'done', replayed: false },
  'ops.runDue': { processed: 2, done: 1 },
  'ops.overview': { name: 'סניף מרכז', campaigns: [{ id: C, slug: 'tribes-war-2026', goal: { amount: 1000, progress: 412 }, totals: { participants: 31, points: 1980 } }], goals: [{ id: X, version: 2, parts: [{ campaignId: C, amount: 412 }] }] },
  'ops.transferStatus': { pending: { email: 'new@example.com' }, blocked: 'PAYMENT_PENDING', pausedStaff: [{ role: 'guide', email: 'guide@example.com' }] },
  'ops.acceptTransfer': { campaignId: C },
  'ops.pastReceipts': [{ orderId: ORDER, campaignName: 'מלחמת השבטים', plan: 'regular', amountAgorot: 19900, state: 'VERIFIED', reference: 'GROW-123' }],
  'operatorView.view': { campaign: { kind: 'youth', goalAmount: 1000 }, organization: { name: 'סניף מרכז' }, counts: { participants: 30, staff: { guide: 2 } }, tasks: [{ tickets: 1, repeat: 'daily' }], raffle: { rulesSaved: true }, week: [{ day: '2026-12-19', reports: 9 }, { day: '2026-12-20', reports: 12 }] },
  'commerce.purchases': { items: [{ orderId: ORDER, plan: 'extended', listAgorot: 29900, discountPercent: 20, amountAgorot: 23920, state: 'PENDING', payUrl: 'https://pay.grow.test/p/link_1', cancellable: true, request: { kind: 'REFUND', status: 'OPEN' } }] },
  'commerce.requests': [{ kind: 'REFUND', status: 'IN_PROGRESS', reply: 'בטיפול', orderId: ORDER, campaignName: 'מלחמת השבטים' }],
  'commerce.applyCoupon': { status: 'applied', percent: 20 },
  'commerce.orgPlans': [{ organizationName: 'סניף מרכז', percent: 15, quota: 5, claimed: 1, active: true, campaigns: [C] }],
  'commerce.publicPrices': [{ code: 'extended', amountAgorot: 29900 }, { code: 'regular', amountAgorot: 19900 }, { code: 'upgrade', amountAgorot: 10000 }],
  'admin.customers': { items: [{ name: 'סניף מרכז', email: 'owner@example.com', campaigns: 2, live: 1, paidAgorot: 19900, openRequests: 1, agreementPercent: 15 }] },
  // the customer card shows "שולם": the single-customer answer has no paid_agorot, so the client sums the verified orders
  'admin.customer': { name: 'סניף מרכז', email: 'owner@example.com', paidAgorot: 19900, campaignsList: [{ name: 'מלחמת השבטים', plan: 'regular', participants: 31 }], orders: [{ orderId: ORDER, amountAgorot: 19900, state: 'VERIFIED', redeemed: true }], requests: [{ kind: 'REFUND', status: 'OPEN' }], agreement: { percent: 15, quota: 5, claimed: 1, version: 2 } },
  'admin.purchases': { items: [{ organizationName: 'סניף מרכז', amountAgorot: 19900, state: 'VERIFIED' }], next: 50 },
  'admin.exceptions': [{ reason: 'DUPLICATE_PAYMENT', status: 'OPEN', orderId: ORDER, amountAgorot: 19900, providerReference: 'grow:abc123' }],
  'admin.support': [{ organizationName: 'סניף מרכז', campaignName: 'מלחמת השבטים', kind: 'REFUND', policyVersion: 'refund-2026-12', version: 1, order: { state: 'VERIFIED', amountAgorot: 19900 } }],
  'admin.incidents': [{ title: 'איטיות בדיווחים', severity: 'minor', status: 'investigating', note: 'בבדיקה', version: 1 }],
  'admin.anomalies': { abandonedOrders: [{ orderId: ORDER, amountAgorot: 19900 }], activationClosing: [{ orderId: ORDER }], activationOverdue: [{ orderId: ORDER }], paymentExceptions: 1, capacityNear: [{ participants: 95, limit: 100 }], submissionBursts: [{ lastHour: 240 }], snapshotFailing: [{ failures: 3 }] },
  'admin.coupons': [{ code: 'HANUKKAH26', percent: 20, appliesTo: ['regular', 'extended'], maxRedemptions: 100, redeemed: 4, note: 'מבצע חנוכה' }],
  'admin.agreements': [{ organizationName: 'סניף מרכז', percent: 15, quota: 5, claimed: 1, note: 'הסכם רשת', version: 2 }],
  'admin.entitlements': { grants: [{ campaignName: 'מלחמת השבטים', plan: 'regular', days: 7, reason: 'פיצוי על תקלה' }], agreements: 1, couponsActive: 2, discountsActive: 3 },
  'admin.load': { submissions1h: 12, submissions24h: 140, pendingReports: 6, joins24h: 9, activeRuns: 3, snapshotDue: 1, paymentsPending: 2, databaseBytes: 123456789 },
  'admin.jobs': { snapshot: [{ campaignName: 'מלחמת השבטים', failures: 3 }], cron: [{ job: 'snapshot-publisher', status: 'failed', message: 'timeout' }], cronState: 'read' },
  'admin.status': { incidents: [{ title: 'איטיות בדיווחים' }], snapshotFailures: 1, snapshotDue: 2, verifiedUnapplied: 1, paymentExceptions: 1, supportOpen: 2, catalogFunctions: 700 },
  'admin.audit': [{ actorId: '00000000-0000-4000-8000-000000000001', action: 'customer.viewed' }],
  'extras.myTickets': { daily: 3, tasks: 12, manager: 2, total: 17, countsInFinal: true, finalTickets: 17, finalPool: 340, chancePct: 5, grants: [{ tickets: 2, reason: 'השתתפות בפעילות' }] },
  'extras.ticketTable': { people: 1, tickets: 17, rows: [{ profileId: P, name: 'דני', total: 17 }] },
  'extras.staffTickets': { groupId: G, givenToday: 2, leftToday: 28, rows: [{ profileId: P, manual: 2, mineToday: 1 }] },
  'city.get': { city: { id: CITY, cityName: 'ירושלים', mode: 'schools' }, board: { units: [{ key: X, participants: 30, points: 410, rank: 1 }], totals: { participants: 30 } }, members: [{ key: X, status: 'requested', population: 120 }], invites: [{ label: 'בית ספר', maxUses: 5, uses: 1 }], messages: [{ text: 'כל הכבוד לכולם' }] },
  'participantKit.standing': { points: 120, streak: 4, place: { rank: 3, of: 31, tied: 1 } },
}

interface Run { result?: unknown; error?: { name: string; code?: string; message: string }; hits: { fn: string; action: string; op: string | null; status: number }[]; rpcs: string[] }
const lookup = (over: Record<string, unknown> = {}) => (n: string, a: any) => {
  const f = n in over ? over[n] : FIXTURES[n]
  return typeof f === 'function' ? (f as (x: any) => unknown)(a) : f
}
async function run(call: Pick<Call, 'run' | 'db' | 'accepted'>): Promise<Run> {
  vi.stubGlobal('location', new URL('https://app.givemitz.test/'))
  vi.stubEnv('VITE_GM_ACCEPTED', call.accepted ?? DEFAULT_ACCEPTED)
  const c = await liveClient()
  seedProfile(c.local)
  c.setDb(lookup(call.db))
  const out: Run = { hits: c.net.hits, rpcs: [] }
  try { out.result = await call.run(c.api) } catch (e: any) { out.error = { name: e?.constructor?.name ?? 'Error', code: e?.code, message: String(e?.message) } }
  out.rpcs = c.net.calls.map((x) => x.name)
  return out
}

const exercised = new Set<string>()
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('every client call matches the server, both ways', () => {
  const runnable = CALLS.filter((c) => !EXCLUDED[c.name])
  it('the call list has unique names and every exclusion names a real call', () => {
    expect(new Set(CALLS.map((c) => c.name)).size).toBe(CALLS.length)
    for (const n of [...Object.keys(EXCLUDED), ...Object.keys(EXPECT_ERROR), ...Object.keys(EXPECT)]) expect(CALLS.map((c) => c.name)).toContain(n)
  })
  it.each(runnable.map((c) => [c.name, c] as const))('%s', async (name, call) => {
    const r = await run(call)
    for (const h of r.hits) { exercised.add(h.action); exercised.add(h.action.replace(/^control-/, '')); if (h.op) exercised.add(h.op) }
    expect(r.hits.length, 'the call reached an Edge function').toBeGreaterThan(0)
    expect(r.hits.filter((h) => h.status === 400), 'the server validator refused the body the client sent').toEqual([])
    expect(r.hits.filter((h) => h.status >= 500), 'the server could not shape the SQL answer').toEqual([])
    if (EXPECT_ERROR[name]) {
      expect(r.error?.code, 'the client got the specific refusal').toBe(EXPECT_ERROR[name])
      return
    }
    expect(r.error, 'the client mapper read the server answer').toBeUndefined()
    expect(r.rpcs.length, 'the server reached the database').toBeGreaterThan(0)
    if (name in EXPECT) expect(r.result).toMatchObject(EXPECT[name] as object)
  })
})

/** The server keeps these module codes: the client branches on some (quiz host retry, removed player) and shows the Hebrew text of all. */
describe('a refusal keeps its own code on the way back to the client', () => {
  const byName = (n: string) => CALLS.find((c) => c.name === n)!
  const fail = (code: string, message = '') => ({ error: { code, message } })
  const cases: [string, string, Record<string, unknown>, string][] = [
    ['the quiz moved on while the host pressed (host retries only on VERSION)', 'quiz.act', { gm_r72_commit: fail('40001', 'Version') }, 'VERSION'],
    ['a removed player', 'quiz.answer', { gm_r72_answer: fail('42501', 'Removed') }, 'REMOVED'],
    ['a device that never joined', 'quiz.answer', { gm_r72_answer: fail('42501', 'Not player') }, 'NOT_PLAYER'],
    ['an answer after the time ran out', 'quiz.answer', { gm_r72_answer: fail('23514', 'Late') }, 'LATE'],
    ['a second run while one is open', 'quiz.startRun', { gm_r72_run_start: fail('23505', 'Already running') }, 'ALREADY_RUNNING'],
    ['a chapter someone else just took', 'extras.tehillimClaim', { gm_r73_claim: fail('40001') }, 'TAKEN'],
    ['a guide over the daily ticket limit', 'extras.staffGrant', { gm_r80_staff_grant: fail('P2604') }, 'DAILY_GIVE_LIMIT'],
    ['a city with no free slot', 'city.create', { gm_r67_city_admin: fail('P0001', 'City limit reached') }, 'CITY_LIMIT'],
    ['a unit already in a city campaign', 'city.join', { gm_r67_unit: fail('P0001', 'Already in a city campaign') }, 'ALREADY_IN_CITY'],
  ]
  it.each(cases)('%s', async (_t, callName, db, code) => {
    const call = byName(callName)
    expect(call, callName).toBeDefined()
    const r = await run({ ...call, db })
    expect(r.error?.code).toBe(code)
  })
})

describe('coverage and error codes, read from the source', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })
  const literals = (files: string[]) => { const s = new Set<string>(); for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)+)['"`]/g)) s.add(m[1]); return s }
  /** kebab-case strings that the client and the server share but that are not actions or ops */
  const NOT_ACTIONS = new Set(['content-length', 'content-type', 'no-store', 'retry-after', 'utf-8', 'good-deed', 'city-consent-v1',
    'x-before-at', 'x-before-id', 'x-campaign-id', 'x-delete-on-reject', 'x-device-token', 'x-media-kind', 'x-mission-id', 'x-policy-version', 'x-profile-id', 'x-proof-action', 'x-proof-id', 'x-request-id', 'x-run-id', 'x-submission-id'])

  it('every action and op the app client sends was exercised above', () => {
    const appClient = ['src/api/live', 'src/vendor/gm/integration/daily-raffle-client.mjs', 'src/vendor/gm/integration/final-raffle-client.mjs', 'src/vendor/gm/integration/raffle-client.mjs']
      .map((p) => path.join(ROOT, p)).flatMap((p) => (statSync(p).isDirectory() ? walk(p) : [p]))
    const server = literals(walk(path.join(ROOT, 'backend/unified/supabase/functions')))
    const shared = [...literals(appClient)].filter((x) => server.has(x) && !NOT_ACTIONS.has(x))
    // participant-achievements, participant-private-rank: only in the list of reads that may travel together
    // raffle-client's admin-raffle-* are the pre-R79 owner draw screens: the app imports only approveRaffle from it
    const missing = shared.filter((x) => !exercised.has(x) && !['admin-raffle-draw', 'admin-raffle-status', 'participant-daily-surprise-claim', 'participant-achievements', 'participant-private-rank'].includes(x))
    expect(missing).toEqual([])
  })

  it('campaign-api passes on every error code its route modules send', () => {
    const fns = path.join(ROOT, 'backend/unified/supabase/functions')
    const index = readFileSync(path.join(fns, 'campaign-api/index.ts'), 'utf8')
    const table = index.slice(index.indexOf('const ERROR_MESSAGES'), index.indexOf('const STATUS_CODES'))
    const known = new Set([...table.matchAll(/\b([A-Z][A-Z0-9_]+):'/g)].map((m) => m[1]))
    const modules = [...new Set([...index.matchAll(/from '\.\.\/_shared\/([a-z0-9-]+\.mjs)'/g)].map((m) => m[1]))]
    const sent = new Set<string>()
    for (const f of modules) {
      const src = readFileSync(path.join(fns, '_shared', f), 'utf8')
      for (const m of src.matchAll(/(?:\bcode\s*:\s*|\br\(\s*|\?\s*|:\s*)'([A-Z][A-Z0-9_]{2,})'/g)) sent.add(m[1])
      for (const m of src.matchAll(/\[\s*'[^']*'\s*,\s*'([A-Z][A-Z0-9_]{2,})'\s*\]/g)) sent.add(m[1])
      for (const m of src.matchAll(/GIVEMITZ_[A-Z_]+\s*:\s*'([A-Z][A-Z0-9_]{2,})'/g)) sent.add(m[1])
    }
    // states and values that travel inside a successful answer, not as an error code
    const VALUES = new Set(['SEALED', 'OPENED', 'PENDING', 'REDEEMED', 'CANCELLED', 'MARKED', 'ALREADY', 'SELF_REPORTED', 'DONE', 'DAILY_LIMIT', 'REFUSED', 'UNDONE', 'ALREADY_UNDONE',
      'DRAFT', 'LIVE', 'ENDED', 'UPCOMING', 'RUNNING', 'SOLO', 'GROUP', 'SHARED', 'LOBBY', 'QUESTION_OPEN', 'QUESTION_LOCKED', 'REVEAL', 'PODIUM', 'APPROVED', 'REJECTED', 'ACTIVE', 'SELF_ONLY',
      'MODULE_DISABLED', 'NO_RUN', 'FULL', 'UPGRADE', 'READY', 'AUTO', 'MANUAL',
      // token words in realtime-token code, and the shop client's own error (thrown in the browser, never sent by the server)
      'HMAC', 'HS256', 'JWT', 'NONE', 'REWARD_SHOP_UNAVAILABLE'])
    const lost = [...sent].filter((c) => !known.has(c) && !VALUES.has(c)).sort()
    expect(lost).toEqual([])
  })
})
