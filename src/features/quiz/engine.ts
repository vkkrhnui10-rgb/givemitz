/**
 * GiveMitz Live: the quiz engine rules, in one place.
 * The live server (candidate SQL r72) mirrors these rules; the demo store runs them as is. Pure functions only:
 * no clock, no storage, no network. Every time value comes in as an argument so tests and the server agree.
 *
 * Template (Quiz) vs run (QuizRun): a run freezes a copy of the questions when it is created, so editing the
 * draft never changes a game in progress, and the same quiz can run many times without overwriting old results.
 */

export type QuestionKind = 'single' | 'truefalse' | 'multi'
export type PointsKind = 'standard' | 'double' | 'none'
export interface QOption { id: string; text: string }
export interface Question {
  id: string
  kind: QuestionKind
  text: string
  options: QOption[]
  /** ids of the correct options: exactly one for single/truefalse, one or more for multi */
  correct: string[]
  timeSec: number
  points: PointsKind
  explanation?: string
  /** an emoji shown above the question (a picture takes its place) */
  emoji?: string
  /** a picture of this campaign (its public media). alt: what is in it, for a screen reader and for whoever plays by phone call */
  image?: QuestionImage
}
export interface QuestionImage { url: string; alt: string }
export type Scoring = 'speed' | 'accuracy'
export type Competition = 'solo' | 'teams' | 'none'
export type Flow = 'board_then_reveal' | 'reveal_then_board'
export type Theme = 'classic' | 'sport' | 'adventure' | 'space' | 'holiday' | 'youth' | 'school' | 'calm'
export interface CampaignLink {
  /** false: the quiz never touches campaign points */
  affects: boolean
  /** points every player who answered at least one question gets */
  participation: number
  /** campaign points per 100 quiz points (0..100); faster correct answers score more, so they earn more here too */
  ratePer100: number
  /** flat campaign points for every correct answer (0 = off); quizzes saved before this field read it as 0 */
  perCorrect?: number
  /** extra campaign points for places 1, 2, 3 */
  winners: number[]
  /** 'all' (default): everyone earns; 'winners': only the places below earn */
  mode?: 'all' | 'winners'
  /** most campaign points one player can get from one run (<= 5000, the ledger bound) */
  cap: number
}
export interface QuizSettings {
  scoring: Scoring
  competition: Competition
  teamScore: 'sum' | 'average'
  flow: Flow
  /** show the leaderboard after every Nth question (1 = every question) */
  boardEvery: number
  /** seconds; 0 = the host moves on */
  autoAdvanceSec: number
  shuffleOptions: boolean
  streakBonus: boolean
  lateJoin: boolean
  theme: Theme
  campaign: CampaignLink
}
export interface Quiz {
  id: string
  campaignId: string
  title: string
  description: string
  coverEmoji: string
  scheduledAt: string | null
  settings: QuizSettings
  questions: Question[]
  version: number
  updatedAt: string
}

export const LIMITS = { title: 80, description: 300, question: 240, option: 90, explanation: 300, questions: 60, minOptions: 2, maxOptions: 6, minTime: 5, maxTime: 120, maxStreakBonus: 500, ledgerMax: 5000 } as const
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'classic', label: 'שעשועון קלאסי' }, { id: 'sport', label: 'ספורט ותחרות' }, { id: 'adventure', label: 'הרפתקאות' }, { id: 'space', label: 'חלל' },
  { id: 'holiday', label: 'חגים ושמחות' }, { id: 'youth', label: 'תנועת נוער' }, { id: 'school', label: 'בית ספר' }, { id: 'calm', label: 'רגוע' },
]
export const DEFAULT_SETTINGS: QuizSettings = {
  scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'reveal_then_board', boardEvery: 1, autoAdvanceSec: 0,
  shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic',
  campaign: { affects: true, participation: 5, perCorrect: 5, ratePer100: 1, winners: [50, 30, 20], cap: 200 },
}

let seq = 0
export const qid = () => `q${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`
export function newQuestion(kind: QuestionKind = 'single'): Question {
  const options = kind === 'truefalse' ? [{ id: 'o1', text: 'נכון' }, { id: 'o2', text: 'לא נכון' }] : [1, 2, 3, 4].map((i) => ({ id: `o${i}`, text: '' }))
  return { id: qid(), kind, text: '', options, correct: [], timeSec: 20, points: 'standard' }
}

