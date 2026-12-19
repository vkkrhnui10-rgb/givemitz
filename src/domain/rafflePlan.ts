/**
 * The raffle plan inside the campaign rules (R27/R29/R36/R37). The server approves only lines it can find verbatim:
 *   2027-01-03: פרס א | פרס ב        one closed day, 1-5 prizes (R29)
 *   FINAL: אופניים | קסדה            the final, 2-50 prizes; the first is the raffle's prize (R36 records R27 with it)
 *   FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS   task and manager tickets count in the final too (R37/R78)
 * Everything else in the rules is the owner's own text, shown to participants as written.
 */
export const FINAL_ENTRIES_LINE = 'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS'
export const RULES_MAX = 1800
export interface RafflePlan { intro: string; daily: Record<string, string[]>; final: string[]; allTickets: boolean }

const DAY = /^(\d{4}-\d{2}-\d{2}): (.+)$/
const FINAL = /^FINAL: (.+)$/
const HEADER_DAILY = 'פרסי ההגרלה היומית (תאריך: פרסים לפי סדר ההגרלה):'
const HEADER_FINAL = 'ההגרלה הסופית (פרסים לפי סדר ההגרלה):'
const HEADER_ALL = 'בהגרלה הסופית משתתפים כל הכרטיסים: הפתעה יומית, משימות ומתנות מהמנהל.'

export const prizeOk = (p: string) => p === p.trim() && Array.from(p).length >= 3 && Array.from(p).length <= 100 && !/[<>|\u0000-\u001f\u007f]/u.test(p)
export const splitPrizes = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean)
export const validDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

/** the rules text the server will compare line by line (trimmed, \n only) */
export function buildRules(p: RafflePlan): string {
  const out: string[] = []
  const intro = p.intro.replace(/\r\n/g, '\n').split('\n').filter((l) => !DAY.test(l.trim()) && !FINAL.test(l.trim()) && l.trim() !== FINAL_ENTRIES_LINE && ![HEADER_DAILY, HEADER_FINAL, HEADER_ALL].includes(l.trim())).join('\n').trim()
  if (intro) out.push(intro)
  const days = Object.keys(p.daily).filter((d) => p.daily[d].length).sort()
  if (days.length) { out.push('', HEADER_DAILY); for (const d of days) out.push(`${d}: ${p.daily[d].join(' | ')}`) }
  if (p.final.length) { out.push('', HEADER_FINAL, `FINAL: ${p.final.join(' | ')}`); if (p.allTickets) out.push(HEADER_ALL, FINAL_ENTRIES_LINE) }
  return out.join('\n').trim()
}

/** reads a plan back from saved rules (the owner editor, and the operator review) */
export function parseRules(rules: string | null | undefined): RafflePlan {
  const daily: Record<string, string[]> = {}
  let final: string[] = [], allTickets = false
  const keep: string[] = []
  for (const raw of (rules ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const l = raw.trim(), d = DAY.exec(l), f = FINAL.exec(l)
    if (d && validDay(d[1])) daily[d[1]] = splitPrizes(d[2])
    else if (f) final = splitPrizes(f[1])
    else if (l === FINAL_ENTRIES_LINE) allTickets = true
    else if (![HEADER_DAILY, HEADER_FINAL, HEADER_ALL].includes(l)) keep.push(raw)
  }
  return { intro: keep.join('\n').trim(), daily, final, allTickets }
}

export const hasPlan = (p: RafflePlan) => p.final.length > 0 || Object.values(p.daily).some((x) => x.length > 0)
/** the prize the rules approval (R27) records: the first final prize, else the first daily prize */
export const mainPrize = (p: RafflePlan) => p.final[0] ?? Object.keys(p.daily).sort().map((d) => p.daily[d][0]).find(Boolean) ?? ''
/** what the operator approves: null halves are skipped */
export const approvalOf = (p: RafflePlan) => {
  const days = Object.keys(p.daily).filter((d) => p.daily[d].length).sort()
  return { daily: days.length ? Object.fromEntries(days.map((d) => [d, p.daily[d]])) : null, final: p.final.length ? p.final : null, prize: mainPrize(p) }
}

/** Hebrew problems, empty when the server will accept the plan */
export function planProblems(p: RafflePlan): string[] {
  const errs: string[] = []
  const days = Object.keys(p.daily).filter((d) => p.daily[d].length)
  if (!hasPlan(p)) errs.push('אין עדיין פרסים: הוסיפו פרסים להגרלה היומית או לסופית.')
  if (days.length > 31) errs.push('אפשר עד 31 ימי הגרלה.')
  for (const d of days) {
    if (!validDay(d)) errs.push(`התאריך ${d} לא תקין.`)
    if (p.daily[d].length > 5) errs.push(`ב-${d} יש יותר מ-5 פרסים.`)
  }
  if (p.final.length === 1) errs.push('בהגרלה הסופית צריך לפחות 2 פרסים (או אף אחד).')
  if (p.final.length > 50) errs.push('בהגרלה הסופית אפשר עד 50 פרסים.')
  const all = [...days.flatMap((d) => p.daily[d]), ...p.final]
  if (all.some((x) => !prizeOk(x))) errs.push('כל פרס: 3 עד 100 תווים, בלי הסימנים < > |.')
  const text = buildRules(p)
  if (Array.from(text).length > RULES_MAX) errs.push(`התקנון ארוך מדי (${Array.from(text).length} מתוך ${RULES_MAX} תווים).`)
  if (Array.from(text).length < 40) errs.push('כתבו כמה מילים על ההגרלה בתקנון (לפחות 40 תווים בסך הכול).')
  if (/[<>]/.test(text)) errs.push('אי אפשר להשתמש בסימנים < > בתקנון.')
  return errs
}

/** campaign days in Israel time, from the planned start over the duration (at most 31) */
export function campaignDays(startsAt: string, durationHours: number, tz = 'Asia/Jerusalem'): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
  const start = Date.parse(startsAt)
  if (!Number.isFinite(start) || !(durationHours > 0)) return []
  const out: string[] = []
  for (let t = start; t < start + durationHours * 3_600_000 && out.length < 31; t += 3_600_000) { const d = fmt.format(t); if (out[out.length - 1] !== d) out.push(d) }
  return out
}

/** How participants read the rules: the machine lines in plain Hebrew (same content, nothing hidden but the token line). */
export function displayRules(rules: string): string {
  const he = (d: string) => { const [y, m, dd] = d.split('-'); return `${Number(dd)}.${Number(m)}.${y}` }
  const lines = rules.replace(/\r\n/g, '\n').split('\n')
  return lines.flatMap((raw, i) => {
    const l = raw.trim(), d = DAY.exec(l), f = FINAL.exec(l)
    if (l === FINAL_ENTRIES_LINE) return []
    if (d && validDay(d[1])) return [`${he(d[1])}: ${splitPrizes(d[2]).join(' · ')}`]
    // right under our own heading the prizes speak for themselves
    if (f) return [lines[i - 1]?.trim() === HEADER_FINAL ? splitPrizes(f[1]).join(' · ') : `פרסי ההגרלה הסופית: ${splitPrizes(f[1]).join(' · ')}`]
    return [raw]
  }).join('\n')
}
