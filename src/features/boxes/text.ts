import { ForbiddenError, RejectedError, UnavailableError, UncertainError } from '../../api/contracts'
import { errorText } from '../../lib/errors'

/** Hebrew text for box errors. Never claims success; an unknown outcome says so and offers the same retry. */
export function boxErrorText(e: unknown): string {
  if (e instanceof UnavailableError) return 'קופסאות ההפתעה עוד לא מחוברות בשרת הזה.'
  if (e instanceof ForbiddenError) return 'אין הרשאה לפעולה הזו (אולי הקופסה של משתתף אחר, או שאין לך הרשאת אישור בקבוצה הזו).'
  if (e instanceof UncertainError) return 'לא בטוח שהפעולה הגיעה לשרת. אפשר לנסות שוב בבטחה: זו תהיה אותה פעולה, לא כפולה.'
  if (e instanceof RejectedError) {
    if (e.message && e.message !== e.code && /[֐-׿]/.test(e.message)) return e.message
    if (e.code === 'CONFLICT') return 'אי אפשר לתת את הקופסה הזו עכשיו: נגמר המלאי, נגמרו הקודים, הגעתם למכסה או שהקופסה כבויה.'
    if (e.code === 'VERSION_CONFLICT') return 'הקופסה השתנתה בינתיים (אולי בחלון אחר). רעננו ונסו שוב.'
    if (e.code === 'MODULE_LOCKED') return 'האפשרות הזו נעולה (הגרלות ופרסים אקראיים דורשים אישור משפטי).'
  }
  return errorText(e)
}
