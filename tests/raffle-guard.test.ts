/**
 * Part 13 (quality of the tests): cases that kill mutants which survived Stryker on the raffle plan
 * (src/domain/rafflePlan.ts) and the live draw client (src/api/live/raffleDraws.ts). Each one would show a winner for a
 * prize nobody won, report a broken draw receipt as a plain refusal (so a host might draw again), or send the server a
 * plan with prizes it did not approve.
 */
import { describe, expect, it, vi } from 'vitest'
import { createLiveRaffleDraws } from '../src/api/live/raffleDraws'
import { RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { buildRules, campaignDays, displayRules, FINAL_ENTRIES_LINE, hasPlan, parseRules, planProblems, prizeOk, splitPrizes, type RafflePlan } from '../src/domain/rafflePlan'

const C = '00000000-0000-4000-8000-0000000000c1', R = '00000000-0000-4000-8000-0000000000d1', Q = '00000000-0000-4000-8000-0000000000e1'
const H = 'b'.repeat(64)
const won = (prize: string, tickets = 3, index = 1, hex = '0000000000000001') => ({ prize, state: 'AWARDED', winning_claim_id: '00000000-0000-4000-8000-0000000000f1', winner_alias: 'נועה', eligible_tickets: tickets, selected_index: index, entropy_hex: hex })
const none = (prize: string) => ({ prize, state: 'UNAWARDED' })
const rv = (o: Record<string, unknown> = {}) => ({ campaign_id: C, status: 'DRAFT', timezone: 'Asia/Jerusalem', has_run: false, private_progress: true, rules_text: null, rules_sha256: null, approval: null, daily: null, final: null, ...o })

describe('live draws: what the host sees', () => {
  it('a prize nobody won shows no winner and is not marked as given', async () => {
    const workspace = vi.fn(async () => ({ campaign_id: C, run_id: R, day: '2027-01-03', request_id: Q, awards: [won('ספר תהילים', 1, 0), none('שובר ספרים')], already_drawn: true }))
    const res = await createLiveRaffleDraws({ workspace, control: vi.fn() }).drawDay(C, R, '2027-01-03', Q)
    expect(res).toEqual({ awards: [{ prize: 'ספר תהילים', awarded: true, winner: 'נועה', tickets: 1 }, { prize: 'שובר ספרים', awarded: false, winner: null, tickets: null }], already: true })
    expect(workspace).toHaveBeenCalledWith('write', C, 'raffle-daily-draw', expect.objectContaining({ confirmed: true }))
  })
  it('the final draw: result, "already drawn", and the closed flag of the status', async () => {
    const result = { request_id: Q, awards: [won('אופניים', 5, 1), won('קסדה', 4, 1)].map((a, i) => ({ ...a, winning_claim_id: `00000000-0000-4000-8000-00000000000${i}` })) }
    const workspace = vi.fn(async (kind: string, _c: string, action: string) => {
      if (action === 'raffle-final-draw') { expect(kind).toBe('write'); return { campaign_id: C, run_id: R, request_id: Q, prizes: ['אופניים', 'קסדה'], terms_sha256: H, awards: result.awards, already_drawn: false } }
      expect(kind).toBe('read')
      if (action === 'raffle-final-status') return { campaign_id: C, run_id: R, prizes: ['אופניים', 'קסדה'], terms_sha256: H, closed: true, result }
      if (action === 'raffle-daily-status') return { campaign_id: C, run_id: R, schedule: { '2027-01-03': ['ספר תהילים'] }, results: [{ day: '2027-01-03', request_id: Q, awards: [won('ספר תהילים', 1, 0)] }] }
      throw new Error('unexpected ' + action)
    })
    const r = createLiveRaffleDraws({ workspace, control: vi.fn() })
    expect(await r.drawFinal(C, R, Q)).toEqual({ awards: [{ prize: 'אופניים', awarded: true, winner: 'נועה', tickets: 5 }, { prize: 'קסדה', awarded: true, winner: 'נועה', tickets: 4 }], already: false })
    const st = await r.state(C, R)
    expect(st.final).toMatchObject({ prizes: ['אופניים', 'קסדה'], closed: true })
    expect(st.final.result?.map((a) => a.prize)).toEqual(['אופניים', 'קסדה'])
    expect(st.daily.results['2027-01-03']).toEqual([{ prize: 'ספר תהילים', awarded: true, winner: 'נועה', tickets: 1 }])
    // both halves switched off: no plan, no error
    const off = createLiveRaffleDraws({ workspace: vi.fn(async () => { throw new RejectedError('MODULE_LOCKED') }), control: vi.fn() })
    expect(await off.state(C, R)).toEqual({ daily: { schedule: null, results: {} }, final: { prizes: null, closed: false, result: null } })
    // any other failure of a half is not hidden as "no plan"
    const broken = createLiveRaffleDraws({ workspace: vi.fn(async () => { throw new RejectedError('LIMIT_OR_CONFLICT') }), control: vi.fn() })
    await expect(broken.state(C, R)).rejects.toMatchObject({ code: 'RAFFLE_REFUSED' })
  })
  it('a broken receipt after a draw is "not sure" (never a refusal), and after a read it is a bad answer', async () => {
    const bad = vi.fn(async () => ({ campaign_id: C, run_id: R, day: '2027-01-03', request_id: Q, awards: [{ ...won('ספר תהילים'), selected_index: 2 }], already_drawn: false }))
    const err = await createLiveRaffleDraws({ workspace: bad, control: vi.fn() }).drawDay(C, R, '2027-01-03', Q).catch((e) => e)
    expect(err).toBeInstanceOf(UncertainError)
    expect(err.code).toBe('INVALID_ACK')
    const badReview = createLiveRaffleDraws({ workspace: vi.fn(async () => rv({ status: 3 })), control: vi.fn() })
    await expect(badReview.review(C)).rejects.toMatchObject({ code: 'RAFFLE_BAD_ANSWER' })
    await expect(badReview.review(C)).rejects.toBeInstanceOf(RejectedError)
  })
  it('a closed module is "not connected"; a conflict is a refusal; anything else passes through unchanged', async () => {
    const throwing = (e: unknown) => createLiveRaffleDraws({ workspace: vi.fn(async () => { throw e }), control: vi.fn(async () => { throw e }) })
    await expect(throwing(new RejectedError('MODULE_LOCKED')).review(C)).rejects.toBeInstanceOf(UnavailableError)
    await expect(throwing(new RejectedError('CONFLICT')).drawFinal(C, R, Q)).rejects.toMatchObject({ code: 'RAFFLE_REFUSED' })
    const other = new RejectedError('SOMETHING_ELSE')
    await expect(throwing(other).drawDay(C, R, '2027-01-03', Q)).rejects.toBe(other)
    const plain = Object.assign(new Error('CONFLICT'), { code: 'CONFLICT' })
    await expect(throwing(plain).drawDay(C, R, '2027-01-03', Q)).rejects.toBe(plain)
    await expect(throwing(null).review(C)).rejects.toBeNull()
  })
  it('the operator reads and approves with the campaign id in lower case', async () => {
    const control = vi.fn(async (kind: string, action: string, body: Record<string, unknown>) => {
      expect(body.campaign_id).toBe(C)
      if (action === 'raffle-review') { expect(kind).toBe('read'); return rv() }
      expect(kind).toBe('write')
      return { campaign_id: C, prize_name: 'אופניים', terms_sha256: H, approved: true }
    })
    const r = createLiveRaffleDraws({ workspace: vi.fn(), control })
    expect((await r.operatorReview(C.toUpperCase())).status).toBe('DRAFT')
  })
})

describe('the raffle plan text', () => {
  const plan: RafflePlan = { intro: 'הגרלה בין המשתתפים. כל כרטיס הוא סיכוי אחד, ההגרלה נעשית בשרת.', daily: { '2027-01-03': ['ספר תהילים'] }, final: ['אופניים', 'קסדה'], allTickets: false }
  it('machine lines typed into the owner text are dropped, so the server never sees a second, different list of prizes', () => {
    const intro = `${plan.intro}\n  FINAL: מכונית | יאכטה  \n 2027-01-09: טלוויזיה \n ${FINAL_ENTRIES_LINE} \n  ההגרלה הסופית (פרסים לפי סדר ההגרלה):  \nשורה שלי`
    const lines = buildRules({ ...plan, intro }).split('\n')
    expect(lines.filter((l) => l.startsWith('FINAL:'))).toEqual(['FINAL: אופניים | קסדה'])
    expect(lines.some((l) => l.includes('טלוויזיה') || l.includes('מכונית'))).toBe(false)
    expect(lines).not.toContain(FINAL_ENTRIES_LINE)
    expect(lines.filter((l) => l.includes('ההגרלה הסופית (פרסים'))).toHaveLength(1)
    expect(lines).toContain('שורה שלי')
    // a line that only mentions FINAL in the middle is the owner's own words
    expect(buildRules({ ...plan, intro: `${plan.intro}\nבסוף: FINAL: הכל` })).toContain('בסוף: FINAL: הכל')
  })
  it('only the parts that exist are written: no empty day, no final heading without a final, the ticket line only when asked', () => {
    expect(buildRules({ ...plan, daily: { '2027-01-05': [] }, final: [] })).toBe(plan.intro)
    expect(buildRules({ ...plan, intro: '', daily: {} })).toBe('ההגרלה הסופית (פרסים לפי סדר ההגרלה):\nFINAL: אופניים | קסדה')
    expect(buildRules({ ...plan, intro: '   ', daily: {}, final: [] })).toBe('')
    expect(buildRules(plan)).not.toContain(FINAL_ENTRIES_LINE)
    expect(buildRules({ ...plan, allTickets: true }).split('\n').slice(-1)[0]).toBe(FINAL_ENTRIES_LINE)
  })
  it('reads back day and final lines only at the start of a line, with spaces trimmed, and keeps the owner text', () => {
    const p = parseRules('  2027-01-03: ספר | | שובר  \r\nאמרנו: FINAL: לא פרס\n  FINAL: אופניים | קסדה  \nטקסט שלי  ')
    expect(p.daily).toEqual({ '2027-01-03': ['ספר', 'שובר'] })
    expect(p.final).toEqual(['אופניים', 'קסדה'])
    expect(p.allTickets).toBe(false)
    expect(p.intro).toBe('אמרנו: FINAL: לא פרס\nטקסט שלי')
    expect(parseRules(` ${FINAL_ENTRIES_LINE} `).allTickets).toBe(true)
    expect(parseRules('2027-02-30: ספר').daily).toEqual({})
    expect(parseRules(null)).toEqual({ intro: '', daily: {}, final: [], allTickets: false })
    expect(splitPrizes(' א | | ב ')).toEqual(['א', 'ב'])
  })
  it('a prize is 3 to 100 characters, trimmed, without < > |', () => {
    expect(prizeOk('ספר')).toBe(true)
    expect(prizeOk('סף')).toBe(false)
    expect(prizeOk(' ספר')).toBe(false)
    expect(prizeOk('א'.repeat(100))).toBe(true)
    expect(prizeOk('א'.repeat(101))).toBe(false)
    expect(prizeOk('ספר<b>')).toBe(false)
    expect(prizeOk('😀😀😀')).toBe(true)
    expect(hasPlan({ ...plan, final: [], daily: { '2027-01-03': [] } })).toBe(false)
    expect(hasPlan({ ...plan, final: [] })).toBe(true)
  })
  it('flags exactly what the server would refuse, at the edges', () => {
    const days = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2027-01-${String(i + 1).padStart(2, '0')}`, ['ספר']]))
    const intro = 'הגרלה בין המשתתפים, כל כרטיס סיכוי אחד.'
    expect(planProblems({ intro, daily: days(31), final: [], allTickets: false }).join()).not.toContain('31')
    expect(planProblems({ intro, daily: { ...days(31), '2027-02-01': ['ספר'] }, final: [], allTickets: false }).join()).toContain('עד 31')
    expect(planProblems({ ...plan, daily: { '2027-01-03': ['ספר א', 'ספר ב', 'ספר ג', 'ספר ד', 'ספר ה'] } })).toEqual([])
    expect(planProblems({ ...plan, daily: { '2027-01-03': ['ספר א', 'ספר ב', 'ספר ג', 'ספר ד', 'ספר ה', 'ספר ו'] } }).join()).toContain('יותר מ-5')
    const prizes = (n: number) => Array.from({ length: n }, (_, i) => `פרס ${i}`)
    expect(planProblems({ ...plan, daily: {}, final: prizes(50) })).toEqual([])
    expect(planProblems({ ...plan, daily: {}, final: prizes(51) }).join()).toContain('עד 50')
    // the rules text: at least 40 characters, at most 1800, and never < >
    const base = buildRules({ ...plan, intro: '', daily: {} })
    expect(planProblems({ ...plan, intro: '', daily: {}, final: ['אופניים', 'קסד'] }).join()).not.toContain('לפחות 40')
    expect(Array.from(buildRules({ ...plan, intro: '', daily: {}, final: ['אופניים', 'קסד'] })).length).toBeGreaterThanOrEqual(40)
    expect(planProblems({ intro: 'ק'.repeat(39), daily: {}, final: [], allTickets: false }).join()).toContain('לפחות 40')
    expect(planProblems({ intro: 'ק'.repeat(40), daily: {}, final: [], allTickets: false }).join()).not.toContain('לפחות 40')
    const filler = (n: number) => 'א'.repeat(n)
    expect(planProblems({ ...plan, daily: {}, intro: filler(1800 - 2 - Array.from(base).length) })).toEqual([]) // intro, a blank line, then the final part
    expect(planProblems({ ...plan, daily: {}, intro: filler(1800 - Array.from(base).length) }).join()).toContain('ארוך מדי')
    expect(planProblems({ ...plan, intro: `${plan.intro} <script>` }).join()).toContain('< >')
  })
  it('campaign days: none for a missing or zero duration, at most 31', () => {
    expect(campaignDays('2027-01-03T08:00:00Z', 0)).toEqual([])
    expect(campaignDays('2027-01-03T08:00:00Z', -5)).toEqual([])
    expect(campaignDays('2027-01-01T08:00:00Z', 24 * 40)).toHaveLength(31)
    expect(campaignDays('2027-01-03T08:00:00Z', 1)).toEqual(['2027-01-03'])
  })
  it('participants read the final prizes plainly under our heading, and with a label anywhere else', () => {
    const r = buildRules({ ...plan, intro: plan.intro })
    expect(displayRules(r).split('\n')).toContain('אופניים · קסדה')
    expect(displayRules(`  ההגרלה הסופית (פרסים לפי סדר ההגרלה):  \n  FINAL: א1א | ב2ב`).split('\n')[1]).toBe('א1א · ב2ב')
    expect(displayRules(`FINAL: א1א | ב2ב\nההגרלה הסופית (פרסים לפי סדר ההגרלה):`).split('\n')[0]).toBe('פרסי ההגרלה הסופית: א1א · ב2ב')
    expect(displayRules('  2027-01-03: ספר | שובר  ')).toBe('3.1.2027: ספר · שובר')
    expect(displayRules('x 2027-01-03: ספר')).toBe('x 2027-01-03: ספר')
  })
})
