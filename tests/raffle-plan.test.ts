import { describe, expect, it } from 'vitest'
import { approvalOf, buildRules, campaignDays, FINAL_ENTRIES_LINE, mainPrize, parseRules, planProblems } from '../src/domain/rafflePlan'

const plan = { intro: 'הגרלה בין המשתתפים. כל כרטיס הוא סיכוי אחד, ההגרלה נעשית בשרת.', daily: { '2027-01-04': ['שובר ספרים'], '2027-01-03': ['ספר תהילים', 'שובר ספרים'] }, final: ['אופניים', 'קסדה'], allTickets: true }

describe('raffle plan in the rules', () => {
  it('writes the exact lines the server looks for, days sorted', () => {
    const r = buildRules(plan)
    const lines = r.split('\n')
    expect(lines).toContain('2027-01-03: ספר תהילים | שובר ספרים')
    expect(lines).toContain('2027-01-04: שובר ספרים')
    expect(lines).toContain('FINAL: אופניים | קסדה')
    expect(lines).toContain(FINAL_ENTRIES_LINE)
    expect(lines.indexOf('2027-01-03: ספר תהילים | שובר ספרים')).toBeLessThan(lines.indexOf('2027-01-04: שובר ספרים'))
    expect(r).toBe(r.trim())
  })
  it('reads back the same plan, and rebuilding is stable (no duplicated headers)', () => {
    const r = buildRules(plan), back = parseRules(r)
    expect(back.final).toEqual(plan.final); expect(back.allTickets).toBe(true); expect(back.intro).toBe(plan.intro)
    expect(back.daily['2027-01-03']).toEqual(['ספר תהילים', 'שובר ספרים'])
    expect(buildRules(back)).toBe(r)
  })
  it('the approval sends what the rules say; the first final prize is the raffle prize', () => {
    const a = approvalOf(plan)
    expect(a.final).toEqual(['אופניים', 'קסדה']); expect(Object.keys(a.daily!)).toEqual(['2027-01-03', '2027-01-04']); expect(a.prize).toBe('אופניים')
    expect(mainPrize({ ...plan, final: [] })).toBe('ספר תהילים')
    expect(approvalOf({ ...plan, daily: {} }).daily).toBeNull()
  })
  it('flags what the server would refuse', () => {
    expect(planProblems(plan)).toEqual([])
    expect(planProblems({ ...plan, final: ['אופניים'] }).join()).toContain('לפחות 2')
    expect(planProblems({ ...plan, final: ['א|ב', 'קסדה'] }).join()).toContain('3 עד 100')
    expect(planProblems({ intro: '', daily: {}, final: [], allTickets: false }).join()).toContain('אין עדיין פרסים')
    expect(planProblems({ ...plan, daily: { '2027-02-30': ['שובר ספרים'] } }).join()).toContain('לא תקין')
    expect(planProblems({ ...plan, intro: 'x'.repeat(1800) }).join()).toContain('ארוך מדי')
  })
  it('lists campaign days in Israel time', () => {
    expect(campaignDays('2027-01-03T08:00:00Z', 48)).toEqual(['2027-01-03', '2027-01-04', '2027-01-05'])
    expect(campaignDays('2027-01-03T22:30:00Z', 24)).toEqual(['2027-01-04'])
    expect(campaignDays('bad', 24)).toEqual([])
  })
})
import { displayRules } from '../src/domain/rafflePlan'
describe('participants read the plan in Hebrew', () => {
  it('turns machine lines into plain lines and hides the token line', () => {
    const r = buildRules({ intro: 'הגרלה בין המשתתפים בקמפיין, כל כרטיס סיכוי אחד.', daily: { '2027-01-03': ['ספר', 'שובר ספרים'] }, final: ['אופניים', 'קסדה'], allTickets: true })
    const d = displayRules(r)
    expect(d).toContain('3.1.2027: ספר · שובר ספרים'); expect(d).toContain('אופניים · קסדה'); expect(displayRules('FINAL: אופניים | קסדה')).toBe('פרסי ההגרלה הסופית: אופניים · קסדה')
    expect(d).not.toContain('FINAL'); expect(d).toContain('הגרלה בין המשתתפים')
  })
})
