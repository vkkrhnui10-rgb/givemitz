/** The player's page, the control room and the big screen against a pretend server: weak networks, pauses, fast hands and people who leave. */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { RejectedError, UncertainError } from '../src/api/contracts'
import type { HostAction, HostView, PublicView } from '../src/features/quiz/engine'
import { U, channel, hostView, me, view } from './helpers/quizView'

const S = vi.hoisted(() => ({ qa: null as any, push: null as null | ((v: unknown) => void), locks: 0, freed: 0 }))
vi.mock('../src/api/quiz', async (o) => ({ ...(await o<object>()), quizForCode: () => S.qa, quizFor: () => S.qa }))
vi.mock('@supabase/realtime-js', () => ({ RealtimeClient: class { async setAuth() {} disconnect() {} channel() { return { on(_a: string, _b: unknown, f: (m: unknown) => void) { S.push = (v) => f({ payload: v }) }, subscribe(f: (s: string) => void) { f('SUBSCRIBED') }, async unsubscribe() {} } } } }))
vi.mock('../src/features/participant/useParticipant', () => ({ useParticipant: () => ({ active: { id: '00000000-0000-4000-8000-000000000009', name: 'דנה' }, profiles: [] }) }))
vi.mock('../src/api', async (o) => { const r = await o<any>(); return { ...r, api: { ...r.api, campaigns: { ...r.api.campaigns, bySlug: async () => null, get: async () => ({ id: U(1), name: 'קמפיין', slug: 'camp-aa', demo: false }) } } } })
vi.mock('../src/features/quiz/stagefx', async (o) => ({ ...(await o<object>()), StageFx: class { offset = 0; paint() {} start() {} size() {} stop() {} theme() {} go() {} burst() {} rain() {} } }))
const { PlayPage } = await import('../src/features/quiz/PlayPage')
const { HostPage } = await import('../src/features/quiz/HostPage')
const { ScreenPage } = await import('../src/features/quiz/ScreenPage')

let root: Root | null = null
/** in short steps: React shows what changed only between them */
const tick = async (ms = 20) => { for (const end = Date.now() + ms; ;) { await act(() => new Promise((r) => setTimeout(r, 15))); if (Date.now() >= end) return } }
const text = () => document.body.textContent ?? ''
const button = (t: string) => [...document.querySelectorAll<HTMLElement>('button,[role=menuitem]')].filter((b) => b.textContent!.includes(t)).pop()!
const tap = async (t: string, ms = 20) => { expect(button(t), `כפתור ${t}: ${text()}`).toBeTruthy(); await act(async () => { button(t).click() }); await tick(ms) }
const mount = async (n: ReactNode) => { const el = document.createElement('div'); document.body.append(el); root = createRoot(el); await act(async () => root!.render(n)); await tick() }
const push = (v: PublicView) => act(async () => { S.push!(v) })
beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), addEventListener() {}, removeEventListener() {} })) as never
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { S.locks++; return { release: async () => { S.freed++ } } } } })
})
beforeEach(() => { S.push = null; S.locks = 0; S.freed = 0; localStorage.clear(); sessionStorage.clear() })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })

const look = { campaignId: U(1), slug: 'camp-aa', runId: U(5), title: 'חידון', state: 'LOBBY', demo: false }
const tiles = () => document.querySelectorAll('button.qs-tile').length

