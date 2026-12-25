import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { channel, me, view } from './helpers/quizView'
import type { PublicView, RunState } from '../src/features/quiz/engine'

const RT = vi.hoisted(() => ({ made: 0, closed: 0, tokens: [] as string[], push: null as null | ((v: unknown) => void), status: null as null | ((s: string) => void) }))
vi.mock('@supabase/realtime-js', () => ({ RealtimeClient: class {
  constructor() { RT.made++ }
  async setAuth(t: string) { RT.tokens.push(t) }
  disconnect() { RT.closed++ }
  channel() { return { on(_a: string, _b: unknown, f: (m: unknown) => void) { RT.push = (v) => f({ payload: v }) }, subscribe(f: (s: string) => void) { RT.status = f; f('SUBSCRIBED') }, async unsubscribe() {} } }
} }))
const { startSync, pollDelay, safetyDelay, untilItWorks } = await import('../src/features/quiz/sync')
const { answeredNow, mineOf, needsMine, readSpread, resultNow } = await import('../src/features/quiz/mine')
const { ServerClock } = await import('../src/features/quiz/clock')

const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
beforeEach(() => { vi.useFakeTimers(); Object.assign(RT, { made: 0, closed: 0, tokens: [], push: null, status: null }) })
afterEach(() => { vi.useRealTimers() })
const settle = async () => { await vi.dynamicImportSettled(); await run(0) }

/** One phone: the real sync with the page's own rule of what it must read. `rank`: does the server send the rank with the result? */
async function phone(rank: boolean) {
  let v = view('LOBBY', 1), mine = mineOf(v, me()), reads = 0
  const h = startSync(channel(), async () => { reads++; mine = mineOf(v, me({ rank: v.state === 'LEADERBOARD' || (rank && v.state === 'ANSWER_REVEAL') ? 1 : null })); return v }, (x) => { v = x }, { first: v, readAfter: (x) => (needsMine(x, mine) ? Math.random() * readSpread(x.state) : null) })
  await settle(); await run(3000)
  let ver = 1
  return { h, push: async (s: RunState, i: number, ms: number) => { v = view(s, ++ver, i, s === 'QUESTION_OPEN' ? { endsAt: Date.now() + ms } : {}); RT.push!(v); await run(ms) }, count: () => { const n = reads; reads = 0; return n } }
}
const question = async (p: Awaited<ReturnType<typeof phone>>, i: number) => {
  for (let k = 0; k < 5; k++) await p.push('QUESTION_INTRO', i, 700) // the question, and four answers one by one
  await p.push('QUESTION_OPEN', i, 20_000); await p.push('QUESTION_LOCKED', i, 1100); await p.push('ANSWER_REVEAL', i, 9000); await p.push('LEADERBOARD', i, 6500)
}

describe('reads of one phone, with push', () => {
  it('one personal read per question; two while the server does not send the rank with the result', async () => {
    const a = await phone(true); expect(a.count()).toBeLessThanOrEqual(1) // the one after connecting
    for (let i = 0; i < 5; i++) await question(a, i)
    expect(a.count()).toBe(5); a.h.stop()
    const b = await phone(false); b.count()
    for (let i = 0; i < 5; i++) await question(b, i)
    expect(b.count()).toBe(10); b.h.stop()
  })
  it('after the end: one last read, the connection closes, and nothing is asked ever again', async () => {
    const p = await phone(true); p.count()
    await p.push('PODIUM', 2, 30_000); expect(p.count()).toBe(1)
    await p.push('COMPLETED', 2, 10_000); expect(p.count()).toBe(1)
    expect(RT.closed).toBe(1)
    await run(3 * 3600_000); document.dispatchEvent(new Event('visibilitychange')); await run(10_000)
    expect(p.count()).toBe(0); expect(vi.getTimerCount()).toBe(0)
  })
  it('a read after the reveal that failed is tried again within seconds', async () => {
    let v = view('QUESTION_LOCKED', 5), fail = 2, at = 0
    const t0 = () => Date.now(); let start = 0
    const h = startSync(channel(), async () => { if (start && fail-- > 0) throw new Error('blip'); at = t0(); return v }, (x) => { v = x }, { first: v, readAfter: () => 100 })
    await settle(); await run(3000)
    start = t0(); v = view('ANSWER_REVEAL', 6); RT.push!(v); await run(9000)
    expect(at - start).toBeGreaterThan(0); expect(at - start).toBeLessThan(8000); h.stop()
  })
  it('a push that is older than the screen is ignored', async () => {
    const got: number[] = []
    const h = startSync(channel(), async () => null, (x) => got.push(x.version), { first: view('LOBBY', 4) })
    await settle(); RT.push!(view('STARTING', 5)); RT.push!(view('LOBBY', 4)); expect(got).toEqual([5]); h.stop()
  })
  it('the token is renewed on the open connection; a connection that fell is opened again with the new one', async () => {
    let n = 0
    const h = startSync(channel(), async () => view('LOBBY', 1), () => {}, { first: view('LOBBY', 1), renew: async () => ({ ...channel(), token: `n${++n}` }) })
    await settle(); await run(14 * 60_000 + 100); await settle()
    expect(RT.tokens).toContain('n1'); expect(RT.made).toBe(1)
    RT.status!('CLOSED'); await run(14 * 60_000 + 100); await settle()
    expect(RT.made).toBe(2); expect(RT.tokens).toContain('n2'); h.stop()
  })
  it('a phone whose own clock is ten minutes behind still renews in time', async () => {
    let asked = 0; const behind = 10 * 60_000
    const h = startSync({ ...channel(), expiresAt: Date.now() + behind + 15 * 60_000 }, async () => view('LOBBY', 1), () => {}, { first: view('LOBBY', 1), now: () => Date.now() + behind, renew: async () => { asked++; return null } })
    await settle(); await run(14 * 60_000 + 100); expect(asked).toBe(1); h.stop()
  })
})

