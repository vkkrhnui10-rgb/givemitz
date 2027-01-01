/** One place that turns API errors into honest Hebrew messages. Never claims success, never shows codes or tokens. */
import { ForbiddenError, NetworkError, RateLimitedError, RejectedError, UnavailableError, UncertainError } from '../api/contracts'

const REJECTED: Record<string, string> = {
  // GiveMitz Live (quizzes)
  NOT_PARTICIPANT: 'הצטרפו קודם לקמפיין, ואז לחידון.', CLOSED: 'השאלה כבר נסגרה.', LOCKED: 'החדר נעול כרגע. בקשו מהמנחה לפתוח.', LATE: 'החידון כבר התחיל, ואין כניסה מאוחרת.',
  REMOVED: 'המנחה הוציא/ה אותך מהחידון.', NOT_PLAYER: 'את/ה לא בחידון הזה.', ALREADY_RUNNING: 'החידון הזה כבר פתוח. סיימו את ההפעלה הקודמת.',
  VIDEO_NOT_INCLUDED: 'מצלמה היא תוספת פרימיום שעוד לא פעילה בחשבון.', CAMPAIGN_INACTIVE: 'אפשר להפעיל חידון רק בקמפיין פעיל.', HOST_NOT_LIVE: 'המנחה עוד לא משדר/ת.',
  INVALID_ID: 'הקישור לא תקין. פתחו אותו שוב מהמקור.',
  SCOPE_CLOSED: 'החיבור לקמפיין נסגר (למשל אחרי התנתקות). רעננו את הדף ונסו שוב.',
  DISCOUNT_RANGE: 'הנחה יכולה להיות בין 0% ל-90%.',
  DISCOUNT_EXPIRY: 'להנחה צריך תאריך תפוגה (עד שנה מהיום).',
  INVALID_AMOUNT: 'כתבו את הסכום שהתקבל, לפחות שקל אחד.',
  GRANT_DAYS: 'אפשר להעניק בין יום אחד ל-30 ימים.',
  MFA_CODE: 'הקוד לא נכון או שפג תוקפו. הקלידו את 6 הספרות שמופיעות עכשיו באפליקציה.',
  REASON_REQUIRED: 'כתבו סיבה (לפחות 5 תווים). היא נשמרת ביומן הביקורת.',
  INVALID_INVITE: 'קישור ההזמנה לא תקין. בקשו מהמארגנים קישור חדש.',
  EMAIL_NOT_VERIFIED: 'צריך לאמת את כתובת המייל לפני הפעלת הקמפיין. שלחנו אליכם קישור אימות.',
  INVALID_LOGIN: 'המייל או הסיסמה לא נכונים.',
  RESET_TOO_OFTEN: 'כבר נשלח מייל לפני רגע. חכו כמה דקות ונסו שוב.', RESET_FAILED: 'לא הצלחנו לשלוח את המייל. נסו שוב בעוד רגע.', RESET_LINK: 'הקישור כבר לא בתוקף. בקשו קישור חדש ופתחו אותו באותו דפדפן.',
  PASSWORD_SAME: 'זו הסיסמה הקודמת. בחרו סיסמה אחרת.', PASSWORD_WEAK: 'הסיסמה חלשה מדי. בחרו סיסמה ארוכה יותר, עם אותיות ומספרים.',
  SLUG_TAKEN: 'הכתובת הזאת כבר תפוסה. בחרו כתובת אחרת.',
  INVITE_UNAVAILABLE: 'ההזמנה פגה, בוטלה או נשלחה למייל אחר. בקשו מהמארגנים הזמנה חדשה.',
  SLUG_LOCKED: 'אי אפשר לשנות את הכתובת אחרי שהקמפיין יצא לדרך.',
  CAMPAIGN_LOCKED: 'את ההגדרה הזאת קובעים לפני שהקמפיין יוצא לדרך. עכשיו כבר אי אפשר לשנות אותה.',
  PAYMENT_REQUIRED: 'בחינם אפשר להפעיל קמפיין אחד. כדי להפעיל עוד אחד בוחרים חבילה. מה שבניתם נשאר שמור.',
  PROFILE_MOVED: 'הפרופיל הזה כבר לא פעיל במכשיר הזה. אולי נכנסתם איתו ממכשיר אחר, או שהמארגנים הסירו אותו. כדי להמשיך מכאן, היכנסו שוב עם קוד השחזור האחרון שקיבלתם.', // recovered on another device, or removed by the organisers
  CAPACITY_FULL: 'הקמפיין מלא. אפשר לבקש מהמארגנים להרחיב את המסלול.',
  DAILY_LIMIT_REACHED: 'הגעתם למכסה היומית של המשימה הזאת. מחר אפשר שוב!',
  CAMPAIGN_NOT_ACTIVE: 'הקמפיין לא פעיל כרגע, אז אי אפשר לדווח.',
  RUN_OVER: 'הקמפיין הסתיים. אי אפשר לקבל או לתת עוד נקודות, כרטיסים או תיבות.',
  BOX_DAILY_LIMIT: 'חילקת היום את כל 20 התיבות שלך. מחר אפשר שוב.',
  CAMPAIGN_NOT_JOINABLE: 'אי אפשר להצטרף לקמפיין הזה כרגע.',
  CHALLENGE_REQUIRED: 'צריך לסמן את בדיקת האבטחה הקצרה לפני ההצטרפות.',
  // R73 tehillim / R74 wheel (server codes from campaign-extras and checks before sending)
  INVALID_CHAPTER: 'מספר פרק לא תקין. בחרו פרקים בין א׳ לק״נ, כל פרק פעם אחת.',
  INVALID_WHEEL: 'בגלגל צריך 2 עד 12 משבצות, בכל אחת עד 14 תווים ו-0 עד 100 נקודות.',
  TAKEN: 'חלק מהפרקים כבר נלקחו עכשיו על ידי מישהו אחר. בחרו פרקים אחרים.',
  TOO_MANY_PENDING: 'כבר יש לך 3 בקשות שמחכות לאישור. חכו שהמנהל יאשר אותן.',
  OFF: 'האפשרות הזו כבויה כרגע בקמפיין.',
  STAFF_TICKETS_OFF: 'מנהל הקמפיין עוד לא איפשר למורים ולמדריכים לתת כרטיסים.', DAILY_GIVE_LIMIT: 'נתת היום את כל 30 הכרטיסים שלך. מחר אפשר שוב.', STUDENT_DAY_LIMIT: 'כבר נתת היום למשתתף הזה 5 כרטיסים. מחר אפשר שוב.', VIEW_REASON: 'כתבו בקצרה למה נכנסים (5 תווים לפחות). זה נרשם ביומן.', INVALID_STAFF_GRANT: 'בוחרים 1 עד 5 כרטיסים וכותבים בקצרה על מה.', RAFFLE_REFUSED: 'אי אפשר להגריל עכשיו. בדקו שהיום של ההגרלה נגמר, שכל ההגרלות היומיות שלפניה כבר נעשו, ושאין דיווחים שמחכים לאישור.', RAFFLE_BAD_ANSWER: 'לא קיבלנו אישור על ההגרלה. רעננו ונסו שוב.', GRANT_LIMIT: 'אפשר לתת למשתתף עד 1,000 כרטיסים מהמנהל בסך הכול.', REQUEST_REUSED: 'הבקשה הזאת כבר נשלחה עם פרטים אחרים. נסו שוב.', RUN_CLOSED: 'הקמפיין כבר לא פעיל, אי אפשר לתת כרטיסים.', INVALID_GRANT: 'כמה כרטיסים (1 עד 100) ולמה (עד 120 תווים) חייבים להיות מלאים.',
  IDEMPOTENCY_CONFLICT: 'הפעולה כבר נשלחה עם פרטים אחרים. רעננו את העמוד ובדקו את המצב.',
  REPORT_UNCONFIRMED: 'יש דיווח של פרופיל אחר שעוד לא ברור אם נקלט. לחצו "נסו שוב", ואז אפשר להמשיך.',
  IMAGE_TOO_LARGE: 'התמונה גדולה מדי גם אחרי כיווץ. נסו תמונה קטנה יותר.',
  BUYER_NAME: 'כתבו שם פרטי ושם משפחה לקבלה (עד 100 תווים).',
  BUYER_PHONE: 'מספר הטלפון לא תקין. כתבו נייד ישראלי, למשל 050-1234567.',
  PLAN_NOT_FOR_SALE: 'את המסלול הזה לא קונים כאן. במסלול הארגוני מדברים איתנו.',
  CHECKOUT_CONFLICT: 'כבר יש לקמפיין הזה תשלום פתוח במסלול אחר. סיימו אותו או חכו כמה דקות ונסו שוב.',
  RAFFLE_DATES: 'יש בקמפיין הגרלה שאושרה, ולכן התאריכים שלו קבועים ואי אפשר לשנות אותם.',
  REFUND_DUE: 'החבילה הזאת כבר לא מתאימה לקמפיין. כתבו לנו בוואטסאפ ונחזיר את התשלום.',
  START_DATE: 'הקמפיין מתוכנן לתאריך מאוחר יותר. כדי להפעיל אותו עכשיו, שנו את מועד ההתחלה להיום.',
  EXTEND_NOT_NOW: 'אי אפשר להאריך לתאריך הזה. רעננו את הדף ובדקו עד מתי החבילה בתוקף.',
  PAID_WINDOW_CLOSED: 'החבילה ששולמה עוד לא הופעלה. רעננו את הדף, ואם זה חוזר, כתבו לנו ונסדר את זה.',
  CHECKOUT_INVALID: 'אי אפשר לרכוש את המסלול הזה לקמפיין במצב הנוכחי. רעננו את העמוד ובדקו את המצב.',
  INVALID_IMAGE: 'לא הצלחנו לקרוא את התמונה. נסו קובץ JPG, PNG או WebP.',
  INVALID_GOAL: 'היעד צריך להיות מספר שלם של נקודות, לפחות 1.',
  DOUBLE_HOUR_NOT_NOW: 'אי אפשר להפעיל שעת כפל עכשיו: יש כבר שעה פתוחה, הקמפיין לא פעיל, נשארו פחות מ־5 דקות, או שנוצלו כל 5 הפעמים.',
  INVALID_ADJUSTMENT: 'צריך מספר נקודות (עד 5,000) וסיבה של לפחות 5 תווים.',
  PERSONAL_GOAL_OFF: 'המארגנים כיבו את היעד האישי בקמפיין הזה.',
  // ---- ws-participant (R59 / photo proof) ----
  MISSION_LOCKED: 'המשימה הזאת עוד נעולה: קודם צריך לסיים את המשימה שלפניה.',
  MISSION_COMPLETE: 'המשימה הזאת כבר הושלמה.',
  MISSION_UNAVAILABLE: 'המשימה הזאת נפתחת רק למי שפתח את קופסת ההפתעה שלה.',
  PROOF_REQUIRED: 'במשימה הזאת צריך לצרף תמונה.',
  NOT_FOUND: 'לא מצאנו את זה. ייתכן שכבר נמחק.',
  DRAFT_LIMIT: 'יש כבר 30 טיוטות בחשבון. מחקו או הפעילו אחת, ואז פתחו קמפיין חדש.',
  // studio
  LIMIT_OR_CONFLICT: 'לא נשמר: העיצוב השתנה בחלון אחר, או שנגמר המקום לעיצובים (עד 20 עיצובים בקמפיין). פתחו אותו מחדש מהרשימה.',
  MESSAGE_UNAVAILABLE: 'הסוג הזה לא זמין בשלב הנוכחי של הקמפיין.',
  STUDIO_INVALID_DESIGN: 'יש בעיצוב משהו שאי אפשר לשמור (למשל תמונה גדולה מדי). בדקו ונסו שוב.',
  STUDIO_INVALID_SAVE: 'צריך שם לעיצוב (עד 100 תווים).',
  STUDIO_NOT_FOUND: 'העיצוב לא נמצא. אולי הוא נמחק בחלון אחר.',
  STUDIO_DEMO_STORAGE_FULL: 'אין מקום בדפדפן לשמור עוד עיצובים בהדגמה. מחקו עיצוב ישן ונסו שוב.',
  REQUEST_TOO_LARGE: 'העיצוב כבד מדי לשמירה. נסו תמונת רקע או לוגו קטנים יותר.',
  // R54 modules (same texts as moduleErrorText in src/components/campaign/modules.tsx)
  INVALID_FLASH_WINDOW: 'חלון הזמן לא תקין: הסיום צריך להיות בעתיד, אחרי ההתחלה, ועד 7 ימים.',
  INVALID_QUIZ: 'החידון לא תקין: 2 עד 6 תשובות שונות, עד 80 תווים, ותשובה נכונה אחת מסומנת.',
  VERSION_CONFLICT: 'המשימה השתנתה בינתיים (אולי בחלון אחר). רעננו את הדף ונסו שוב.',
  CONFLICT: 'כבר ענו על החידון הזה, ולכן אי אפשר לשנות אותו.',
  QUIZ_LOCKED: 'כבר ענו על החידון הזה, ולכן אי אפשר לשנות אותו.',
  LINK_NOT_ALLOWED: 'בכללי הקמפיין אי אפשר לכתוב קישור או כתובת מייל. מחקו אותם ושמרו שוב.',
  LEVELS_SAME: 'לשתי דרגות יש אותו מספר נקודות. תנו לכל דרגה מספר אחר.',
  INVALID_INPUT: 'הפרטים לא תקינים. בדקו ונסו שוב.',
  RATE_LIMITED: 'יותר מדי בקשות ברגע. חכו רגע ונסו שוב.',
  // ---- ws-ops (R58 analytics / automations / organization / transfer) ----
  OPS_NOT_FOUND: 'לא נמצא. אולי זה נמחק בחלון אחר. רעננו את הדף.',
  OPS_LIMIT: 'הגעתם למגבלה (עד 30 אוטומציות בקמפיין, עד 10 יעדים משותפים).',
  OPS_CONFLICT: 'זה לא אפשרי כרגע: יש כבר פעולה פתוחה, או שהקמפיין לא מתאים לזה (למשל קמפיין חינמי או תשלום פתוח לא עוברים בעלות).',
  OPS_VERSION_CONFLICT: 'זה השתנה בינתיים בחלון אחר. רעננו את הדף ונסו שוב.',
  OPS_INVALID_ACK: 'משהו לא הגיע כמו שצריך, ולכן לא הצגנו אותו. נסו שוב בעוד רגע.',
  DEMO_SINGLE_ACCOUNT: 'בהדגמה יש חשבון אחד, אז אפשר להכין העברת בעלות ולבטל אותה, אבל לא להשלים אותה.',
  // ---- ws-commerce (R60) ----
  CANCEL_TOO_SOON: 'אפשר לבטל הזמנה שלא שולמה רק 15 דקות אחרי שנפתחה, כדי לא לבטל תשלום שעוד מתבצע. נסו שוב עוד כמה דקות.',
  PENDING_ORDER: 'יש לקמפיין הזה הזמנה פתוחה שעוד לא שולמה, ולכן המחיר שלה כבר נקבע. בטלו אותה בעמוד הרכישות ואז נסו שוב.',
  REQUEST_LIMIT: 'יש לכם כבר 5 בקשות פתוחות (או 10 ביממה האחרונה). נענה עליהן ואז אפשר לפתוח עוד.',
  REQUEST_MESSAGE: 'כתבו כמה מילים על הבקשה (10 עד 1000 תווים).',
  REQUEST_CONFLICT: 'הבקשה הזאת כבר נשלחה עם פרטים אחרים. רעננו את העמוד ובדקו.',
  COUPON_LIMIT: 'יותר מדי ניסיונות של קודים בשעה האחרונה. נסו שוב מאוחר יותר.',
  NO_AGREEMENT: 'אין לארגון הסכם פעיל.',
  AGREEMENT_QUOTA: 'ניצלתם את כל הקמפיינים שבהסכם הארגון. דברו איתנו להרחבה.',
  REAUTH_REQUIRED: 'לפעולה הזאת צריך לאמת שוב את הקוד מאפליקציית האימות.',
  MFA_REQUIRED: 'הגדרתם אימות דו-שלבי לחשבון הזה. צריך להקליד את הקוד.',
  ALREADY_RESOLVED: 'התשלום הזה כבר טופל.',
  REPLY_REQUIRED: 'כדי לסגור בקשה צריך לכתוב תשובה ללקוח.',
  COUPON_CODE: 'קוד הטבה: 6 עד 24 אותיות באנגלית או ספרות, וקוד שעוד לא קיים.',
  PRICE_RANGE: 'מחיר צריך להיות לפחות ₪1.',
  DEMO_ONLY_ONE_ORG: 'בהדגמה יש ארגון אחד, ולכן הסכמי ארגון לא עובדים בה.',
}
const UNAVAILABLE: Record<string, string> = {
  CHECKOUT_NOT_ACCEPTED: 'התשלום המקוון עוד לא פתוח. אפשר להתחיל במסלול החינמי, או לפנות אלינו לשדרוג.',
  CHECKOUT_BAD_ANSWER: 'לא קיבלנו מחברת הסליקה קישור תקין לתשלום. לא חויבתם. נסו שוב בעוד כמה דקות.',
  PAY_LIVE_ONLY: 'בדיקת מצב תשלום עובדת רק בקמפיין אמיתי.',
  PAID_ACTIVATION_NOT_ACCEPTED: 'הפעלה במסלול בתשלום עוד לא פתוחה. אפשר להפעיל במסלול החינמי.',
  ENROLLMENT_NOT_CONFIGURED: 'ההצטרפות לקמפיין עוד לא פתוחה.',
  FEATURE_NOT_IN_SERVER: 'האפשרות הזאת עוד לא זמינה בקמפיינים אמיתיים.',
  FEATURE_NOT_ACCEPTED: 'האפשרות הזאת עוד בבדיקה ולא פתוחה.',
  SNAPSHOT_UNAVAILABLE: 'הנתונים הציבוריים יתעדכנו בעוד כמה דקות.',
  CONTROL_LIVE_ONLY: 'ממשק המפעיל עובד רק מול השרת האמיתי, לא בהדגמה.',
  DEMO_TEAM: 'בקמפיין לדוגמה אי אפשר להצטרף לצוות. בקמפיין אמיתי זה עובד מהקישור שקיבלתם.',
  RESULTS_NOT_ACCEPTED: 'אישור התוצאות עוד לא פתוח.',
  MEDIA_NOT_ACCEPTED: 'העלאת תמונות לקמפיין אמיתי עוד לא פתוחה. השאר נשמר כרגיל.',
  DOUBLE_HOUR_NOT_CONNECTED: 'שעת כפל עוד לא פתוחה.',
  PERSONAL_GOAL_NOT_CONNECTED: 'שמירת היעד האישי עוד לא פתוחה.',
  STUDIO_NEWER_FORMAT: 'העיצוב הזה נשמר בעורך הישן בפורמט חדש יותר, ואי אפשר לפתוח אותו כאן.',
  STUDIO_INVALID_ANSWER: 'משהו לא הגיע כמו שצריך, ולכן לא הצגנו אותו. נסו שוב בעוד רגע.',
  STATE_CHANGE_NOT_SUPPORTED: 'סיום ידני של קמפיין עוד לא פתוח. הקמפיין יסתיים לבד בזמן שנקבע.',
  MODULE_NOT_CONNECTED: 'האפשרות הזאת עוד לא פתוחה.',
  MEDIA_OFF: 'שידור קול עוד לא הופעל. החידון עובד גם בלי.', MEDIA_DEMO: 'בהדגמה הקול לא משודר. בקמפיין אמיתי המשתתפים ישמעו אותך.',
  // ---- ws-commerce (R60) ----
  COMMERCE_NOT_ACCEPTED: 'עמוד הרכישות עוד לא פתוח. לכל שאלה על תשלום כתבו לנו בוואטסאפ.',
  ADMIN_NOT_ACCEPTED: 'ממשק הניהול המורחב עוד לא פתוח בשרת הזה.',
  COMMERCE_BAD_ANSWER: 'משהו לא הגיע כמו שצריך, ולכן לא הצגנו אותו. נסו שוב בעוד רגע.',
}

