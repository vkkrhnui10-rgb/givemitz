// Task 5, part 6: the five role guides in the help center, one page each, with real screenshots.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from '../src/lib/router'
import { CATS } from '../src/pages/misc/guides'
import { GUIDE_SHOTS } from '../src/pages/misc/guideShots'
import { HelpPage } from '../src/pages/misc/MiscPages'

const ROLES = ['manager', 'guide', 'teacher', 'host', 'participant']
const all = CATS.flatMap((c) => c.guides)

describe('role guides', () => {
  it('a guide opens from its own address (#/help/<id>), so it can be sent as a link', () => {
    expect(parse('#/help')).toEqual({ name: 'help' })
    expect(parse('#/help/teacher')).toEqual({ name: 'help', guide: 'teacher' })
  })
  it('five role guides, each at most one page: up to 7 short steps and 3 screenshots that exist', () => {
    for (const id of ROLES) {
      const g = all.find((x) => x.id === id)!
      expect(g, id).toBeTruthy()
      expect(g.steps.length, id).toBeLessThanOrEqual(7)
      for (const s of g.steps) expect(s.length, s).toBeLessThanOrEqual(170)
      expect(g.shots?.length ?? 0, id).toBeGreaterThanOrEqual(2)
      expect(g.shots!.length, id).toBeLessThanOrEqual(3)
      for (const s of g.shots!) { expect(GUIDE_SHOTS[s.id], s.id).toBeTruthy(); expect(s.alt.length).toBeGreaterThan(10) }
    }
  })
  it('no guide id appears twice (the quiz guide moved into the host guide)', () => {
    const ids = all.map((g) => g.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).not.toContain('quiz')
  })
})

describe('the help page', () => {
  let root: Root | null = null
  afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })
  const render = (guide?: string) => { const host = document.createElement('div'); document.body.append(host); root = createRoot(host); act(() => root!.render(<HelpPage guide={guide} />)); return host }

  it('lists the role guides as links to their own address', () => {
    const host = render()
    const links = [...host.querySelectorAll<HTMLAnchorElement>('.mx__cat a')].map((a) => a.getAttribute('href'))
    for (const id of ROLES) expect(links).toContain(`#/help/${id}`)
  })
  it('an open guide shows its steps, its screenshots with a description, and says the names are examples', () => {
    const host = render('teacher')
    expect(host.querySelector('h2')?.textContent).toBe('מורה: לסמן מי השתתף בכיתה')
    const imgs = [...host.querySelectorAll('img')]
    expect(imgs.length).toBe(2)
    for (const i of imgs) { expect(i.getAttribute('alt')!.length).toBeGreaterThan(10); expect(i.getAttribute('loading')).toBe('lazy'); expect(Number(i.getAttribute('width'))).toBeGreaterThan(100) }
    expect(host.textContent).toContain('השמות בהם לא אמיתיים')
  })
  it('an unknown guide id shows the list, not an empty page', () => {
    const host = render('nope')
    expect(host.querySelectorAll('.mx__cat').length).toBeGreaterThan(2)
  })
})
