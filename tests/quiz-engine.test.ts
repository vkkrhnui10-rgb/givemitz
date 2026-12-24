import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS, answer, campaignAward, distribution, freezeQuestions, hostView, myView, newQuestion, pointsFor, publicView, quizProblems, reduce, report, standings, teamStandings,
  type Question, type QuizRun, QuizRuleError,
} from '../src/features/quiz/engine'

const q = (text: string, correct = 'o1', timeSec = 20): Question => ({ ...newQuestion('single'), text, options: ['א', 'ב', 'ג', 'ד'].map((t, i) => ({ id: `o${i + 1}`, text: t })), correct: [correct], timeSec })
const mkRun = (over: Partial<QuizRun> = {}): QuizRun => {
  const qs = [q('ראשונה'), q('שנייה', 'o2'), q('שלישית', 'o3')]
  return {
    id: 'r1', quizId: 'z1', campaignId: 'c1', title: 'חידון', practice: false, code: '123456', settings: { ...DEFAULT_SETTINGS }, questions: freezeQuestions({ questions: qs, settings: DEFAULT_SETTINGS }, 'r1'),
    state: 'LOBBY', version: 1, q: 0, openedAt: null, endsAt: null, pausedFrom: null, pausedRemainingMs: null, locked: false, stateAt: 0,
    players: [{ id: 'a', name: 'אבי', avatar: 'fox.0.0', teamId: 't1', joinedAt: 0 }, { id: 'b', name: 'בתיה', avatar: 'owl.1.0', teamId: 't2', joinedAt: 0 }, { id: 'c', name: 'גיל', avatar: 'bot.2.0', teamId: 't2', joinedAt: 0 }],
    answers: [], awardedAt: null, host: { name: 'המנחה', avatar: 'star.4.1' }, media: { mode: 'none', live: false, micOn: false }, ...over,
  }
}

describe('quiz editor rules', () => {
  it('a fresh question is not ready; a filled one is', () => {
    expect(quizProblems({ title: '', description: '', questions: [newQuestion()], settings: DEFAULT_SETTINGS }).length).toBeGreaterThan(2)
    expect(quizProblems({ title: 'ט', description: '', questions: [q('שאלה')], settings: DEFAULT_SETTINGS })).toEqual([])
  })
  it('multi needs a strict subset; single exactly one', () => {
    const m: Question = { ...q('x'), kind: 'multi', correct: ['o1', 'o2', 'o3', 'o4'] }
    expect(quizProblems({ title: 't', description: '', questions: [m], settings: DEFAULT_SETTINGS }).join()).toMatch(/כל התשובות/)
    expect(quizProblems({ title: 't', description: '', questions: [{ ...q('x'), correct: ['o1', 'o2'] }], settings: DEFAULT_SETTINGS }).join()).toMatch(/אחת/)
  })
})

describe('scoring', () => {
  it('speed: 1000 at once, 500 at the buzzer, grace for the network; accuracy flat; double; none; streak capped', () => {
    const s = { scoring: 'speed' as const, streakBonus: true }
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 300, 0)).toBe(1000)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 20400, 0)).toBe(500)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 99999, 0)).toBe(500)
    expect(pointsFor({ points: 'double', timeSec: 20 }, { ...s, scoring: 'accuracy' }, true, 15000, 0)).toBe(2000)
    expect(pointsFor({ points: 'none', timeSec: 20 }, s, true, 0, 0)).toBe(0)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, false, 0, 9)).toBe(0)
    expect(pointsFor({ points: 'standard', timeSec: 20 }, s, true, 0, 9)).toBe(1500)
  })
  it('campaign award: participation + rate + place, capped; practice and non-players get nothing', () => {
    const link = { ...DEFAULT_SETTINGS.campaign, participation: 10, perCorrect: 0 }
    expect(campaignAward(link, { score: 3000, rank: 1, answered: 3 }, false)).toBe(10 + 30 + 50)
    expect(campaignAward({ ...link, cap: 40 }, { score: 3000, rank: 1, answered: 3 }, false)).toBe(40)
    expect(campaignAward({ ...link, perCorrect: 7 }, { score: 3000, rank: 1, answered: 3, correct: 3 }, false)).toBe(10 + 21 + 30 + 50)
    expect(campaignAward(link, { score: 3000, rank: 1, answered: 3, correct: 3 }, false)).toBe(10 + 30 + 50)
    expect(campaignAward(link, { score: 3000, rank: 1, answered: 3 }, true)).toBe(0)
    expect(campaignAward(link, { score: 0, rank: 3, answered: 0 }, false)).toBe(0)
  })
})

