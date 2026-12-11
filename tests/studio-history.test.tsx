/**
 * Studio version history (D1). Contract tests with a mocked transport and the demo store; not Edge/DB acceptance.
 * Live: request shapes for studio-editor history-list / history-get, answer checks, error mapping.
 * Demo: keeps the last 5 versions. UI: the "גרסאות קודמות" panel shows only with the capability, and "שחזר" saves
 * the old document as a NEW version (nothing deleted).
 */
import { act } from 'react'
import axe from 'axe-core'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { createWorkspaceClient } from 'gm/integration/workspace-client.mjs'
import { createLiveStudio, historyError, revisionsFrom } from '../src/api/live/studio'
// This build "accepted" the feature (VITE_GM_ACCEPTED), without switching the app to live mode.
vi.mock('../src/config/accepted', () => ({ liveAccepted: () => true }))
import { createLiveAdapter, mapError } from '../src/api/live/liveAdapter'
import { createDemoStudio } from '../src/api/demoStudio'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError } from '../src/api/contracts'
import { api } from '../src/api'
import type { Campaign, Snapshot } from '../src/domain/app'
import { HISTORY_KEEP, historyOf, type FlyerDoc } from '../src/domain/studio'
import { historyFailure, historyFor, restoreRevision } from '../src/pages/dashboard/studio/history'
import { Ctx, type DashCtx } from '../src/pages/dashboard/ctx'
import { StudioTab } from '../src/pages/dashboard/studio/StudioTab'
import { ToastProvider } from '../src/components/ui/kit'

const URL_ = 'https://abcdefghijklmnop.supabase.co/'
const KEY = 'sb_publishable_test_key_123'
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CAMPAIGN = U(10), DOC = U(20)
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const DRAFT = { type: 'achievement', title: 'מלחמת השבטים', headline: 'תראו כמה עשינו', metrics: [{ value: '1,240', label: 'נקודות' }] }
const doc = (headline = 'תראו כמה עשינו'): FlyerDoc => { const d = makeDocument(DRAFT, { theme: 'youth', format: 'square' }); d.content.headline = headline; return d }
const SAVED = (v: number) => `2026-12-1${v % 10}T10:00:00.000Z`

/** createLiveStudio on the real workspace client (real request building) over a mocked fetch. */
function live(handler: (body: Record<string, any>) => Response) {
  const calls: { url: string; body: Record<string, any>; auth: string | null }[] = []
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body))
    calls.push({ url: String(input), body, auth: new Headers(init.headers).get('authorization') })
    return handler(body)
  }) as unknown as typeof fetch
  const client = createWorkspaceClient({ projectUrl: URL_, publishableKey: KEY, getAccessToken: async () => 'header.payload.sig', fetchImpl })
  const scopes: string[] = []
  const studio = createLiveStudio({
    run: async (kind, fn) => { try { return await fn() } catch (e) { throw mapError(e, kind) } },
    scopeFor: async (id) => { scopes.push(id); return {} as never },
    acct: async () => ({ api: client }) as never,
  })
  return { studio, calls, scopes }
}