/** A report's reason: a stable server code becomes its Hebrew text; free text (an organiser's note) is kept. */
export function reasonText(reason?: string): string | undefined {
  if (!reason) return undefined
  return /^[A-Z][A-Z0-9_]+$/.test(reason) ? errorText(new RejectedError(reason)) : reason
}

// ---- ws-generator (R57 plan / templates / duplication) ----
Object.assign(REJECTED, {
  FORBIDDEN: 'אין הרשאה לפעולה הזאת. רק בעלי הקמפיין יכולים.',
  MODULE_LOCKED: 'האפשרות הזאת עוד לא זמינה בקמפיין הזה.',
  TEMPLATE_LIMIT: 'אפשר לשמור עד 50 תבניות. מחקו תבנית ישנה ונסו שוב.',
  CAMPAIGN_CANNOT_BE_TEMPLATE: 'אי אפשר לשמור את הקמפיין כתבנית: יש בו טקסט עם קישור או כתובת מייל. ערכו ונסו שוב.',
  INVALID_START: 'תאריך ההתחלה צריך להיות מהיום והלאה.',
  INVALID_ACK: 'לא קיבלנו אישור שהפעולה נשמרה. רעננו את הדף ובדקו.',
  INVALID_REDIRECT: 'כתובת החזרה של החיבור לא בטוחה, ולכן לא המשכנו. בטלו וחברו מחדש מתוך Claude.', // ws-mcp
})

