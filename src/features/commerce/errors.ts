/** Hebrew for R60 screens: the shared errorText (codes live in src/lib/errors.ts), with admin-specific wording on top. */
import { RejectedError } from '../../api/contracts'
import { errorText } from '../../lib/errors'

const OVERRIDE: Record<string, string> = {
  // The shared VERSION_CONFLICT text speaks about a task; in the console it is a record.
  VERSION_CONFLICT: 'הרשומה השתנתה בינתיים (אולי בחלון אחר). רעננו ונסו שוב.',
  CONFLICT: 'לא ניתן להשלים את הפעולה במצב הנוכחי. רעננו ובדקו.',
}
export function commerceErrorText(e: unknown): string {
  if (e instanceof RejectedError && OVERRIDE[e.code]) return OVERRIDE[e.code]
  return errorText(e)
}
