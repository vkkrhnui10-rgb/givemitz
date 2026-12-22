/** The live quiz show: the timing rules, and what the screens say in words. */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { beatDelay, podiumActs, raceNews, raceRows, revealPlan, tensionAt } from '../src/features/quiz/beat'
import { Finish, Race, Tile, useReveal } from '../src/features/quiz/show'
import type { PublicView } from '../src/features/quiz/engine'

let root: Root | null = null, box: HTMLDivElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
const render = (n: ReactNode) => { box = document.createElement('div'); document.body.append(box); root = createRoot(box); act(() => root!.render(n)) }
const text = () => box.textContent ?? ''

type Row = NonNullable<PublicView['board']>[number]
const row = (name: string, score: number, rank: number, up = 0): Row => ({ name, avatar: 'fox.1.0', score, rank, up })
const opts = ['36', '44', '8', '28'].map((text, i) => ({ id: `o${i + 1}`, text }))

describe('timing', () => {
  it('two devices with different clocks pulse on the same beat', () => {
    // same moment: device A is 700 ms behind the server, device B is 1300 ms ahead
    const server = 1_000_250
    expect(beatDelay(700, 1000, server - 700)).toBe(beatDelay(-1300, 1000, server + 1300))
    expect(beatDelay(0, 1000, server)).toBe(-250)
  })
  it('tension grows with the time and the last five seconds are always tense', () => {
    expect(tensionAt(20_000, 20_000)).toBe(0)
    expect(tensionAt(60_000, 120_000)).toBeCloseTo(0.5)
    expect(tensionAt(5000, 120_000)).toBeGreaterThanOrEqual(0.86)
    expect(tensionAt(0, 20_000)).toBe(1)
    let last = -1
    for (let ms = 20_000; ms >= 0; ms -= 500) { const x = tensionAt(ms, 20_000); expect(x).toBeGreaterThanOrEqual(last); last = x }
  })
  it('the most tempting wrong answer leaves last, and the right one is never thrown out', () => {
    const p = revealPlan(opts, ['o1'], { counts: { o1: 5, o2: 3, o3: 0, o4: 1 } })
    expect(p.out.map((x) => x.id)).toEqual(['o3', 'o4', 'o2'])
    expect(p.hitAt).toBeGreaterThan(p.out[2].at)
    expect(revealPlan(opts, ['o1', 'o3'], { counts: {} }).out.map((x) => x.id)).not.toContain('o3')
  })
})

describe('race and podium', () => {
  const prev = [row('נועה', 900, 1), row('דוד', 800, 2), row('הלל', 700, 3)]
  it('a racer starts from the last place and score; a newcomer has none', () => {
    const r = raceRows(prev, [row('הלל', 1700, 1, 2), row('נועה', 900, 2, -1), row('מיכל', 850, 3, 4)])
    expect(r.map((x) => [x.fromPlace, x.fromScore])).toEqual([[2, 700], [0, 900], [null, 0]])
  })
  it('the headline says only what really happened', () => {
    expect(raceNews(null, prev)).toBe('')
    expect(raceNews(prev, [row('הלל', 1700, 1, 2), row('נועה', 900, 2, -1)])).toBe('הובלה חדשה: הלל')
    expect(raceNews(prev, [row('נועה', 1900, 1), row('מיכל', 1000, 2, 3)])).toBe('זינוק של 3 מקומות: מיכל')
    expect(raceNews(prev, [row('נועה', 1900, 1), row('דוד', 1850, 2)])).toBe('רק 50 נקודות בין המקום הראשון לשני')
    expect(raceNews(prev, [row('נועה', 1900, 1), row('דוד', 1000, 2)])).toBe('')
  })
  it('the podium skips empty places and never waits for nobody', () => {
    expect(podiumActs([]).map((a) => a.a)).toEqual(['title'])
    expect(podiumActs([row('נועה', 10, 1)]).map((a) => a.a)).toEqual(['title', 'drum', 'winner'])
    expect(podiumActs([row('א', 9, 1), row('ב', 9, 1), row('ג', 5, 3), row('ד', 2, 4)]).map((a) => a.a)).toEqual(['title', 'rest', 'third', 'drum', 'winner'])
  })
})

describe('screens', () => {
  const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
  beforeEach(() => { vi.useFakeTimers(); motion(false) })
  afterEach(() => { act(() => root?.unmount()); root = null; box?.remove(); vi.useRealTimers(); vi.unstubAllGlobals() })
  const view = { runId: 'r', state: 'ANSWER_REVEAL', question: { index: 0, options: opts }, reveal: { correct: ['o1'], dist: { counts: { o2: 1 } }, voided: false } } as unknown as PublicView
  const Probe = ({ v }: { v: PublicView }) => { const { gone, done } = useReveal(v); return <p>{gone.size}/{String(done)}</p> }

  it('the right answer is not marked before the wrong ones are gone', () => {
    render(<Probe v={view} />)
    expect(text()).toBe('0/false')
    act(() => { vi.advanceTimersByTime(1100) }); expect(text()).toBe('2/false')
    act(() => { vi.advanceTimersByTime(1500) }); expect(text()).toBe('3/true')
  })
  it('reduced motion gets the answer at once', () => { motion(true); render(<Probe v={view} />); expect(text()).toBe('3/true') })
  it('an answer says its shape, text and state in words', () => {
    render(<Tile o={opts[0]} i={0} state="hit" mine pct={88} />)
    expect(box.firstElementChild!.getAttribute('aria-label')).toBe('משולש: 36 (התשובה הנכונה) (התשובה שלך), 88 אחוז')
  })
  it('the winner is announced only at the end, and a player without points is not on stage', () => {
    render(<Finish rows={[row('נועה', 900, 1), row('דוד', 800, 2), row('אפס', 0, 3)]} />)
    expect(text()).not.toContain('נועה')
    act(() => { vi.advanceTimersByTime(1500) }); act(() => { vi.advanceTimersByTime(2000) }); act(() => { vi.advanceTimersByTime(3000) })
    expect(box.querySelector('h2')!.textContent).toBe('נועה')
    expect(text()).not.toContain('אפס')
  })
  it('the race lists the final order for a screen reader', () => {
    render(<Race rows={[row('נועה', 900, 1), row('דוד', 800, 2)]} prev={null} me="דוד" />)
    expect([...box.querySelectorAll('ol li .qs-race__name')].map((x) => x.textContent)).toEqual(['נועה', 'דוד'])
  })
})
