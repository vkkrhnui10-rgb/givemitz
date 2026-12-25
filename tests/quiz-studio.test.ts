/** The quiz studio's rules: questions from pasted text, what is missing, and who moves the game. */
import { describe, expect, it } from 'vitest'
import { autoStep, nextLabel, stepKey } from '../src/features/quiz/pace'
import { addOption, aiRequest, blankDraft, dropOption, isPristine, issues, markCorrect, moved, prizeExample, prizeOf, questionsFromText, safeText, setKind, styleOf, trimOptions, withPrize } from '../src/features/quiz/studio'
import { DEFAULT_SETTINGS, newQuestion, quizProblems, type HostView, type Question } from '../src/features/quiz/engine'

const right = (q: Question) => q.options.filter((o) => q.correct.includes(o.id)).map((o) => o.text)
const brief = (t: string) => questionsFromText(t).map((q) => [q.text, q.options.map((o) => o.text), right(q)])

describe('questions from pasted text', () => {
  it('numbered questions with lettered answers and an answer line', () => {
    const q = questionsFromText(`1. מהי בירת ישראל?
א. תל אביב
ב. ירושלים
ג. חיפה
ד. אילת
תשובה: ב
הסבר: ירושלים היא הבירה.

2. כמה ימים בשבוע?
א) שישה
ב) שבעה
תשובה נכונה: ב'
זמן: 10`)
    expect(q).toHaveLength(2)
    expect(right(q[0])).toEqual(['ירושלים']); expect(q[0].explanation).toBe('ירושלים היא הבירה.'); expect(q[0].kind).toBe('single')
    expect(right(q[1])).toEqual(['שבעה']); expect(q[1].timeSec).toBe(10)
    expect(quizProblems({ title: 'א', description: '', settings: DEFAULT_SETTINGS, questions: q })).toEqual([])
  })
  it('marks on the answer itself: star, check, bold, "(נכון)"', () => {
    expect(brief('מי בנה את התיבה?\n* נח\nאברהם\nמשה')).toEqual([['מי בנה את התיבה?', ['נח', 'אברהם', 'משה'], ['נח']]])
    expect(brief('1. מי בנה?\nא. משה\nב. נח ✅\nג. דוד')[0][2]).toEqual(['נח'])
    expect(brief('**1. מי בנה?**\nא. משה\n**ב. נח**\nג. דוד')[0]).toEqual(['מי בנה?', ['משה', 'נח', 'דוד'], ['נח']])
    expect(brief('מי בנה?\n- משה\n- נח (נכון)\n- דוד')[0][2]).toEqual(['נח'])
  })
  it('numbered answers under a plain or a numbered question', () => {
    expect(brief('מה הצבע של הדשא?\n1. כחול\n2. ירוק\nתשובה: 2\n\nכמה זה 2+2?\n1. 3\n2. 4\nתשובה: 2').map((x) => x[2])).toEqual([['ירוק'], ['4']])
    expect(brief('1. מה הצבע?\n1) כחול\n2) ירוק\n3) אדום\nתשובה: 2\n2. כמה?\n1) אחת\n2) שתיים\nתשובה: 1').map((x) => x[2])).toEqual([['ירוק'], ['אחת']])
  })
  it('several right answers make a "several" question; true/false is recognised', () => {
    const [a, b, c] = questionsFromText('1. אילו זוגיים?\nא. 2\nב. 3\nג. 4\nתשובה: א, ג\n\n2. השמש היא כוכב (נכון)\n\n3. הירח עשוי מגבינה\nתשובה: לא נכון')
    expect(a.kind).toBe('multi'); expect(right(a)).toEqual(['2', '4'])
    expect(b.kind).toBe('truefalse'); expect(b.text).toBe('השמש היא כוכב'); expect(right(b)).toEqual(['נכון'])
    expect(c.kind).toBe('truefalse'); expect(right(c)).toEqual(['לא נכון'])
  })
  it('a question without a marked answer still comes in, and is reported as missing it', () => {
    const q = questionsFromText('מה השעה?\nא. אחת\nב. שתיים')
    expect(q[0].correct).toEqual([])
    expect(issues({ ...blankDraft(), title: 'x', questions: q }).byQ[0]).toEqual(['סמנו תשובה נכונה.'])
  })
  it('cells from Excel, and a Kahoot sheet (time before the right answer)', () => {
    expect(brief('מה הבירה?\tחיפה\tירושלים\t2\t30')[0]).toEqual(['מה הבירה?', ['חיפה', 'ירושלים'], ['ירושלים']])
    const k = questionsFromText('Question - max 120 characters\tAnswer 1\tAnswer 2\tAnswer 3\tAnswer 4\tTime limit (sec)\tCorrect answer(s)\n1\tכמה?\t10\t20\t30\t40\t60\t3')
    expect(k).toHaveLength(1); expect(k[0].options).toHaveLength(4); expect(right(k[0])).toEqual(['30']); expect(k[0].timeSec).toBe(60)
  })
  it('reads back exactly what the AI request asks for, and never passes < or > to the server', () => {
    const shape = aiRequest('חנוכה', 'ילדים', 1).split('\n\n').slice(1).join('\n\n')
    expect(questionsFromText(shape)).toMatchObject([{ kind: 'single', correct: ['o2'], explanation: 'משפט אחד' }])
    expect(safeText('3 > 2 <b>', 90)).not.toMatch(/[<>]/)
    expect(questionsFromText('')).toEqual([])
  })
})

