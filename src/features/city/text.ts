/** City campaigns (ws-city): the consent text (versioned: the server records `city-consent-v1`), privacy notes and messages. */
import { RejectedError } from '../../api/contracts'
import { errorText } from '../../lib/errors'
import type { CityMode, CityNorm } from '../../api/city'

/** Exactly what the unit's owner agrees to. Changing it means a new version on the server (city-consent-v2). */
export const CONSENT = {
  version: 'city-consent-v1',
  title: 'הסכמה להצטרפות לקמפיין העירוני',
  shared: [
    'שם היחידה כפי שתבחרו אותו כאן (למשל "בית ספר אורות").',
    'מספרים מסוכמים בלבד: כמה משתתפים יש, כמה דיווחים אושרו, כמה נקודות וכמה יחידות השפעה נצברו מתחילת הקמפיין העירוני.',
    'מספר התלמידים או החניכים הרשומים, רק אם תמסרו אותו (לחישוב הוגן לפי גודל).',
  ],
  notShared: [
    'שמות של משתתפים, כינויים, קבוצות או כיתות.',
    'תוכן של דיווחים, תמונות, הערות או כל פרט אישי.',
    'הרשאה כלשהי לקמפיין שלכם: מארגני העיר לא יכולים לראות, לערוך או לנהל אותו.',
  ],
  control: 'אתם יכולים לעזוב בכל רגע מתוך הדשבורד של הקמפיין. מרגע העזיבה הקמפיין שלכם לא נספר יותר, והסיכומים שלו נמחקים מהקמפיין העירוני. ההצטרפות והעזיבה נרשמות ביומן אצלכם ואצל מארגני העיר.',
  checkbox: 'קראתי, אני הבעלים של הקמפיין ואני מסכים/ה לשתף את המספרים המסוכמים האלה עם הקמפיין העירוני',
}

export const MODE_HINT: Record<CityMode, string> = {
  schools: 'כל בית ספר מריץ קמפיין משלו, ובית הספר המצטיין בעיר מנצח.',
  movements: 'כל תנועה או סניף מריצים קמפיין משלהם, ומתחרים על המקום הראשון בעיר.',
  open: 'כל ארגון בעיר יכול להצטרף ולהתחרות: בתי ספר, תנועות, קהילות.',
  city_goal: 'בלי תחרות ובלי טבלאות: כל היחידות בעיר צוברות יחד ליעד אחד גדול.',
}
export const NORM_HINT: Record<CityNorm, string> = {
  none: 'מי שעשה הכי הרבה בסך הכל. מתאים כשהיחידות בגודל דומה.',
  per_participant: 'ממוצע לכל משתתף. יחידה קטנה ופעילה יכולה לנצח יחידה גדולה. אפשר לקבוע מינימום משתתפים כדי להיכנס לדירוג.',
  per_capita: 'לכל תלמיד או חניך רשום (כל יחידה מוסרת את המספר כשהיא מצטרפת). מתגמל גם את מי שגייס הרבה משתתפים.',
}
export const METRIC_HINT = 'כל יחידה קובעת לעצמה כמה נקודות שווה כל משימה, ולכן נקודות לא תמיד הוגנות להשוואה בין יחידות. דיווחים מאושרים הם הבחירה הבטוחה.'

const CODES: Record<string, string> = {
  CITY_LIMIT: 'אפשר לנהל עד 5 קמפיינים עירוניים פעילים בו זמנית.',
  INVITE_LIMIT: 'הגעתם למספר ההזמנות המרבי לקמפיין הזה.',
  UNIT_LIMIT: 'בקמפיין עירוני אחד יכולות להשתתף עד 200 יחידות.',
  MESSAGE_LIMIT: 'אפשר להציג עד 5 הודעות בו זמנית. מחקו הודעה ישנה ונסו שוב.',
  CITY_ENDED: 'הקמפיין העירוני הסתיים, אז אי אפשר לשנות אותו יותר.',
  MODE_LOCKED: 'יחידות כבר הצטרפו לפי סוג התחרות הנוכחי, אז אי אפשר להחליף אותו.',
  START_LOCKED: 'הקמפיין כבר התחיל, אז אי אפשר להזיז את ההתחלה.',
  NOT_PENDING: 'הבקשה הזאת כבר טופלה.',
  ALREADY_IN_CITY: 'הקמפיין הזה כבר משתתף בקמפיין עירוני אחר. אפשר להשתתף רק באחד בכל פעם.',
  POPULATION_REQUIRED: 'בקמפיין הזה הדירוג לפי מספר הרשומים, אז צריך למלא כמה תלמידים או חניכים רשומים ביחידה.',
  CONSENT_REQUIRED: 'צריך לסמן את ההסכמה כדי להצטרף.',
  INVITE_UNAVAILABLE: 'קוד ההזמנה לא נמצא, פג, בוטל או כבר נוצל. בקשו ממארגני העיר קוד חדש.',
  VERSION_CONFLICT: 'מישהו שינה את ההגדרות בינתיים. רעננו את הדף ונסו שוב.',
  INVALID_INPUT: 'חלק מהפרטים לא תקינים. בלי סימנים מיוחדים, בלי מספרי טלפון או ת"ז ובלי כתובות מייל.',
  FORBIDDEN: 'אין לכם הרשאה לפעולה הזאת.',
}
export function cityErrorText(e: unknown): string {
  if (e instanceof RejectedError && CODES[e.code]) return CODES[e.code]
  return errorText(e)
}
const fmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })
const fmtDay = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', timeZone: 'Asia/Jerusalem' })
export const when = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? fmt.format(new Date(iso)) : '')
export const day = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? fmtDay.format(new Date(iso)) : '')
export const score = (x: number | null) => (x === null ? '–' : Number.isInteger(x) ? new Intl.NumberFormat('he-IL').format(x) : x.toFixed(2))
