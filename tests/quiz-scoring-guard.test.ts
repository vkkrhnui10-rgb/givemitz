/**
 * Part 13 (quality of the tests): every case here kills a mutant that survived Stryker on src/features/quiz/engine.ts,
 * i.e. a one-character change to the quiz rules that the older tests let through. Each one would give a real player a
 * wrong score, a wrong place or a wrong winner, and the live server runs the same engine (live-quiz-engine.gen.mjs).
 * The engine itself is not edited here (another task owns it); these tests only pin down what it already does.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS, achievements, afterLock, answer, boardAfter, campaignAward, distribution, effectiveState, freezeQuestions, isCorrect,
  myView, newQuestion, pointsFor, publicView, rankRows, reduce, standings, streakBefore, teamStandings,
  type Answer, type Question, type QuizRun, type QuizSettings, type Standing,
} from '../src/features/quiz/engine'

const opts = ['א', 'ב', 'ג', 'ד'].map((t, i) => ({ id: `o${i + 1}`, text: t }))
const Q = (correct: string[] = ['o1'], over: Partial<Question> = {}): Question => ({ ...newQuestion(correct.length > 1 ? 'multi' : 'single'), text: 'שאלה', options: opts, correct, timeSec: 20, ...over })
const A = (playerId: string, q: number, correct: boolean, points = correct ? 1000 : 0, atMs = 1000, choice = ['o1']): Answer => ({ playerId, q, choice, atMs, correct, points })
const mkRun = (over: Partial<QuizRun> = {}, settings: Partial<QuizSettings> = {}, qs: Question[] = [Q(), Q(['o2']), Q(['o3'])]): QuizRun => {
  const s = { ...DEFAULT_SETTINGS, ...settings }
  return {
    id: 'r1', quizId: 'z1', campaignId: 'c1', title: 'חידון', practice: false, code: '123456', settings: s, questions: freezeQuestions({ questions: qs, settings: s }, 'r1'),
    state: 'LOBBY', version: 1, q: 0, openedAt: null, endsAt: null, pausedFrom: null, pausedRemainingMs: null, locked: false, stateAt: 0,
    players: [{ id: 'a', name: 'אבי', avatar: 'fox.0.0', teamId: 't1', joinedAt: 0 }, { id: 'b', name: 'בתיה', avatar: 'owl.1.0', teamId: 't2', joinedAt: 0 }, { id: 'c', name: 'גיל', avatar: 'bot.2.0', teamId: 't1', joinedAt: 0 }],
    answers: [], awardedAt: null, host: { name: 'המנחה', avatar: 'star.4.1' }, media: { mode: 'none', live: false, micOn: false }, ...over,
  } as QuizRun
}
/** Host moves a fresh run to "question qi is open" at time t (start, intro, reveal every option, open). */
const openAt = (run: QuizRun, t: number): QuizRun => {
  let r = run.state === 'LOBBY' ? reduce(reduce(run, { t: 'start' }, t), { t: 'next' }, t) : run
  while (r.state === 'QUESTION_INTRO') r = reduce(r, { t: 'next' }, t)
  return r
}
const row = (playerId: string, score: number, correct: number, timeMs: number, name = playerId): Omit<Standing, 'rank'> => ({ playerId, name, avatar: 'fox.0.0', teamId: null, score, correct, answered: 3, timeMs, streak: 0 })

describe('points for one answer', () => {
  const speed = { scoring: 'speed' as const, streakBonus: false }
  it('speed falls linearly with the time limit in seconds (not milliseconds)', () => {
    // 20 s question, answered 10.4 s in: 10 s after the grace, half way, so 750
    expect(pointsFor({ points: 'standard', timeSec: 20 }, speed, true, 10_400, 0)).toBe(750)
    expect(pointsFor({ points: 'standard', timeSec: 10 }, speed, true, 5_400, 0)).toBe(750)
    expect(pointsFor({ points: 'double', timeSec: 20 }, speed, true, 10_400, 0)).toBe(1500)
  })
  it('the streak adds 100 per correct answer in a row, capped at 500, and nothing when switched off', () => {
    const s = { scoring: 'accuracy' as const, streakBonus: true }
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 0, 1)).toBe(1100)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 0, 3)).toBe(1300)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 0, 5)).toBe(1500)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, { ...s, streakBonus: false }, true, 0, 3)).toBe(1000)
  })
})

