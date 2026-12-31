import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLiveRaffleDraws } from '../src/api/live/raffleDraws'
import { RejectedError, UnavailableError } from '../src/api/contracts'
import { RaffleDrawsOwner } from '../src/features/raffle/RaffleDrawsOwner'
import { RaffleReviewSection } from '../src/pages/control/RaffleReview'
import { ToastProvider } from '../src/components/ui/kit'
import type { RaffleDrawsApi, RaffleReview } from '../src/api/raffleDraws'
import type { Campaign } from '../src/domain/app'
import { buildRules } from '../src/domain/rafflePlan'

const C = '00000000-0000-4000-8000-0000000000c1', R = '00000000-0000-4000-8000-0000000000d1', Q = '00000000-0000-4000-8000-0000000000e1'
const H = 'b'.repeat(64)
const rv = (o: Record<string, unknown> = {}) => ({ campaign_id: C, status: 'DRAFT', timezone: 'Asia/Jerusalem', has_run: false, private_progress: true, rules_text: null, rules_sha256: null, approval: null, daily: null, final: null, ...o })
const won = (prize: string) => ({ prize, state: 'AWARDED', winning_claim_id: '00000000-0000-4000-8000-0000000000f1', winner_alias: 'נועה', eligible_tickets: 3, selected_index: 1, entropy_hex: '0000000000000001' })

describe('live raffle draws (R29/R36/R79)', () => {
  it('reads the review and both halves; a closed half is "no plan", not an error', async () => {
    const workspace = vi.fn(async (_k: string, _c: string, action: string) => {
      if (action === 'raffle-review') return rv({ approval: { prize_name: 'אופניים', terms_sha256: H, approved_at: '2026-12-19T10:00:00Z' }, rules_text: 'x'.repeat(50), rules_sha256: H, final: ['אופניים', 'קסדה'] })
      if (action === 'raffle-daily-status') throw new RejectedError('DISABLED')
      if (action === 'raffle-final-status') return { campaign_id: C, run_id: R, prizes: ['אופניים', 'קסדה'], terms_sha256: H, closed: false, result: null }
    })
    const r = createLiveRaffleDraws({ workspace, control: vi.fn() })
    const review = await r.review(C)
    expect(review.approval?.prize).toBe('אופניים'); expect(review.final).toEqual(['אופניים', 'קסדה'])
    const st = await r.state(C, R)
    expect(st.daily.schedule).toBeNull(); expect(st.final.prizes).toEqual(['אופניים', 'קסדה']); expect(st.final.result).toBeNull()
  })
  it('draws a day once with the given request id, and maps a refusal', async () => {
    const workspace = vi.fn(async (_k: string, _c: string, action: string, body: Record<string, unknown>) => {
      expect(action).toBe('raffle-daily-draw'); expect(body).toMatchObject({ run_id: R, day: '2027-01-03', request_id: Q, confirmed: true })
      return { campaign_id: C, run_id: R, day: '2027-01-03', request_id: Q, awards: [won('שובר ספרים')], already_drawn: false }
    })
    const r = createLiveRaffleDraws({ workspace, control: vi.fn() })
    const res = await r.drawDay(C, R, '2027-01-03', Q)
    expect(res.awards[0]).toEqual({ prize: 'שובר ספרים', awarded: true, winner: 'נועה', tickets: 3 })
    const refused = createLiveRaffleDraws({ workspace: vi.fn(async () => { throw new RejectedError('LIMIT_OR_CONFLICT') }), control: vi.fn() })
    await expect(refused.drawDay(C, R, '2027-01-03', Q)).rejects.toMatchObject({ code: 'RAFFLE_REFUSED' })
    const off = createLiveRaffleDraws({ workspace: vi.fn(async () => { throw new RejectedError('DISABLED') }), control: vi.fn() })
    await expect(off.review(C)).rejects.toBeInstanceOf(UnavailableError)
  })
  it('operator approval: final first (records the rules approval), then the days, exactly as written', async () => {
    const rules = buildRules({ intro: 'הגרלה בין המשתתפים, כל כרטיס סיכוי אחד, ההגרלה נעשית בשרת.', daily: { '2027-01-03': ['שובר ספרים'] }, final: ['אופניים', 'קסדה'], allTickets: true })
    const calls: string[] = []
    const control = vi.fn(async (_k: string, action: string, body: Record<string, unknown>) => {
      calls.push(action)
      if (action === 'raffle-final-approve') { expect(body.terms_text).toBe(rules); expect(body.prizes).toEqual(['אופניים', 'קסדה']); return { campaign_id: C, prizes: ['אופניים', 'קסדה'], terms_sha256: await sha(rules), approved: true } }
      if (action === 'raffle-daily-approve') { expect(body.schedule).toEqual({ '2027-01-03': ['שובר ספרים'] }); return { campaign_id: C, schedule: { '2027-01-03': ['שובר ספרים'] }, approved: true } }
      if (action === 'raffle-review') return rv({ rules_text: rules, rules_sha256: H, approval: { prize_name: 'אופניים', terms_sha256: H, approved_at: '2026-12-19T10:00:00Z' }, daily: { '2027-01-03': ['שובר ספרים'] }, final: ['אופניים', 'קסדה'] })
    })
    const r = createLiveRaffleDraws({ workspace: vi.fn(), control })
    const out = await r.operatorApprove(C, { rules, prize: 'אופניים', daily: { '2027-01-03': ['שובר ספרים'] }, final: ['אופניים', 'קסדה'] })
    expect(calls).toEqual(['raffle-final-approve', 'raffle-daily-approve', 'raffle-review'])
    expect(out.approval?.prize).toBe('אופניים')
  })
})