/** Every problem the editor must fix before the quiz can run. Empty = ready. */
export function quizProblems(q: Pick<Quiz, 'title' | 'questions' | 'settings' | 'description'>): string[] {
  const out: string[] = []
  const t = q.title.trim()
  if (!t) out.push('חסר שם לחידון.')
  else if (t.length > LIMITS.title) out.push(`השם ארוך מ-${LIMITS.title} תווים.`)
  if (q.description.length > LIMITS.description) out.push('התיאור ארוך מדי.')
  if (!q.questions.length) out.push('הוסיפו לפחות שאלה אחת.')
  if (q.questions.length > LIMITS.questions) out.push(`עד ${LIMITS.questions} שאלות בחידון.`)
  q.questions.forEach((x, i) => {
    const n = `שאלה ${i + 1}:`
    if (!x.text.trim()) out.push(`${n} חסר טקסט.`)
    if (x.text.length > LIMITS.question) out.push(`${n} השאלה ארוכה מדי.`)
    if (x.options.length < LIMITS.minOptions || x.options.length > LIMITS.maxOptions) out.push(`${n} צריך בין 2 ל-6 תשובות.`)
    if (x.options.some((o) => !o.text.trim())) out.push(`${n} יש תשובה ריקה.`)
    if (x.options.some((o) => o.text.length > LIMITS.option)) out.push(`${n} תשובה ארוכה מדי.`)
    const texts = x.options.map((o) => o.text.trim())
    if (new Set(texts).size !== texts.length) out.push(`${n} שתי תשובות זהות.`)
    const ids = new Set(x.options.map((o) => o.id))
    const good = x.correct.filter((c) => ids.has(c))
    if (!good.length) out.push(`${n} סמנו תשובה נכונה.`)
    else if (x.kind !== 'multi' && good.length !== 1) out.push(`${n} רק תשובה נכונה אחת.`)
    if (x.kind === 'multi' && good.length === x.options.length) out.push(`${n} לא כל התשובות יכולות להיות נכונות.`)
    if (x.kind === 'truefalse' && x.options.length !== 2) out.push(`${n} נכון/לא נכון: שתי תשובות.`)
    if (!Number.isInteger(x.timeSec) || x.timeSec < LIMITS.minTime || x.timeSec > LIMITS.maxTime) out.push(`${n} זמן בין 5 ל-120 שניות.`)
    if ((x.explanation ?? '').length > LIMITS.explanation) out.push(`${n} ההסבר ארוך מדי.`)
  })
  const c = q.settings.campaign
  if (c.affects) {
    if (c.winners.length < 1 || c.winners.length > 10) out.push('מספר המקומות שמקבלים פרס: בין 1 ל-10.')
    if (![c.participation, c.perCorrect ?? 0, c.ratePer100, c.cap, ...c.winners].every((v) => Number.isInteger(v) && v >= 0)) out.push('ניקוד לקמפיין: מספרים שלמים בלבד.')
    if (c.ratePer100 > 100) out.push('יחס ההמרה: עד 100 נקודות קמפיין לכל 100 נקודות חידון.')
    if (c.cap < 1 || c.cap > LIMITS.ledgerMax) out.push(`תקרת הנקודות לקמפיין: בין 1 ל-${LIMITS.ledgerMax}.`)
  }
  if (!Number.isInteger(q.settings.boardEvery) || q.settings.boardEvery < 1 || q.settings.boardEvery > 20) out.push('תדירות הדירוג: כל 1 עד 20 שאלות.')
  if (!Number.isInteger(q.settings.autoAdvanceSec) || q.settings.autoAdvanceSec < 0 || q.settings.autoAdvanceSec > 60) out.push('מעבר אוטומטי: 0 עד 60 שניות.')
  return out
}

// ---------------------------------------------------------------- runs

export type RunState =
  | 'LOBBY' | 'STARTING' | 'QUESTION_INTRO' | 'QUESTION_OPEN' | 'QUESTION_LOCKED'
  | 'LEADERBOARD' | 'ANSWER_REVEAL' | 'PAUSED' | 'PODIUM' | 'COMPLETED' | 'CANCELLED'
export type HostAction =
  | { t: 'start' } | { t: 'next' } | { t: 'close' } | { t: 'extend'; sec: number } | { t: 'pause' } | { t: 'resume' }
  | { t: 'void' } | { t: 'lock'; locked: boolean } | { t: 'end' } | { t: 'cancel' } | { t: 'kick'; playerId: string }
  | { t: 'media'; mode: 'mic' | 'camera' | 'none'; live: boolean; micOn: boolean }
  | { t: 'fx'; k: Fx }

/** sound effects the host can fire on the big screen (drum roll, applause...). Never game state. */
export const FX = ['drum', 'clap', 'win', 'wow'] as const
export type Fx = (typeof FX)[number]
export const FX_SHOW_MS = 4000

export interface RunQuestion extends Question { voided?: boolean }
export interface Player { id: string; name: string; avatar: string; teamId: string | null; joinedAt: number; removed?: boolean }
export interface Answer { playerId: string; q: number; choice: string[]; atMs: number; correct: boolean; points: number }
export interface QuizRun {
  id: string
  quizId: string
  campaignId: string
  title: string
  practice: boolean
  code: string
  settings: QuizSettings
  questions: RunQuestion[]
  state: RunState
  /** grows by one on every change; a client ignores anything older than what it has */
  version: number
  q: number
  /** server ms */
  openedAt: number | null
  endsAt: number | null
  pausedFrom: RunState | null
  pausedRemainingMs: number | null
  locked: boolean
  stateAt: number
  players: Player[]
  answers: Answer[]
  awardedAt: number | null
  /** short-lived emoji reactions from the players (last few seconds only; never part of the score) */
  reactions?: { pid: string; e: string; at: number }[]
  /** how many answer options the host has revealed on the screen while the question is being read (Space reveals one at a time) */
  shown?: number
  /** the last sound effect the host fired, for the screen to play once */
  fx?: { k: Fx; at: number }
  /** the host as players see them; media is separate from the game and never blocks it */
  host: { name: string; avatar: string; /** the line callers dial */ phone?: string }
  media: Media
  /** while a question is open: how many answered and the latest few (names only, never which answer). Optional: the server adds it later. */
  answered?: { n: number; recent: { name: string; avatar: string }[] }
}
/** n: which broadcast this is. It grows every time the host goes on air, so a listener knows to leave an older one. */
export interface Media { mode: 'mic' | 'camera' | 'none'; live: boolean; micOn: boolean; n?: number }