describe('the player', () => {
  /** the server: `now` is what a read gives, `answer` what an answer gives */
  const enter = async (first: PublicView, mine = me(), more: object = {}) => {
    const srv = { view: first, me: mine, reads: 0 }
    S.qa = { mode: 'live', lookup: async () => look, join: async () => ({ view: srv.view, me: srv.me, channel: channel() }), state: async () => { srv.reads++; return { view: srv.view, me: srv.me, channel: null } }, answer: async () => ({ accepted: true }), ...more }
    await mount(<PlayPage code="123456" />); await tap('כניסה לחידון', 60)
    return srv
  }
  it('an answer that met a pause waits, and goes out by itself when the question goes on', async () => {
    let open = false; const sent: string[][] = []
    const srv = await enter(view('QUESTION_OPEN', 5), me(), { answer: async (_c: string, _p: string, _r: string, _q: number, ch: string[]) => { sent.push(ch); if (!open) throw new RejectedError('CLOSED'); return { accepted: true } } })
    srv.view = view('PAUSED', 6, 0, { pausedFrom: 'QUESTION_OPEN' })
    await tap('תפוח', 60)
    expect(text()).toContain('הפסקה קצרה')
    open = true; srv.view = view('QUESTION_OPEN', 7); await push(srv.view); await tick(60)
    expect(text()).toContain('התשובה נקלטה!'); expect(sent).toEqual([['o1'], ['o1']])
  })
  it('an answer that is really late says so', async () => {
    const srv = await enter(view('QUESTION_OPEN', 5), me(), { answer: async () => { throw new RejectedError('CLOSED') } })
    srv.view = view('QUESTION_LOCKED', 6); await tap('תפוח', 60)
    expect(text()).toContain('השאלה כבר נסגרה')
  })
  it('a retry of the last question never touches the answer to this one', async () => {
    let n = 0
    const srv = await enter(view('QUESTION_OPEN', 5), me(), { answer: async (_c: string, _p: string, _r: string, q: number) => { if (q === 0) { if (n++) throw new RejectedError('CLOSED'); throw new UncertainError() } return { accepted: true } } })
    await tap('תפוח')
    await push(srv.view = view('QUESTION_INTRO', 6, 1)); await push(srv.view = view('QUESTION_OPEN', 7, 1))
    await tap('אגס'); expect(text()).toContain('התשובה נקלטה!')
    await tick(1300)
    expect(text()).toContain('התשובה נקלטה!'); expect(tiles()).toBe(0); expect(n).toBe(1) // and it stopped asking
  })
  it('the answer to the last question does not lock the next one', async () => {
    await enter(view('QUESTION_LOCKED', 5), me({ answeredCurrent: ['o1'] }))
    await push(view('QUESTION_INTRO', 6, 1)); await push(view('QUESTION_OPEN', 7, 1))
    expect(tiles()).toBe(2); expect(text()).not.toContain('נקלטה')
  })
  it('whoever was taken out is told, and the phone stops asking', async () => {
    const srv = await enter(view('LOBBY', 5, 0, { players: 3 }))
    await tick(2100)
    srv.me = me({ removed: true }); srv.view = view('LOBBY', 6, 0, { players: 2 })
    await push(srv.view); await tick(3100)
    expect(text()).toContain('יצאתם מהחידון'); expect(S.freed).toBe(S.locks)
    const n = srv.reads; await push(view('QUESTION_OPEN', 7)); await tick(100); expect(srv.reads).toBe(n)
  }, 10_000)
  it('leaving while joining leaves nothing behind; the screen stays on only while playing', async () => {
    let join!: (x: unknown) => void, reads = 0
    S.qa = { mode: 'live', lookup: async () => look, join: () => new Promise((r) => (join = r)), state: async () => { reads++; return { view: view('LOBBY', 1), me: me() } } }
    await mount(<PlayPage code="123456" />); await tap('כניסה לחידון')
    act(() => root!.unmount()); root = null
    join({ view: view('LOBBY', 1), me: me(), channel: channel() }); await tick(2200)
    expect(S.push).toBeNull(); expect(reads).toBe(0)
    await enter(view('LOBBY', 1)); expect(S.locks).toBe(1); expect(S.freed).toBe(0)
    act(() => root!.unmount()); root = null; await tick(); expect(S.freed).toBe(1)
  }, 10_000)
  it('a weak moment is not "no such quiz": it keeps trying, and the button tries now', async () => {
    let bad = true
    S.qa = { mode: 'live', lookup: async () => { if (bad) throw new UncertainError(); return look } }
    await mount(<PlayPage code="123456" />)
    expect(text()).not.toContain('לא נמצא'); expect(text()).toContain('החיבור חלש')
    bad = false; await tap('לנסות שוב'); expect(text()).toContain('כניסה לחידון')
  })
  it('a voice that the big screen left at zero comes back on joining', async () => {
    const { sound } = await import('../src/features/quiz/sound')
    localStorage.setItem('givemitz:quiz:mix', JSON.stringify({ voice: 0, music: 0.5, fx: 0.8 })); sound.mix.voice = 0
    await enter(view('LOBBY', 1)); expect(sound.mix.voice).toBe(1)
  })
})

