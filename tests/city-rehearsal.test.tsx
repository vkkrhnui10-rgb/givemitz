// @vitest-environment jsdom
/** What the city and branch rehearsals of 31.12 found: names of schools, places on a tie, a double hour, the free-text builder, the first goal. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { placeOf } from '../src/domain/place'
import { worthNow } from '../src/domain/modules'
import { firstGoal } from '../src/domain/goal'
import { analyze } from '../src/features/generator/analyze'
import { OneCity } from '../src/features/city/OneCity'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('places', () => {
  it('equal points share the place, on every screen the same way', () => {
    const rows = [{ points: 50 }, { points: 50 }, { points: 20 }]
    expect(rows.map((r) => placeOf(rows, r))).toEqual([1, 1, 3])
  })
})
describe('what a report gives now', () => {
  const t = { id: 'a', points: 10, active: true } as Task
  const c = (o: Partial<Campaign>) => ({ id: 'x', demo: false, tasks: [t], ...o }) as Campaign
  it('twice inside a double hour, once outside it', () => {
    const w = { startsAt: '2026-12-31T10:00:00Z', endsAt: '2026-12-31T11:00:00Z' }
    expect(worthNow(c({ doubleHour: w }), t, Date.parse('2026-12-31T10:30:00Z'))).toBe(20)
    expect(worthNow(c({ doubleHour: w }), t, Date.parse('2026-12-31T11:00:00Z'))).toBe(10)
  })
})
describe('a city', () => {
  let host: HTMLElement, root: Root
  beforeEach(() => { localStorage.clear(); location.hash = ''; host = document.body.appendChild(document.createElement('div')); root = createRoot(host); act(() => root.render(<OneCity />)) })
  afterEach(() => { act(() => root.unmount()); host.remove() })
  const type = (v: string) => act(() => { const el = host.querySelector('textarea')!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
  const go = () => host.querySelector('button')! as HTMLButtonElement
  it('a comma is part of the name', () => {
    type('בית ספר רמות, חטיבה\nבית ספר הגפן')
    act(() => go().click())
    expect(JSON.parse(localStorage.getItem('givemitz:wizard-draft')!).groups.map((g: { name: string }) => g.name)).toEqual(['בית ספר רמות, חטיבה', 'בית ספר הגפן'])
  })
  it('a name that is too long, or written twice, stops with a message instead of being cut or merged', () => {
    type(`${'א'.repeat(31)}\nבית ספר הגפן`)
    expect(go().disabled).toBe(true); expect(host.textContent).toContain('עד 30 תווים')
    type('אורט\nאורט\nבית ספר הגפן')
    expect(go().disabled).toBe(true); expect(host.textContent).toContain('כתוב פעמיים: אורט')
  })
  it('the free text "a competition between schools" makes groups, not a personal race', () => {
    const i = analyze('תחרות בין 12 בתי ספר בעיר, מעשים טובים, לשבוע', '2026-12-31')
    expect([i.competition, i.groupWord, i.groupCount, i.orgKind]).toEqual(['group', 'בית ספר', 12, 'community'])
    expect(analyze('קמפיין לבית הספר, שש כיתות מתחרות', '2026-12-31').orgKind).toBe('school')
  })
  it('the first goal grows with the number of schools', () => {
    expect(firstGoal('מעשים טובים', 72, 'community', 40)).toBeGreaterThan(4000)
    expect(firstGoal('מעשים טובים', 72, 'community')).toBeLessThan(200)
  })
})
