/**
 * Practice: the owner plays the quiz alone, in this browser, with simulated players. It needs no active campaign, no
 * participants and no server, and it never appears in the campaign's games. Phones cannot join it; a rehearsal with real
 * phones is a normal server run marked `practice`. One practice is kept at a time, so nothing piles up in the browser.
 */
import type { Quiz } from './engine'

type PracticeQuiz = Pick<Quiz, 'title' | 'description' | 'coverEmoji' | 'questions' | 'settings'>
export type Practice = { runId: string; code: string; from: string; quiz: PracticeQuiz }
export const PRACTICE_KEY = 'givemitz:demo:quizpractice:v1'
/** The demo campaign hosts every practice run: it exists for everyone, also without a server. */
export const PRACTICE_CAMPAIGN = 'demo'

export function readPractice(runId?: string): Practice | null {
  try {
    const p = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? 'null') as Practice | null
    return p && (!runId || p.runId === runId) ? p : null
  } catch { return null }
}
/** Starts a practice and returns its run id. `from` = the campaign to go back to. */
export async function startPractice(from: string, quiz: PracticeQuiz): Promise<string> {
  const { practiceRun } = await import('../../api/demoQuiz')
  return practiceRun(from, quiz)
}