describe('live history adapter', () => {
  it('history-list: request shape and mapping (newest first)', async () => {
    const h = live(() => json({ id: DOC, current_version: 7, revisions: [{ version: 6, name: 'ב', saved_at: SAVED(6) }, { version: 4, name: 'א', saved_at: SAVED(4) }] }))
    const r = await h.studio.history(CAMPAIGN, DOC.toUpperCase())
    expect(r).toEqual({ id: DOC, currentVersion: 7, revisions: [{ version: 6, name: 'ב', savedAt: SAVED(6) }, { version: 4, name: 'א', savedAt: SAVED(4) }] })
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0].url).toMatch(/\/functions\/v1\/studio-editor$/)
    expect(h.calls[0].body).toEqual({ action: 'history-list', campaign_id: CAMPAIGN, id: DOC })
    expect(h.calls[0].auth).toBe('Bearer header.payload.sig')
    // the same session path as every other studio call: the campaign scope is opened first
    expect(h.scopes).toEqual([CAMPAIGN])
  })
  it('history-get: request shape, the document is checked like a normal get', async () => {
    const h = live((b) => json({ id: DOC, current_version: 7, version: b.version, name: 'ב', document: doc('גרסה ישנה') }))
    const r = await h.studio.historyGet(CAMPAIGN, DOC, 6)
    expect(h.calls[0].body).toEqual({ action: 'history-get', campaign_id: CAMPAIGN, id: DOC, version: 6 })
    expect(r).toMatchObject({ id: DOC, version: 6, currentVersion: 7, name: 'ב' })
    expect(r.document.schema).toBe(1)
    expect((r.document as FlyerDoc).content.headline).toBe('גרסה ישנה')
  })
  it('refuses bad input before any request', async () => {
    const h = live(() => json({}))
    await expect(h.studio.history(CAMPAIGN, 'nope')).rejects.toBeInstanceOf(RejectedError)
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 0)).rejects.toBeInstanceOf(RejectedError)
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 1.5)).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls).toHaveLength(0)
  })
  it('a malformed answer is unavailable, never a list', () => {
    const rev = (version: number) => ({ version, name: 'x', saved_at: SAVED(version) })
    expect(() => revisionsFrom({ id: U(99), current_version: 3, revisions: [] }, DOC)).toThrow(UnavailableError)
    expect(() => revisionsFrom({ id: DOC, current_version: 9, revisions: [8, 7, 6, 5, 4, 3].map(rev) }, DOC)).toThrow(UnavailableError) // more than 5
    expect(() => revisionsFrom({ id: DOC, current_version: 9, revisions: [rev(5), rev(6)] }, DOC)).toThrow(UnavailableError) // not newest first
    expect(() => revisionsFrom({ id: DOC, current_version: 5, revisions: [rev(5)] }, DOC)).toThrow(UnavailableError) // not older than current
    expect(() => revisionsFrom({ id: DOC, current_version: 5, revisions: [{ version: 4, name: 'x', saved_at: 'never' }] }, DOC)).toThrow(UnavailableError)
    expect(revisionsFrom({ id: DOC, current_version: 1, revisions: [] }, DOC).revisions).toEqual([])
  })
  it('history-get answer for another version or a broken document is unavailable', async () => {
    let answer: Record<string, unknown> = { id: DOC, current_version: 7, version: 5, name: 'x', document: doc() }
    const h = live(() => json(answer))
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 6)).rejects.toBeInstanceOf(UnavailableError)
    answer = { id: DOC, current_version: 6, version: 6, name: 'x', document: doc() }
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 6)).rejects.toBeInstanceOf(UnavailableError)
    answer = { id: DOC, current_version: 7, version: 6, name: 'x', document: { schema: 1, type: 'nope' } }
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 6)).rejects.toBeInstanceOf(UnavailableError)
    // layered (schema 2) versions only where this deployment saves them
    answer = { id: DOC, current_version: 7, version: 6, name: 'x', document: { schema: 2 } }
    await expect(h.studio.historyGet(CAMPAIGN, DOC, 6)).rejects.toMatchObject({ code: 'STUDIO_NEWER_FORMAT' })
  })
  it('maps server answers: DISABLED hides calmly, 403/42501 and an aged-out version are STUDIO_NOT_FOUND, 401 is the session', async () => {
    const at = (status: number, code: string) => live(() => json({ code, error: 'x' }, status)).studio
    // review finding 4: a 403 is about this one design (e.g. deleted in another tab), never a reason to hide history for all
    await expect(at(403, 'FORBIDDEN').history(CAMPAIGN, DOC)).rejects.toMatchObject({ code: 'STUDIO_NOT_FOUND' })
    await expect(at(409, 'DISABLED').history(CAMPAIGN, DOC)).rejects.toMatchObject({ code: 'FEATURE_NOT_ACCEPTED' })
    await expect(at(409, 'LIMIT_OR_CONFLICT').historyGet(CAMPAIGN, DOC, 3)).rejects.toMatchObject({ code: 'STUDIO_NOT_FOUND' })
    await expect(at(401, 'UNAUTHENTICATED').history(CAMPAIGN, DOC)).rejects.toBeInstanceOf(ForbiddenError)
    await expect(at(503, 'UNAVAILABLE').history(CAMPAIGN, DOC)).rejects.toBeInstanceOf(NetworkError)
    await expect(at(400, 'INVALID_INPUT').history(CAMPAIGN, DOC)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(historyError({ code: 'FEATURE_NOT_ACCEPTED' })).toMatchObject({ code: 'FEATURE_NOT_ACCEPTED' })
    expect(historyFailure(new UnavailableError('FEATURE_NOT_ACCEPTED'))).toBe('off')
    expect(historyFailure(new RejectedError('DISABLED'))).toBe('off')
    expect(historyFailure(new RejectedError('VERSION_CONFLICT'))).toBe('conflict')
    expect(historyFailure(new RejectedError('LIMIT_OR_CONFLICT'))).toBe('conflict')
    expect(historyFailure(new RejectedError('STUDIO_NOT_FOUND'))).toBe('gone')
    expect(historyFailure(new NetworkError())).toBe('other')
  })
  it('through the full live adapter, a deployment that has not accepted history sends nothing and hides calmly', async () => {
    const fetchImpl = vi.fn(async () => json({})) as unknown as typeof fetch
    const a = createLiveAdapter({ projectUrl: URL_, publishableKey: KEY, turnstileSiteKey: null, publicOrigin: null, accepted: {} }, {
      fetchImpl,
      session: { read: async () => ({ userId: U(1), sessionId: U(2), accessToken: 'header.payload.sig', email: 'a@b.co', emailVerified: true, name: 'x' }) } as any,
    })
    const h = historyOf(a.studio)!
    expect(h).toBeTruthy()
    await expect(h.history(CAMPAIGN, DOC)).rejects.toMatchObject({ code: 'FEATURE_NOT_ACCEPTED' })
    expect((fetchImpl as any).mock.calls.filter(([u]: [string]) => String(u).includes('studio-editor'))).toHaveLength(0)
  })
})