describe('editing', () => {
  it('marking, kinds and answer boxes', () => {
    let q = { ...newQuestion(), options: ['a', 'b', 'c', ''].map((text, i) => ({ id: `o${i + 1}`, text })) }
    q = markCorrect(markCorrect(q, 'o1'), 'o2'); expect(q.correct).toEqual(['o2'])
    q = markCorrect(setKind(q, 'multi'), 'o3'); expect(q.correct).toEqual(['o2', 'o3'])
    expect(setKind(q, 'single').correct).toEqual(['o2'])
    expect(setKind(q, 'truefalse').options.map((o) => o.text)).toEqual(['נכון', 'לא נכון'])
    expect(trimOptions(q).options).toHaveLength(3)
    expect(addOption(dropOption(q, 'o2')).options.map((o) => o.id)).toEqual(['o1', 'o3', 'o4', 'o2'])
    expect(moved([1, 2, 3], 0, 2)).toEqual([2, 3, 1])
    expect(isPristine(blankDraft())).toBe(true)
  })
  it('one-tap styles and prizes round-trip, and the example uses the real rule', () => {
    const d = blankDraft()
    expect(styleOf(d.settings)).toBe('race'); expect(prizeOf(d.settings.campaign)).toBe('normal')
    for (const p of ['none', 'big', 'winners'] as const) expect(prizeOf(withPrize(d.settings.campaign, p))).toBe(p)
    expect(prizeOf({ ...d.settings.campaign, participation: 7 })).toBeNull()
    const none = { ...d, settings: { ...d.settings, campaign: withPrize(d.settings.campaign, 'none') } }
    expect(prizeExample(none)).toEqual({ mid: 0, first: 0 })
    expect(prizeExample(d).first).toBeGreaterThan(prizeExample(d).mid)
  })
})

describe('who moves the game', () => {
  const v = (x: Partial<HostView>) => ({ state: 'QUESTION_INTRO', intro: { shown: 0, total: 4 }, players: 3, answeredNow: 0, question: { index: 0, text: 'שאלה' }, autoAdvanceSec: 0, playersList: [], reveal: null, next: { text: 'ב' }, competition: 'solo', practice: false, ...x }) as unknown as HostView
  it('smart: waits for one tap, then opens by itself; auto never waits; manual always does', () => {
    expect(autoStep(v({}), 'smart')).toBeNull()
    expect(autoStep(v({ intro: { shown: 1, total: 4 } }), 'smart')?.a).toEqual({ t: 'next' })
    expect(autoStep(v({ intro: { shown: 4, total: 4 } }), 'smart')?.a).toEqual({ t: 'next' })
    expect(autoStep(v({}), 'auto')?.a).toEqual({ t: 'next' })
    expect(autoStep(v({ intro: { shown: 2, total: 4 } }), 'manual')).toBeNull()
  })
  it('closes a question only when everybody answered, and never on a guess', () => {
    const open = { state: 'QUESTION_OPEN' as const, intro: null }
    expect(autoStep(v({ ...open, answeredNow: 2 }), 'smart')).toBeNull()
    expect(autoStep(v({ ...open, answeredNow: 3 }), 'smart')?.a).toEqual({ t: 'close' })
    expect(autoStep(v({ ...open, answeredNow: 3 }), 'manual')).toBeNull()
    expect(autoStep(v({ ...open, answeredNow: 0, players: 0 }), 'auto')).toBeNull()
    expect(autoStep(v({ ...open, answeredNow: 3, playersList: [{ id: 'x', name: 'x', avatar: '', teamId: null, removed: true }] }), 'auto')).toBeNull()
  })
  it('never starts, resumes, or ends a quiz by itself', () => {
    for (const state of ['LOBBY', 'PAUSED', 'PODIUM', 'COMPLETED', 'CANCELLED'] as const) expect(autoStep(v({ state }), 'auto')).toBeNull()
  })
  it('a player joining does not restart the wait', () => {
    expect(stepKey(v({ players: 3 }), 'auto')).toBe(stepKey(v({ players: 9 }), 'auto'))
    expect(stepKey(v({}), 'auto')).not.toBe(stepKey(v({ intro: { shown: 1, total: 4 } }), 'auto'))
  })
  it('the button says what comes next', () => {
    expect(nextLabel(v({}), 'smart', new Set())).toBe('להציג את התשובות')
    expect(nextLabel(v({}), 'manual', new Set())).toContain('1 מתוך 4')
    expect(nextLabel(v({ state: 'LEADERBOARD', next: null }), 'smart', new Set(['ANSWER_REVEAL']))).toBe('לפודיום')
    expect(nextLabel(v({ state: 'LEADERBOARD' }), 'smart', new Set(['QUESTION_LOCKED']))).toBe('לחשוף את התשובה')
    expect(nextLabel(v({ state: 'LEADERBOARD' }), 'smart', new Set())).toBe('להמשיך') // came back in the middle
  })
})
