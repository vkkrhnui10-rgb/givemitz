/** R82: the operator's read-only campaign view (reason first, nothing editable) and the live client's checks. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui/kit'
import { CampaignView } from '../src/pages/control/CampaignView'
import { createLiveOperatorView } from '../src/api/live/operatorView'
import { UncertainError } from '../src/api/contracts'
import type { OperatorViewApi } from '../src/api/operatorView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const C = '11111111-1111-4111-8111-111111111111', O = '22222222-2222-4222-8222-222222222222'
const raw = {
  campaign: { id: C, name: 'מבצע חנוכה', slug: 'hanukkah', status: 'FREE_ACTIVE', plan: 'free', kind: 'youth', timezone: 'Asia/Jerusalem', created_at: '2026-12-01T10:00:00Z', competition: 'group', name_privacy: 'initials', public_listing: true, goal_unit: null, goal_amount: null },
  organization: { id: O, name: 'סניף רעננה', created_at: '2026-11-01T10:00:00Z', suspended: false },
  run: { mode: 'TRIAL', status: 'ACTIVE', starts_at: '2026-12-14T10:00:00Z', ends_at: '2099-12-22T10:00:00Z', limit: 80 },
  counts: { participants: 41, pending: 3, approved: 120, rejected: 2, points: 5400, staff: { guide: 2 } },
  tasks: [{ title: 'הדלקת נרות', points: 10, tickets: 1, active: true, repeat: 'DAILY', verify: 'AUTO_TRUSTED', proof: 'NONE', special: false }],
  groups: [{ name: 'שבט א', participants: 20, points: 2600 }],
  modules: { raffle_tickets: true, countdown: true, streaks: false, unknown_future_key: true },
  raffle: { rules_saved: true, approved: false, daily_plan: false, final_plan: false },
  week: [{ day: '2026-12-19', reports: 12 }, { day: '2026-12-20', reports: 30 }],
}
let root: Root | null = null, host: HTMLElement | null = null
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
async function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{el}</ToastProvider>) }); await flush(); return host }
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; root = null; host = null })

describe('operator campaign view (R82)', () => {
  it('asks for a reason first, then shows the campaign read only, in Hebrew, without unknown codes', async () => {
    const control = vi.fn(async (_k: string, action: string, body: Record<string, unknown>) => { expect(action).toBe('campaign-view'); expect(body).toEqual({ campaign_id: C, reason: 'פנייה של הלקוח' }); return raw })
    const x = createLiveOperatorView({ control })
    const h = await mount(<CampaignView id={C} name="מבצע חנוכה" x={x} onBack={() => {}} />)
    expect(h.textContent).toContain('צפייה בלבד')
    await act(async () => { (h.querySelector('form') as HTMLFormElement).requestSubmit() }); await flush()
    expect(control).toHaveBeenCalledTimes(1)
    const t = h.textContent ?? ''
    for (const s of ['מבצע חנוכה', 'סניף רעננה', 'פעיל (חינם)', 'תנועת נוער', 'הדלקת נרות', 'אישור אוטומטי', 'פעם ביום', 'שבט א', 'כרטיסי הגרלה', 'ספירה לאחור', 'יש תקנון שמחכה לאישור', 'ראשי תיבות', '2 מדריך/ה של קבוצה']) expect(t).toContain(s)
    expect(t).not.toContain('unknown_future_key'); expect(t).not.toContain('AUTO_TRUSTED'); expect(t).not.toContain('FREE_ACTIVE')
    // read only: no inputs, switches or save buttons once the view is open
    expect(h.querySelectorAll('input, select, textarea, [role="switch"]').length).toBe(0)
  })
  it('refuses a short reason before sending, and an answer of the wrong shape is uncertain', async () => {
    const control = vi.fn(async () => ({ campaign: {} }))
    const x = createLiveOperatorView({ control })
    await expect(x.view(C, 'קצר')).rejects.toMatchObject({ code: 'VIEW_REASON' })
    expect(control).not.toHaveBeenCalled()
    await expect(x.view(C, 'פנייה של הלקוח')).rejects.toBeInstanceOf(UncertainError)
  })
  it('maps the raffles waiting for approval', async () => {
    const x = createLiveOperatorView({ control: async () => ({ total: 1, rows: [{ campaign_id: C, name: 'מבצע', organization: 'סניף', saved_at: '2026-12-20T10:00:00Z' }] }) })
    expect(await x.raffleWaiting()).toEqual({ total: 1, rows: [{ campaignId: C, name: 'מבצע', organization: 'סניף', savedAt: '2026-12-20T10:00:00Z' }] })
  })
  it('a failed view shows the error and keeps the reason form', async () => {
    const x = { view: vi.fn(async () => { throw new UncertainError() }) } as unknown as OperatorViewApi
    const h = await mount(<CampaignView id={C} x={x} onBack={() => {}} />)
    await act(async () => { (h.querySelector('form') as HTMLFormElement).requestSubmit() }); await flush()
    expect(h.querySelector('form')).not.toBeNull()
    expect(h.textContent).toContain('לא בטוח')
  })
})