describe('is the answer right', () => {
  it('multi: only the exact set counts; part of it or one too many is wrong; order and repeats do not matter', () => {
    const q = Q(['o1', 'o2'])
    expect(isCorrect(q, ['o2', 'o1'])).toBe(true)
    expect(isCorrect(q, ['o1', 'o2', 'o1'])).toBe(true)
    expect(isCorrect(q, ['o1'])).toBe(false)
    expect(isCorrect(q, ['o1', 'o2', 'o3'])).toBe(false)
    expect(isCorrect(q, ['o1', 'o3'])).toBe(false)
    expect(isCorrect(q, [])).toBe(false)
    expect(isCorrect(Q(['o1']), ['o2'])).toBe(false)
  })
})

describe('streak carried into a question', () => {
  it('counts only this player, only the answers right before, skips voided questions and stops at a wrong one', () => {
    const qs = [Q(), Q(), Q(), Q(), Q()]
    const run = mkRun({ answers: [A('a', 0, false), A('a', 1, true), A('a', 2, true), A('b', 3, true), A('b', 0, true)] }, {}, qs)
    expect(streakBefore(run, 'a', 3)).toBe(2)
    expect(streakBefore(run, 'a', 2)).toBe(1)
    expect(streakBefore(run, 'a', 1)).toBe(0)
    expect(streakBefore(run, 'a', 0)).toBe(0)
    expect(streakBefore(run, 'b', 1)).toBe(1)
    expect(streakBefore(run, 'b', 3)).toBe(0) // no answer to q2 breaks it
    const voided = { ...run, questions: run.questions.map((q, i) => (i === 2 ? { ...q, voided: true } : q)), answers: [A('a', 0, true), A('a', 1, true), A('a', 3, true)] }
    expect(streakBefore(voided, 'a', 4)).toBe(3)
    expect(streakBefore({ ...voided, questions: run.questions }, 'a', 4)).toBe(1)
  })
})