export const ACTIVE: RunState[] = ['LOBBY', 'STARTING', 'QUESTION_INTRO', 'QUESTION_OPEN', 'QUESTION_LOCKED', 'LEADERBOARD', 'ANSWER_REVEAL', 'PAUSED', 'PODIUM']
export const STATE_LABEL: Record<RunState, string> = {
  LOBBY: 'חדר המתנה', STARTING: 'פתיחה', QUESTION_INTRO: 'הצגת שאלה', QUESTION_OPEN: 'עונים עכשיו', QUESTION_LOCKED: 'הזמן נגמר',
  LEADERBOARD: 'טבלת מובילים', ANSWER_REVEAL: 'חשיפת התשובה', PAUSED: 'הפסקה', PODIUM: 'פודיום', COMPLETED: 'הסתיים', CANCELLED: 'בוטל',
}

export class QuizRuleError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code } }
const fail = (code: string, msg: string): never => { throw new QuizRuleError(code, msg) }

/** Deterministic shuffle (same order for every device, so the projector matches the phones). */
export function seededOrder<T>(items: T[], seed: string): T[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

export function freezeQuestions(quiz: Pick<Quiz, 'questions' | 'settings'>, runId: string): RunQuestion[] {
  return quiz.questions.map((q) => ({
    ...q, options: quiz.settings.shuffleOptions && q.kind !== 'truefalse' ? seededOrder(q.options, runId + q.id) : q.options.slice(), correct: q.correct.slice(),
  }))
}

/** One game code: 6 digits, no leading zero. The server checks it is unique among active runs. */
export const codeOk = (c: string) => /^[1-9][0-9]{5}$/.test(c)

/** Latency allowance: answers count from the moment the server opened the question, minus this. */
export const GRACE_MS = 400

/**
 * Points for one answer. Speed mode: a correct answer is worth 1000 at once, falling to 500 at the buzzer
 * (the time comes from the SERVER's receipt, minus GRACE_MS, never from the device). Accuracy mode: 1000 flat.
 * Double = x2, none = 0. Streak: +100 for each correct in a row after the first, up to +500. Wrong = 0, never negative.
 */
export function pointsFor(q: Pick<Question, 'points' | 'timeSec'>, s: Pick<QuizSettings, 'scoring' | 'streakBonus'>, correct: boolean, elapsedMs: number, streakBefore: number): number {
  if (!correct || q.points === 'none') return 0
  const mult = q.points === 'double' ? 2 : 1
  const limit = q.timeSec * 1000
  const t = Math.min(Math.max(elapsedMs - GRACE_MS, 0), limit)
  const base = s.scoring === 'speed' ? Math.round(1000 * (1 - (t / limit) / 2)) : 1000
  const streak = s.streakBonus ? Math.min(streakBefore * 100, LIMITS.maxStreakBonus) : 0
  return base * mult + streak
}

export function isCorrect(q: Pick<Question, 'correct'>, choice: string[]): boolean {
  if (!choice.length) return false
  const a = new Set(choice), b = new Set(q.correct)
  return a.size === b.size && [...a].every((x) => b.has(x))
}

/** Streak a player carries INTO question index qi (correct answers in a row immediately before it; voided questions skipped). */
export function streakBefore(run: Pick<QuizRun, 'answers' | 'questions'>, playerId: string, qi: number): number {
  let s = 0
  for (let i = qi - 1; i >= 0; i--) {
    if (run.questions[i]?.voided) continue
    const a = run.answers.find((x) => x.playerId === playerId && x.q === i)
    if (a?.correct) s++
    else break
  }
  return s
}

export interface Standing { playerId: string; name: string; avatar: string; teamId: string | null; score: number; correct: number; answered: number; timeMs: number; rank: number; streak: number }

/** Final order: score, then correct answers, then total answer time (less is better). Truly equal = same rank (shared winners). */
export function rankRows<T extends Omit<Standing, 'rank'>>(rows: T[]): (T & { rank: number })[] {
  const out = rows.map((r) => ({ ...r, rank: 0 }))
  out.sort((a, b) => b.score - a.score || b.correct - a.correct || a.timeMs - b.timeMs || a.name.localeCompare(b.name, 'he'))
  out.forEach((r, i) => { const p = out[i - 1]; r.rank = p && p.score === r.score && p.correct === r.correct && p.timeMs === r.timeMs ? p.rank : i + 1 })
  return out
}
export function standings(run: Pick<QuizRun, 'players' | 'answers' | 'questions'>): Standing[] {
  return rankRows(run.players.filter((p) => !p.removed).map((p) => {
    const mine = run.answers.filter((a) => a.playerId === p.id && !run.questions[a.q]?.voided)
    return {
      playerId: p.id, name: p.name, avatar: p.avatar, teamId: p.teamId,
      score: mine.reduce((s, a) => s + a.points, 0), correct: mine.filter((a) => a.correct).length, answered: mine.length,
      timeMs: mine.reduce((s, a) => s + a.atMs, 0), streak: streakBefore(run, p.id, run.questions.length),
    }
  }))
}

export interface TeamStanding { teamId: string; players: number; total: number; score: number; rank: number }
/** Teams: 'sum' adds all points; 'average' divides by the number of players who joined, so a big class has no built-in edge. */
export function teamStandings(st: Standing[], mode: 'sum' | 'average'): TeamStanding[] {
  const m = new Map<string, { n: number; t: number }>()
  for (const s of st) if (s.teamId) { const x = m.get(s.teamId) ?? { n: 0, t: 0 }; x.n++; x.t += s.score; m.set(s.teamId, x) }
  const rows = [...m].map(([teamId, x]) => ({ teamId, players: x.n, total: x.t, score: mode === 'sum' ? x.t : Math.round(x.t / x.n), rank: 0 }))
  rows.sort((a, b) => b.score - a.score || a.teamId.localeCompare(b.teamId))
  rows.forEach((r, i) => { r.rank = rows[i - 1] && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1 })
  return rows
}

export interface Distribution { counts: Record<string, number>; answered: number; correct: number; wrong: number; noAnswer: number; eligible: number }
/** Percent denominator = players present when the question closed (eligible), so "no answer" is counted, not hidden. */
export function distribution(run: Pick<QuizRun, 'answers' | 'players' | 'questions'>, qi: number): Distribution {
  const q = run.questions[qi]
  const counts: Record<string, number> = Object.fromEntries(q.options.map((o) => [o.id, 0]))
  const live = new Set(run.players.filter((p) => !p.removed).map((p) => p.id))
  const ans = run.answers.filter((a) => a.q === qi && live.has(a.playerId))
  for (const a of ans) for (const c of a.choice) if (c in counts) counts[c]++
  const correct = ans.filter((a) => a.correct).length
  return { counts, answered: ans.length, correct, wrong: ans.length - correct, noAnswer: live.size - ans.length, eligible: live.size }
}

/** Shown after the run: kind words only, never "you came last". */
export function achievements(run: Pick<QuizRun, 'answers' | 'questions' | 'players'>, playerId: string): string[] {
  const out: string[] = []
  const valid = run.questions.map((q, i) => (q.voided ? -1 : i)).filter((i) => i >= 0)
  const mine = run.answers.filter((a) => a.playerId === playerId && valid.includes(a.q))
  let best = 0, cur = 0
  for (const i of valid) { const a = mine.find((x) => x.q === i); if (a?.correct) { cur++; best = Math.max(best, cur) } else cur = 0 }
  if (valid.length && mine.length === valid.length) out.push('🎯 השתתפות מלאה: ענית על כל השאלות')
  if (best >= 3) out.push(`🔥 רצף של ${best} תשובות נכונות`)
  if (mine.length && mine.every((a) => a.correct)) out.push('🌟 בלי טעות אחת')
  const firstHalf = mine.filter((a) => a.q < valid.length / 2 && a.correct).length, secondHalf = mine.filter((a) => a.q >= valid.length / 2 && a.correct).length
  if (valid.length >= 4 && secondHalf > firstHalf) out.push('📈 השתפרת לאורך החידון')
  if (!out.length && mine.length) out.push('💪 השתתפת ונתת את כל הכוח')
  return out
}

/** Campaign points one player gets for a finished run (one ledger row, idempotent by run+player on the server). */
export function campaignAward(link: CampaignLink, s: Pick<Standing, 'score' | 'rank' | 'answered'> & { correct?: number }, practice: boolean): number {
  if (practice || !link.affects || !s.answered) return 0
  const fromScore = Math.floor((s.score * link.ratePer100) / 100)
  const place = s.rank >= 1 && s.rank <= link.winners.length ? link.winners[s.rank - 1] : 0
  if (link.mode === 'winners') return Math.max(0, Math.min(place, link.cap, LIMITS.ledgerMax))
  const fromCorrect = (link.perCorrect ?? 0) * (s.correct ?? 0)
  return Math.max(0, Math.min(link.participation + fromCorrect + fromScore + place, link.cap, LIMITS.ledgerMax))
}

/** Should the leaderboard show after question qi (0-based)? Always after the last one before the podium. */
export const boardAfter = (s: Pick<QuizSettings, 'boardEvery' | 'competition'>, qi: number, total: number) => s.competition !== 'none' && ((qi + 1) % s.boardEvery === 0 || qi === total - 1)

/** The phases after LOCKED for question qi, in the owner's order. */
export function afterLock(s: Pick<QuizSettings, 'flow' | 'boardEvery' | 'competition'>, qi: number, total: number): RunState[] {
  const board = boardAfter(s, qi, total)
  const seq: RunState[] = s.flow === 'reveal_then_board' ? ['ANSWER_REVEAL', 'LEADERBOARD'] : ['LEADERBOARD', 'ANSWER_REVEAL']
  return board ? seq : ['ANSWER_REVEAL']
}

/** Effective state at a moment: an open question whose time is up is LOCKED even before anyone says so. */
export function effectiveState(run: Pick<QuizRun, 'state' | 'endsAt'>, now: number): RunState {
  return run.state === 'QUESTION_OPEN' && run.endsAt !== null && now >= run.endsAt ? 'QUESTION_LOCKED' : run.state
}

/** Apply one host action. Returns the next run (a new object), or throws QuizRuleError. */
export function reduce(run: QuizRun, a: HostAction, now: number): QuizRun {
  const st = effectiveState(run, now)
  const r: QuizRun = { ...run, players: run.players.slice(), answers: run.answers.slice(), questions: run.questions.slice() }
  const to = (s: RunState) => { r.state = s; r.stateAt = now; r.version = run.version + 1; return r }
  const total = r.questions.length
  if (st === 'COMPLETED' || st === 'CANCELLED') fail('ENDED', 'החידון כבר הסתיים.')
  switch (a.t) {
    case 'fx': {
      if (!(FX as readonly string[]).includes(a.k)) fail('BAD_INPUT', 'אפקט לא מוכר.')
      r.fx = { k: a.k, at: now }; r.version = run.version + 1
      return r
    }
    case 'kick': {
      const i = r.players.findIndex((p) => p.id === a.playerId)
      if (i < 0) fail('NO_PLAYER', 'המשתתף לא נמצא.')
      r.players[i] = { ...r.players[i], removed: true }
      r.version = run.version + 1
      return r
    }
    case 'lock': r.locked = a.locked; r.version = run.version + 1; return r
    case 'media':
      if (!['mic', 'camera', 'none'].includes(a.mode)) fail('BAD_INPUT', 'מצב שידור לא מוכר.')
    {
      const live = a.mode !== 'none' && a.live
      r.media = { mode: a.mode, live, micOn: a.micOn, n: (run.media.n ?? 0) + (live && !run.media.live ? 1 : 0) }; r.version = run.version + 1
      return r
    }
    case 'cancel': return to('CANCELLED')
    case 'pause':
      if (st === 'PAUSED' || st === 'LOBBY') fail('BAD_STATE', 'אי אפשר להשהות עכשיו.')
      r.pausedFrom = st
      r.pausedRemainingMs = st === 'QUESTION_OPEN' && r.endsAt !== null ? Math.max(r.endsAt - now, 0) : null
      return to('PAUSED')
    case 'resume': {
      if (st !== 'PAUSED' || !r.pausedFrom) fail('BAD_STATE', 'החידון לא בהשהיה.')
      const back = r.pausedFrom as RunState
      if (back === 'QUESTION_OPEN') {
        const left = r.pausedRemainingMs ?? 0
        // the pause is not thinking time: the answer clock goes on from where it stopped
        if (r.openedAt !== null && r.endsAt !== null) r.openedAt = now - Math.max(r.endsAt - r.openedAt - left, 0)
        r.endsAt = now + Math.max(left, 3000)
      }
      r.pausedFrom = null; r.pausedRemainingMs = null
      return to(back)
    }
    case 'extend':
      if (st !== 'QUESTION_OPEN' || r.endsAt === null) fail('BAD_STATE', 'אפשר להאריך רק שאלה פתוחה.')
      if (!Number.isInteger(a.sec) || a.sec < 5 || a.sec > 60) fail('BAD_INPUT', 'הארכה: 5 עד 60 שניות.')
      r.endsAt = (r.endsAt as number) + a.sec * 1000; r.version = run.version + 1
      return r
    case 'void': {
      if (!['QUESTION_LOCKED', 'LEADERBOARD', 'ANSWER_REVEAL'].includes(st)) fail('BAD_STATE', 'אפשר לבטל שאלה אחרי שהזמן שלה נגמר.')
      r.questions[r.q] = { ...r.questions[r.q], voided: true }
      r.answers = r.answers.map((x) => (x.q === r.q ? { ...x, points: 0 } : x))
      r.version = run.version + 1
      return r
    }
    case 'close':
      if (st !== 'QUESTION_OPEN') fail('BAD_STATE', 'אין שאלה פתוחה.')
      r.endsAt = now
      return to('QUESTION_LOCKED')
    case 'start':
      if (st !== 'LOBBY') fail('BAD_STATE', 'החידון כבר התחיל.')
      if (!r.players.some((p) => !p.removed)) fail('NO_PLAYERS', 'עוד אין משתתפים בחדר.')
      return to('STARTING')
    case 'end':
      if (st === 'PODIUM') { r.awardedAt = now; return to('COMPLETED') }
      return to('PODIUM')
    case 'next':
      switch (st) {
        case 'STARTING': r.q = 0; r.shown = 0; r.openedAt = null; r.endsAt = null; return to('QUESTION_INTRO')
        case 'QUESTION_INTRO': {
          const n = r.questions[r.q].options?.length ?? 0
          if ((r.shown ?? 0) < n) { r.shown = (r.shown ?? 0) + 1; return to('QUESTION_INTRO') }
          r.shown = 0
          r.openedAt = now; r.endsAt = now + r.questions[r.q].timeSec * 1000; return to('QUESTION_OPEN')
        }
        case 'QUESTION_OPEN': fail('BAD_STATE', 'השאלה עדיין פתוחה. סגרו אותה או חכו לסוף הזמן.'); break
        case 'QUESTION_LOCKED': return to(afterLock(r.settings, r.q, total)[0])
        case 'LEADERBOARD': case 'ANSWER_REVEAL': {
          const seq = afterLock(r.settings, r.q, total)
          const i = seq.indexOf(st)
          if (i >= 0 && i < seq.length - 1) return to(seq[i + 1])
          if (r.q + 1 < total) { r.q += 1; r.shown = 0; r.openedAt = null; r.endsAt = null; return to('QUESTION_INTRO') }
          return to('PODIUM')
        }
        case 'PODIUM': r.awardedAt = now; return to('COMPLETED')
        default: fail('BAD_STATE', 'אי אפשר להתקדם מכאן.')
      }
  }
  return fail('BAD_ACTION', 'פעולה לא מוכרת.')
}

/** Player answer, decided by the server clock. Throws if it is not accepted; a repeat of the same answer returns the stored one. */
export function answer(run: QuizRun, playerId: string, choice: string[], now: number): { run: QuizRun; ans: Answer; repeated: boolean } {
  const p = run.players.find((x) => x.id === playerId)
  if (!p || p.removed) fail('NOT_PLAYER', 'את/ה לא בחידון הזה.')
  const prev = run.answers.find((a) => a.playerId === playerId && a.q === run.q)
  if (prev) return { run, ans: prev, repeated: true }
  if (effectiveState(run, now) !== 'QUESTION_OPEN' || run.openedAt === null) fail('CLOSED', 'השאלה כבר נסגרה.')
  const q = run.questions[run.q]
  const ids = new Set(q.options.map((o) => o.id))
  const ch = [...new Set(choice)]
  if (!ch.length || ch.some((c) => !ids.has(c)) || (q.kind !== 'multi' && ch.length !== 1)) fail('BAD_INPUT', 'תשובה לא תקינה.')
  const ok = isCorrect(q, ch)
  const atMs = Math.max(now - (run.openedAt as number), 0)
  const ans: Answer = { playerId, q: run.q, choice: ch, atMs, correct: ok, points: pointsFor(q, run.settings, ok, atMs, streakBefore(run, playerId, run.q)) }
  return { run: { ...run, answers: [...run.answers, ans] }, ans, repeated: false }
}

/** The emoji a player may send to the screen ("we hear you", "wow"). A fixed set: nothing typed by a player is ever shown. */
export const REACTIONS = ['😀', '👏', '❤️', '🔥', '😮', '🎉'] as const
export const REACT_GAP_MS = 1200
export const REACT_SHOW_MS = 8000
/** A player sends one emoji, only while waiting in the lobby (during the game the screen belongs to the questions).
 *  At most one every REACT_GAP_MS per player; only the last few seconds are kept. */
export function react(run: QuizRun, playerId: string, emoji: string, now: number): QuizRun {
  const p = run.players.find((x) => x.id === playerId)
  if (!p || p.removed) fail('NOT_PLAYER', 'את/ה לא בחידון הזה.')
  if (!(REACTIONS as readonly string[]).includes(emoji)) fail('BAD_INPUT', 'תגובה לא מוכרת.')
  const st = effectiveState(run, now)
  if (st === 'COMPLETED' || st === 'CANCELLED') fail('ENDED', 'החידון הסתיים.')
  if (st !== 'LOBBY') fail('CLOSED', 'אפשר לשלוח חיוך רק בחדר ההמתנה.')
  const keep = (run.reactions ?? []).filter((x) => now - x.at < REACT_SHOW_MS)
  const mine = keep.filter((x) => x.pid === playerId)
  if (mine.length && now - mine[mine.length - 1].at < REACT_GAP_MS) return run
  return { ...run, reactions: [...keep, { pid: playerId, e: emoji, at: now }].slice(-40) }
}

// ---------------------------------------------------------------- what each screen may see

export const BOARD_ROWS = 5
export const LOBBY_SAMPLE = 24
export const RECENT_NAMES = 12, ALL_ROWS = 100

export interface PublicQuestion { index: number; total: number; kind: QuestionKind; text: string; emoji?: string; image?: QuestionImage; timeSec: number; points: PointsKind; options: QOption[] | null; /** cancelled by the host */ voided?: true }
export interface PublicView {
  runId: string; title: string; code: string; theme: Theme; competition: Competition; practice: boolean
  state: RunState; version: number; serverNow: number; openedAt: number | null; endsAt: number | null; pausedFrom: RunState | null; locked: boolean
  players: number; lobby: { name: string; avatar: string }[]
  /** opened with the six digits only, not from the host's room: characters without names (F-01) */
  namesHidden?: boolean
  question: PublicQuestion | null
  reveal: { correct: string[]; dist: Distribution; explanation?: string; voided: boolean } | null
  board: { name: string; avatar: string; score: number; rank: number; up: number }[] | null
  /** when the quiz is over: everybody who has points, for the last screen (nobody is shown with zero) */
  all?: { name: string; score: number; rank: number }[]
  teams: TeamStanding[] | null
  autoAdvanceSec: number
  host: { name: string; avatar: string; phone?: string }
  media: Media
  /** while a question is open: how many answered and the latest few (names only, never which answer). Optional: the server adds it later. */
  answered?: { n: number; recent: { name: string; avatar: string }[] }
  /** emoji reactions of the last few seconds (fixed emoji set, newest last). Optional: the server adds it later. */
  reactions?: { e: string; name: string; avatar: string; at: number }[]
  /** a sound effect the host fired a moment ago (the screen plays it once). Optional: the server adds it later. */
  fx?: { k: Fx; at: number }
}


/**
 * Aggregates a view needs. The demo computes them from the run's answers (aggregate); the live server computes the same
 * numbers in SQL (gm_r72_standings / gm_r72_distribution) and passes them in, so the view code is one and the same.
 */
export interface Agg { standings: Standing[]; before: Standing[] | null; dist: Distribution | null; players: number; lobby: { name: string; avatar: string }[]; answeredNow: number }
export function aggregate(run: QuizRun, now: number): Agg {
  const st = effectiveState(run, now)
  const live = run.players.filter((p) => !p.removed)
  return {
    standings: standings(run),
    before: run.q > 0 ? standings({ ...run, answers: run.answers.filter((a) => a.q < run.q) }) : null,
    dist: run.questions[run.q] && ['ANSWER_REVEAL', 'LEADERBOARD', 'QUESTION_LOCKED'].includes(st) ? distribution(run, run.q) : null,
    players: live.length, lobby: live.slice(-LOBBY_SAMPLE).map((p) => ({ name: p.name, avatar: p.avatar })),
    answeredNow: run.answers.filter((a) => a.q === run.q).length,
  }
}

/** The view every player and the projector get. Options appear only once the question is open; correct answers only at the reveal. */
export function publicView(run: QuizRun, now: number, agg: Agg = aggregate(run, now)): PublicView {
  const st = effectiveState(run, now)
  const q = run.questions[run.q]
  const showQ = ['QUESTION_INTRO', 'QUESTION_OPEN', 'QUESTION_LOCKED', 'LEADERBOARD', 'ANSWER_REVEAL'].includes(st) || (st === 'PAUSED' && run.pausedFrom !== 'LOBBY' && run.pausedFrom !== 'STARTING')
  const withOptions = showQ && st !== 'QUESTION_INTRO' && !(st === 'PAUSED' && run.pausedFrom === 'QUESTION_INTRO')
  const s = ['LEADERBOARD', 'PODIUM', 'COMPLETED'].includes(st) ? agg.standings : null
  let board: PublicView['board'] = null
  if (s) {
    // rank change since the previous question: positive = climbed
    const before = new Map((agg.before ?? []).map((x) => [x.playerId, x.rank]))
    // top five (ties may share a rank); nobody is shown with zero points (if nobody has points yet, the board is empty)
    board = s.filter((x) => x.rank <= BOARD_ROWS && x.score > 0).slice(0, BOARD_ROWS).map((x) => ({ name: x.name, avatar: x.avatar, score: x.score, rank: x.rank, up: run.q > 0 && agg.before ? (before.get(x.playerId) ?? x.rank) - x.rank : 0 }))
  }
  return {
    runId: run.id, title: run.title, code: run.code, theme: run.settings.theme, competition: run.settings.competition, practice: run.practice,
    state: st, version: run.version, serverNow: now, openedAt: run.openedAt, endsAt: st === 'QUESTION_OPEN' ? run.endsAt : null, pausedFrom: run.pausedFrom, locked: run.locked,
    players: agg.players, lobby: st === 'LOBBY' ? agg.lobby : [],
    fx: run.fx && now - run.fx.at < FX_SHOW_MS ? run.fx : undefined,
    reactions: st !== 'LOBBY' ? [] : (run.reactions ?? []).filter((x) => now - x.at < REACT_SHOW_MS).slice(-12).map((x) => { const pl = run.players.find((y) => y.id === x.pid); return { e: x.e, name: pl?.name ?? '', avatar: pl?.avatar ?? '', at: x.at } }).filter((x) => x.name),
    answered: st === 'QUESTION_OPEN' ? { n: agg.answeredNow, recent: run.answers.filter((a) => a.q === run.q).slice(-RECENT_NAMES).map((a) => { const pl = run.players.find((x) => x.id === a.playerId); return { name: pl?.name ?? '', avatar: pl?.avatar ?? '' } }).filter((x) => x.name) } : undefined,
    question: showQ && q ? { index: run.q, total: run.questions.length, kind: q.kind, text: q.text, emoji: q.emoji, image: q.image, timeSec: q.timeSec, points: q.points, options: withOptions ? q.options : st === 'QUESTION_INTRO' && (run.shown ?? 0) > 0 && q?.options ? q.options.slice(0, run.shown) : null, ...(q.voided ? { voided: true as const } : {}) } : null,
    reveal: st === 'ANSWER_REVEAL' && q ? { correct: q.correct, dist: agg.dist ?? emptyDist(q), explanation: q.explanation, voided: !!q.voided } : null,
    board,
    all: st === 'COMPLETED' && run.settings.competition !== 'none' ? agg.standings.filter((x) => x.score > 0).slice(0, ALL_ROWS).map((x) => ({ name: x.name, score: x.score, rank: x.rank })) : undefined,
    teams: s && run.settings.competition === 'teams' ? teamStandings(s, run.settings.teamScore) : null,
    autoAdvanceSec: run.settings.autoAdvanceSec,
    host: run.host, media: run.media,
  }
}
const emptyDist = (q: Question): Distribution => ({ counts: Object.fromEntries(q.options.map((o) => [o.id, 0])), answered: 0, correct: 0, wrong: 0, noAnswer: 0, eligible: 0 })

export interface MyView { joined: boolean; removed: boolean; name: string; avatar: string; score: number; rank: number | null; answeredCurrent: string[] | null; last: { correct: boolean; points: number } | null; streak: number; achievements: string[]; award: number | null; correctCount: number }
/** What the view of one player is built from (demo: from the run; live: from gm_r72_me). */
export interface MineAgg { player: { name: string; avatar: string; removed: boolean } | null; standing: Omit<Standing, 'rank' | 'streak'> | null; rank: number | null; answers: { q: number; choice: string[]; correct: boolean; points: number }[]; award: number | null }
export function mineAgg(run: QuizRun, playerId: string): MineAgg {
  const p = run.players.find((x) => x.id === playerId)
  const s = standings(run).find((x) => x.playerId === playerId) ?? null
  return {
    player: p ? { name: p.name, avatar: p.avatar, removed: !!p.removed } : null, standing: s, rank: s?.rank ?? null,
    answers: run.answers.filter((a) => a.playerId === playerId).map((a) => ({ q: a.q, choice: a.choice, correct: a.correct, points: a.points })),
    award: null,
  }
}
/** A player's own numbers. The rank is shown only where the owner allows competition, and only after the reveal/board. */
export function myView(run: QuizRun, playerId: string, now: number, m: MineAgg = mineAgg(run, playerId)): MyView {
  const st = effectiveState(run, now)
  if (!m.player) return { joined: false, removed: false, name: '', avatar: '', score: 0, rank: null, answeredCurrent: null, last: null, streak: 0, achievements: [], award: null, correctCount: 0 }
  const valid = (q: number) => !run.questions[q]?.voided
  const cur = m.answers.find((a) => a.q === run.q)
  const revealed = ['ANSWER_REVEAL', 'LEADERBOARD', 'PODIUM', 'COMPLETED'].includes(st) || (st === 'QUESTION_INTRO' && run.q > 0)
  const lastQ = st === 'QUESTION_INTRO' ? run.q - 1 : run.q
  const last = revealed ? m.answers.find((a) => a.q === lastQ) : undefined
  const done = st === 'PODIUM' || st === 'COMPLETED'
  const score = m.answers.filter((a) => valid(a.q)).reduce((x, a) => x + a.points, 0)
  // streak: correct answers in a row up to (and including, once revealed) the current question
  let streak = 0
  for (let i = (revealed ? run.q : run.q - 1); i >= 0; i--) { if (!valid(i)) continue; const a = m.answers.find((x) => x.q === i); if (a?.correct) streak++; else break }
  const synth: QuizRun = { ...run, players: [{ id: playerId, name: m.player.name, avatar: m.player.avatar, teamId: null, joinedAt: 0 }], answers: m.answers.map((a) => ({ ...a, playerId, atMs: 0 })) }
  return {
    joined: true, removed: m.player.removed, name: m.player.name, avatar: m.player.avatar,
    // the running total excludes the question still being answered, so nothing leaks before the reveal
    score: score - (revealed ? 0 : cur && valid(cur.q) ? cur.points : 0),
    // already with the result: the board comes a moment later, and nobody has to ask again
    rank: run.settings.competition !== 'none' && (done || st === 'LEADERBOARD' || st === 'ANSWER_REVEAL') ? m.rank : null,
    answeredCurrent: cur ? cur.choice : null,
    last: last ? { correct: last.correct, points: last.points } : revealed && lastQ >= 0 ? { correct: false, points: 0 } : null,
    streak,
    achievements: done ? achievements(synth, playerId) : [],
    award: done ? (m.award ?? (m.standing && m.rank ? campaignAward(run.settings.campaign, { score: m.standing.score, rank: m.rank, answered: m.standing.answered, correct: m.standing.correct }, run.practice) : null)) : null,
    // like the score: without the question still being answered
    correctCount: m.answers.filter((a) => valid(a.q) && a.correct && (revealed || a.q !== run.q)).length,
  }
}

export interface HostView extends PublicView {
  answeredNow: number
  currentCorrect: string[] | null
  /** while the question is being read: answers revealed so far / total (Space reveals one at a time) */
  intro: { shown: number; total: number } | null
  next: { text: string } | null
  standings: Standing[]
  questions: { text: string; voided: boolean }[]
  playersList: { id: string; name: string; avatar: string; teamId: string | null; removed: boolean }[]
}
/** The host sees the correct answer privately, the answered count and the full order. */
export function hostView(run: QuizRun, now: number, agg: Agg = aggregate(run, now)): HostView {
  const pv = publicView(run, now, agg)
  const q = run.questions[run.q]
  return {
    ...pv,
    answeredNow: agg.answeredNow,
    currentCorrect: q && pv.state !== 'LOBBY' && pv.state !== 'STARTING' ? q.correct : null,
    intro: pv.state === 'QUESTION_INTRO' && q?.options?.length ? { shown: run.shown ?? 0, total: q.options.length } : null,
    next: ((n) => (n ? { text: n.text } : null))(run.questions[pv.state === 'LOBBY' || pv.state === 'STARTING' ? run.q : run.q + 1]),
    standings: agg.standings,
    questions: run.questions.map((x) => ({ text: x.text, voided: !!x.voided })),
    playersList: run.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, teamId: p.teamId, removed: !!p.removed })),
  }
}