const demoCampaign = { id: 'demo', name: 'דמו', state: 'live', startsAt: new Date(Date.now() - 36e5).toISOString(), durationHours: 48, goal: null, demo: true } as unknown as Campaign
const demoSnap = { participants: 3, approvedPoints: 10, approvedReports: 2 } as unknown as Snapshot

describe('demo history', () => {
  it('a full browser drops old history versions first; a design save does not fail because of history (review finding 6)', async () => {
    localStorage.clear()
    const s = createDemoStudio({ get: async () => demoCampaign, snap: async () => demoSnap })
    let v = 0
    for (let i = 1; i <= 6; i++) v = (await s.save('c1', { id: DOC, version: v, name: `שם ${i}`, document: doc(`כותרת ${i}`) })).version
    expect((await s.history('c1', DOC)).revisions).toHaveLength(HISTORY_KEEP)
    // From now on the browser is "full": a write fits only if the total stays at or below what is stored now.
    const used = () => Object.keys(localStorage).reduce((n, k) => n + k.length + (localStorage.getItem(k) ?? '').length, 0)
    const limit = used()
    const real = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, val: string) {
      const other = Object.keys(this).filter((x) => x !== k).reduce((n, x) => n + x.length + (this.getItem(x) ?? '').length, 0)
      if (other + k.length + val.length > limit) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, k, val)
    })
    try {
      const NEW = U(21)
      const m = await s.save('c1', { id: NEW, version: 0, name: 'חדש', document: doc('עיצוב חדש') })
      expect(m.version).toBe(1)
      expect((await s.list('c1')).map((x) => x.id)).toContain(NEW)
      expect((await s.history('c1', DOC)).revisions.length).toBeLessThan(HISTORY_KEEP)
    } finally { spy.mockRestore() }
  })
  it('keeps the last 5 versions, newest first; restore saves a new version and deletes nothing', async () => {
    localStorage.clear()
    const s = createDemoStudio({ get: async () => demoCampaign, snap: async () => demoSnap })
    let v = 0
    for (let i = 1; i <= 8; i++) v = (await s.save('c1', { id: DOC, version: v, name: `שם ${i}`, document: doc(`כותרת ${i}`) })).version
    expect(v).toBe(8)
    const h = await s.history('c1', DOC)
    expect(h.currentVersion).toBe(8)
    expect(h.revisions.map((r) => r.version)).toEqual([7, 6, 5, 4, 3])
    expect(h.revisions).toHaveLength(HISTORY_KEEP)
    expect(h.revisions[0].name).toBe('שם 7')
    const old = await s.historyGet('c1', DOC, 4)
    expect((old.document as FlyerDoc).content.headline).toBe('כותרת 4')
    await expect(s.historyGet('c1', DOC, 2)).rejects.toMatchObject({ code: 'STUDIO_NOT_FOUND' })
    await expect(s.historyGet('c1', DOC, 8)).rejects.toBeInstanceOf(RejectedError)

    // restore = save the old document on top of the current version
    const r = await restoreRevision(s, s, 'c1', DOC, 8, 4)
    expect(r.meta.version).toBe(9)
    const now = await s.get('c1', DOC)
    expect((now.document as FlyerDoc).content.headline).toBe('כותרת 4')
    expect(now.name).toBe('שם 4')
    const after = await s.history('c1', DOC)
    expect(after.revisions.map((x) => x.version)).toEqual([8, 7, 6, 5, 4])
    expect(after.revisions[0].name).toBe('שם 8') // the replaced version is kept
    expect((await s.list('c1')).length).toBe(1)

    // a stale screen gets VERSION_CONFLICT and nothing is saved
    await expect(restoreRevision(s, s, 'c1', DOC, 8, 5)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    expect((await s.get('c1', DOC)).version).toBe(9)

    // deleting the design removes its history too
    await s.remove('c1', DOC, 9)
    await expect(s.history('c1', DOC)).rejects.toMatchObject({ code: 'STUDIO_NOT_FOUND' })
  }, 20000)
})

