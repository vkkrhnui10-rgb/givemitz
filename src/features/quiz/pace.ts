/**
 * Who moves the game: the host, step by step, or the system. Pure rules over what the host's page already shows, so nothing
 * changes on the server: the page sends the same steps, at the right moment.
 *   smart  one tap shows the answers one after the other and starts the clock; the question closes by itself once everybody
 *          answered, and the answer is revealed. The host taps to move on.
 *   auto   the whole quiz plays by itself up to the podium.
 *   manual every step is a tap (also each answer).
 */
import type { HostAction, HostView } from './engine'

export type Pace = 'smart' | 'auto' | 'manual'
export const PACES: { id: Pace; label: string; text: string }[] = [
  { id: 'smart', label: 'חכם', text: 'לחיצה אחת פותחת שאלה. היא נסגרת לבד כשכולם ענו, והתשובה נחשפת.' },
  { id: 'auto', label: 'אוטומטי', text: 'החידון רץ לבד עד הפודיום. אתם רק מנחים בקול.' },
  { id: 'manual', label: 'ידני', text: 'כל שלב בלחיצה, גם כל תשובה בנפרד.' },
]
const KEY = 'givemitz:quiz:pace:v1'
export const readPace = (): Pace => { try { const v = localStorage.getItem(KEY); return v === 'auto' || v === 'manual' ? v : 'smart' } catch { return 'smart' } }
export const savePace = (p: Pace) => { try { localStorage.setItem(KEY, p) } catch { /* private window */ } }

type V = Pick<HostView, 'state' | 'intro' | 'players' | 'answeredNow' | 'question' | 'autoAdvanceSec' | 'playersList' | 'reveal'>
/** Time to read a question aloud before its answers appear. */
export const readMs = (text: string) => Math.min(Math.max(2200 + text.length * 55, 3000), 9000)
export const COUNT_IN_MS = 3200

export function autoStep(v: V, pace: Pace): { a: HostAction; ms: number } | null {
  const next = (ms: number) => ({ a: { t: 'next' } as HostAction, ms })
  switch (v.state) {
    case 'STARTING': return next(COUNT_IN_MS)
    case 'QUESTION_INTRO': {
      if (pace === 'manual') return null
      const shown = v.intro?.shown ?? 0
      if (shown === 0) return pace === 'auto' ? next(readMs(v.question?.text ?? '')) : null
      return next(shown < (v.intro?.total ?? 0) ? 700 : 900)
    }
    case 'QUESTION_OPEN':
      // someone who was taken out may still be counted among the answers, so then only the clock closes the question
      return pace !== 'manual' && v.players > 0 && v.answeredNow >= v.players && !v.playersList.some((p) => p.removed) ? { a: { t: 'close' }, ms: 900 } : null
    case 'QUESTION_LOCKED': return pace === 'manual' ? (v.autoAdvanceSec ? next(v.autoAdvanceSec * 1000) : null) : next(1100)
    case 'ANSWER_REVEAL': return v.autoAdvanceSec ? next(v.autoAdvanceSec * 1000) : pace === 'auto' ? next(Math.min(7000 + (v.reveal?.explanation?.length ?? 0) * 50, 14000)) : null
    case 'LEADERBOARD': return v.autoAdvanceSec ? next(v.autoAdvanceSec * 1000) : pace === 'auto' ? next(6500) : null
    default: return null
  }
}
/** The step a timer belongs to. People joining raise the version, and must not start the wait again. */
export const stepKey = (v: V, pace: Pace) => [pace, v.state, v.question?.index ?? '', v.intro?.shown ?? '', v.state === 'QUESTION_OPEN' ? !!autoStep(v, pace) : ''].join('|')

/** A press while the last step is still on its way. It is kept only where it cannot jump over something nobody saw yet: the next answer, or on from a question that is closing. */
export const mayQueue = (v: Pick<HostView, 'state' | 'intro'>) => v.state === 'QUESTION_OPEN' || (v.state === 'QUESTION_INTRO' && !!v.intro && v.intro.shown + 1 < v.intro.total)
/** The second half of a double tap, after the step already went through. */
export const mayRush = (v: Pick<HostView, 'state' | 'intro'>) => v.state === 'QUESTION_LOCKED' || (v.state === 'QUESTION_INTRO' && !!v.intro && v.intro.shown > 0 && v.intro.shown < v.intro.total)
export const DOUBLE_TAP_MS = 350

/** What the big button does now, in the host's words. seen = the states this question already went through. */
export function nextLabel(v: Pick<HostView, 'state' | 'intro' | 'next' | 'competition' | 'practice'>, pace: Pace, seen: ReadonlySet<string>): string {
  const after = v.next ? 'לשאלה הבאה' : 'לפודיום'
  switch (v.state) {
    case 'LOBBY': return 'מתחילים'
    case 'STARTING': return 'לשאלה הראשונה'
    case 'QUESTION_INTRO': {
      const i = v.intro
      if (!i || i.shown >= i.total) return 'לפתוח את השעון'
      return pace === 'manual' ? `להציג תשובה ${i.shown + 1} מתוך ${i.total}` : i.shown === 0 ? 'להציג את התשובות' : 'התשובות עולות'
    }
    case 'QUESTION_OPEN': return 'לסגור את השאלה'
    case 'QUESTION_LOCKED': return 'להמשיך'
    case 'ANSWER_REVEAL': return v.competition === 'none' || seen.has('LEADERBOARD') ? after : 'להמשיך'
    // a host who came back in the middle did not see what was already shown: no promise, just on
    case 'LEADERBOARD': return seen.has('ANSWER_REVEAL') ? after : seen.has('QUESTION_OPEN') || seen.has('QUESTION_LOCKED') ? 'לחשוף את התשובה' : 'להמשיך'
    case 'PODIUM': return v.practice ? 'לסיים' : 'לסיים ולשמור נקודות'
    default: return ''
  }
}
