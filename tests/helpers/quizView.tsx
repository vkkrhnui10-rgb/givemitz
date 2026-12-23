/** Ready public / host views for the quiz screens, and a stand-in for the push connection. */
import type { HostView, MyView, PublicView, RunState } from '../../src/features/quiz/engine'

export const U = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`
export const OPTIONS = [{ id: 'o1', text: 'תפוח' }, { id: 'o2', text: 'אגס' }]
export const view = (state: RunState, version: number, index = 0, x: Partial<PublicView> = {}): PublicView => ({
  runId: U(5), title: 'חידון', code: '123456', theme: 'classic', competition: 'solo', practice: false, state, version, serverNow: Date.now(), openedAt: null,
  endsAt: state === 'QUESTION_OPEN' ? Date.now() + 60_000 : null, pausedFrom: null, locked: false, players: 1, lobby: [],
  question: { index, total: 3, kind: 'single', text: `שאלה ${index}`, timeSec: 60, points: 'standard', options: state === 'QUESTION_INTRO' ? null : OPTIONS },
  reveal: state === 'ANSWER_REVEAL' ? { correct: ['o1'], dist: { counts: { o1: 1, o2: 0 }, answered: 1, correct: 1, wrong: 0, noAnswer: 0, eligible: 1 }, voided: false } : null,
  board: state === 'LEADERBOARD' ? [{ name: 'דנה', avatar: 'star.4.1', score: 900, rank: 1, up: 0 }] : null,
  teams: null, autoAdvanceSec: 0, host: { name: 'מנחה', avatar: 'star.4.1' }, media: { mode: 'none', live: false, micOn: false }, ...x,
})
export const me = (x: Partial<MyView> = {}): MyView => ({ joined: true, removed: false, name: 'דנה', avatar: 'star.4.1', score: 0, rank: null, answeredCurrent: null, last: null, streak: 0, achievements: [], award: null, correctCount: 0, ...x })
export const hostView = (state: RunState, version: number, index = 0, x: Partial<HostView> = {}): HostView => ({
  ...view(state, version, index), answeredNow: 0, currentCorrect: ['o1'], intro: null, next: { text: 'הבאה' }, standings: [], questions: [0, 1, 2].map((i) => ({ text: `שאלה ${i}`, voided: false })),
  playersList: [{ id: U(9), name: 'דנה', avatar: 'star.4.1', teamId: null, removed: false }], ...x,
})
export const channel = () => ({ topic: `quiz:${U(5)}`, token: 't', url: 'wss://x', key: 'k', expiresAt: Date.now() + 15 * 60_000 })