describe('state machine', () => {
  it('full game: lobby → podium → completed, versions only grow', () => {
    let r = mkRun(); let t = 1000
    r = reduce(r, { t: 'start' }, t); expect(r.state).toBe('STARTING')
    r = reduce(r, { t: 'next' }, (t += 3000)); expect(r.state).toBe('QUESTION_INTRO')
    expect(publicView(r, t).question?.options).toBeNull() // host reads first, no options yet
    // Space reveals the answers one at a time on the screen; the last press opens the question
    const n = r.questions[r.q].options!.length
    for (let k = 0; k < n; k++) { r = reduce(r, { t: 'next' }, (t += 500)); expect(r.state).toBe('QUESTION_INTRO'); expect(publicView(r, t).question?.options).toHaveLength(k + 1) }
    r = reduce(r, { t: 'next' }, (t += 2000)); expect(r.state).toBe('QUESTION_OPEN')
    expect(publicView(r, t).reveal).toBeNull()
    expect(JSON.stringify(publicView(r, t))).not.toMatch(/"correct"/)
    r = answer(r, 'a', ['o1'], t + 1000).run
    r = answer(r, 'b', ['o2'], t + 2000).run
    expect(() => reduce(r, { t: 'next' }, t + 3000)).toThrow(QuizRuleError)
    t += 21000 // time is up: effectively locked even before anyone says so
    expect(publicView(r, t).state).toBe('QUESTION_LOCKED')
    expect(() => answer(r, 'c', ['o1'], t)).toThrow(/נסגרה/)
    // default flow: the answer (with how many were right / wrong) first, then the leaderboard
    r = reduce(r, { t: 'next' }, t); expect(r.state).toBe('ANSWER_REVEAL')
    const rv = publicView(r, t).reveal!
    expect(rv.correct).toEqual(['o1']); expect(rv.dist).toMatchObject({ answered: 2, correct: 1, wrong: 1, noAnswer: 1, eligible: 3 })
    r = reduce(r, { t: 'next' }, t); expect(r.state).toBe('LEADERBOARD')
    for (let i = 1; i < 3; i++) {
      r = reduce(r, { t: 'next' }, (t += 1000)); expect(r.state).toBe('QUESTION_INTRO')
      while (r.state === 'QUESTION_INTRO') r = reduce(r, { t: 'next' }, (t += 1000))
      r = reduce(r, { t: 'close' }, (t += 1000))
      r = reduce(r, { t: 'next' }, t); r = reduce(r, { t: 'next' }, t)
    }
    r = reduce(r, { t: 'next' }, t); expect(r.state).toBe('PODIUM')
    r = reduce(r, { t: 'next' }, t); expect(r.state).toBe('COMPLETED')
    expect(() => reduce(r, { t: 'next' }, t)).toThrow(/הסתיים/)
  })
  it('one answer per player per question; a repeat returns the stored one', () => {
    let r = mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 })
    const one = answer(r, 'a', ['o2'], 500); r = one.run
    const two = answer(r, 'a', ['o1'], 600)
    expect(two.repeated).toBe(true); expect(two.ans.choice).toEqual(['o2']); expect(two.run.answers).toHaveLength(1)
    expect(() => answer(r, 'zz', ['o1'], 700)).toThrow()
    expect(() => answer(r, 'b', ['nope'], 700)).toThrow()
  })
  it('pause keeps the remaining time and blocks answers; resume continues', () => {
    let r = mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 })
    r = reduce(r, { t: 'pause' }, 15000)
    expect(r.pausedRemainingMs).toBe(5000)
    expect(() => answer(r, 'a', ['o1'], 16000)).toThrow()
    r = reduce(r, { t: 'resume' }, 100000)
    expect(r.state).toBe('QUESTION_OPEN'); expect(r.endsAt).toBe(105000)
  })
  it('void a broken question: its points are zeroed and order recomputed', () => {
    let r = mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 })
    r = answer(r, 'a', ['o1'], 100).run
    r = reduce(r, { t: 'close' }, 200)
    expect(standings(r)[0].score).toBeGreaterThan(0)
    r = reduce(r, { t: 'void' }, 300)
    expect(standings(r).every((s) => s.score === 0)).toBe(true)
  })
  it('a pause is not thinking time: the speed points go on from where the clock stopped', () => {
    const open = mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 })
    const straight = answer(open, open.players[0].id, open.questions[0].correct, 3000).ans
    let r = reduce(open, { t: 'pause' }, 2000)
    r = reduce(r, { t: 'lock', locked: true }, 30000) // another change during the pause
    r = reduce(r, { t: 'resume' }, 62000)
    expect(r.endsAt).toBe(80000)
    const after = answer(r, r.players[0].id, r.questions[0].correct, 63000).ans
    expect(after.atMs).toBe(3000); expect(after.points).toBe(straight.points)
    r = reduce(reduce(r, { t: 'pause' }, 64000), { t: 'resume' }, 90000) // and a second pause
    expect(answer(r, r.players[0].id, r.questions[0].correct, 90000).ans.atMs).toBe(4000)
  })
  it('the result comes with the rank, a cancelled question is marked on every screen, and each broadcast has its own number', () => {
    let r = mkRun({ state: 'ANSWER_REVEAL', openedAt: 0, endsAt: 20000 })
    expect(myView(r, r.players[0].id, 21000).rank).toBe(1)
    expect(publicView(r, 21000).question?.voided).toBeUndefined()
    r = reduce(r, { t: 'void' }, 21000); r = reduce(r, { t: 'next' }, 22000)
    expect(r.state).toBe('LEADERBOARD'); expect(publicView(r, 22000).question?.voided).toBe(true)
    const air = (live: boolean, micOn = true) => { r = reduce(r, { t: 'media', mode: 'mic', live, micOn }, 23000); return r.media.n }
    expect([air(true), air(true, false), air(false), air(true)]).toEqual([1, 1, 1, 2])
  })
  it('true ties share a rank; teams average is fair to small teams', () => {
    const r = mkRun({ answers: [{ playerId: 'a', q: 0, choice: ['o1'], atMs: 100, correct: true, points: 1000 }, { playerId: 'b', q: 0, choice: ['o1'], atMs: 100, correct: true, points: 1000 }] })
    const s = standings(r)
    expect(s[0].rank).toBe(1); expect(s[1].rank).toBe(1); expect(s[2].rank).toBe(3)
    const t = teamStandings(s, 'average')
    expect(t.find((x) => x.teamId === 't1')!.score).toBe(1000)
    expect(t.find((x) => x.teamId === 't2')!.score).toBe(500)
  })
  it('player view never leaks the running answer before the reveal', () => {
    let r = mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 })
    r = answer(r, 'a', ['o1'], 100).run
    const me = myView(r, 'a', 200)
    expect(me.score).toBe(0); expect(me.last).toBeNull(); expect(me.answeredCurrent).toEqual(['o1'])
    const wrong = myView(answer(mkRun({ state: 'QUESTION_OPEN', openedAt: 0, endsAt: 20000 }), 'a', ['o2'], 100).run, 'a', 200)
    expect({ ...wrong, answeredCurrent: null }).toEqual({ ...me, answeredCurrent: null }) // R105: no field tells right from wrong
    expect(me.correctCount).toBe(0); expect(myView({ ...r, state: 'ANSWER_REVEAL' }, 'a', 200).correctCount).toBe(1)
    expect(hostView(r, 200).answeredNow).toBe(1)
    expect(distribution(r, 0).answered).toBe(1)
  })
  it('report', () => {
    const r = mkRun({ answers: [{ playerId: 'a', q: 0, choice: ['o1'], atMs: 100, correct: true, points: 1000 }] })
    const rep = report(r, 10)
    expect(rep.players).toBe(3); expect(rep.active).toBe(1); expect(rep.questions[0].correctPct).toBe(33)
  })
})

