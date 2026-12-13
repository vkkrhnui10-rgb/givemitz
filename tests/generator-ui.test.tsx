/**
 * Generator screens on the demo adapter (jsdom): write → analyse → preview → follow-up edit → save as draft through
 * the normal create path; library one click; message pack with the real link; advanced duplication; axe on each
 * screen (serious/critical WCAG A/AA). jsdom only: NOT looked at in a real browser at 360–1440px.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let root: Root | null = null
let host: HTMLElement
const tick = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))
async function until(fn: () => boolean, ms = 8000) { for (let t = 0; t < ms && !fn(); t += 100) await tick(100); expect(fn()).toBe(true) }
const text = () => host.textContent ?? ''
const btn = (label: string | RegExp) => [...host.querySelectorAll('button, a')].find((b) => (typeof label === 'string' ? b.textContent?.trim() === label || b.textContent?.includes(label) : label.test(b.textContent ?? ''))) as HTMLElement | undefined
async function click(el: HTMLElement | undefined) { expect(el).toBeTruthy(); await act(async () => { el!.click() }) }
async function axeOk() {
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: { 'color-contrast': { enabled: false } } })
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target).join(' | ')}`)
  expect(bad).toEqual([])
  expect(document.querySelectorAll('h1')).toHaveLength(1)
}
async function renderAt(hash: string) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  window.location.hash = hash
  host = document.createElement('div'); host.id = 'root'; document.body.appendChild(host)
  const { default: App } = await import('../src/App')
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  for (let i = 0; i < 20 && (host.querySelector('.route-wait, [aria-busy="true"]') || host.innerHTML.length < 300); i++) await tick(200)
}

beforeAll(async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'; document.title = 'GiveMitz'
  localStorage.clear()
  const { api } = await import('../src/api')
  await api.auth.signInWithGoogle()
})
afterAll(() => act(() => root?.unmount()))

describe('smart campaign generator (#/new)', () => {
  it('free text → honest label → preview → follow-up → save as draft through the normal create path', async () => {
    await renderAt('#/new')
    expect(text()).toContain('נבנה מתבניות')
    expect(text()).not.toMatch(/בינה מלאכותית \(הופעל/) // the AI option is hidden: the server does not offer it
    await axeOk()
    await click(btn(/מבצע חנוכה לסניף/))
    await until(() => text().includes('הקמפיין המוצע'))
    await until(() => document.activeElement?.id === 'gn-res-h', 2000) // focus moves to the result for screen readers
    expect(text()).toContain('מה הבנו')
    expect(text()).toContain('6 שבטים')
    for (const s of ['משימות וניקוד', 'יעדים ודרגות', 'תיבות הפתעה', 'תוכנית יומית', 'תקנון', 'פליירים', 'הודעות וואטסאפ', 'תעודת השתתפות']) expect(text()).toContain(s)
    expect(text()).toContain('שבט מתתיהו')
    await axeOk()
    // follow-up chip
    await click([...host.querySelectorAll('.gn-follow button')].find((b) => b.textContent === 'תוסיף שלוש דרגות') as HTMLElement)
    await until(() => text().includes('עכשיו יש 8 דרגות'))
    // per-section edit opens an editor and closes again
    const edit = host.querySelector('[data-section="tasks"] .gn-link[aria-expanded]') as HTMLElement
    await click(edit)
    expect(edit.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('[data-section="tasks"] input[aria-label="שם משימה 1"]')).toBeTruthy()
    await click(edit)
    // save as draft: the demo create path, then each step reported
    const { api } = await import('../src/api')
    const before = (await api.campaigns.list()).length
    await click(btn('שמירה כטיוטה'))
    await until(() => text().includes('הטיוטה נשמרה'), 15000)
    expect(text()).toContain('טיוטת הקמפיין נוצרה')
    expect(text()).toContain('תקנון ופרסים')
    const after = await api.campaigns.list()
    expect(after.length).toBe(before + 1)
    const made = after.find((c) => c.name === 'מבצע חנוכה: מוסיפים אור')!
    expect(made).toBeTruthy()
    expect(made.groups).toHaveLength(6)
    expect(made.levels).toHaveLength(8)
    expect(made.rules).toContain('אין בהן הגרלה')
    expect(made.state).not.toBe('active') // never activated by the generator
    expect(btn('לדשבורד: בדיקה והפעלה')?.getAttribute('href')).toBe(`#/dashboard/${made.id}`)
    await axeOk()
  }, 40000)

  it('library: one click gives a full editable draft', async () => {
    await renderAt('#/new')
    await click(btn('ספריית קמפיינים'))
    expect(host.querySelectorAll('.gn-lib__card')).toHaveLength(20) // + למידה מרחוק וחיזוק העם; ws-schools: + למידה מרחוק; ws-city: + 3 מבצע עירוני
    await axeOk()
    await click(btn(/אומרים תהילים יחד|^📖תהילים/) ?? ([...host.querySelectorAll('.gn-lib__card')][0] as HTMLElement))
    await until(() => text().includes('הקמפיין המוצע'))
    expect(text()).toContain('אומרים תהילים יחד')
    expect(text()).toContain('בלי תחרות')
  }, 20000)

  it('my templates: save the draft as a template, then find it in "התבניות שלי"', async () => {
    await click(btn('שמירה כתבנית שלי'))
    await tick(300)
    await click(btn('התבניות שלי'))
    await until(() => text().includes('אומרים תהילים יחד') && !!host.querySelector('.gn-mine'))
    await axeOk()
  }, 20000)
})

describe('message pack (#/pack/:id) and advanced duplication (#/duplicate/:id)', () => {
  it('per-day messages carry the real link; certificates render; nothing is sent', async () => {
    const { api } = await import('../src/api')
    const c = (await api.campaigns.list()).find((x) => x.name === 'מבצע חנוכה: מוסיפים אור')!
    await renderAt(`#/pack/${c.id}`)
    await until(() => text().includes('הודעות וואטסאפ'))
    expect(text()).not.toContain('[קישור לקמפיין]')
    expect(text()).toContain(`#/c/${c.slug}`)
    expect(text()).toContain('יום 7')
    const wa = [...host.querySelectorAll('a')].find((a) => a.getAttribute('href')?.startsWith('https://wa.me/?text='))
    expect(wa).toBeTruthy()
    expect(text()).toContain('עוד אין משתתפים')
    await axeOk()
  }, 20000)

  it('duplicate offers only what exists, never copies people, and opens the copy as a draft', async () => {
    await renderAt('#/duplicate/demo')
    await until(() => text().includes('מה להעתיק'))
    expect(text()).toContain('לעולם לא מועתקים')
    expect(text()).toContain('משתתפים')
    expect(text()).not.toContain('חנות פרסים') // the demo campaign has no shop: not offered
    await axeOk()
    await click(btn('יצירת העותק'))
    await until(() => text().includes('העותק מוכן כטיוטה'), 15000)
    const { api } = await import('../src/api')
    const copy = (await api.campaigns.list()).find((x) => x.name.endsWith('(עותק)'))!
    expect(await api.participants(copy.id)).toEqual([])
    await axeOk()
  }, 30000)
})