describe('reads without push', () => {
  const perMinute = async (s: RunState, minutes = 3) => {
    let n = 0; const v = view(s, 3)
    const h = startSync(null, async () => { n++; return v }, () => {}, { first: v })
    await run(minutes * 60_000); h.stop(); return n / minutes
  }
  it('rests while the game rests', async () => {
    expect(await perMinute('LOBBY')).toBeLessThan(12)
    expect(await perMinute('QUESTION_OPEN')).toBeLessThan(20)
    expect(await perMinute('ANSWER_REVEAL')).toBeLessThan(20)
    expect(await perMinute('PAUSED')).toBeLessThan(10)
    expect(await perMinute('PODIUM')).toBeLessThan(6)
    expect(await perMinute('COMPLETED')).toBeLessThan(0.5)
    expect(pollDelay('PODIUM', false, 20 * 60_000)).toBe(50_000) // the host left without finishing
    expect(pollDelay('LOBBY', false, 10 * 60_000)).toBe(5000)    // a waiting room must hear the start
    expect(safetyDelay('QUESTION_OPEN', 100_000)).toBe(115_000)
  })
})

describe('which question my numbers belong to', () => {
  const locked = mineOf(view('QUESTION_LOCKED', 5, 0), me({ answeredCurrent: ['o1'] }))
  it('an answer to the last question is never the answer to this one', () => {
    expect(answeredNow(locked, view('QUESTION_LOCKED', 5, 0))).toEqual(['o1'])
    expect(answeredNow(locked, view('QUESTION_OPEN', 7, 1))).toBeNull()
  })
  it('a result counts only when it was read after the reveal, and a cancelled question asks again', () => {
    const v = view('ANSWER_REVEAL', 6, 0)
    expect(resultNow(locked, v)).toBeNull(); expect(needsMine(v, locked)).toBe(true)
    const m = mineOf(v, me({ rank: 2 }))
    expect(needsMine(v, m)).toBe(false); expect(needsMine(view('LEADERBOARD', 7, 0), m)).toBe(false)
    const off: PublicView = { ...view('LEADERBOARD', 8, 0), question: { ...view('LEADERBOARD', 8, 0).question!, voided: true } }
    expect(needsMine(off, m)).toBe(true)
    for (const s of ['QUESTION_INTRO', 'QUESTION_OPEN', 'QUESTION_LOCKED', 'PAUSED'] as const) expect(needsMine(view(s, 9, 1), m)).toBe(false)
  })
})

describe('the clock', () => {
  it('a late message never gives time that is not there, also when it waited for a sleeping phone; a changed device clock is measured again', () => {
    const c = new ServerClock()
    expect(c.sample(10_000 - 900, 10_000)).toBe(-900) // a push that took 900 ms
    expect(c.sample(20_000 - 60, 20_000)).toBe(-60)   // a quick read
    expect(c.sample(30_000 - 800, 30_000)).toBe(-60)  // another slow one changes nothing
    // the phone was locked: what waited for it comes at once, each message with another delay
    expect(c.sample(40_000 - 8000, 40_000)).toBe(-60)
    expect(c.sample(40_000 - 5500, 40_010)).toBe(-60)
    expect(c.sample(40_000 - 20_000, 40_020)).toBe(-60)
    expect(c.sample(41_000 - 70, 41_000)).toBe(-60)
    // the phone's own clock was moved a minute forward: the second message that says so is believed
    expect(c.sample(50_000 - 60_000, 50_000)).toBe(-60)
    expect(c.sample(53_000 - 60_100, 53_000)).toBe(-60_100)
  })
})

describe('the first read', () => {
  it('is tried again by itself until it works, and stops when the answer is final', async () => {
    let n = 0; const got: string[] = [], bad: boolean[] = []
    untilItWorks(async () => { if (++n < 4) throw new Error('blip'); return 'ok' }, (x) => got.push(x), (_e, f) => bad.push(f), () => false)
    await run(30_000); expect(got).toEqual(['ok']); expect(bad).toEqual([false, false, false])
    n = 0; untilItWorks(async () => { n++; throw new Error('no such code') }, () => {}, (_e, f) => bad.push(f), () => true)
    await run(60_000); expect(n).toBe(1); expect(bad.at(-1)).toBe(true); expect(vi.getTimerCount()).toBe(0)
  })
})