import { campaignAward as _ca, DEFAULT_SETTINGS as _DS } from '../src/features/quiz/engine'
describe('campaign award modes', () => {
  const base = { ..._DS.campaign, participation: 10, perCorrect: 0, ratePer100: 0, cap: 500 }
  it('winners-only pays places and nobody else', () => {
    const l = { ...base, mode: 'winners' as const, winners: [50, 30, 20, 10, 5] }
    expect(_ca(l, { score: 900, rank: 4, answered: 3, correct: 3 }, false)).toBe(10)
    expect(_ca(l, { score: 900, rank: 6, answered: 3, correct: 3 }, false)).toBe(0)
  })
  it('all mode supports more than three places', () => {
    const l = { ...base, winners: [50, 30, 20, 10, 5] }
    expect(_ca(l, { score: 0, rank: 5, answered: 1, correct: 0 }, false)).toBe(15)
  })
})

import { react as _react, REACT_GAP_MS, REACT_SHOW_MS } from '../src/features/quiz/engine'
describe('reactions (emoji to the big screen)', () => {
  it('fixed emoji set, one per player per gap, shown only for a few seconds, never on the score', () => {
    let r = mkRun(); const t = 10_000
    r = _react(r, 'a', '😀', t)
    expect(publicView(r, t).reactions).toEqual([{ e: '😀', name: 'אבי', avatar: 'fox.0.0', at: t }])
    expect(_react(r, 'a', '🔥', t + REACT_GAP_MS - 1)).toBe(r) // too soon: ignored
    r = _react(r, 'a', '🔥', t + REACT_GAP_MS)
    expect(publicView(r, t + REACT_GAP_MS).reactions).toHaveLength(2)
    expect(publicView(r, t + REACT_GAP_MS + REACT_SHOW_MS).reactions).toHaveLength(0)
    expect(() => _react(r, 'a', 'hi', t + 5000)).toThrow(QuizRuleError)
    expect(() => _react(r, 'zz', '😀', t + 5000)).toThrow(QuizRuleError)
    expect(standings(r).every((s) => s.score === 0)).toBe(true)
  })
  it('only in the lobby: once the game starts, no more reactions and none shown', () => {
    let r = mkRun(); const t = 10_000
    r = _react(r, 'a', '😀', t)
    const started = { ...r, state: 'STARTING' as const }
    expect(() => _react(started, 'b', '👏', t + 100)).toThrow(QuizRuleError)
    expect(publicView(started, t + 100).reactions).toEqual([])
  })
})