export interface RunReport {
  players: number; active: number; finished: number
  questions: { text: string; correctPct: number; answeredPct: number; voided: boolean; dist: Distribution }[]
  standings: Standing[]; teams: TeamStanding[] | null; awards: { name: string; points: number }[]
}
export function report(run: QuizRun, endedAt: number): RunReport {
  void endedAt
  return reportFrom(run, standings(run), run.questions.map((_, i) => distribution(run, i)), null)
}
/** Same report from aggregates (live: SQL). awards: profile → points actually written (null = compute the rule). */
export function reportFrom(run: Pick<QuizRun, 'questions' | 'settings' | 'practice'>, st: Standing[], dists: Distribution[], awards: Record<string, number> | null): RunReport {
  const valid = run.questions.filter((q) => !q.voided).length
  return {
    players: st.length, active: st.filter((s) => s.answered > 0).length, finished: st.filter((s) => s.answered >= valid && valid > 0).length,
    questions: run.questions.map((q, i) => {
      const d = dists[i]
      return { text: q.text, voided: !!q.voided, dist: d, correctPct: d.eligible ? Math.round((d.correct / d.eligible) * 100) : 0, answeredPct: d.eligible ? Math.round((d.answered / d.eligible) * 100) : 0 }
    }),
    standings: st, teams: run.settings.competition === 'teams' ? teamStandings(st, run.settings.teamScore) : null,
    awards: st.map((s) => ({ name: s.name, points: awards ? awards[s.playerId] ?? 0 : campaignAward(run.settings.campaign, s, run.practice) })),
  }
}
