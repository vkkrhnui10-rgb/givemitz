/**
 * Quiz studio: the rules behind the editor. Pure functions only.
 *  - questions from pasted text (Word, WhatsApp, an AI chat, cells copied from Excel or from a Kahoot sheet),
 *  - what is still missing in each question,
 *  - the small conveniences (marking a second right answer turns the question into "several right answers", and so on).
 */
import { DEFAULT_SETTINGS, LIMITS, campaignAward, newQuestion, qid, quizProblems, type CampaignLink, type Question, type QuestionKind, type Quiz, type QuizSettings } from './engine'
import { questionsFromCsv, parseCsv } from './csv'

export type Draft = Omit<Quiz, 'id' | 'version' | 'updatedAt' | 'campaignId'> & { id?: string; version?: number }
export const TIMES = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const
export const blankDraft = (): Draft => ({ title: '', description: '', coverEmoji: '🎯', scheduledAt: null, settings: { ...DEFAULT_SETTINGS, campaign: { ...DEFAULT_SETTINGS.campaign } }, questions: [newQuestion()] })

/** The server refuses < and > anywhere in a quiz, so they are typed as the look-alike signs instead of failing the save. */
export const safeText = (s: string, max: number) => s.replace(/</g, '‹').replace(/>/g, '›').slice(0, max)

export const isEmptyQuestion = (q: Question) => !q.text.trim() && (q.kind === 'truefalse' || q.options.every((o) => !o.text.trim()))
/** A new quiz nobody typed in yet: not worth saving. */
export const isPristine = (d: Draft) => !d.id && !d.title.trim() && !d.description.trim() && d.questions.every(isEmptyQuestion)

/** quizProblems split by question, so every thumbnail and every "fix it" button knows where to go. */
export function issues(d: Draft): { byQ: string[][]; general: string[]; count: number; first: number } {
  const byQ: string[][] = d.questions.map(() => [])
  const general: string[] = []
  const all = quizProblems(d)
  for (const p of all) {
    const m = /^שאלה (\d+): (.*)$/.exec(p)
    if (m && byQ[Number(m[1]) - 1]) byQ[Number(m[1]) - 1].push(m[2])
    else general.push(p)
  }
  return { byQ, general, count: all.length, first: byQ.findIndex((x) => x.length) }
}

export function setKind(q: Question, kind: QuestionKind): Question {
  if (kind === q.kind) return q
  if (kind === 'truefalse') return { ...q, kind, options: newQuestion('truefalse').options, correct: [] }
  const options = q.kind === 'truefalse' ? newQuestion(kind).options : q.options
  const correct = q.kind === 'truefalse' ? [] : kind === 'single' ? q.correct.slice(0, 1) : q.correct
  return { ...q, kind, options, correct }
}
/** One right answer: marking another one moves the mark. Several: it toggles. */
export function markCorrect(q: Question, id: string): Question {
  if (q.kind !== 'multi') return { ...q, correct: [id] }
  return { ...q, correct: q.correct.includes(id) ? q.correct.filter((x) => x !== id) : [...q.correct, id] }
}
export function addOption(q: Question): Question {
  if (q.kind === 'truefalse' || q.options.length >= LIMITS.maxOptions) return q
  const used = new Set(q.options.map((o) => o.id))
  let n = 1
  while (used.has(`o${n}`)) n++
  return { ...q, options: [...q.options, { id: `o${n}`, text: '' }] }
}
export function dropOption(q: Question, id: string): Question {
  if (q.options.length <= LIMITS.minOptions) return q
  return { ...q, options: q.options.filter((o) => o.id !== id), correct: q.correct.filter((x) => x !== id) }
}
/** Empty answer boxes left at the end are not a mistake: they leave quietly before a save or a start (two always stay). */
export function trimOptions(q: Question): Question {
  if (q.kind === 'truefalse') return q
  const full = q.options.filter((o) => o.text.trim())
  if (full.length < LIMITS.minOptions || full.length === q.options.length) return q
  const ids = new Set(full.map((o) => o.id))
  return { ...q, options: full, correct: q.correct.filter((c) => ids.has(c)) }
}
export function moved<T>(a: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= a.length || to >= a.length) return a
  const out = a.slice(); const [x] = out.splice(from, 1); out.splice(to, 0, x); return out
}
/** Rough length of the game: reading, answering, reveal and board. */
export const minutes = (qs: Question[]) => Math.max(1, Math.round(qs.reduce((s, q) => s + q.timeSec * 0.7 + 18, 0) / 60))