/** C3: the title of a screen that could not load. A connection or server problem is not "no access". null: an access refusal. */
export function loadFailTitle(e: unknown): string | null {
  if (e instanceof NetworkError) return 'אין חיבור'
  if (e instanceof UncertainError) return 'לא הצלחנו לטעון את המסך'
  return null
}

export function errorText(e: unknown): string {
  if (e instanceof UncertainError) return 'לא בטוח שהפעולה נקלטה. בדקו את החיבור ונסו שוב. זה בטוח: היא לא תיספר פעמיים.'
  if (e instanceof NetworkError) return 'אין חיבור כרגע. נסו שוב בעוד רגע.'
  if (e instanceof ForbiddenError) return 'אין הרשאה לפעולה הזאת. אולי צריך להתחבר מחדש.'
  if (e instanceof UnavailableError) return e.code.startsWith('FIELD_NOT_CONNECTED') ? 'חלק מהשינויים עוד לא נשמרים בקמפיין אמיתי, ולכן לא שמרנו כלום. שנו רק את השדות הנתמכים.' : UNAVAILABLE[e.code] ?? 'האפשרות הזאת עוד לא זמינה.'
  if (e instanceof RateLimitedError) return rateLimitedText(e.retryAfterSeconds) // ws-infra (R62)
  if (e instanceof RejectedError) return REJECTED[e.code] ?? 'הפעולה לא אושרה. בדקו את הפרטים ונסו שוב.'
  return 'משהו השתבש. נסו שוב.'
}