describe('ranking players', () => {
  it('score first, then correct answers, then less total time, then name; true ties share a place', () => {
    const out = rankRows([row('slow', 3000, 3, 9000), row('low', 1000, 1, 100), row('top', 4000, 2, 5000), row('fast', 3000, 3, 4000), row('fewer', 3000, 2, 1000)])
    expect(out.map((r) => [r.playerId, r.rank])).toEqual([['top', 1], ['fast', 2], ['slow', 3], ['fewer', 4], ['low', 5]])
    const tie = rankRows([row('x', 2000, 2, 3000, 'ת'), row('y', 2000, 2, 3000, 'א'), row('z', 1000, 1, 1000)])
    expect(tie.map((r) => [r.name, r.rank])).toEqual([['א', 1], ['ת', 1], ['z', 3]])
    // same score and time but a different number of correct answers is not a tie
    expect(rankRows([row('p', 2000, 1, 3000), row('q', 2000, 2, 3000)]).map((r) => [r.playerId, r.rank])).toEqual([['q', 1], ['p', 2]])
    expect(rankRows([row('p', 2000, 2, 3001), row('q', 2000, 2, 3000)]).map((r) => [r.playerId, r.rank])).toEqual([['q', 1], ['p', 2]])
    expect(rankRows([row('p', 1999, 2, 3000), row('q', 2000, 2, 3000)]).map((r) => [r.playerId, r.rank])).toEqual([['q', 1], ['p', 2]])
  })
  it('standings: removed players and voided questions do not count; correct answers and time are summed', () => {
    const run = mkRun({
      players: [...mkRun().players, { id: 'gone', name: 'הוסר', avatar: 'cat.0.0', teamId: null, joinedAt: 0, removed: true }],
      answers: [A('a', 0, true, 900, 2000), A('a', 1, false, 0, 3000), A('b', 0, true, 800, 1500), A('b', 1, true, 700, 2500), A('gone', 0, true, 5000, 10)],
    })
    const st = standings(run)
    expect(st.map((s) => s.playerId)).toEqual(['b', 'a', 'c'])
    expect(st.find((s) => s.playerId === 'b')).toMatchObject({ score: 1500, correct: 2, answered: 2, timeMs: 4000, rank: 1, streak: 0 }) // no answer to the last question: no streak carried out
    expect(st.find((s) => s.playerId === 'a')).toMatchObject({ score: 900, correct: 1, answered: 2, timeMs: 5000, rank: 2 })
    const v = { ...run, questions: run.questions.map((q, i) => (i === 1 ? { ...q, voided: true } : q)) }
    expect(standings(v).find((s) => s.playerId === 'b')).toMatchObject({ score: 800, correct: 1, answered: 1, timeMs: 1500 })
    expect(standings({ ...run, answers: [...run.answers, A('b', 2, true, 600, 500)] }).find((s) => s.playerId === 'b')?.streak).toBe(3)
  })
  it('teams: sum or average per player who joined, best first, ties share a place, players with no team are left out', () => {
    const st = [{ ...row('a', 3000, 3, 1), teamId: 't1' }, { ...row('b', 1000, 1, 1), teamId: 't1' }, { ...row('c', 2500, 2, 1), teamId: 't2' }, { ...row('d', 9000, 9, 1), teamId: null }].map((s, i) => ({ ...s, rank: i + 1 }))
    expect(teamStandings(st, 'sum').map((t) => [t.teamId, t.score, t.players, t.rank])).toEqual([['t1', 4000, 2, 1], ['t2', 2500, 1, 2]])
    expect(teamStandings(st, 'average').map((t) => [t.teamId, t.score, t.total, t.rank])).toEqual([['t2', 2500, 2500, 1], ['t1', 2000, 4000, 2]])
    const tie = [{ ...row('a', 1000, 1, 1), teamId: 'tb' }, { ...row('b', 1000, 1, 1), teamId: 'ta' }, { ...row('c', 10, 1, 1), teamId: 'tc' }].map((s) => ({ ...s, rank: 1 }))
    expect(teamStandings(tie, 'sum').map((t) => [t.teamId, t.rank])).toEqual([['ta', 1], ['tb', 1], ['tc', 3]])
  })
})

describe('answer distribution', () => {
  it('counts only this question, only players still in the room, and ignores unknown options', () => {
    const run = mkRun({
      players: [...mkRun().players, { id: 'gone', name: 'הוסר', avatar: 'cat.0.0', teamId: null, joinedAt: 0, removed: true }],
      answers: [A('a', 0, true, 1000, 1, ['o1']), A('b', 0, false, 0, 1, ['o2', 'zz']), A('gone', 0, false, 0, 1, ['o2']), A('c', 1, true, 1000, 1, ['o2'])],
    })
    expect(distribution(run, 0)).toEqual({ counts: { o1: 1, o2: 1, o3: 0, o4: 0 }, answered: 2, correct: 1, wrong: 1, noAnswer: 1, eligible: 3 })
  })
})

