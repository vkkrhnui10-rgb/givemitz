/** Grand finale of the big screen: ranking, order of the show, name privacy, frozen numbers, reduced motion. The drawing needs a browser. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Campaign, Snapshot } from '../src/domain/app'
import { columnsOf, contendersOf, isLit, lightsFor, planActs, rankContenders } from '../src/pages/screen/finale'
import { Finale } from '../src/pages/screen/Finale'

const G = (id: string, points: number) => ({ id, name: `קבוצה ${id}`, color: 'sky' as const, points })
const camp = (x: Partial<Campaign> = {}) => ({ id: 'c', slug: 's', name: 'קמפיין', groups: ['a', 'b', 'c'].map((id) => ({ id, name: `קבוצה ${id}`, color: 'sky' })), competition: 'group', privacy: 'hidden', demo: false, ...x }) as Campaign
const snap = (x: Partial<Snapshot> = {}) => ({ participants: 12, approvedPoints: 90, approvedReports: 30, groups: [{ id: 'a', points: 10 }, { id: 'b', points: 50 }, { id: 'c', points: 30 }], people: [{ name: 'יוסף כהן', points: 9 }, { name: 'מרים לוי', points: 5 }], feed: [], demo: false, ...x }) as unknown as Snapshot

describe('ranking', () => {
  it('ties share a rank, zero is not on stage, and a tie is never cut', () => {
    expect(rankContenders([G('a', 5), G('b', 9), G('c', 9), G('d', 0)], 5).map((x) => [x.id, x.rank])).toEqual([['b', 1], ['c', 1], ['a', 3]])
    expect(rankContenders([G('a', 9), G('b', 5), G('c', 5)], 2).map((x) => x.id)).toEqual(['a'])
    expect(rankContenders([G('a', 5), G('b', 5), G('c', 5)], 2)).toEqual([])
  })
  it('reveals from the last place to the first; a tie is one step', () => {
    const acts = planActs({ hasGoal: true, contenders: rankContenders([G('a', 9), G('b', 5), G('c', 5)], 5) })
    expect(acts.map((a) => a.kind + ('rank' in a ? a.rank : ''))).toEqual(['start', 'lights', 'number', 'goal', 'racenull', 'race2', 'drum', 'winner', 'thanks'])
    expect(planActs({ hasGoal: false, contenders: [] }).map((a) => a.kind)).toEqual(['start', 'lights', 'number', 'thanks'])
    expect(isLit({ kind: 'drum' }, 1)).toBe(false)
    expect(isLit({ kind: 'race', rank: 3 }, 2)).toBe(false)
  })
  it('people only when nobody competes in groups, and never when names are hidden', () => {
    expect(contendersOf(camp({ competition: 'personal' }), snap())).toEqual([])
    expect(contendersOf(camp({ competition: 'personal', privacy: 'initials' }), snap()).map((x) => x.name)).toEqual(['י. כ.', 'מ. ל.'])
  })
  it('columns stay inside the screen, the winner is the tallest and in the middle', () => {
    for (const w of [320, 390, 1440]) for (let n = 1; n <= 5; n++) {
      const list = rankContenders(Array.from({ length: n }, (_, i) => G(String(i), 50 - i)), 5), cols = columnsOf(list, w, 800)
      expect(new Set(cols.map((c) => Math.round(c.x))).size).toBe(n)
      for (const c of cols) { expect(c.x - c.width / 2).toBeGreaterThan(0); expect(c.x + c.width / 2).toBeLessThan(w); expect(c.height).toBeLessThanOrEqual(cols[0].height) }
    }
  })
  it('one light per deed until the limit, then a stated number per light', () => {
    expect(lightsFor(196, 1500)).toEqual({ lights: 196, per: 1 })
    expect(lightsFor(4000, 1500)).toEqual({ lights: 1334, per: 3 })
  })
})

describe('the show', () => {
  let root: Root
  const text = () => document.body.textContent ?? ''
  const key = (k: string) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })) })
  const mount = async (c: Campaign, s: Snapshot) => {
    document.body.innerHTML = ''; const host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root.render(<Finale campaign={c} snapshot={s} provisional idle={false} onExit={() => {}} />) })
  }
  beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; HTMLCanvasElement.prototype.getContext = (() => null) as any; window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), addEventListener() {}, removeEventListener() {} })) as any })
  afterEach(() => act(() => root.unmount()))

  it('keyboard and remote move it, numbers stay frozen, provisional is said, no person is named', async () => {
    await mount(camp(), snap())
    expect(text()).toContain('תוצאות זמניות')
    await key('PageDown'); expect(document.querySelector('.fin--lights .fin__count')?.textContent).toBe('30')
    await act(async () => { root.render(<Finale campaign={camp()} snapshot={snap({ approvedReports: 999 })} provisional idle={false} onExit={() => {}} />) })
    expect(text()).not.toContain('999')
    for (let i = 0; i < 5; i++) await key('ArrowLeft')
    expect(document.querySelector('.fin__title')?.textContent).toBe('ובמקום הראשון...')
    expect(text()).not.toContain('קבוצה b')
    await key(' '); expect(document.querySelector('[aria-live]')?.textContent).toBe('מקום ראשון! קבוצה b, 50 נקודות')
    await key('ArrowRight'); expect(document.querySelector('.fin--drum')).toBeTruthy()
    expect(text()).not.toContain('יוסף')
  })
  it('nothing approved yet: says so, no show', async () => {
    await mount(camp(), snap({ approvedReports: 0 }))
    expect(text()).toContain('עוד אין מעשים שאושרו'); expect(document.querySelector('canvas')).toBeNull()
  })
})