// ------------------------------------------------------------------ the game in one tap
export type Style = 'race' | 'teams' | 'calm'
export const STYLES: { id: Style; label: string; text: string; emoji: string; set: Pick<QuizSettings, 'scoring' | 'competition' | 'streakBonus'> }[] = [
  { id: 'race', emoji: '⚡', label: 'מרוץ', text: 'מי שעונה נכון ומהר עולה בדירוג. הכי מתח.', set: { scoring: 'speed', competition: 'solo', streakBonus: true } },
  { id: 'teams', emoji: '🤝', label: 'קבוצה מול קבוצה', text: 'הניקוד של כולם מצטרף לקבוצה שלהם בקמפיין.', set: { scoring: 'speed', competition: 'teams', streakBonus: true } },
  { id: 'calm', emoji: '🌿', label: 'בנחת', text: 'רק נכונות נחשבת, בלי דירוג ובלי לחץ של זמן.', set: { scoring: 'accuracy', competition: 'none', streakBonus: false } },
]
export const styleOf = (s: QuizSettings): Style | null => STYLES.find((x) => x.set.scoring === s.scoring && x.set.competition === s.competition && x.set.streakBonus === s.streakBonus)?.id ?? null

export type Prize = 'none' | 'normal' | 'big' | 'winners'
const PRIZE: Record<Prize, Partial<CampaignLink>> = {
  none: { affects: false },
  normal: { affects: true, mode: 'all', participation: 5, perCorrect: 5, ratePer100: 1, winners: [50, 30, 20], cap: 200 },
  big: { affects: true, mode: 'all', participation: 10, perCorrect: 10, ratePer100: 2, winners: [100, 60, 40], cap: 400 },
  winners: { affects: true, mode: 'winners', winners: [50, 30, 20], cap: 200 },
}
export const PRIZES: { id: Prize; label: string }[] = [{ id: 'none', label: 'בלי נקודות' }, { id: 'normal', label: 'רגיל' }, { id: 'big', label: 'כפול' }, { id: 'winners', label: 'רק לזוכים' }]
export const withPrize = (c: CampaignLink, p: Prize): CampaignLink => ({ ...c, ...PRIZE[p] })
export function prizeOf(c: CampaignLink): Prize | null {
  if (!c.affects) return 'none'
  const same = (p: Prize) => Object.entries(PRIZE[p]).every(([k, v]) => JSON.stringify(k === 'mode' ? c.mode ?? 'all' : c[k as keyof CampaignLink] ?? 0) === JSON.stringify(v))
  return (['normal', 'big', 'winners'] as const).find(same) ?? null
}
/** What a player really gets, from the same rule the server uses: a middle player with half right, and first place with all right. */
export function prizeExample(d: Draft): { mid: number; first: number } {
  const n = d.questions.length, half = Math.ceil(n / 2)
  const worth = d.settings.scoring === 'speed' ? 800 : 1000
  return {
    mid: campaignAward(d.settings.campaign, { score: half * worth, rank: 11, answered: n, correct: half }, false),
    first: campaignAward(d.settings.campaign, { score: n * worth, rank: 1, answered: n, correct: n }, false),
  }
}