describe('the host\'s voice on the phone', () => {
  it('a new broadcast is joined, also when the host was "on air" all along', async () => {
    const { ListenerMedia } = await import('../src/features/quiz/media')
    const { sound } = await import('../src/features/quiz/sound')
    const start = vi.spyOn(ListenerMedia.prototype, 'start').mockResolvedValue()
    sound.ctx = { state: 'running', currentTime: 0, resume: async () => {} } as never
    const air = (version: number, n: number) => view('LOBBY', version, 0, { media: { mode: 'mic', live: true, micOn: true, n } })
    S.qa = { mode: 'live', lookup: async () => look, join: async () => ({ view: air(1, 1), me: me(), channel: channel() }), state: async () => ({ view: air(1, 1), me: me() }), listenMedia: () => ({}) }
    await mount(<PlayPage code="123456" />); await tap('כניסה לחידון', 60); expect(start).toHaveBeenCalledTimes(1)
    await push(air(2, 1)); expect(start).toHaveBeenCalledTimes(1)
    await push(air(3, 2)); expect(start).toHaveBeenCalledTimes(2)
    act(() => root!.unmount()); root = null; sound.ctx = null
  })
})

describe('the control room', () => {
  const room = async (first: HostView, step: (v: HostView, a: HostAction) => HostView, ms = 5) => {
    const srv = { view: first, acts: [] as [string, number][], done: [] as string[], lose: 0, ids: [] as string[] }
    S.qa = { mode: 'live', host: async () => ({ view: srv.view, channel: channel() }), hostMedia: () => ({ stop: async () => {} }), screen: async () => ({ view: srv.view, channel: null }),
      act: async (_c: string, _r: string, a: HostAction, expected: number, id: string) => {
        srv.acts.push([a.t, expected]); await new Promise((r) => setTimeout(r, ms))
        if (srv.ids.includes(id)) return srv.view
        if (expected !== srv.view.version) throw new RejectedError('VERSION')
        srv.ids.push(id); srv.done.push(a.t); srv.view = step(srv.view, a)
        if (srv.lose-- > 0) throw new UncertainError()
        return srv.view
      } }
    localStorage.setItem('givemitz:quiz:pace:v1', 'manual')
    await mount(<HostPage campaignId={U(1)} runId={U(5)} />)
    return srv
  }
  const same = (v: HostView) => ({ ...v, version: v.version + 1 })
  const cancelQuestion = async () => { await act(async () => { document.querySelector<HTMLElement>('[aria-label="עוד פעולות"]')!.click() }); await tick(); await tap('ביטול השאלה הזאת') }

  it('a confirmed action is done even if the game moved on while the host was asked', async () => {
    const srv = await room(hostView('QUESTION_LOCKED', 5), same)
    await cancelQuestion()
    srv.view = hostView('ANSWER_REVEAL', 6)
    await tap('ביטול השאלה', 60)
    expect(srv.done).toEqual(['void'])
  })
  it('a question that is already behind is not swapped for the next one: the host is told', async () => {
    const srv = await room(hostView('LEADERBOARD', 5), same)
    await cancelQuestion()
    srv.view = hostView('QUESTION_INTRO', 6, 1)
    await tap('ביטול השאלה', 60)
    expect(srv.done).toEqual([]); expect(document.querySelector('[role=alert]')?.textContent).toContain('לא בוטלה')
  })
  it('a lost answer is asked again with the same request: +10 seconds are given once', async () => {
    const srv = await room(hostView('QUESTION_OPEN', 5), same); srv.lose = 1
    await tap('+10', 900); expect(srv.done).toEqual(['extend']); expect(document.querySelector('[role=alert]')).toBeNull()
  })
  const intro = (shown: number, v: number) => hostView('QUESTION_INTRO', v, 1, { intro: { shown, total: 4 } })
  const next = (v: HostView, a: HostAction) => a.t !== 'next' ? same(v) : v.state === 'LEADERBOARD' ? intro(0, v.version + 1) : v.state === 'QUESTION_INTRO' ? (v.intro!.shown < 4 ? intro(v.intro!.shown + 1, v.version + 1) : hostView('QUESTION_OPEN', v.version + 1, 1)) : v
  const space = async (gap: number) => { await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })) }); await tick(gap) }
  it('a double tap moves one step, on a slow and on a quick connection', async () => {
    for (const ms of [250, 5]) {
      const srv = await room(hostView('LEADERBOARD', 5), next, ms)
      await space(120); await space(600)
      expect(srv.view.intro).toEqual({ shown: 0, total: 4 })
      act(() => root!.unmount()); root = null; document.body.innerHTML = ''
    }
  })
  it('fast presses still bring up the answers one after the other, and never open the clock by surprise', async () => {
    const srv = await room(intro(0, 5), next, 150)
    await space(60); await space(900); expect(srv.view.intro!.shown).toBe(2)
    await space(600); await space(60); await space(900)
    expect(srv.view.state).toBe('QUESTION_INTRO'); expect(srv.view.intro!.shown).toBe(4)
    await space(600); expect(srv.view.state).toBe('QUESTION_OPEN')
  }, 10_000)
  it('a later read without the split of the answers does not turn "1 of 1" into "0 of 0"', async () => {
    const srv = await room(hostView('QUESTION_LOCKED', 5), (v) => hostView('ANSWER_REVEAL', v.version + 1))
    await space(100); expect(text()).toContain('צדקו 1 מתוך 1')
    const r = srv.view.reveal!; srv.view = { ...srv.view, reveal: { ...r, dist: { ...r.dist, counts: {}, answered: 0, correct: 0, eligible: 0 } } }
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) }); await tick(60)
    expect(text()).toContain('צדקו 1 מתוך 1')
  })
})

describe('the big screen', () => {
  it('starts by itself when the first read failed, and is told about every change', async () => {
    let bad = true; const v = view('LOBBY', 1)
    S.qa = { mode: 'live', screen: async () => { if (bad) throw new UncertainError(); return { view: v, channel: channel() } } }
    await mount(<ScreenPage code="123456" />)
    expect(button('לנסות שוב')).toBeTruthy(); bad = false; await tap('לנסות שוב', 60)
    expect(text()).toContain('חידון'); await push(view('CANCELLED', 2)); expect(text()).toContain('החידון בוטל')
    expect(S.locks).toBe(1)
  })
  it('its own volume is not kept for the player on this device', async () => {
    const { sound } = await import('../src/features/quiz/sound')
    sound.apply({ voice: 0.7, music: 0.5, fx: 0.8 })
    S.qa = { mode: 'live', screen: async () => ({ view: view('LOBBY', 1), channel: null }) }
    await mount(<ScreenPage code="123456" />); await tap('הפעלת המוזיקה')
    expect(sound.mix.voice).toBe(0); expect(JSON.parse(localStorage.getItem('givemitz:quiz:mix')!).voice).toBe(0.7)
  })
})