describe('a player answers', () => {
  it('can answer the next question after answering the first one, and a repeat returns the stored answer', () => {
    let run = openAt(mkRun({}, { scoring: 'accuracy', streakBonus: true }), 1000)
    expect(run.state).toBe('QUESTION_OPEN')
    const first = answer(run, 'a', ['o1'], 2000)
    expect(first.repeated).toBe(false)
    run = first.run
    expect(answer(run, 'a', ['o2'], 2500)).toMatchObject({ repeated: true, ans: { choice: ['o1'], correct: true } })
    run = reduce(run, { t: 'close' }, 3000)
    while (run.state !== 'QUESTION_INTRO') run = reduce(run, { t: 'next' }, 3000)
    run = openAt(run, 4000)
    expect(run.q).toBe(1)
    const second = answer(run, 'a', ['o2'], 5000)
    expect(second.repeated).toBe(false)
    expect(second.ans).toMatchObject({ q: 1, correct: true, points: 1100 }) // 1000 + streak of one
  })
  it('the time is the server time since the question opened, so a quicker answer scores more', () => {
    const run = openAt(mkRun(), 10_000)
    expect(answer(run, 'a', ['o1'], 10_400).ans).toMatchObject({ atMs: 400, points: 1000 })
    expect(answer(run, 'b', ['o1'], 20_400).ans).toMatchObject({ atMs: 10_400, points: 750 })
  })
  it('a removed player, a closed question, an unknown option or two options on a one-answer question are refused', () => {
    const run = openAt(mkRun(), 1000)
    const kicked = reduce(run, { t: 'kick', playerId: 'c' }, 1500)
    expect(() => answer(kicked, 'c', ['o1'], 2000)).toThrow(/לא בחידון/)
    expect(() => answer(run, 'nobody', ['o1'], 2000)).toThrow(/לא בחידון/)
    expect(() => answer(run, 'a', ['o1'], 1000 + 20_000)).toThrow(/נסגרה/)
    expect(() => answer({ ...run, openedAt: null }, 'a', ['o1'], 2000)).toThrow(/נסגרה/)
    expect(() => answer(run, 'a', ['zz'], 2000)).toThrow(/לא תקינה/)
    expect(() => answer(run, 'a', ['o1', 'zz'], 2000)).toThrow(/לא תקינה/)
    expect(() => answer(run, 'a', ['o1', 'o2'], 2000)).toThrow(/לא תקינה/)
    expect(() => answer(run, 'a', [], 2000)).toThrow(/לא תקינה/)
    const multi = openAt(mkRun({}, {}, [Q(['o1', 'o2'])]), 1000)
    expect(answer(multi, 'a', ['o1', 'o2'], 2000).ans.correct).toBe(true)
  })
})