async function sha(s: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (n) => n.toString(16).padStart(2, '0')).join('') }

const camp = (o: Partial<Campaign> = {}) => ({ id: C, name: 'בדיקה', slug: 'x', state: 'ready', startsAt: '2027-01-03T08:00:00Z', durationHours: 48, rules: '', runId: undefined, demo: false, tasks: [{ id: 't1', title: 'מעשה', active: true }], ...o }) as unknown as Campaign
const review = (o: Partial<RaffleReview> = {}): RaffleReview => ({ status: 'DRAFT', hasRun: false, privateProgress: true, rules: null, rulesHash: null, approval: null, daily: null, final: null, ...o })
const fake = (o: Partial<RaffleDrawsApi> = {}): RaffleDrawsApi => ({ review: vi.fn(async () => review()), state: vi.fn(), drawDay: vi.fn(), drawFinal: vi.fn(), operatorReview: vi.fn(), operatorApprove: vi.fn(), ...o }) as RaffleDrawsApi
let root: Root | null = null
let host: HTMLElement | null = null
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
async function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{el}</ToastProvider>) }); await flush(); return host }
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null })
const btn = (h: HTMLElement, name: RegExp) => [...h.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '') || name.test(b.getAttribute('aria-label') ?? ''))
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click() }); await flush() }
const type = async (el: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }) }

describe('raffle screens', () => {
  it('owner before launch writes the plan into the rules', async () => {
    const save = vi.fn(async () => {})
    const h = await mount(<RaffleDrawsOwner c={camp()} r={fake()} save={save} />)
    await type(h.querySelector('input[placeholder="למשל: אופניים, קסדה, ספר"]') as HTMLInputElement, 'אופניים, קסדה')
    await click(btn(h, /שמירה בתקנון ושליחה לאישור/))
    expect(save).toHaveBeenCalled()
    const rules = (save.mock.calls[0] as unknown as [{ rules: string }])[0].rules
    expect(rules.split('\n')).toContain('FINAL: אופניים | קסדה')
    // no mission gave a ticket: a raffle nobody can enter. Every report now gives one
    expect((save.mock.calls[0] as unknown as [{ tasks: { tickets: number }[] }])[0].tasks.map((t) => t.tickets)).toEqual([1])
  })
  it('owner after launch draws a closed day only after confirming', async () => {
    const drawDay = vi.fn(async () => ({ awards: [{ prize: 'שובר', awarded: true, winner: 'נועה', tickets: 4 }], already: false }))
    const state = vi.fn(async () => ({ daily: { schedule: { '2020-01-01': ['שובר'] }, results: {} }, final: { prizes: null, closed: false, result: null } }))
    const h = await mount(<RaffleDrawsOwner c={camp({ state: 'active', runId: R })} r={fake({ review: vi.fn(async () => review({ status: 'LIVE', hasRun: true, approval: { prize: 'שובר', termsHash: H, at: '2026-12-19' }, daily: { '2020-01-01': ['שובר'] } })), state, drawDay })} save={vi.fn()} />)
    await click(btn(h, /^הגרלה$/))
    expect(drawDay).not.toHaveBeenCalled()
    await click(btn(document.body, /כן, להגריל/))
    expect(drawDay).toHaveBeenCalledWith(C, R, '2020-01-01', expect.stringMatching(/^[0-9a-f-]{36}$/))
  })
  it('operator sees the rules and approves only after confirming', async () => {
    const rules = buildRules({ intro: 'הגרלה בין המשתתפים, כל כרטיס סיכוי אחד, ההגרלה נעשית בשרת.', daily: {}, final: ['אופניים', 'קסדה'], allTickets: false })
    const operatorApprove = vi.fn(async () => review({ rules, approval: { prize: 'אופניים', termsHash: H, at: '2026-12-19T10:00:00Z' }, final: ['אופניים', 'קסדה'] }))
    const h = await mount(<RaffleReviewSection id={C} r={fake({ operatorReview: vi.fn(async () => review({ rules })), operatorApprove })} />)
    expect(h.textContent).toContain('FINAL: אופניים | קסדה')
    const b = btn(h, /אישור ההגרלה/) as HTMLButtonElement
    expect(b.disabled).toBe(true)
    await click(h.querySelector('input[type=checkbox]')!)
    await click(btn(h, /אישור ההגרלה/))
    expect(operatorApprove).toHaveBeenCalledWith(C, { rules, prize: 'אופניים', daily: null, final: ['אופניים', 'קסדה'] })
  })
  it('operator cannot approve a campaign that already started', async () => {
    const rules = buildRules({ intro: 'הגרלה בין המשתתפים, כל כרטיס סיכוי אחד, ההגרלה נעשית בשרת.', daily: {}, final: ['אופניים', 'קסדה'], allTickets: false })
    const h = await mount(<RaffleReviewSection id={C} r={fake({ operatorReview: vi.fn(async () => review({ rules, status: 'LIVE', hasRun: true })) })} />)
    expect(h.textContent).toContain('אי אפשר לאשר עכשיו')
    expect(btn(h, /אישור ההגרלה/)).toBeUndefined()
  })
})
