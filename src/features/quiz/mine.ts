/**
 * My own numbers, and the question they belong to. The public view is pushed to everybody; my numbers are read separately and
 * arrive a moment later, so they always carry the question (and the moment) they were read in. Every "is this about the
 * question on the screen" is answered here, and so is "do I have to read again".
 */
import type { MyView, PublicView, RunState } from './engine'

type V = Pick<PublicView, 'state' | 'question' | 'reveal' | 'board'>
export interface Mine { me: MyView; q: number; at: RunState; voided: boolean; board: string }

const index = (v: V) => v.question?.index ?? -1
const voided = (v: V) => !!(v.question?.voided || v.reveal?.voided)
const boardOf = (v: V) => (v.board ?? []).map((r) => `${r.name}:${r.score}`).join('|')
const REVEALED: RunState[] = ['ANSWER_REVEAL', 'LEADERBOARD', 'PODIUM', 'COMPLETED']

export const mineOf = (v: V, me: MyView): Mine => ({ me, q: index(v), at: v.state, voided: voided(v), board: boardOf(v) })
/** what the server holds as my answer to the question on the screen */
export const answeredNow = (m: Mine | null, v: V): string[] | null => (m && m.q === index(v) ? m.me.answeredCurrent : null)
/** my result of the question on the screen, once it was revealed and read */
export const resultNow = (m: Mine | null, v: V): MyView | null => (m && REVEALED.includes(v.state) && m.q === index(v) && REVEALED.includes(m.at) && m.voided === voided(v) ? m.me : null)

/** Once per question is enough (the rank comes with the result), and once more at the podium and at the end. */
export function needsMine(v: V, m: Mine | null): boolean {
  if (v.state === 'COMPLETED') return m?.at !== 'COMPLETED'
  if (v.state === 'PODIUM') return m?.at !== 'PODIUM'
  if (v.state !== 'ANSWER_REVEAL' && v.state !== 'LEADERBOARD') return false
  const r = resultNow(m, v)
  if (!r) return true
  if (v.state === 'ANSWER_REVEAL') return false
  // a server that does not send the rank with the result yet; or the scores on the board changed (a question was cancelled)
  return m!.at === 'LEADERBOARD' ? m!.board !== boardOf(v) : r.rank === null
}
/** 500 phones must not ask in the same moment. The reveal and the podium have their own suspense, so nobody waits for this. */
export const readSpread = (s: RunState): number => (s === 'COMPLETED' ? 6000 : s === 'PODIUM' ? 4000 : 1500)