describe('host actions that change the score', () => {
  it('voiding a question takes its points away from everyone, and only after its time is over', () => {
    let run = openAt(mkRun(), 1000)
    expect(() => reduce(run, { t: 'void' }, 2000)).toThrow(/אחרי שהזמן/)
    run = answer(run, 'a', ['o1'], 2000).run
    run = { ...run, answers: [...run.answers, A('b', 5, true, 777)] } // an answer to another question keeps its points
    run = reduce(run, { t: 'close' }, 3000)
    const v = reduce(run, { t: 'void' }, 3000)
    expect(v.questions[0].voided).toBe(true)
    expect(v.answers.map((x) => x.points)).toEqual([0, 777])
    expect(standings(v).every((s) => s.score === 0 || s.playerId === 'b')).toBe(true)
    expect(v.version).toBe(run.version + 1)
    expect(() => reduce(reduce(run, { t: 'next' }, 3000), { t: 'void' }, 3000)).not.toThrow()
  })
  it('pause keeps the time that was left; resume gives it back (at least 3 seconds); only an open question keeps a clock', () => {
    const run = openAt(mkRun(), 1000) // ends at 21 000
    const paused = reduce(run, { t: 'pause' }, 15_000)
    expect(paused).toMatchObject({ state: 'PAUSED', pausedFrom: 'QUESTION_OPEN', pausedRemainingMs: 6000 })
    expect(reduce(paused, { t: 'resume' }, 100_000)).toMatchObject({ state: 'QUESTION_OPEN', endsAt: 106_000, pausedFrom: null, pausedRemainingMs: null })
    expect(reduce(reduce(run, { t: 'pause' }, 20_500), { t: 'resume' }, 50_000).endsAt).toBe(53_000)
    expect(() => reduce(paused, { t: 'pause' }, 15_001)).toThrow(/להשהות/)
    expect(() => reduce(mkRun(), { t: 'pause' }, 1)).toThrow(/להשהות/)
    expect(() => reduce(run, { t: 'resume' }, 15_001)).toThrow(/בהשהיה/)
    const locked = reduce(run, { t: 'close' }, 5000)
    const lp = reduce(locked, { t: 'pause' }, 6000)
    expect(lp.pausedRemainingMs).toBeNull()
    expect(reduce(lp, { t: 'resume' }, 9000)).toMatchObject({ state: 'QUESTION_LOCKED', endsAt: 5000 })
  })
  it('the game cannot start without a player, cannot move on while a question is open, and a finished game is final', () => {
    const empty = mkRun({ players: [{ id: 'x', name: 'x', avatar: 'fox.0.0', teamId: null, joinedAt: 0, removed: true }] })
    expect(() => reduce(empty, { t: 'start' }, 1)).toThrow(/אין משתתפים/)
    expect(reduce(mkRun({ players: [...empty.players, mkRun().players[0]] }), { t: 'start' }, 1).state).toBe('STARTING')
    expect(() => reduce(reduce(mkRun(), { t: 'start' }, 1), { t: 'start' }, 2)).toThrow(/כבר התחיל/)
    const run = openAt(mkRun(), 1000)
    expect(() => reduce(run, { t: 'next' }, 2000)).toThrow(/עדיין פתוחה/)
    expect(() => reduce(run, { t: 'close' }, 1000 + 20_000)).toThrow(/אין שאלה פתוחה/)
    for (const state of ['COMPLETED', 'CANCELLED'] as const) expect(() => reduce({ ...run, state }, { t: 'cancel' }, 1)).toThrow(/הסתיים/)
    expect(reduce(run, { t: 'cancel' }, 5).state).toBe('CANCELLED')
  })
  it('extra time only for an open question, 5 to 60 whole seconds, added to the end', () => {
    const run = openAt(mkRun(), 1000) // ends at 21 000
    expect(reduce(run, { t: 'extend', sec: 10 }, 2000)).toMatchObject({ endsAt: 31_000, version: run.version + 1, state: 'QUESTION_OPEN' })
    expect(reduce(run, { t: 'extend', sec: 5 }, 2000).endsAt).toBe(26_000)
    expect(reduce(run, { t: 'extend', sec: 60 }, 2000).endsAt).toBe(81_000)
    for (const sec of [4, 61, 7.5]) expect(() => reduce(run, { t: 'extend', sec }, 2000)).toThrow(/5 עד 60/)
    expect(() => reduce(run, { t: 'extend', sec: 10 }, 21_000)).toThrow(/רק שאלה פתוחה/)
    expect(() => reduce({ ...run, endsAt: null }, { t: 'extend', sec: 10 }, 2000)).toThrow(/רק שאלה פתוחה/)
  })
  it('ending: first the podium, then completed with the award time (that is when campaign points are written)', () => {
    const run = openAt(mkRun(), 1000)
    const podium = reduce(run, { t: 'end' }, 5000)
    expect(podium).toMatchObject({ state: 'PODIUM', awardedAt: null })
    expect(reduce(podium, { t: 'end' }, 6000)).toMatchObject({ state: 'COMPLETED', awardedAt: 6000 })
    expect(reduce(podium, { t: 'next' }, 7000)).toMatchObject({ state: 'COMPLETED', awardedAt: 7000 })
    expect(() => reduce(run, { t: 'kick', playerId: 'nobody' }, 1)).toThrow(/לא נמצא/)
    expect(reduce(run, { t: 'kick', playerId: 'a' }, 1).players.find((p) => p.id === 'a')).toMatchObject({ id: 'a', name: 'אבי', removed: true })
  })
  it('a multi-answer question still refuses an unknown option next to a real one', () => {
    const multi = openAt(mkRun({}, {}, [Q(['o1', 'o2'])]), 1000)
    expect(() => answer(multi, 'a', ['o1', 'zz'], 2000)).toThrow(/לא תקינה/)
  })
  it('an open question is locked the moment its time is up', () => {
    expect(effectiveState({ state: 'QUESTION_OPEN', endsAt: 100 }, 100)).toBe('QUESTION_LOCKED')
    expect(effectiveState({ state: 'QUESTION_OPEN', endsAt: 100 }, 99)).toBe('QUESTION_OPEN')
    expect(effectiveState({ state: 'QUESTION_OPEN', endsAt: null }, 1e15)).toBe('QUESTION_OPEN')
  })
})

