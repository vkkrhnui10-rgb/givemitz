/**
 * "יום בחיי קמפיין" (סבב 2): מדריך שהצטרף לצוות של קמפיין, בלי קמפיין משלו, פתח את "הקמפיינים שלי" בטלפון וראה קודם
 * "עוד אין קמפיינים" עם "פתיחת קמפיין" גדול, והקמפיין שבשבילו בא היה בתחתית, מתחת לקו הגלילה. עכשיו הוא ראשון.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let root: Root | null = null
const tick = (ms = 80) => act(() => new Promise((r) => setTimeout(r, ms)))
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; document.documentElement.dir = 'rtl' })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })

const STAFF = [{ id: '00000000-0000-4000-8000-0000000000c1', name: 'סניף: מלחמת השבטים', slug: 'snif', role: 'guide' as const, groupId: 'g1', permissions: ['read', 'review'] }]

async function render(own: unknown[]) {
  const { api } = await import('../src/api')
  vi.spyOn(api.auth, 'current').mockResolvedValue({ id: 'u1', name: 'גיל', email: 'gil@example.com' } as any)
  vi.spyOn(api.campaigns, 'list').mockResolvedValue(own as any)
  vi.spyOn(api.team, 'mine').mockResolvedValue(STAFF)
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { CampaignsPage } = await import('../src/pages/misc/CampaignsPage')
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<ToastProvider><CampaignsPage /></ToastProvider>) })
  await tick()
}

describe('"הקמפיינים שלי" for someone who is only on a team', () => {
  it('shows the team campaign first, with its open button, and no "עוד אין קמפיינים" card', async () => {
    await render([])
    const text = document.body.textContent ?? ''
    expect(text).toContain('קמפיינים שאני בצוות שלהם')
    expect(text).not.toContain('עוד אין קמפיינים')
    const team = document.querySelector('.mx__team')!
    expect(team.querySelector('a[href="#/staff/00000000-0000-4000-8000-0000000000c1"]')).toBeTruthy()
    // the team section comes before anything else in the main area, after the page header
    const main = document.querySelector('main')!
    const order = [...main.children].map((x) => x.className)
    expect(order.indexOf('mx__team')).toBe(1)
  })
})