/** One line for the outcome of approving/rejecting reports (per item, never "all done" when some were not). */
export function decideText(r: { done: string[]; retry: string[]; skipped: string[] }, decision: 'approved' | 'rejected'): { text: string; tone: 'ok' | 'info' | 'err' } {
  const n = r.done.length, verb = decision === 'approved' ? 'אושר' : 'נדחה', verbs = decision === 'approved' ? 'אושרו' : 'נדחו'
  const head = n === 0 ? '' : n === 1 ? `דיווח אחד ${verb}.` : `${n} דיווחים ${verbs}.`
  const parts = [head]
  if (r.skipped.length) parts.push(r.skipped.length === 1 ? 'דיווח אחד כבר טופל או שאין הרשאה אליו.' : `${r.skipped.length} כבר טופלו או שאין הרשאה אליהם.`)
  if (r.retry.length) parts.push(r.retry.length === 1 ? 'דיווח אחד לא הושלם, נסו שוב.' : `${r.retry.length} לא הושלמו, נסו שוב.`)
  return { text: parts.filter(Boolean).join(' '), tone: r.retry.length ? 'err' : r.skipped.length ? 'info' : 'ok' }
}

// ---- ws-infra (R62) ----
/** "Too many requests" with the wait the server gave (Retry-After). Nothing was saved, so trying again later is safe. */
export function rateLimitedText(seconds: number): string {
  if (!seconds || seconds <= 0) return REJECTED.RATE_LIMITED
  const wait = seconds < 60
    ? (seconds <= 1 ? 'שנייה' : `${seconds} שניות`)
    : ((m) => (m === 1 ? 'דקה' : m === 2 ? 'שתי דקות' : `${m} דקות`))(Math.ceil(seconds / 60))
  return `יותר מדי ניסיונות בזמן קצר. שום דבר לא נשמר, ואפשר לנסות שוב בעוד ${wait}.`
}