describe('leaderboard rhythm and campaign points', () => {
  it('board every N questions and always after the last; never when nobody competes', () => {
    const s = { boardEvery: 2, competition: 'solo' as const }
    expect([0, 1, 2, 3, 4].map((qi) => boardAfter(s, qi, 5))).toEqual([false, true, false, true, true])
    expect([0, 1, 2].map((qi) => boardAfter({ ...s, competition: 'none' }, qi, 3))).toEqual([false, false, false])
    expect([0, 1, 2, 3, 4, 5, 6].map((qi) => boardAfter({ boardEvery: 3, competition: 'teams' }, qi, 7))).toEqual([false, false, true, false, false, true, true])
    expect(afterLock({ ...s, flow: 'reveal_then_board' }, 1, 5)).toEqual(['ANSWER_REVEAL', 'LEADERBOARD'])
    expect(afterLock({ ...s, flow: 'board_then_reveal' }, 1, 5)).toEqual(['LEADERBOARD', 'ANSWER_REVEAL'])
    expect(afterLock({ ...s, flow: 'board_then_reveal' }, 0, 5)).toEqual(['ANSWER_REVEAL'])
  })
  it('no place prize without a real place (rank 0 or beyond the prizes)', () => {
    const link = { affects: true, participation: 10, ratePer100: 1, winners: [50, 30], cap: 500 }
    expect(campaignAward(link, { score: 1000, rank: 0, answered: 2 }, false)).toBe(20)
    expect(campaignAward(link, { score: 1000, rank: 3, answered: 2 }, false)).toBe(20)
    expect(campaignAward(link, { score: 1000, rank: 2, answered: 2 }, false)).toBe(50)
    expect(campaignAward({ ...link, mode: 'winners' }, { score: 1000, rank: 0, answered: 2 }, false)).toBe(0)
  })
})

