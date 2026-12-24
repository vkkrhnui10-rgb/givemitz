/**
 * ws-participant (logic, no network): photo compression, gating, the live kit's wire shapes, the demo kit's R59 rules
 * (same refusals as the server), idempotent demo reports, in-app notes, the personal-area task grouping, the PWA
 * service worker (app shell only) and manifest. jsdom; canvas is a fake (no real image decoding here).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressImage, fitSize, PROOF_PNG, DEMO_JPEG, type CanvasLike } from '../src/lib/imageCompress'
import { participantKitFor, ruleInputError, lockText, progressOf, PLAIN_RULE, type MissionProgress } from '../src/api/participantKit'
import { createLiveParticipantKit } from '../src/api/live/participantKit'
import { routedParticipantKit } from '../src/api/routedParticipantKit'
import { demoParticipantKit, demoRuleRefusal, demoProofs } from '../src/api/demoParticipantKit'
import { demoAdapter } from '../src/api/demoAdapter'
import { proofFor } from '../src/api/live/proof'
import { readLiveConfig } from '../src/config/live'
import { ForbiddenError, RejectedError, UnavailableError } from '../src/api/contracts'
import { notesOf, pushNote, onNote, setNotesOptIn, unreadCount, markAllRead } from '../src/features/participant/notes'
import { groupTasks } from '../src/features/participant/MyArea'
import { serviceWorkerSource, MANIFEST } from '../scripts/pwa-plugin'
import type { Report, Task } from '../src/domain/app'

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('photo compression (canvas, no EXIF/location carried over)', () => {
  const fake = (out: (w: number, h: number, type: string) => Blob | null) => {
    const made: { w: number; h: number; type: string; q?: number }[] = []
    const canvas = (): CanvasLike => { const c: any = { width: 0, height: 0, getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }), toBlob: (cb: (b: Blob | null) => void, type: string, q?: number) => { made.push({ w: c.width, h: c.height, type, q }); cb(out(c.width, c.height, type)) } }; return c }
    return { made, canvas }
  }
  const photo = (type = 'image/jpeg') => new Blob([new TextEncoder().encode('\xff\xd8 Exif GPS 31.77,35.21 camera serial')], { type })
  it('fits within 1600px and 2 MP, never upscales', () => {
    expect(fitSize(4000, 3000, PROOF_PNG)).toEqual({ w: 1600, h: 1200 })
    expect(fitSize(1600, 1600, PROOF_PNG).w * fitSize(1600, 1600, PROOF_PNG).h).toBeLessThanOrEqual(2_000_000)
    expect(fitSize(800, 600, PROOF_PNG)).toEqual({ w: 800, h: 600 })
  })
  it('re-encodes through the canvas (output bytes are the canvas output, not the original file) as PNG for live', async () => {
    const f = fake((_w, _h, type) => new Blob([new Uint8Array([137, 80, 78, 71])], { type }))
    const out = await compressImage(photo(), PROOF_PNG, { decode: async () => ({ width: 4032, height: 3024, close: vi.fn() }), canvas: f.canvas })
    expect(out.type).toBe('image/png')
    expect(await out.text()).not.toContain('GPS')
    expect(f.made[0]).toMatchObject({ w: 1600, h: 1200, type: 'image/png' })
  })
  it('steps the size down until it fits, then gives up; demo uses JPEG 0.8', async () => {
    const f = fake((w, _h, type) => new Blob([new Uint8Array(w > 1100 ? 3 * 1024 * 1024 : 1000)], { type }))
    await compressImage(photo(), PROOF_PNG, { decode: async () => ({ width: 2000, height: 1000 }), canvas: f.canvas })
    expect(f.made.map((m) => m.w)).toEqual([1600, 1280, 1024])
    const g = fake(() => new Blob([new Uint8Array(5 * 1024 * 1024)], { type: 'image/png' }))
    await expect(compressImage(photo(), PROOF_PNG, { decode: async () => ({ width: 2000, height: 1000 }), canvas: g.canvas })).rejects.toThrow('REQUEST_TOO_LARGE')
    const j = fake((_w, _h, type) => new Blob([new Uint8Array(1000)], { type }))
    await compressImage(photo(), DEMO_JPEG, { decode: async () => ({ width: 2000, height: 1000 }), canvas: j.canvas })
    expect(j.made[0]).toMatchObject({ type: 'image/jpeg', q: 0.8 })
  })
  it('refuses non-images, empty and huge files before decoding', async () => {
    const decode = vi.fn()
    for (const b of [new Blob(['x'], { type: 'text/plain' }), new Blob([], { type: 'image/png' }), new Blob([new Uint8Array(16 * 1024 * 1024)], { type: 'image/png' })])
      await expect(compressImage(b, PROOF_PNG, { decode, canvas: () => ({}) as CanvasLike })).rejects.toThrow('INVALID_IMAGE')
    expect(decode).not.toHaveBeenCalled()
  })
})

describe('gating', () => {
  it("demo campaigns use the demo kit; live without the routed kit has none; 'mission-rules' is its own token", () => {
    expect(participantKitFor({ demo: true })).toBe(demoParticipantKit)
    expect(participantKitFor({ demo: false })).toBeNull() // vitest = demo build: no live kit wired
    const env = { VITE_GM_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', VITE_GM_PUBLISHABLE_KEY: 'sb_publishable_test' }
    expect(readLiveConfig({ ...env, VITE_GM_ACCEPTED: 'mission-rules' })?.accepted).toMatchObject({ missionRules: true, privateProof: false })
    expect(readLiveConfig(env)?.accepted?.missionRules).toBe(false)
  })
  it('live kit: rules refused as "not connected" without the token, and no photo review without private-proof', async () => {
    const owner = vi.fn(), transport = vi.fn()
    const k = createLiveParticipantKit({ owner, transport, findProfile: () => null, accepted: { missionRules: false, privateProof: false } })
    await expect(k.rulesRead(U(1))).rejects.toBeInstanceOf(UnavailableError)
    await expect(k.rulesMine(U(1), U(2))).rejects.toBeInstanceOf(UnavailableError)
    expect(owner).not.toHaveBeenCalled(); expect(transport).not.toHaveBeenCalled()
    expect(k.proofView).toBeUndefined(); expect(k.proofSetPolicy).toBeUndefined()
  })
  it('routed kit waits for the adapter; an adapter without a kit is "not connected"', async () => {
    await expect(routedParticipantKit(Promise.resolve({}), { privateProof: true }).rulesRead(U(1))).rejects.toBeInstanceOf(UnavailableError)
    expect(routedParticipantKit(Promise.resolve({}), { privateProof: false }).proofView).toBeUndefined()
  })
  it('photo flow: demo gets the local simulation; live needs private-proof', () => {
    expect(proofFor({ id: 'demo', demo: true })).not.toBeNull()
    expect(proofFor({ id: U(1), demo: false }, { cfg: readLiveConfig({ VITE_GM_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', VITE_GM_PUBLISHABLE_KEY: 'sb_publishable_test' }) })).toBeNull()
  })
})

describe('live kit wire (fake transport, owner path)', () => {
  const cred = { runId: U(9), profileId: U(2), deviceToken: 'a'.repeat(64) }
  it('rulesMine: credential body, server state mapped, unknown fields dropped; 409 MODULE_LOCKED = not connected', async () => {
    const transport = vi.fn(async (b: any) => ({ status: 200, data: { missions: { group_id: U(7), rules: [{ mission_id: U(3).toUpperCase(), kind: 'GROUP', steps: 1, target: 5, requires: [U(4)], done: 1, pending: 0, unlocked: true, complete: false, group_done: 3, shared_done: null, alias: 'x' }] } }, body: b }))
    const k = createLiveParticipantKit({ owner: vi.fn(), transport, findProfile: () => cred, accepted: { missionRules: true, privateProof: false } })
    const r = await k.rulesMine(U(1), U(2))
    expect(transport.mock.calls[0][0]).toEqual({ action: 'participant-missions', run_id: U(9), profile_id: U(2), device_token: 'a'.repeat(64) })
    expect(r).toEqual({ groupId: U(7), rules: [{ taskId: U(3), kind: 'group', steps: 1, target: 5, requires: [U(4)], done: 1, pending: 0, unlocked: true, complete: false, groupDone: 3, sharedDone: null }] })
    const locked = createLiveParticipantKit({ owner: vi.fn(), transport: async () => ({ status: 409, data: { code: 'MODULE_LOCKED' } }), findProfile: () => cred, accepted: { missionRules: true, privateProof: false } })
    await expect(locked.rulesMine(U(1), U(2))).rejects.toBeInstanceOf(UnavailableError)
    const nobody = createLiveParticipantKit({ owner: vi.fn(), transport, findProfile: () => null, accepted: { missionRules: true, privateProof: false } })
    await expect(nobody.rulesMine(U(1), U(2))).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('rulesSave: upper-case kind on the wire, cleared rule returns null; MODULE_LOCKED from the owner path = not connected', async () => {
    const owner = vi.fn(async () => ({ mission_rule: { mission_id: U(3), kind: 'SOLO', steps: 3, target: null, requires: [], version: 1, configured: true, changed: true } }))
    const k = createLiveParticipantKit({ owner, transport: vi.fn(), findProfile: () => cred, accepted: { missionRules: true, privateProof: false } })
    expect(await k.rulesSave(U(1), U(3), { kind: 'solo', steps: 3, target: null, requires: [] }, 0)).toMatchObject({ taskId: U(3), steps: 3, version: 1 })
    expect(owner.mock.calls[0]).toEqual(['write', U(1), 'admin-mission-rules', { op: 'save', mission_id: U(3), expected_version: 0, rules: { kind: 'SOLO', steps: 3, target: null, requires: [] } }])
    owner.mockResolvedValueOnce({ mission_rule: { mission_id: U(3), configured: false, version: 0, changed: true } } as any)
    expect(await k.rulesSave(U(1), U(3), PLAIN_RULE, 1)).toBeNull()
    owner.mockRejectedValueOnce(new RejectedError('MODULE_LOCKED'))
    await expect(k.rulesRead(U(1))).rejects.toBeInstanceOf(UnavailableError)
  })
  it('standing: server points, streak and private place; a disabled module stays null (never computed locally)', async () => {
    const transport = vi.fn(async (b: any) => b.action === 'participant-achievements'
      ? { status: 200, data: { achievements: { available: true, levels_enabled: true, streaks_enabled: true, level: 2, approved_points: 140, streak_days: 4 } } }
      : { status: 200, data: { insight: { available: true, rank: 3, participants: 40, approved_points: 140, tied_at_rank: 1, privacy_mode: 'SELF_ONLY' } } })
    const k = createLiveParticipantKit({ owner: vi.fn(), transport, findProfile: () => cred, accepted: { missionRules: false, privateProof: false } })
    expect(await k.standing(U(1), U(2))).toEqual({ points: 140, streak: 4, place: { rank: 3, of: 40, tied: 1 } })
    const off = createLiveParticipantKit({ owner: vi.fn(), transport: async () => ({ status: 200, data: { achievements: { available: false, reason: 'MODULE_DISABLED' }, insight: { available: false } } }), findProfile: () => cred, accepted: { missionRules: false, privateProof: false } })
    expect(await off.standing(U(1), U(2))).toEqual({ points: null, streak: null, place: null })
  })
  it('photo review/policy only with private-proof; read returns the PNG; set sends the version', async () => {
    const read = vi.fn(async () => new Blob([new Uint8Array([1])], { type: 'image/png' }))
    const policy = vi.fn(async (_c: string, set?: any) => ({ policy: { delete_on_reject: !!set?.deleteOnReject, version: set ? set.version + 1 : 0, retention_days_after_end: 30, changed: !!set } }))
    const k = createLiveParticipantKit({ owner: vi.fn(), transport: vi.fn(), findProfile: () => null, accepted: { missionRules: false, privateProof: true }, proof: { read, policy } })
    expect((await k.proofView!(U(1), U(5))).type).toBe('image/png')
    expect(await k.proofPolicy!(U(1))).toEqual({ deleteOnReject: false, version: 0, retentionDays: 30 })
    expect(await k.proofSetPolicy!(U(1), true, 0)).toEqual({ deleteOnReject: true, version: 1, retentionDays: 30 })
    expect(policy.mock.calls[1][1]).toEqual({ deleteOnReject: true, version: 0 })
    await expect(k.proofView!(U(1), 'nope')).rejects.toBeInstanceOf(RejectedError)
  })
})

describe('demo kit: the same rules as the server (R59)', () => {
  const rep = (p: Partial<Report>): Report => ({ id: crypto.randomUUID(), campaignId: 'demo', taskId: 'a', profileId: 'p1', profileName: 'x', createdAt: Date.now(), status: 'approved', points: 5, ...p })
  it('locks until the required task is APPROVED; steps; group and shared targets; cycles refused', async () => {
    await demoParticipantKit.rulesSave('demo', 'b', { kind: 'solo', steps: 1, target: null, requires: ['a'] }, 0)
    await demoParticipantKit.rulesSave('demo', 's', { kind: 'solo', steps: 2, target: null, requires: [] }, 0)
    await demoParticipantKit.rulesSave('demo', 'g', { kind: 'group', steps: 1, target: 2, requires: [] }, 0)
    await demoParticipantKit.rulesSave('demo', 'h', { kind: 'shared', steps: 1, target: 1, requires: [] }, 0)
    await expect(demoParticipantKit.rulesSave('demo', 'a', { kind: 'solo', steps: 1, target: null, requires: ['b'] }, 0)).rejects.toBeInstanceOf(RejectedError)
    await expect(demoParticipantKit.rulesSave('demo', 'b', { kind: 'solo', steps: 1, target: null, requires: ['a'] }, 0)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    expect(demoRuleRefusal('demo', [rep({ taskId: 'a', status: 'pending' })], { taskId: 'b', profileId: 'p1' })).toBe('MISSION_LOCKED')
    expect(demoRuleRefusal('demo', [rep({ taskId: 'a' })], { taskId: 'b', profileId: 'p1' })).toBeNull()
    expect(demoRuleRefusal('demo', [rep({ taskId: 'a', profileId: 'p2' })], { taskId: 'b', profileId: 'p1' })).toBe('MISSION_LOCKED')
    expect(demoRuleRefusal('demo', [rep({ taskId: 's', status: 'pending' }), rep({ taskId: 's' })], { taskId: 's', profileId: 'p1' })).toBe('MISSION_COMPLETE')
    expect(demoRuleRefusal('demo', [], { taskId: 'g', profileId: 'p1' })).toBe('MISSION_LOCKED') // no group
    expect(demoRuleRefusal('demo', [rep({ taskId: 'g', groupId: 'A' }), rep({ taskId: 'g', groupId: 'A', profileId: 'p2' })], { taskId: 'g', profileId: 'p3', groupId: 'A' })).toBe('MISSION_COMPLETE')
    expect(demoRuleRefusal('demo', [rep({ taskId: 'g', groupId: 'A' }), rep({ taskId: 'g', groupId: 'A', profileId: 'p2' })], { taskId: 'g', profileId: 'p3', groupId: 'B' })).toBeNull()
    expect(demoRuleRefusal('demo', [rep({ taskId: 'h', profileId: 'p9' })], { taskId: 'h', profileId: 'p1' })).toBe('MISSION_COMPLETE')
    expect(await demoParticipantKit.rulesSave('demo', 'b', PLAIN_RULE, 1)).toBeNull()
  })
  it('demo report path: same id twice = one report (replay safe); a locked task is refused; a required photo is enforced', async () => {
    const c = (await demoAdapter.campaigns.get('demo'))!
    const t = c.tasks[0]
    const r = { id: crypto.randomUUID(), campaignId: 'demo', taskId: t.id, profileId: 'p1', profileName: 'x', createdAt: Date.now(), points: t.points }
    const a = await demoAdapter.reports.submit(r), b = await demoAdapter.reports.submit(r)
    expect(b).toEqual(a)
    expect((await demoAdapter.reports.list('demo')).filter((x) => x.id === r.id)).toHaveLength(1)
    await demoParticipantKit.rulesSave('demo', c.tasks[1].id, { kind: 'solo', steps: 1, target: null, requires: [c.tasks[2].id] }, 0)
    await expect(demoAdapter.reports.submit({ ...r, id: crypto.randomUUID(), taskId: c.tasks[1].id })).rejects.toMatchObject({ code: 'MISSION_LOCKED' })
    await demoAdapter.campaigns.update('demo', { tasks: c.tasks.map((x, i) => (i === 3 ? { ...x, proof: 'required', approval: 'manual' } : x)) })
    await expect(demoAdapter.reports.submit({ ...r, id: crypto.randomUUID(), taskId: c.tasks[3].id })).rejects.toMatchObject({ code: 'PROOF_REQUIRED' })
    const withPhoto = crypto.randomUUID()
    demoProofs.put('demo', withPhoto, 'data:image/jpeg;base64,AAAA')
    const saved = await demoAdapter.reports.submit({ ...r, id: withPhoto, taskId: c.tasks[3].id })
    expect(saved).toMatchObject({ status: 'pending', hasProof: true })
  }, 20_000)
})

describe('texts and grouping', () => {
  const p = (x: Partial<MissionProgress>): MissionProgress => ({ taskId: 'x', kind: 'solo', steps: 1, target: null, requires: [], done: 0, pending: 0, unlocked: true, complete: false, groupDone: null, sharedDone: null, ...x })
  it('lock text names the required task; progress shows group/shared/steps', () => {
    expect(lockText(p({ unlocked: false, requires: ['a'] }), () => 'פתיחה')).toBe('ייפתח אחרי ש"פתיחה" תאושר')
    expect(lockText(p({ kind: 'group', unlocked: false }), () => '')).toContain('בקבוצה')
    expect(progressOf(p({ kind: 'group', target: 10, groupDone: 4 }))).toEqual({ value: 4, max: 10, label: 'הקבוצה שלך' })
    expect(progressOf(p({ steps: 3, done: 5 }))).toEqual({ value: 3, max: 3, label: 'שלבים' })
    expect(ruleInputError({ kind: 'solo', steps: 2, target: null, requires: [] }, { taskId: 't', repeatOnce: true, quiz: false, groups: 0, taskIds: ['t'] })).toContain('יותר מדיווח אחד')
    expect(ruleInputError({ kind: 'group', steps: 1, target: 5, requires: [] }, { taskId: 't', repeatOnce: false, quiz: false, groups: 0, taskIds: ['t'] })).toContain('אין קבוצות')
    expect(ruleInputError({ kind: 'shared', steps: 1, target: 100, requires: ['u'] }, { taskId: 't', repeatOnce: false, quiz: false, groups: 0, taskIds: ['t', 'u'] })).toBeNull()
  })
  it('personal area groups tasks: now / locked / upcoming / done', () => {
    const now = Date.now()
    const t = (id: string, x: Partial<Task> = {}): Task => ({ id, kind: 'custom', title: id, points: 1, repeat: 'unlimited', approval: 'manual', active: true, ...x })
    const g = groupTasks([t('open'), t('lock'), t('soon', { scheduledFrom: new Date(now + 36e5).toISOString() }), t('done'), t('gone', { availableUntil: new Date(now - 1000).toISOString() }), t('off', { active: false })],
      { lock: p({ taskId: 'lock', unlocked: false }), done: p({ taskId: 'done', complete: true }) }, now, () => false)
    expect([g.now, g.locked, g.soon, g.done].map((l) => l.map((x) => x.id))).toEqual([['open'], ['lock'], ['soon'], ['done']])
  })
  it('in-app notes: once per key, pop-up only when opted in, unread count', () => {
    const seen: boolean[] = []
    const stop = onNote((n) => seen.push(n.toast))
    expect(pushNote('c', 'p', { key: 'k1', text: 'הקבוצה השלימה', toast: true })).toBe(true)
    expect(pushNote('c', 'p', { key: 'k1', text: 'again', toast: true })).toBe(false)
    setNotesOptIn('c', false)
    pushNote('c', 'p', { key: 'k2', text: 'שקט', toast: true })
    stop()
    expect(seen).toEqual([true, false])
    expect(unreadCount('c', 'p')).toBe(2)
    markAllRead('c', 'p'); expect(unreadCount('c', 'p')).toBe(0)
    expect(notesOf('c', 'p').map((n) => n.key)).toEqual(['k2', 'k1'])
  })
})

describe('PWA: app shell only', () => {
  it('the service worker caches same-origin hashed assets and the shell, never API, cross-origin or query URLs', async () => {
    const src = serviceWorkerSource(['./assets/index-abc.js', './assets/index-abc.css'], 'v1')
    const handlers: Record<string, (e: any) => void> = {}
    let kind = 'text/javascript'
    const put = vi.fn(), match = vi.fn(async () => undefined)
    const self: any = { registration: { scope: 'https://app.givemitz.test/' }, addEventListener: (t: string, h: any) => { handlers[t] = h }, skipWaiting: vi.fn(), clients: { claim: vi.fn() } }
    const caches = { open: async () => ({ addAll: vi.fn(), put }), match, keys: async () => [], delete: vi.fn() }
    const fetchFn = vi.fn(async () => ({ ok: true, type: 'basic', headers: new Headers({ 'content-type': kind }), clone: () => ({}) }))
    new Function('self', 'caches', 'fetch', 'URL', src)(self, caches, fetchFn, URL)
    const fire = (url: string, mode = 'no-cors', method = 'GET') => { let responded = false; handlers.fetch({ request: { url, mode, method }, respondWith: () => { responded = true } }); return responded }
    expect(fire('https://app.givemitz.test/assets/index-abc.js')).toBe(true)
    expect(fire('https://app.givemitz.test/pwa/icon-192.png')).toBe(true)
    expect(fire('https://abcdefghijklmnop.supabase.co/functions/v1/campaign-api', 'cors', 'POST')).toBe(false)
    expect(fire('https://abcdefghijklmnop.supabase.co/functions/v1/campaign-api')).toBe(false)
    expect(fire('https://cdn.example.test/snapshots/abc.json')).toBe(false)
    expect(fire('https://app.givemitz.test/assets/index-abc.js?x=1')).toBe(false)
    expect(fire('https://app.givemitz.test/snapshot.json')).toBe(false)
    expect(fire('https://app.givemitz.test/', 'navigate')).toBe(true)
    expect(src).not.toMatch(/supabase|localStorage|indexedDB/)
    // while a new version goes up the host answers a missing file with the page itself: that must never be kept as a script
    await new Promise((r) => setTimeout(r)); put.mockClear()
    kind = 'text/html; charset=utf-8'; fire('https://app.givemitz.test/assets/new-1.js'); await new Promise((r) => setTimeout(r)); expect(put).not.toHaveBeenCalled()
    kind = 'text/javascript'; fire('https://app.givemitz.test/assets/new-1.js'); await new Promise((r) => setTimeout(r)); expect(put).toHaveBeenCalledTimes(1)
  })
  it('manifest: installable (standalone, start_url, 192 + 512 + maskable icons), Hebrew RTL', () => {
    expect(MANIFEST).toMatchObject({ display: 'standalone', start_url: './', scope: './', lang: 'he', dir: 'rtl' })
    expect(MANIFEST.icons.map((i) => `${i.sizes}:${i.purpose}`)).toEqual(['192x192:any', '512x512:any', '512x512:maskable'])
  })
})
