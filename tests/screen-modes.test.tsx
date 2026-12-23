/**
 * Big screen: opening vs results mode, calm join bursts (fake timers), name privacy, reduced motion.
 * Data comes only from the mocked public view (the same shared snapshot the page reads). No browser visual check.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign, Snapshot } from '../src/domain/app'
import { LOBBY, planBursts } from '../src/pages/screen/lobby'

const H = vi.hoisted(() => ({ view: null as any, set: null as null | ((v: any) => void) }))
vi.mock('../src/features/live/usePublicView', async () => {
  const React = await import('react')
  return { usePublicView: () => { const [v, s] = React.useState(H.view); H.set = s; return { view: v, retry: () => {}, refresh: () => {} } } }
})

const CID = '00000000-0000-4000-8000-0000000000c1'
let reduce = false
const camp = (privacy: Campaign['privacy'], extra: Partial<Campaign> = {}): Campaign => ({
  id: CID, slug: 'live-camp', name: 'ערב פתיחה', orgKind: 'youth', template: 'night', description: '', taskKinds: [], tasks: [], groups: [], competition: 'personal',
  startsAt: new Date(Date.now() - 10 * 60_000).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72, expiresAt: new Date(Date.now() + 864e5).toISOString() },
  createdAt: '', demo: false, source: 'public', privacy, ...extra,
} as Campaign)
const people = (names: string[]) => names.map((name, i) => ({ name, points: 100 - i }))
const snap = (participants: number, names: string[], extra: Partial<Snapshot> = {}): Snapshot => ({ campaignId: CID, generatedAt: Date.now(), participants, approvedPoints: 50, approvedReports: 5, groups: [], people: people(names), feed: [], demo: false, ...extra })
const view = (c: Campaign, s: Snapshot) => ({ status: 'ready', campaign: c, snapshot: s, features: [], generatedAt: s.generatedAt, delayed: false, provisional: true })

let root: Root | null = null
async function mount(hash: string, v: any) {
  window.location.hash = hash
  H.view = v
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  const { ScreenPage } = await import('../src/pages/screen/ScreenPage')
  await act(async () => { root!.render(<ScreenPage slug="live-camp" />) })
}
const push = async (v: any) => { await act(async () => { H.set!(v) }) }
const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }) }
const tiles = () => [...document.querySelectorAll('.scr__wall li:not(.scr__waiting)')]
const fresh = () => document.querySelectorAll('.scr__wall li.is-new').length

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia = ((q: string) => ({ matches: reduce && /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  document.documentElement.requestFullscreen = (async () => {}) as any
})
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); reduce = false })
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers() })

describe('burst plan', () => {
  it('small bursts (max 3), calm gaps, spread across the snapshot window', () => {
    expect(planBursts(0, 90_000)).toEqual([])
    expect(planBursts(1, 90_000)).toEqual([{ delay: LOBBY.firstDelay, size: 1 }])
    const p = planBursts(7, 90_000)
    expect(p.map((b) => b.size)).toEqual([3, 2, 2])
    expect(p.every((b) => b.size <= LOBBY.maxPerBurst)).toBe(true)
    expect(p.slice(1).every((b) => b.delay >= LOBBY.minGap && b.delay <= LOBBY.maxGap)).toBe(true)
    const short = planBursts(15, 30_000)
    expect(short.slice(1).every((b) => b.delay >= LOBBY.minGap)).toBe(true) // never faster than minGap
    expect(short.reduce((a, b) => a + b.delay, 0)).toBeLessThanOrEqual(30_000) // done before the next snapshot
  })
})

describe('big screen modes', () => {
  it('opening mode: count is the hero, joins arrive in calm bursts; results mode: no join events', async () => {
    const c = camp('full')
    await mount('#/c/live-camp/tv?mode=opening', view(c, snap(10, ['אבי כהן', 'בת-אל לוי'])))
    expect(document.querySelector('.scr--open')).toBeTruthy()
    expect(document.body.textContent).toContain('כבר בפנים')
    expect(tiles().map((t) => t.textContent)).toEqual(['אבי כהן', 'בת-אל לוי']) // first snapshot: shown at once, no pop
    expect(fresh()).toBe(0)
    // next snapshot: +7 people, two of them with names → 7 tiles in bursts of ≤3, not all at once
    await push(view(c, snap(17, ['אבי כהן', 'בת-אל לוי', 'גיל', 'דנה'])))
    expect(tiles().length).toBe(2)
    await advance(LOBBY.firstDelay)
    expect(tiles().length).toBe(5)
    expect(fresh()).toBe(3)
    expect(document.querySelector('.scr__burst')?.textContent).toContain('+3')
    await advance(LOBBY.minGap - 1)
    expect(tiles().length).toBe(5) // calm: nothing before the gap
    await advance(LOBBY.maxGap)
    expect(tiles().length).toBe(7)
    await advance(LOBBY.maxGap)
    expect(tiles().length).toBe(9)
    expect(tiles().filter((t) => t.classList.contains('is-anon')).length).toBe(5) // joins the snapshot has no name for
    // switch to results: the wall and the burst line are gone, standings show instead
    await act(async () => { (document.querySelector('.scr__mode') as HTMLButtonElement).click() })
    expect(document.querySelector('.scr--open')).toBeNull()
    expect(document.querySelector('.scr__wall')).toBeNull()
    expect(document.body.textContent).toContain('הושג עד כה')
    await push(view(c, snap(30, ['אבי כהן', 'זיו'])))
    await advance(20_000)
    expect(document.querySelector('.scr__wall')).toBeNull()
    expect(document.querySelector('.scr__burst')).toBeNull()
  })
  it('a big jump is summarised: at most maxTilesPerSnapshot tiles are animated', async () => {
    const c = camp('full')
    await mount('#/c/live-camp/tv?mode=opening', view(c, snap(10, [])))
    await push(view(c, snap(400, [])))
    await advance(120_000)
    expect(tiles().length).toBe(LOBBY.maxTilesPerSnapshot)
  })
  it('auto mode: opening near the start, results later; ?mode= overrides', async () => {
    await mount('#/c/live-camp/tv', view(camp('full'), snap(3, [])))
    expect(document.querySelector('.scr--open')).toBeTruthy()
    act(() => root?.unmount())
    await mount('#/c/live-camp/tv', view(camp('full', { startsAt: new Date(Date.now() - 5 * 3600_000).toISOString() }), snap(3, [])))
    expect(document.querySelector('.scr--open')).toBeNull()
    act(() => root?.unmount())
    await mount('#/c/live-camp/tv?mode=results', view(camp('full'), snap(3, [])))
    expect(document.querySelector('.scr--open')).toBeNull()
  })
})

describe('name privacy on the big screen', () => {
  it('hidden: no name is ever rendered (lobby or leaders), only the count and anonymous tiles', async () => {
    const c = camp('hidden')
    const secret = ['יוסף כהן', 'מרים לוי']
    await mount('#/c/live-camp/tv?mode=opening', view(c, snap(5, secret, { feed: [{ id: 'f1', name: 'יוסף כהן', task: 'x', points: 1, at: Date.now() }] })))
    await push(view(c, snap(8, [...secret, 'שרה'])))
    await advance(60_000)
    const t = document.body.textContent ?? ''
    for (const n of [...secret, 'שרה']) expect(t).not.toContain(n)
    expect(tiles().length).toBe(3)
    expect(tiles().every((x) => x.classList.contains('is-anon'))).toBe(true)
    await act(async () => { (document.querySelector('.scr__mode') as HTMLButtonElement).click() })
    for (const n of [...secret, 'שרה']) expect(document.body.textContent).not.toContain(n)
    expect(document.querySelector('.scr__recent')).toBeNull()
  })
  it('initials: only initials, even if a longer name reached the client', async () => {
    await mount('#/c/live-camp/tv?mode=opening', view(camp('initials'), snap(2, ['יוסף כהן'])))
    expect(tiles().map((x) => x.textContent)).toEqual(['י. כ.'])
    expect(document.body.textContent).not.toContain('יוסף')
  })
})

describe('reduced motion', () => {
  it('no pacing and no pop animation: arrivals are added at once', async () => {
    reduce = true
    const c = camp('full')
    await mount('#/c/live-camp/tv?mode=opening', view(c, snap(1, ['א'])))
    await push(view(c, snap(6, ['א', 'ב'])))
    expect(tiles().length).toBe(6)
    expect(fresh()).toBe(0)
  })
})

describe('demo screen', () => {
  it('the example campaign simulates arrivals in the same calm bursts and says "לדוגמה"', async () => {
    await mount('#/c/demo/tv?mode=opening', view(camp('full', { id: 'demo', slug: 'demo', demo: true }), snap(46, ['יוסף מ.', 'אריאל ש.'], { demo: true })))
    expect(document.body.textContent).toContain('לדוגמה')
    await advance(LOBBY.firstDelay)
    const n1 = tiles().length
    expect(n1).toBeGreaterThan(0)
    expect(n1).toBeLessThanOrEqual(LOBBY.maxPerBurst + 2)
    await advance(10_000 + LOBBY.firstDelay)
    expect(tiles().length).toBeGreaterThan(n1)
  })
})

describe('a11y bits', () => {
  it('clock is a timer and the brand is an image with a name', async () => {
    await mount('#/c/live-camp/tv?mode=results', view(camp('full'), snap(3, [])))
    expect(document.querySelector('.scr__clock')?.getAttribute('role')).toBe('timer')
    expect(document.querySelector('[role="img"][aria-label="GiveMitz"]')).toBeTruthy()
  })
})
