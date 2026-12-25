/** Ready quizzes the owner can start from (original questions, written for GiveMitz). */
import { DEFAULT_SETTINGS, type Question, type Quiz, type QuizSettings } from './engine'

const opts = (...t: string[]) => t.map((text, i) => ({ id: `o${i + 1}`, text }))
export const Q = (id: string, text: string, options: string[], correct: number, extra: Partial<Question> = {}): Question =>
  ({ id, kind: 'single', text, options: opts(...options), correct: [`o${correct}`], timeSec: 20, points: 'standard', ...extra })
export const TF = (id: string, text: string, isTrue: boolean, extra: Partial<Question> = {}): Question =>
  ({ id, kind: 'truefalse', text, options: opts('נכון', 'לא נכון'), correct: [isTrue ? 'o1' : 'o2'], timeSec: 15, points: 'standard', ...extra })

export type Sample = Omit<Quiz, 'id' | 'campaignId' | 'version' | 'updatedAt'>
export const S = (s: Partial<QuizSettings> = {}): QuizSettings => ({ ...DEFAULT_SETTINGS, ...s, campaign: { ...DEFAULT_SETTINGS.campaign, ...(s.campaign ?? {}) } })

export const SAMPLE_QUIZ: Sample = {
  title: 'חידון חנוכה', description: 'שבע שאלות קלילות על החג, לכל המשפחה.', coverEmoji: '🕎', scheduledAt: null, settings: S({ theme: 'holiday' }),
  questions: [
    Q('h1', 'כמה נרות מדליקים בסך הכול בשמונת ימי חנוכה (בלי השמש)?', ['36', '44', '8', '28'], 1, { emoji: '🕯️', explanation: '\u2066 1+2+3+...+8 = 36 \u2069. עם השמש: 44.' }),
    Q('h2', 'מה כתוב על סביבון בארץ ישראל?', ['נס גדול היה שם', 'נס גדול היה פה', 'נס קטן היה פה', 'נר גדול היה פה'], 2, { emoji: '🎲', explanation: 'בארץ ישראל: נ ג ה פ. בחוץ לארץ: נ ג ה ש.' }),
    TF('h3', 'מדליקים את נרות החנוכה משמאל לימין, את החדש ביותר קודם.', true, { emoji: '🕎', explanation: 'מוסיפים נרות מימין לשמאל, ומדליקים מהנר החדש (השמאלי).' }),
    Q('h4', 'מי עמד בראש המרד נגד היוונים?', ['שאול המלך', 'יהודה המכבי', 'שמשון', 'דוד המלך'], 2, { emoji: '🛡️' }),
    Q('h5', 'איזה מאכל מטגנים בשמן בחנוכה, לזכר נס פך השמן?', ['סופגניות', 'חלה', 'מצה', 'קוגל'], 1, { emoji: '🍩', explanation: 'לזכר נס פך השמן: לביבות וסופגניות.' }),
    { ...Q('h6', 'כמה ימים דלק פך השמן?', ['יום אחד', 'שלושה', 'שבעה', 'שמונה'], 4, { emoji: '✨' }), points: 'double' },
    TF('h7', 'בחנוכה אומרים הלל שלם בכל שמונת הימים.', true, { emoji: '🎶' }),
  ],
}

export const SAMPLES: { id: string; label: string; quiz: Sample }[] = [
  { id: 'hanukkah', label: '🕎 חנוכה', quiz: SAMPLE_QUIZ },
  {
    id: 'israel', label: '🇮🇱 ארץ ישראל', quiz: {
      title: 'מכירים את הארץ?', description: 'שאלות על ערים, נופים והיסטוריה.', coverEmoji: '🗺️', scheduledAt: null, settings: S({ theme: 'adventure' }),
      questions: [
        Q('i1', 'מהי הנקודה הנמוכה ביותר ביבשה בעולם?', ['הכנרת', 'ים המלח', 'מכתש רמון', 'אילת'], 2, { emoji: '🌊' }),
        Q('i2', 'איזה הר הוא הגבוה ביותר בשטח ישראל?', ['הר מירון', 'הר תבור', 'הר חרמון', 'הר הכרמל'], 3, { emoji: '🏔️' }),
        TF('i3', 'נהר הירדן זורם לתוך ים המלח.', true, { emoji: '🏞️' }),
        Q('i4', 'באיזו עיר נמצא הכותל המערבי?', ['צפת', 'חברון', 'ירושלים', 'טבריה'], 3, { emoji: '🧱' }),
        Q('i5', 'איזו עיר נקראת "עיר המקובלים"?', ['צפת', 'טבריה', 'בני ברק', 'עכו'], 1, { emoji: '🏙️' }),
      ],
    },
  },
  {
    id: 'general', label: '🧠 ידע כללי', quiz: {
      title: 'חידון ידע כללי', description: 'חימום מהיר לכל הגילאים.', coverEmoji: '🧠', scheduledAt: null, settings: S({ theme: 'classic' }),
      questions: [
        Q('g1', 'כמה רגליים יש לעכביש?', ['6', '8', '10', '12'], 2, { emoji: '🕷️' }),
        Q('g2', 'מה הכוכב הקרוב ביותר לכדור הארץ?', ['הירח', 'מאדים', 'השמש', 'נוגה'], 3, { emoji: '☀️', explanation: 'השמש היא כוכב. הירח ונוגה אינם כוכבים.' }),
        TF('g3', 'מים רותחים ב-100 מעלות צלזיוס בגובה פני הים.', true, { emoji: '💧' }),
        { id: 'g4', kind: 'multi', text: 'אילו מהם הם יונקים? (כמה תשובות)', options: opts('לווייתן', 'כריש', 'עטלף', 'צב'), correct: ['o1', 'o3'], timeSec: 25, points: 'standard', emoji: '🐋' },
        Q('g5', 'כמה דקות יש ביום?', ['1,440', '3,600', '864', '1,200'], 1, { emoji: '⏰' }),
      ],
    },
  },
]
