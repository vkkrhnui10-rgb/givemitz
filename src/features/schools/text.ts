/** Hebrew texts for the school screens (ws-schools). Codes come from campaign-api/_shared/schools.mjs and the demo adapter. */
import { RejectedError } from '../../api'
import { errorText } from '../../lib/errors'
import type { MarkState } from '../../api/schools'

/** Codes whose generic text is too general on a school screen (the rest live in lib/errors.ts, block ws-schools). */
const CODES: Record<string, string> = {
  INVALID: 'הפרטים לא תקינים.',
  FORBIDDEN: 'אין הרשאה לכיתה הזאת.',
}
export const schoolErrorText = (e: unknown) => (e instanceof RejectedError && CODES[e.code] ? CODES[e.code] : errorText(e))

export const MARK_TEXT: Record<MarkState, string> = {
  MARKED: 'סומן', ALREADY: 'כבר סומן', SELF_REPORTED: 'התלמיד כבר דיווח', FORBIDDEN: 'לא בכיתה שלכם', DONE: 'המשימה כבר הושלמה',
  DAILY_LIMIT: 'כבר דווח היום', LOCKED: 'המשימה לא בסימון מורה', INVALID: 'לא תקין', REFUSED: 'לא נקלט',
}
export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })
