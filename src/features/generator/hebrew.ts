/** Small Hebrew text helpers for the rules engine: normalisation, number words, durations and dates. No AI. */

/** Strip niqqud/cantillation, unify quote marks and dashes, collapse spaces. */
export function norm(text: string): string {
  return String(text ?? '')
    .replace(/[֑-ׇ]/g, '')
    .replace(/[״“”]/g, '"').replace(/[׳‘’`]/g, "'")
    .replace(/[–—־]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const UNITS: Record<string, number> = {
  'אחד': 1, 'אחת': 1, 'שניים': 2, 'שנים': 2, 'שתיים': 2, 'שתים': 2, 'שני': 2, 'שתי': 2, 'זוג': 2,
  'שלושה': 3, 'שלוש': 3, 'שלושת': 3, 'ארבעה': 4, 'ארבע': 4, 'ארבעת': 4, 'חמישה': 5, 'חמש': 5, 'חמשת': 5,
  'שישה': 6, 'שש': 6, 'ששת': 6, 'שבעה': 7, 'שבע': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשעה': 9, 'תשע': 9, 'תשעת': 9,
  'עשרה': 10, 'עשר': 10, 'עשרת': 10, 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'מאה': 100, 'מאתיים': 200, 'אלף': 1000, 'אלפיים': 2000,
}
const TEENS: [RegExp, number][] = [
  [/(אחד|אחת) עשר(ה)?/, 11], [/(שנים|שתים|שניים|שתיים) עשר(ה)?/, 12], [/(שלושה|שלוש) עשר(ה)?/, 13], [/(ארבעה|ארבע) עשר(ה)?/, 14], [/(חמישה|חמש) עשר(ה)?/, 15],
]
/** Hebrew prefixes that may stick to a word: ו ב ל ה מ ש כ (and combinations). */
const PREFIX = '(?:^|[\\s,.;:!?()"\'-])(?:[ובלהמשכ]{0,3}-?)'
export const NUMBER_WORD = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|')

/** A count: digits or a number word (with Hebrew prefixes). Returns null when none. */
export function toNumber(token: string): number | null {
  const t = norm(token).replace(/^[ובלהמשכ]{1,3}-?(?=\d)/, '')
  if (/^\d{1,7}$/.test(t)) return Number(t)
  for (const [re, n] of TEENS) if (re.test(t)) return n
  if (UNITS[t] !== undefined) return UNITS[t]
  for (let i = 1; i <= 2; i++) { const w = t.slice(i); if (/^[ובלהמשכ]+$/.test(t.slice(0, i)) && UNITS[w] !== undefined) return UNITS[w] }
  return null
}

/** Count that appears right before one of `nouns` ("שישה שבטים", "ל-6 כיתות", "3 קבוצות"). */
export function countBefore(text: string, nouns: string[]): number | null {
  const t = norm(text)
  const nounRe = nouns.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const re = new RegExp(`${PREFIX}((?:\\d{1,4})|(?:(?:${TEENS.map(([r]) => r.source).join('|')}))|(?:${NUMBER_WORD}))\\s+(?:${nounRe})(?=$|[\\s,.;:!?()"'-])`, 'u')
  const m = re.exec(t)
  return m ? toNumber(m[1]) : null
}

/** "ארבעה שבטים" written as "שבטים: 4" or "4 שבטים" → number; "שבטים" alone → null. */
export function countAfter(text: string, nouns: string[]): number | null {
  const t = norm(text)
  const nounRe = nouns.join('|')
  const m = new RegExp(`(?:${nounRe})\\s*[:-]\\s*(\\d{1,3})`, 'u').exec(t)
  return m ? Number(m[1]) : null
}

/** Duration in days from free text ("לשבוע", "שבועיים", "5 ימים", "יומיים", "חודש", "שמונה ימים"). */
export function parseDays(text: string): number | null {
  const t = norm(text)
  const n = countBefore(t, ['ימים', 'יום', 'ימי'])
  if (n && n >= 1 && n <= 60) return n
  const w = countBefore(t, ['שבועות'])
  if (w && w <= 8) return w * 7
  if (/(^|[\s,.])[ולב]?(ל)?שבועיים/.test(t)) return 14
  if (/(^|[\s,.])[ולבמ]?(ל)?יומיים/.test(t)) return 2
  if (/(^|[\s,.])[ולבמ]?(ל)?שבוע(?![א-ת])/.test(t) && !/(בעוד|בשבוע הבא|שבוע הבא|תאריך בשבוע)/.test(t)) return 7
  if (/(^|[\s,.])[ולבמ]?(ל)?חודש(?![א-ת])/.test(t) && !/ראש חודש/.test(t)) return 30
  if (/(יום אחד|ליום|יום שלם|יום המעשים הטובים)/.test(t)) return 1
  if (/סוף שבוע|סופ"ש/.test(t)) return 2
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const x = new Date(y, m - 1, d + n)
  return isoDay(x)
}
export const daysBetween = (a: string, b: string) => {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5)
}

const WEEKDAYS: Record<string, number> = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4, 'שישי': 5, 'שבת': 6 }

/** A start day from free text: dd.mm(.yy), dd/mm, "מחר", "היום", "ביום רביעי", "בשבוע הבא", "בעוד X ימים". */
export function parseStart(text: string, today: string): string | null {
  const t = norm(text)
  const m = /(?:^|[^\d])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?!\d)/.exec(t)
  if (m) {
    const d = Number(m[1]), mo = Number(m[2])
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
      const ty = Number(today.slice(0, 4))
      let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : ty
      let day = `${y}-${pad(mo)}-${pad(d)}`
      if (!m[3] && day < today) { y += 1; day = `${y}-${pad(mo)}-${pad(d)}` }
      const check = new Date(y, mo - 1, d)
      if (check.getMonth() === mo - 1) return day
    }
  }
  if (/(^|[^א-ת])(מחר|ממחר)(?![א-ת])/.test(t)) return addDays(today, 1)
  if (/(^|[^א-ת])(היום|מהיום|עכשיו|מעכשיו)(?![א-ת])/.test(t)) return today
  const after = /בעוד\s+(\S+)\s+(ימים|יום)/.exec(t)
  if (after) { const n = toNumber(after[1]); if (n) return addDays(today, n) }
  if (/בעוד שבוע|בשבוע הבא|משבוע הבא/.test(t)) {
    const dow = new Date(today + 'T12:00:00').getDay()
    return addDays(today, 7 - dow)
  }
  const wd = /(?:ב|מ)יום\s+(ראשון|שני|שלישי|רביעי|חמישי|שישי)/.exec(t)
  if (wd) {
    const want = WEEKDAYS[wd[1]], dow = new Date(today + 'T12:00:00').getDay()
    return addDays(today, ((want - dow + 7) % 7) || 7)
  }
  return null
}

/** First integer ≥ 100 next to a goal word ("יעד של 5000", "5,000 פרקים"). */
export function parseGoal(text: string): number | null {
  const t = norm(text).replace(/(\d),(\d{3})/g, '$1$2')
  const m = /(?:יעד|מטרה)\s*(?:של|:)?\s*(\d{2,8})/.exec(t)
  if (m) return Number(m[1])
  const w = /(?:יעד|מטרה)\s*(?:של|:)?\s*(אלף|אלפיים|מאה|מאתיים)/.exec(t)
  return w ? toNumber(w[1]) : null
}

/** Clip by code points (never inside an emoji), drop markup and control characters. */
export const clip = (v: unknown, n: number) => [...String(v ?? '').replace(/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()].slice(0, n).join('').trim()