describe('kind words after the game', () => {
  const qs = [Q(), Q(), Q(), Q()]
  it('full participation, a streak of three, no mistakes, getting better, or a warm word for trying', () => {
    const all = mkRun({ answers: [0, 1, 2, 3].map((i) => A('a', i, true)) }, {}, qs)
    expect(achievements(all, 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות', '🔥 רצף של 4 תשובות נכונות', '🌟 בלי טעות אחת'])
    const better = mkRun({ answers: [A('a', 0, false), A('a', 1, false), A('a', 2, true), A('a', 3, true)] }, {}, qs)
    expect(achievements(better, 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות', '📈 השתפרת לאורך החידון'])
    // three questions are too few to speak of getting better
    expect(achievements(mkRun({ answers: [A('a', 0, false), A('a', 1, true), A('a', 2, true)] }, {}, [Q(), Q(), Q()]), 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות'])
    // the second half starts at question index 2 of 4: one right answer there (and none before) is getting better
    expect(achievements(mkRun({ answers: [A('a', 0, false), A('a', 1, false), A('a', 2, true), A('a', 3, false)] }, {}, qs), 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות', '📈 השתפרת לאורך החידון'])
    expect(achievements(mkRun({ answers: [A('a', 0, false), A('a', 1, true), A('a', 2, true), A('a', 3, false)] }, {}, qs), 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות'])
    const tried = mkRun({ answers: [A('a', 0, false)] }, {}, qs)
    expect(achievements(tried, 'a')).toEqual(['💪 השתתפת ונתת את כל הכוח'])
    expect(achievements(tried, 'b')).toEqual([])
    const broken = mkRun({ answers: [A('a', 0, true), A('a', 1, true), A('a', 2, false), A('a', 3, true), A('b', 2, true)] }, {}, qs)
    expect(achievements(broken, 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות'])
    const voided = { ...all, questions: all.questions.map((q, i) => (i === 3 ? { ...q, voided: true } : q)), answers: all.answers.slice(0, 3) }
    expect(achievements(voided, 'a')).toEqual(['🎯 השתתפות מלאה: ענית על כל השאלות', '🔥 רצף של 3 תשובות נכונות', '🌟 בלי טעות אחת'])
  })
})

describe('what the screen and each phone show', () => {
  const people = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז'].map((n, i) => ({ id: `p${i}`, name: n, avatar: 'fox.0.0', teamId: i % 2 ? 't2' : 't1', joinedAt: 0 }))
  // q0: p0..p5 right with falling points, p6 wrong. q1 (current): p5 jumps to the top.
  const answers = [...[600, 500, 400, 300, 200, 100].map((pts, i) => A(`p${i}`, 0, true, pts)), A('p6', 0, false), A('p5', 1, true, 900), A('p0', 1, false)]
  const board = (over: Partial<QuizRun> = {}, s: Partial<QuizSettings> = {}) => mkRun({ players: people, answers, q: 1, state: 'LEADERBOARD', openedAt: 1, endsAt: 2, ...over }, s)
  it('the board shows the top five with points, never a zero, and how many places each one climbed', () => {
    const pv = publicView(board(), 10)
    expect(pv.board?.map((x) => [x.name, x.score, x.rank, x.up])).toEqual([['ו', 1000, 1, 5], ['א', 600, 2, -1], ['ב', 500, 3, -1], ['ג', 400, 4, -1], ['ד', 300, 5, -1]])
    expect(publicView(board({ q: 0, answers: answers.slice(0, 7) }), 10).board?.every((x) => x.up === 0)).toBe(true)
    expect(publicView(board({ answers: [A('p0', 0, false)] }), 10).board).toEqual([])
    for (const state of ['QUESTION_OPEN', 'ANSWER_REVEAL', 'LOBBY'] as const) expect(publicView(board({ state, endsAt: 1e12 }), 10).board).toBeNull()
  })
  it('the last screen lists everybody with points (not zero), only when the game is over and there is a competition', () => {
    expect(publicView(board({ state: 'COMPLETED' }), 10).all?.map((x) => [x.name, x.rank])).toEqual([['ו', 1], ['א', 2], ['ב', 3], ['ג', 4], ['ד', 5], ['ה', 6]])
    expect(publicView(board({ state: 'COMPLETED' }, { competition: 'none' }), 10).all).toBeUndefined()
    expect(publicView(board({ state: 'PODIUM' }), 10).all).toBeUndefined()
  })
  it('teams appear with the board only in a team game, by the owner\'s team score rule', () => {
    expect(publicView(board({}, { competition: 'teams', teamScore: 'sum' }), 10).teams?.map((t) => [t.teamId, t.score])).toEqual([['t2', 1800], ['t1', 1200]])
    expect(publicView(board({ state: 'ANSWER_REVEAL' }, { competition: 'teams' }), 10).teams).toBeNull()
    expect(publicView(board(), 10).teams).toBeNull()
  })
  it('options only once the question is open, the right answer only at the reveal, and while open only who answered (not what)', () => {
    const intro = publicView(board({ state: 'QUESTION_INTRO', shown: 0 }), 10)
    expect(intro.question?.options).toBeNull()
    expect(publicView(board({ state: 'QUESTION_INTRO', shown: 2 }), 10).question?.options?.map((o) => o.id)).toEqual(['o1', 'o2'])
    const open = publicView(board({ state: 'QUESTION_OPEN', endsAt: 1e12 }), 10)
    expect(open.question?.options).toHaveLength(4)
    expect(open.reveal).toBeNull()
    expect(open.endsAt).toBe(1e12)
    expect(open.answered).toEqual({ n: 2, recent: [{ name: 'ו', avatar: 'fox.0.0' }, { name: 'א', avatar: 'fox.0.0' }] })
    expect(JSON.stringify(open)).not.toContain('"correct"')
    expect(publicView(board({ state: 'LEADERBOARD' }), 10).answered).toBeUndefined()
    const rev = publicView(board({ state: 'ANSWER_REVEAL' }), 10)
    expect(rev.reveal).toMatchObject({ correct: ['o2'], voided: false, dist: { answered: 2, correct: 1 } })
    expect(publicView(board({ state: 'ANSWER_REVEAL', questions: board().questions.map((q, i) => (i === 1 ? { ...q, voided: true } : q)) }), 10).reveal?.voided).toBe(true)
    expect(publicView(board({ state: 'LOBBY' }), 10).question).toBeNull()
    expect(publicView(board({ state: 'PAUSED', pausedFrom: 'QUESTION_INTRO' }), 10).question?.options).toBeNull()
    expect(publicView(board({ state: 'PAUSED', pausedFrom: 'QUESTION_OPEN' }), 10).question?.options).toHaveLength(4)
    expect(publicView(board({ state: 'PAUSED', pausedFrom: 'LOBBY' }), 10).question).toBeNull()
  })
  it('a phone: the running score hides the answer still open, the place shows only on the board or at the end, and the prize at the end', () => {
    const open = board({ state: 'QUESTION_OPEN', endsAt: 1e12 })
    expect(myView(open, 'p5', 10)).toMatchObject({ joined: true, score: 100, rank: null, answeredCurrent: ['o1'], last: null, correctCount: 1, award: null })
    expect(myView(board(), 'p5', 10)).toMatchObject({ score: 1000, rank: 1, last: { correct: true, points: 900 }, streak: 2, correctCount: 2 })
    expect(myView(board(), 'p0', 10)).toMatchObject({ score: 600, rank: 2, last: { correct: false, points: 0 }, streak: 0 })
    expect(myView(board(), 'p6', 10)).toMatchObject({ score: 0, last: { correct: false, points: 0 } }) // no answer = shown as not right
    expect(myView(board({ state: 'QUESTION_LOCKED', endsAt: 2 }), 'p5', 10).rank).toBeNull()
    expect(myView(board({ state: 'QUESTION_INTRO', q: 1 }), 'p6', 10).last).toEqual({ correct: false, points: 0 })
    expect(myView(board({}, { competition: 'none' }), 'p5', 10).rank).toBeNull()
    const end = myView(board({ state: 'COMPLETED' }), 'p5', 10)
    expect(end.rank).toBe(1)
    expect(end.award).toBe(campaignAward(DEFAULT_SETTINGS.campaign, { score: 1000, rank: 1, answered: 2, correct: 2 }, false))
    expect(end.achievements.length).toBeGreaterThan(0)
    expect(myView(board(), 'nobody', 10)).toMatchObject({ joined: false, score: 0, rank: null })
    expect(myView(board({ players: people.map((p) => (p.id === 'p1' ? { ...p, removed: true } : p)) }), 'p1', 10).removed).toBe(true)
  })
})