// ------------------------------------------------------------------ questions from pasted text
const HE = 'אבגדהו'
const LETTER = /^\(?([א-ו]|[a-fA-F])['׳]?\s*[).:\-–]\s*(.+)$/
const NUMBER = /^\(?(?:שאלה\s*(?:מס['׳]?\s*)?)?(\d{1,3})\s*[).:\-–]\s*(.*)$/
const BULLET = /^[-•●▪◦‣▲◆■★⬢–]\s+(.+)$/
const KEY = /^(?:ה?תשוב(?:ה|ות)(?:\s+ה?נכונ(?:ה|ות))?|ה?נכונה|פתרון|answers?|correct(?:\s+answers?)?)\s*[:\-–]\s*(.+)$/i
const WHY = /^(?:הסבר|explanation)\s*[:\-–]\s*(.+)$/i
const TIME = /^(?:זמן|שניות|time)\s*[:\-–]\s*(\d{1,3})/i
const MARK_START = /^(?:[*✓✔✅☑]+\s*)/u
const MARK_END = /\s*(?:[*✓✔✅☑]+|[([](?:ה?תשובה\s+)?(?:ה?נכונה|ה?נכון|correct)[)\]])\s*$/iu
const TRUE = /^(?:נכון|אמת|true)[.!]?$/i, FALSE = /^(?:לא\s+נכון|שקר|false)[.!]?$/i

interface Raw { text: string; opts: { t: string; ok: boolean }[]; key: string[]; why?: string; sec?: number; numbered: number | null; digits: boolean; tf?: boolean }
const letterIndex = (s: string) => { const h = HE.indexOf(s); return h >= 0 ? h : 'abcdef'.indexOf(s.toLowerCase()) }

function stripMark(s: string): { t: string; ok: boolean } {
  let ok = false, t = s.trim()
  if (MARK_START.test(t)) { ok = true; t = t.replace(MARK_START, '') }
  if (MARK_END.test(t) && t.replace(MARK_END, '').trim()) { ok = true; t = t.replace(MARK_END, '') }
  return { t: t.trim(), ok }
}

/** Cells copied from a sheet. Kahoot's own sheet has the time before the right answer, so that order is turned around first. */
function fromTable(text: string): Question[] {
  const rows = parseCsv(text)
  const kahoot = rows.some((r) => /time limit|correct answer/i.test(r.join(' ')))
  const body = rows.map((r) => {
    let c = r.slice()
    if (kahoot && /^\d{1,2}$/.test(c[0] ?? '') && c.length >= 7) c = c.slice(1)
    if (kahoot && c.length >= 7) { const right = c[6].replace(/[,\s]+/g, ';'); return [c[0], c[1], c[2], c[3], c[4], right, c[5]] }
    return c
  }).filter((r) => !/time limit|correct answer/i.test(r.join(' ')))
  // the CSV reader skips a first row without a right answer (a header) and reports the rest
  return questionsFromCsv(body.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(',')).join('\n')).questions.map((q) => ({ ...q, text: safeText(q.text, LIMITS.question), options: q.options.map((o) => ({ ...o, text: safeText(o.text, LIMITS.option) })) }))
}

export function questionsFromText(input: string): Question[] {
  const text = input.replace(/\r\n?/g, '\n').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  if (!text.trim()) return []
  if (text.split('\n').filter((l) => l.split('\t').filter((c) => c.trim()).length >= 4).length) return fromTable(text)
  const out: Raw[] = []
  let cur: Raw | null = null, gap = false
  const open = (t: string, n: number | null) => { cur = { text: t, opts: [], key: [], numbered: n, digits: false }; out.push(cur) }
  const add = (s: string) => { const m = stripMark(s); if (m.t) cur!.opts.push(m) }
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^#{1,4}\s*/, '')
    if (!line || /^[-_=*]{3,}$/.test(line)) { gap = true; continue }
    const wasGap = gap; gap = false
    const c = cur as Raw | null
    const plain = line.replace(/\*\*/g, '').trim()
    let m: RegExpExecArray | null
    if (c && (m = KEY.exec(plain))) { c.key.push(...m[1].split(/\s*[,;/]\s*|\s+ו-?(?=[א-ו0-9]['׳]?$)/).map((x) => x.trim()).filter(Boolean)); if (!c.opts.length) c.tf = TRUE.test(m[1].trim()) || FALSE.test(m[1].trim()); continue }
    if (c && (m = WHY.exec(plain))) { c.why = m[1]; continue }
    if (c && (m = TIME.exec(plain))) { c.sec = Number(m[1]); continue }
    // a mark can sit before the letter ("✓ ב. נח", "* נח"), or the whole answer can be bold ("**ב. נח**", "ב. **נח**")
    const bold = line.includes('**') && !line.replace(/\*\*[^*]+\*\*/g, '').replace(/^\(?\S{1,3}[).:]\s*|^[-•]\s*/, '').trim()
    const star = !line.startsWith('**') && MARK_START.test(line)
    const lead = star || bold ? '✓ ' : ''
    const body = star ? plain.replace(MARK_START, '') : plain
    if (c && (m = LETTER.exec(body))) { add(lead + m[2]); continue }
    if ((m = NUMBER.exec(plain))) {
      const n = Number(m[1])
      const asAnswer: boolean = !!c && n === c.opts.length + 1 && n <= LIMITS.maxOptions && (c.digits || (n === 1 && (c.numbered === null || c.numbered === 1 || !wasGap)))
      if (asAnswer) { c!.digits = true; add(lead + m[2]); continue }
      open(m[2], n); continue
    }
    if (c && (m = BULLET.exec(body))) { add(lead + m[1]); continue }
    if (c && !c.text) { c.text = plain; continue }
    if (!c || (wasGap && (c.opts.length >= LIMITS.minOptions || c.key.length)) || (plain.endsWith('?') && c.opts.length >= LIMITS.minOptions)) { open(plain, null); continue }
    add(lead + body)
  }
  return out.filter((r) => r.text.trim()).slice(0, LIMITS.questions).map(build)
}

function build(r: Raw): Question {
  let text = r.text.replace(/\*\*/g, '').trim(), tfAnswer: boolean | null = null
  const tail = /\s*[([]\s*(לא\s+נכון|נכון)\s*[)\]]\s*$/.exec(text)
  if (tail && !r.opts.length) { tfAnswer = !/לא/.test(tail[1]); text = text.slice(0, tail.index).trim() }
  const base = { id: qid(), timeSec: Math.min(Math.max(Math.round(r.sec || 20), LIMITS.minTime), LIMITS.maxTime), points: 'standard' as const, text: safeText(text, LIMITS.question), ...(r.why ? { explanation: safeText(r.why.trim(), LIMITS.explanation) } : {}) }
  const two = r.opts.length === 2 && r.opts.some((o) => TRUE.test(o.t)) && r.opts.some((o) => FALSE.test(o.t))
  if (r.tf || tfAnswer !== null || two) {
    const key = r.key[0] ?? '', li = /^\(?([א-ו]|[a-f])['׳)]?$/i.exec(key), i = li ? letterIndex(li[1]) : /^[12]$/.test(key) ? Number(key) - 1 : -1
    const said = tfAnswer ?? (TRUE.test(key) ? true : FALSE.test(key) ? false : r.opts[i] ? TRUE.test(r.opts[i].t) : r.opts.find((o) => o.ok) ? TRUE.test(r.opts.find((o) => o.ok)!.t) : null)
    return { ...base, timeSec: r.sec ? base.timeSec : 15, kind: 'truefalse', options: newQuestion('truefalse').options, correct: said === null ? [] : [said ? 'o1' : 'o2'] }
  }
  const opts = r.opts.slice(0, LIMITS.maxOptions).map((o, i) => ({ id: `o${i + 1}`, text: safeText(o.t, LIMITS.option), ok: o.ok }))
  const right = new Set(opts.filter((o) => o.ok).map((o) => o.id))
  for (const k of r.key) {
    const byText = opts.find((o) => o.text === safeText(k.replace(/[.]$/, ''), LIMITS.option))
    const l = /^\(?([א-ו]|[a-f])['׳]?(?:[).:\s].*)?$/i.exec(k), n = /^\(?([1-6])(?:[).:\s].*)?$/.exec(k)
    const o = byText ?? (l ? opts[letterIndex(l[1])] : n ? opts[Number(n[1]) - 1] : undefined)
    if (o) right.add(o.id)
  }
  // every answer in bold or starred means decoration, not "all of them are right"
  const correct = right.size === opts.length ? [] : opts.filter((o) => right.has(o.id)).map((o) => o.id)
  const options = opts.map(({ id, text }) => ({ id, text }))
  while (options.length < LIMITS.minOptions) options.push({ id: `o${options.length + 1}`, text: '' })
  return { ...base, kind: correct.length > 1 ? 'multi' : 'single', options, correct }
}

/** A request the owner can give to any AI chat; the answer comes back in exactly the shape questionsFromText reads. */
export const aiRequest = (topic: string, who: string, n: number) => `כתוב לי ${n} שאלות לחידון חי בנושא "${topic.trim() || 'ידע כללי'}", ל${who}.
לכל שאלה 4 תשובות קצרות (עד 8 מילים), ורק אחת נכונה. בדוק שכל תשובה מדויקת.
החזר רק את השאלות, בדיוק במבנה הזה, עם שורה ריקה בין שאלה לשאלה:

1. השאלה?
א. תשובה
ב. תשובה
ג. תשובה
ד. תשובה
תשובה: ב
הסבר: משפט אחד`