// ---- ws-schools (R63: teacher marking, bonus, roster import, class claim) ----
const SCHOOLS: Record<string, string> = {
  BONUS_STUDENT_CAP: 'הגעתם למקסימום הצ\'ופרים היומי לתלמיד הזה.',
  BONUS_TEACHER_CAP: 'הגעתם למקסימום הצ\'ופרים שלכם להיום.',
  ROSTER_CAPACITY: 'אין מספיק מקומות בחבילה לכל התלמידים החדשים. שדרגו את החבילה או ייבאו פחות תלמידים.',
  CLASSES_OFF: 'כדי לייבא כיתות צריך להפעיל קבוצות בקמפיין (הגדרות › תחרות בין קבוצות).',
  TOO_MANY_CLASSES: 'עד 100 כיתות בקמפיין אחד.',
  ROSTER_DUPLICATE: 'יש בקובץ אותו תלמיד פעמיים. תקנו ונסו שוב.',
  ROSTER_ROW: 'שורה בקובץ לא תקינה. בדקו את התצוגה המקדימה.',
  ROSTER_FIELDS: 'נשלחו שדות שאינם שם וכיתה. לא יובא כלום.',
  TEACHER_NEEDS_CLASS_REVIEW: 'מורה צריכה להיות חברת צוות של כיתה אחת עם הרשאת אישור דיווחים.',
  PROOF_NEEDS_SELF: 'משימה שמחייבת תמונה יכולה להיות רק בדיווח של התלמידים.',
  ALREADY_CLAIMED: 'הפרופיל הזה כבר נכנס ממכשיר אחר. אם זה אתם, בקשו מהמורה כרטיס כניסה אישי.',
  CLAIM_NOT_STARTED: 'הקמפיין עוד לא התחיל. אפשר להיכנס מהרגע שהוא מתחיל.',
  UNDO_CLOSED: 'עבר הזמן לביטול. אפשר לבקש מהנהלת בית הספר תיקון נקודות.',
  CAMPAIGN_NOT_ACTIVE: 'הקמפיין לא פעיל כרגע, ולכן אי אפשר לסמן.',
  REQUEST_REUSED: 'הבקשה כבר נשלחה עם פרטים אחרים. רעננו ונסו שוב.',
  CHALLENGE_REQUIRED: 'צריך לאשר שאתם לא רובוט.',
  DEMO_NO_TEAM: 'בהדגמה אין צוות אמיתי. בקמפיין אמיתי מזמינים מורה מהלשונית "משתתפים וקבוצות".',
  INVALID: 'הפרטים לא תקינים.',
}
for (const [k, v] of Object.entries(SCHOOLS)) if (!(k in REJECTED)) REJECTED[k] = v

// ---- ws-city (R67: city campaigns) ----
const CITY: Record<string, string> = {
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
}
for (const [k, v] of Object.entries(CITY)) if (!(k in REJECTED)) REJECTED[k] = v

/** A thrown message only when it is one of our Hebrew texts; anything else (a browser's or a library's English error) gets the fallback. */
export function hebrewOr(e: unknown, fallback: string): string {
  const m = e instanceof Error || e instanceof DOMException ? e.message : ''
  return m && /[\u0590-\u05FF]/.test(m) ? m : fallback
}
