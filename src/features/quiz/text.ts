import { ForbiddenError, NetworkError, RateLimitedError, RejectedError, UnavailableError, UncertainError } from '../../api/contracts'
import { errorText } from '../../lib/errors'

const CODES: Record<string, string> = {
  NOT_FOUND: 'החידון לא נמצא.', CLOSED: 'השאלה כבר נסגרה.', LOCKED: 'החדר נעול כרגע. בקשו מהמנחה לפתוח.', LATE: 'החידון כבר התחיל, ואין כניסה מאוחרת.',
  ENDED: 'החידון הסתיים.', REMOVED: 'המנחה הוציא/ה אותך מהחידון.', NOT_PARTICIPANT: 'הצטרפו קודם לקמפיין.', VERSION: 'המצב השתנה בינתיים. המסך התעדכן, נסו שוב.',
  BAD_STATE: 'אי אפשר לעשות את זה בשלב הזה.', NO_PLAYERS: 'עוד אין משתתפים בחדר.', ALREADY_RUNNING: 'החידון הזה כבר פתוח. סיימו את ההפעלה הקודמת.', INVALID_QUIZ: 'יש בחידון שאלות שצריך לתקן.',
  BAD_INPUT: 'הנתונים לא תקינים.', NOT_PLAYER: 'את/ה לא בחידון הזה.', MEDIA_DEMO: 'בהדגמה הקול לא משודר. בקמפיין אמיתי המשתתפים ישמעו אותך.', MEDIA_OFF: 'שידור קול עוד לא הופעל בשרת.',
  VIDEO_NOT_INCLUDED: 'מצלמה היא תוספת פרימיום שעוד לא פעילה בחשבון.', QUOTA: 'הגעתם למכסת החידונים בחבילה.',
}
/** A Hebrew line for a quiz error: the engine's own message when it has one, otherwise the shared wording. */
export function quizErr(e: unknown): string {
  if (e instanceof RejectedError) return CODES[e.code] ?? (e.message && e.message !== e.code && /[֐-׿]/.test(e.message) ? e.message : errorText(e))
  if (e instanceof UnavailableError) return CODES[e.code] ?? errorText(e)
  if (e instanceof NetworkError || e instanceof UncertainError || e instanceof ForbiddenError || e instanceof RateLimitedError) return errorText(e)
  return errorText(e)
}
export const isRetryable = (e: unknown) => e instanceof NetworkError || e instanceof UncertainError || (e instanceof TypeError)