describe('capability gate', () => {
  const studio = historyOf(api.studio)
  it('demo campaign: shown; live: only with capabilities.studio_history_v1 (mapped as caps.studioHistory)', () => {
    expect(studio).toBeTruthy()
    const base = { id: U(5), demo: false } as unknown as Campaign
    expect(historyFor({ ...base, demo: true } as Campaign)).toBeTruthy()
    expect(historyFor(base)).toBeNull()
    expect(historyFor({ ...base, modules: { caps: { dailyChallenge: true } } } as unknown as Campaign)).toBeNull()
    expect(historyFor({ ...base, modules: { caps: { studioHistory: false } } } as unknown as Campaign)).toBeNull()
    expect(historyFor({ ...base, modules: { caps: { studioHistory: true } } } as unknown as Campaign, undefined, true)).toBeTruthy()
    // live server says yes, but this build did not accept 'studio-history': stays hidden
    expect(historyFor({ ...base, modules: { caps: { studioHistory: true } } } as unknown as Campaign, undefined, false)).toBeNull()
    // an api without history methods never shows the panel
    expect(historyFor({ ...base, demo: true } as Campaign, { list: () => {} })).toBeNull()
  })
})

describe('studio home UI', () => {
  const tick = (ms = 700) => act(() => new Promise((r) => setTimeout(r, ms)))
  const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)
  async function mount(c: Campaign) {
    const ctx = { c, setC: () => {}, save: async () => {}, go: () => {} } as unknown as DashCtx
    const el = document.createElement('div'); document.body.append(el)
    const root = createRoot(el)
    await act(async () => { root.render(<ToastProvider><Ctx.Provider value={ctx}><StudioTab /></Ctx.Provider></ToastProvider>) })
    await tick(1500)
    return { el, root }
  }
  it('shows "גרסאות קודמות" only with the capability; restore saves a new version', async () => {
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    HTMLCanvasElement.prototype.getContext = (() => null) as never
    localStorage.clear()
    await api.auth.signInWithGoogle()
    const c = (await api.campaigns.get('demo'))!
    // two saves: version 2 keeps version 1
    const m1 = await api.studio.save('demo', { id: DOC, version: 0, name: 'פלייר', document: doc('ראשונה') })
    await api.studio.save('demo', { id: DOC, version: m1.version, name: 'פלייר', document: doc('שנייה') })

    // live campaign without the capability: no history button
    const off = await mount({ ...c, demo: false })
    expect(off.el.textContent).toContain('העיצובים שלי')
    expect(btn(off.el, 'גרסאות קודמות של פלייר')).toBeUndefined()
    act(() => off.root.unmount()); off.el.remove()

    // capability reported (or the demo): the button opens the panel with the versions
    const on = await mount({ ...c, demo: false, modules: { caps: { studioHistory: true } } } as unknown as Campaign)
    const open = btn(on.el, 'גרסאות קודמות של פלייר')!
    expect(open).toBeTruthy()
    await act(async () => { open.click() }); await tick(800)
    const sheet = on.el.querySelector('.sd-hist')!
    expect(sheet).toBeTruthy()
    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.querySelectorAll('.sd-hist__list [role="radio"]').length).toBe(1)
    expect(sheet.textContent).toContain('גרסה 1')
    await tick(600)
    // accessibility of the panel (jsdom + axe; colour contrast is not measurable here)
    const ax = await axe.run(sheet, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } })
    expect(ax.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([])
    const restore = btn(sheet, 'שחזר')!
    expect(restore.disabled).toBe(false)
    await act(async () => { restore.click() }); await tick(1200)
    const now = await api.studio.get('demo', DOC)
    expect(now.version).toBe(3)
    expect((now.document as FlyerDoc).content.headline).toBe('ראשונה')
    const h = await historyOf(api.studio)!.history('demo', DOC)
    expect(h.revisions.map((r) => r.version)).toEqual([2, 1])
    // the panel now lists both earlier versions
    expect(on.el.querySelectorAll('.sd-hist__list [role="radio"]').length).toBe(2)
    act(() => on.root.unmount()); on.el.remove()
  }, 30000)
})
