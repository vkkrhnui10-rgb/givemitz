// @vitest-environment jsdom
/** Moments where people were stuck in the Duet simulations ("a day in the life"): approve all for a guide, a way back for a lost phone. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { nextLabel } from '../src/features/quiz/pace'

let root: Root | null = null, el: HTMLElement
const mount = async (n: React.ReactNode) => { el = document.createElement('div'); document.body.append(el); root = createRoot(el); await act(async () => { root!.render(n) }) }
const until = async (f: () => boolean) => { for (let i = 0; i < 80 && !f(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)) }); expect(f()).toBe(true) }
const btn = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t))!
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
})
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; localStorage.clear(); vi.restoreAllMocks() })

describe('a day in the life', () => {
  it('a guide approves the whole list at once, 50 in a call, after one question; what the server left stays on the list', { timeout: 20000 }, async () => {
    const { api } = await import('../src/api')
    const { StaffPage } = await import('../src/pages/misc/StaffPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const id = '00000000-0000-4000-8000-000000000001'
    vi.spyOn(api.team, 'overview').mockResolvedValue({ id, name: 'סניף', slug: 's', role: 'guide', groupId: 'g', permissions: ['read', 'review'], status: 'LIVE', participants: 60, pending: 60, points: 0, impact: {} } as any)
    vi.spyOn(api.team, 'queue').mockResolvedValue(Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, alias: `ילד ${i}`, task: 'מעשה טוב', quantity: 1, at: new Date().toISOString() })) as any)
    const decide = vi.spyOn(api.reports, 'decide').mockImplementation(async (_c, ids) => ({ done: ids.filter((x) => x !== 'r59'), retry: ids.filter((x) => x === 'r59'), skipped: [] }))
    await mount(<ToastProvider><StaffPage id={id} /></ToastProvider>)
    await until(() => !!btn('אישור הכול (60)'))
    await act(async () => { btn('אישור הכול (60)').click() })
    expect(decide).not.toHaveBeenCalled()
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === 'אישור הכול')!.click() })
    await until(() => document.querySelectorAll('.sf__q li').length === 1)
    expect(decide.mock.calls.map((x) => x[1].length)).toEqual([50, 10])
    expect(document.querySelector('.sf__q')!.textContent).toContain('ילד 59')
  })
  it('a lost phone: the organiser makes one personal link, and it opens the same profile', { timeout: 20000 }, async () => {
    const { demoSchools } = await import('../src/api/demoSchools')
    const { ReturnLink } = await import('../src/features/participant/ReturnLink')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await demoSchools.importRoster('demo', [{ className: 'אלונים', name: 'איתי' }])
    const kid = (await demoSchools.roster('demo')).students.find((s) => s.alias === 'איתי')!
    await mount(<ToastProvider><ReturnLink c={{ id: 'demo', slug: 'demo', name: 'סניף', demo: true } as any} who={{ id: kid.id, name: 'איתי' }} /></ToastProvider>)
    await act(async () => { btn('קישור חזרה').click() })
    await until(() => !!el.querySelector('a[href*="wa.me"], a[href*="whatsapp"]'))
    const href = decodeURIComponent(el.querySelector<HTMLAnchorElement>('a[href*="wa.me"], a[href*="whatsapp"]')!.href)
    expect(href).toContain('#/claim/demo?k=')
  })
  it('a host who came back in the middle is not told to reveal an answer that was already shown', () => {
    const v = { state: 'LEADERBOARD', intro: null, next: { text: 'x' }, competition: 'solo', practice: false } as any
    expect(nextLabel(v, 'smart', new Set(['LEADERBOARD']))).toBe('להמשיך')
    expect(nextLabel(v, 'smart', new Set(['ANSWER_REVEAL', 'LEADERBOARD']))).toBe('לשאלה הבאה')
    expect(nextLabel(v, 'smart', new Set(['QUESTION_OPEN', 'LEADERBOARD']))).toBe('לחשוף את התשובה')
  })
})
