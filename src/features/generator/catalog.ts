/**
 * Content catalogs for the template/rules provider: tasks per topic, group names, levels, palettes, quiz questions.
 * Written for youth movements, schools and yeshivot: respectful, accurate, age-appropriate Hebrew.
 * Points are suggestions the manager edits; the server's scoring engine is the only one that counts.
 */
import type { Color, Level, TaskKind, TemplateId } from '../../domain/app'
import type { StudioTheme } from '../../domain/studio'
import type { Audience, BlueprintTask, Occasion, Palette, Topic } from './types'

export type CatalogTask = Omit<BlueprintTask, 'key'> & { forAges?: Audience[]; notFor?: Audience[] }

const T = (kind: TaskKind, title: string, points: number, repeat: BlueprintTask['repeat'], approval: BlueprintTask['approval'], extra: Partial<CatalogTask> = {}): CatalogTask =>
  ({ kind, title, points, repeat, approval, ...(repeat === 'daily' ? { dailyLimit: extra.dailyLimit ?? 1 } : {}), ...extra })

export const TOPIC_TASKS: Record<Topic, CatalogTask[]> = {
  torah: [
    T('torah', 'חצי שעה לימוד תורה', 20, 'daily', 'auto', { dailyLimit: 2, description: 'לימוד עצמי, שיעור או חברותא', notFor: ['kids'] }),
    T('torah', 'לימוד פרשת השבוע עם ההורים', 15, 'daily', 'auto', { forAges: ['kids', 'family'], description: 'סיפור או רעיון מהפרשה, בבית' }),
    T('torah', 'לימוד בחברותא', 30, 'daily', 'manual', { notFor: ['kids'], description: 'לימוד בזוג, לפחות 20 דקות' }),
    T('torah', 'משנה או הלכה יומית', 10, 'daily', 'auto', { description: 'משנה אחת או הלכה אחת ביום' }),
    T('event', 'השתתפות בשיעור', 25, 'unlimited', 'manual', { description: 'שיעור בסניף, בבית הכנסת או בבית הספר' }),
  ],
  prayer: [
    T('custom', 'תפילת שחרית', 15, 'daily', 'auto', { notFor: ['kids'], description: 'תפילה בכוונה, ביחידות או בציבור' }),
    T('custom', 'תפילה בבוקר', 10, 'daily', 'auto', { forAges: ['kids'], description: 'מודה אני, שמע ישראל או תפילה קצרה' }),
    T('custom', 'תפילה בציבור', 25, 'daily', 'manual', { forAges: ['teens', 'adults'], description: 'תפילה במניין או בתפילת הסניף' }),
    T('custom', 'ברכת המזון בכוונה', 10, 'daily', 'auto', { dailyLimit: 2 }),
    T('custom', 'תפילה לשלום מישהו אחר', 10, 'daily', 'auto', { description: 'תפילה קצרה בשביל חבר, חייל או חולה' }),
  ],
  'good-deeds': [
    T('good-deed', 'מעשה טוב בבית', 10, 'daily', 'auto', { dailyLimit: 3, description: 'עזרה בבית, סידור, הכנה לשבת' }),
    T('good-deed', 'עזרה לחבר', 15, 'daily', 'auto', { dailyLimit: 2 }),
    T('good-deed', 'מילה טובה למישהו', 5, 'daily', 'auto', { dailyLimit: 5, description: 'מחמאה, תודה או חיוך' }),
    T('good-deed', 'לשמח מישהו שלא ציפה', 20, 'daily', 'manual', { description: 'ספרו בקצרה מה עשיתם' }),
  ],
  chesed: [
    T('good-deed', 'ביקור או שיחה עם קשיש או בודד', 30, 'unlimited', 'manual'),
    T('good-deed', 'עזרה לשכנים', 20, 'daily', 'manual'),
    T('volunteer', 'איסוף וחלוקת מזון או ציוד', 30, 'unlimited', 'manual'),
  ],
  tehillim: [
    T('tehillim', 'פרק תהילים', 5, 'unlimited', 'auto', { description: 'כל פרק נספר. אפשר לדווח כמה פרקים אמרתם.' }),
    T('tehillim', 'תהילים יומי (לפי ימי החודש)', 20, 'daily', 'auto'),
    T('tehillim', 'ספר תהילים שלם', 150, 'daily', 'manual', { notFor: ['kids'], description: 'סיום ספר שלם ביום אחד' }),
  ],
  reading: [
    T('custom', 'עשרים דקות קריאה', 10, 'daily', 'auto', { dailyLimit: 3, description: 'ספר, עיתון ילדים או ספר קודש' }),
    T('custom', 'סיום ספר', 50, 'unlimited', 'manual', { description: 'כתבו את שם הספר' }),
    T('custom', 'המלצה על ספר לחבר', 15, 'daily', 'manual'),
  ],
  volunteering: [
    T('volunteer', 'שעת התנדבות', 40, 'unlimited', 'manual', { description: 'בעמותה, בבית אבות, בגן או בקהילה' }),
    T('volunteer', 'השתתפות במבצע התנדבות של הסניף', 50, 'unlimited', 'manual'),
    T('good-deed', 'גיוס חבר להתנדבות', 30, 'unlimited', 'manual'),
  ],
  'shmirat-halashon': [
    T('custom', 'שעה של שמירת הלשון', 20, 'daily', 'auto', { dailyLimit: 2, description: 'שעה בלי לשון הרע ובלי רכילות' }),
    T('custom', 'לימוד הלכה בשמירת הלשון', 10, 'daily', 'auto'),
  ],
  'kibud-horim': [
    T('good-deed', 'כיבוד הורים', 15, 'daily', 'auto', { dailyLimit: 2, description: 'עזרה, הקשבה, מילה טובה להורים' }),
    T('good-deed', 'הפתעה קטנה להורים', 25, 'once', 'manual'),
  ],
  holiday: [],
  // ---- ws-schools: remote learning, trust based (no Zoom connection). The organiser chooses per task who reports it:
  // the students, the teacher (she marks her class), or both (dashboard › משתתפים וקבוצות › בית ספר).
  'remote-learning': [
    T('event', 'נכנסתי לשיעור בזום', 10, 'daily', 'auto', { dailyLimit: 1, description: 'נכנסתי לשיעור המקוון בזמן. אפשר שהמורה תסמן במקום התלמידים.', topic: 'remote-learning' }),
    T('custom', 'הגשתי מטלה', 15, 'daily', 'auto', { dailyLimit: 1, description: 'הגשתי את המטלה של היום', topic: 'remote-learning' }),
    T('custom', 'השתתפתי בשיעור (המורה מסמנת)', 10, 'daily', 'auto', { dailyLimit: 1, description: 'המורה מסמנת מי השתתף בשיעור', topic: 'remote-learning' }),
    T('custom', 'שאלתי שאלה טובה בשיעור', 5, 'daily', 'auto', { dailyLimit: 2, topic: 'remote-learning' }),
  ],
}

/** Tasks that belong to an occasion (added before topic tasks). */
export const OCCASION_TASKS: Partial<Record<Occasion, CatalogTask[]>> = {
  hanukkah: [
    T('custom', 'הדלקת נרות עם המשפחה', 15, 'daily', 'auto', { description: 'הדלקה, ברכות ושירי חנוכה' }),
    T('torah', 'לימוד הלכה או סיפור של חנוכה', 15, 'daily', 'auto'),
    T('good-deed', 'לשמח מישהו בחנוכה', 20, 'daily', 'manual', { description: 'ביקור, מתנה קטנה או הזמנה להדלקה' }),
  ],
  purim: [
    T('custom', 'שמיעת קריאת המגילה', 30, 'daily', 'manual', { description: 'בערב ובבוקר' }),
    T('good-deed', 'משלוח מנות לחבר חדש', 25, 'unlimited', 'manual'),
    T('volunteer', 'הכנת משלוחי מנות לנזקקים', 40, 'unlimited', 'manual'),
    T('torah', 'לימוד הלכות פורים', 15, 'daily', 'auto'),
  ],
  pesach: [
    T('good-deed', 'עזרה בניקיון לפסח', 20, 'daily', 'auto', { dailyLimit: 2 }),
    T('torah', 'הכנת דבר תורה לליל הסדר', 40, 'once', 'manual'),
    T('volunteer', 'עזרה בחלוקת סלי חג', 40, 'unlimited', 'manual'),
  ],
  omer: [T('custom', 'ספירת העומר בברכה', 10, 'daily', 'auto'), T('good-deed', 'מידה טובה של היום', 15, 'daily', 'auto')],
  'lag-baomer': [T('good-deed', 'עזרה בהכנת המדורה של הסניף', 30, 'once', 'manual'), T('torah', 'סיפור על רבי שמעון בר יוחאי', 15, 'once', 'auto')],
  shavuot: [T('torah', 'לימוד בליל שבועות', 50, 'once', 'manual'), T('torah', 'לימוד מגילת רות', 20, 'once', 'auto')],
  elul: [T('custom', 'חשבון נפש קצר', 15, 'daily', 'auto'), T('custom', 'שמיעת שופר או אמירת סליחות', 20, 'daily', 'manual'), T('good-deed', 'בקשת סליחה ממישהו', 25, 'unlimited', 'manual')],
  tishrei: [T('good-deed', 'עזרה בבניית הסוכה', 30, 'once', 'manual'), T('custom', 'ארוחה או לימוד בסוכה', 15, 'daily', 'auto')],
  'tu-bishvat': [T('custom', 'ברכה על פרי חדש', 10, 'daily', 'auto'), T('volunteer', 'נטיעה או שמירה על הטבע', 40, 'once', 'manual')],
  summer: [T('good-deed', 'עזרה בבית בחופש', 10, 'daily', 'auto', { dailyLimit: 3 }), T('custom', 'עשרים דקות קריאה', 10, 'daily', 'auto', { dailyLimit: 2 }), T('torah', 'לימוד יומי בחופש', 20, 'daily', 'auto')],
  memorial: [
    T('torah', 'לימוד משניות לעילוי הנשמה', 20, 'unlimited', 'auto', { description: 'כל פרק משניות נספר' }),
    T('tehillim', 'פרק תהילים לעילוי הנשמה', 5, 'unlimited', 'auto'),
    T('good-deed', 'מעשה טוב לזכרו', 15, 'unlimited', 'auto', { description: 'מעשה טוב שמוקדש לזכר' }),
  ],
  sick: [
    T('tehillim', 'פרק תהילים לרפואה', 5, 'unlimited', 'auto'),
    T('custom', 'תפילה לרפואה שלמה', 10, 'daily', 'auto', { dailyLimit: 3 }),
    T('good-deed', 'מעשה טוב בזכות החולים', 15, 'unlimited', 'auto'),
  ],
  emergency: [
    T('tehillim', 'פרק תהילים לשלום החיילים והעם', 5, 'unlimited', 'auto'),
    T('volunteer', 'עזרה למשפחות מגויסים', 40, 'unlimited', 'manual', { description: 'בייביסיטר, קניות, ארוחה חמה' }),
    T('good-deed', 'מכתב או ציור לחיילים', 20, 'unlimited', 'manual'),
    T('good-deed', 'שיחה עם חבר שקשה לו', 15, 'unlimited', 'manual'),
  ],
  'good-deeds-day': [
    T('good-deed', 'מילה טובה או חיוך למישהו', 5, 'unlimited', 'auto'),
    T('good-deed', 'עזרה בבית', 10, 'unlimited', 'auto'),
    T('volunteer', 'ניקיון וסידור מקום ציבורי', 20, 'unlimited', 'manual'),
  ],
}

/** Group names by word and occasion. The 12 tribes for שבט (≤12), the Hasmoneans for a Hanukkah tribe campaign (≤6). */
const TRIBES = ['ראובן', 'שמעון', 'לוי', 'יהודה', 'יששכר', 'זבולון', 'דן', 'נפתלי', 'גד', 'אשר', 'יוסף', 'בנימין']
const HASMONEANS = ['מתתיהו', 'יהודה', 'שמעון', 'יוחנן', 'אלעזר', 'יונתן']
const LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳', 'ט׳', 'י׳', 'י״א', 'י״ב']
const NATURE = ['האש', 'המים', 'הרוח', 'האדמה', 'האור', 'הסלע', 'הגפן', 'הזית', 'התמר', 'הרימון', 'החיטה', 'השעורה']
export function groupNames(word: string, count: number, occasion: Occasion): string[] {
  const n = Math.max(2, Math.min(40, count))
  let base: string[]
  if (word === 'שבט') base = occasion === 'hanukkah' && n <= 6 ? HASMONEANS.map((x) => `שבט ${x}`) : n <= 12 ? TRIBES.map((x) => `שבט ${x}`) : []
  else if (word === 'כיתה') base = LETTERS.map((x) => `כיתה ${x}`)
  else if (word === 'משפחה') base = ['משפחה 1', 'משפחה 2', 'משפחה 3', 'משפחה 4', 'משפחה 5', 'משפחה 6']
  else if (word === 'חברותא') base = LETTERS.map((x) => `חברותא ${x}`)
  else base = NATURE.map((x) => `${word} ${x}`)
  const out = base.slice(0, n)
  for (let i = out.length; i < n; i++) out.push(`${word} ${i + 1}`)
  return out
}
export const COLOR_CYCLE: Color[] = ['spark', 'sky', 'coral', 'sun']

export interface OccasionMeta { label: string; nameIdea: string; theme: TemplateId; studio: StudioTheme; palette: Palette; emoji: string; goalLabel: string; competitive: boolean; tone: 'festive' | 'calm' | 'warm' | 'energetic'; defaultTopics: Topic[] }
export const OCCASIONS: Record<Occasion, OccasionMeta> = {
  none: { label: '', nameIdea: 'עושים טוב יחד', theme: 'branch', studio: 'youth', palette: { bg: '#1E3A8A', accent: '#FBBF24', ink: '#FFFFFF' }, emoji: '✨', goalLabel: 'מעשים טובים', competitive: true, tone: 'energetic', defaultTopics: ['good-deeds'] },
  hanukkah: { label: 'חנוכה', nameIdea: 'מבצע חנוכה: מוסיפים אור', theme: 'night', studio: 'night', palette: { bg: '#0B1E4B', accent: '#F5B82E', ink: '#FFFFFF' }, emoji: '🕎', goalLabel: 'נרות של טוב', competitive: true, tone: 'festive', defaultTopics: ['torah', 'good-deeds'] },
  purim: { label: 'פורים', nameIdea: 'מבצע פורים: ונהפוך הוא', theme: 'happy', studio: 'bright', palette: { bg: '#5B1A8C', accent: '#FFCC33', ink: '#FFFFFF' }, emoji: '🎭', goalLabel: 'מעשים טובים', competitive: true, tone: 'festive', defaultTopics: ['good-deeds', 'torah'] },
  pesach: { label: 'פסח', nameIdea: 'מבצע פסח: יוצאים לחירות', theme: 'garden', studio: 'community', palette: { bg: '#1E5A3A', accent: '#F2D27A', ink: '#FFFFFF' }, emoji: '🍷', goalLabel: 'מעשים טובים', competitive: true, tone: 'warm', defaultTopics: ['good-deeds', 'torah'] },
  omer: { label: 'ספירת העומר', nameIdea: 'סופרים מידות טובות', theme: 'garden', studio: 'torah', palette: { bg: '#3F4A1D', accent: '#E8C468', ink: '#FFFFFF' }, emoji: '🌾', goalLabel: 'מידות טובות', competitive: false, tone: 'warm', defaultTopics: ['good-deeds'] },
  'lag-baomer': { label: 'ל"ג בעומר', nameIdea: 'מדליקים אור בל"ג בעומר', theme: 'night', studio: 'night', palette: { bg: '#2A1B0E', accent: '#FF8A3D', ink: '#FFFFFF' }, emoji: '🔥', goalLabel: 'מעשים טובים', competitive: true, tone: 'energetic', defaultTopics: ['good-deeds', 'torah'] },
  shavuot: { label: 'שבועות', nameIdea: 'מקבלים את התורה מחדש', theme: 'luxury', studio: 'torah', palette: { bg: '#24452F', accent: '#F4E3A1', ink: '#FFFFFF' }, emoji: '📜', goalLabel: 'שעות לימוד', competitive: false, tone: 'warm', defaultTopics: ['torah'] },
  elul: { label: 'אלול', nameIdea: 'אלול: מתחילים מחדש', theme: 'luxury', studio: 'torah', palette: { bg: '#1F2A44', accent: '#C9A227', ink: '#FFFFFF' }, emoji: '📯', goalLabel: 'מעשים טובים', competitive: false, tone: 'calm', defaultTopics: ['prayer', 'good-deeds', 'shmirat-halashon'] },
  tishrei: { label: 'חגי תשרי', nameIdea: 'חודש של חגים', theme: 'garden', studio: 'community', palette: { bg: '#3B2A1A', accent: '#E9B949', ink: '#FFFFFF' }, emoji: '🍯', goalLabel: 'מעשים טובים', competitive: true, tone: 'festive', defaultTopics: ['good-deeds', 'prayer'] },
  'tu-bishvat': { label: 'ט"ו בשבט', nameIdea: 'צומחים יחד בט"ו בשבט', theme: 'garden', studio: 'community', palette: { bg: '#1F5130', accent: '#9AD06B', ink: '#FFFFFF' }, emoji: '🌳', goalLabel: 'מעשים טובים', competitive: true, tone: 'warm', defaultTopics: ['good-deeds'] },
  summer: { label: 'החופש הגדול', nameIdea: 'חופש של עשייה', theme: 'garden', studio: 'bright', palette: { bg: '#0E7C86', accent: '#FFB547', ink: '#FFFFFF' }, emoji: '☀️', goalLabel: 'מעשים טובים', competitive: true, tone: 'energetic', defaultTopics: ['good-deeds', 'reading', 'torah'] },
  'school-year': { label: 'שנת הלימודים', nameIdea: 'מתחילים שנה בטוב', theme: 'happy', studio: 'school', palette: { bg: '#1D4E89', accent: '#FFD166', ink: '#FFFFFF' }, emoji: '🎒', goalLabel: 'מעשים טובים', competitive: true, tone: 'energetic', defaultTopics: ['good-deeds', 'reading'] },
  memorial: { label: 'לזכר', nameIdea: 'לזכרו: לימוד ומעשים טובים', theme: 'luxury', studio: 'minimal', palette: { bg: '#1F2937', accent: '#C9A227', ink: '#FFFFFF' }, emoji: '🕯️', goalLabel: 'פרקי משניות ומעשים טובים', competitive: false, tone: 'calm', defaultTopics: ['torah', 'tehillim', 'good-deeds'] },
  sick: { label: 'למען החולים', nameIdea: 'תפילה ומעשים טובים לרפואה שלמה', theme: 'garden', studio: 'community', palette: { bg: '#1D4E89', accent: '#9BD3F5', ink: '#FFFFFF' }, emoji: '💙', goalLabel: 'פרקי תהילים', competitive: false, tone: 'calm', defaultTopics: ['tehillim', 'prayer', 'good-deeds'] },
  emergency: { label: 'תקופת חירום', nameIdea: 'מחזקים זה את זה', theme: 'night', studio: 'community', palette: { bg: '#1B3A5C', accent: '#E8EEF5', ink: '#FFFFFF' }, emoji: '🤍', goalLabel: 'פרקי תהילים ומעשי חסד', competitive: false, tone: 'calm', defaultTopics: ['tehillim', 'chesed'] },
  'good-deeds-day': { label: 'יום המעשים הטובים', nameIdea: 'יום המעשים הטובים', theme: 'goodday', studio: 'bright', palette: { bg: '#C2185B', accent: '#FFE082', ink: '#FFFFFF' }, emoji: '💗', goalLabel: 'מעשים טובים', competitive: true, tone: 'energetic', defaultTopics: ['good-deeds', 'chesed'] },
}

export const TOPIC_LABEL: Record<Topic, string> = {
  torah: 'לימוד תורה', prayer: 'תפילה', 'good-deeds': 'מעשים טובים', tehillim: 'תהילים', reading: 'קריאה', volunteering: 'התנדבות',
  chesed: 'חסד', 'shmirat-halashon': 'שמירת הלשון', 'kibud-horim': 'כיבוד הורים', holiday: 'מנהגי החג', 'remote-learning': 'למידה מרחוק', // ws-schools
}
export const TOPIC_GOAL_LABEL: Partial<Record<Topic, string>> = { torah: 'שעות לימוד', tehillim: 'פרקי תהילים', reading: 'דקות קריאה', volunteering: 'שעות התנדבות', prayer: 'תפילות', 'remote-learning': 'שיעורים והגשות' }

/** Level ladders (2..8, server R46 rules: name ≤16, icon ≤4 code points). */
export const LEVEL_SETS: { id: string; levels: Omit<Level, 'at'>[] }[] = [
  { id: 'light', levels: [{ name: 'ניצוץ', icon: '✨' }, { name: 'נר', icon: '🕯️' }, { name: 'להבה', icon: '🔥' }, { name: 'אבוקה', icon: '🏮' }, { name: 'אור גדול', icon: '🌟' }, { name: 'מאיר לכולם', icon: '☀️' }, { name: 'מגדלור', icon: '🗼' }, { name: 'אור עולם', icon: '💫' }] },
  { id: 'grow', levels: [{ name: 'זרע', icon: '🌱' }, { name: 'נבט', icon: '🌿' }, { name: 'שתיל', icon: '🪴' }, { name: 'עץ', icon: '🌳' }, { name: 'פרח', icon: '🌸' }, { name: 'פרי', icon: '🍎' }, { name: 'בוסתן', icon: '🏡' }, { name: 'יער', icon: '🌲' }] },
  { id: 'torah', levels: [{ name: 'מתחיל', icon: '📘' }, { name: 'מתמיד', icon: '📚' }, { name: 'שקדן', icon: '✍️' }, { name: 'חכם', icon: '🦉' }, { name: 'תלמיד חכם', icon: '📜' }, { name: 'מאיר עיניים', icon: '🌟' }, { name: 'עמוד התווך', icon: '🏛️' }, { name: 'כתר תורה', icon: '👑' }] },
  { id: 'classic', levels: [{ name: 'מתחיל', icon: '🌱' }, { name: 'מתמיד', icon: '⭐' }, { name: 'מוביל', icon: '🔥' }, { name: 'אלוף', icon: '🏆' }, { name: 'אגדה', icon: '💎' }, { name: 'גיבור', icon: '🦁' }, { name: 'כוכב', icon: '🌟' }, { name: 'מופת', icon: '👑' }] },
  { id: 'quiet', levels: [{ name: 'משתתף', icon: '🤍' }, { name: 'שותף', icon: '🤝' }, { name: 'נאמן', icon: '⭐' }, { name: 'מסור', icon: '💙' }, { name: 'עמוד', icon: '🏛️' }, { name: 'מאיר', icon: '🌟' }, { name: 'זוהר', icon: '✨' }, { name: 'אור', icon: '🕯️' }] },
]
export function levelSetFor(occasion: Occasion, audience: Audience, topics: Topic[]): string {
  if (occasion === 'memorial' || occasion === 'sick' || occasion === 'emergency') return 'quiet'
  if (occasion === 'hanukkah' || occasion === 'lag-baomer') return 'light'
  if (audience === 'kids' || occasion === 'tu-bishvat' || occasion === 'summer') return 'grow'
  if (topics[0] === 'torah' || occasion === 'shavuot') return 'torah'
  return 'classic'
}

/** Quiz questions (R54: 2–6 options, each 1–80 chars). Facts checked: oil 8 days; Shushan; 4 cups; 5 books; 150 chapters. */
export const QUIZZES: Partial<Record<Occasion | 'torah' | 'tehillim', { question: string; options: string[]; correct: string }>> = {
  hanukkah: { question: 'כמה ימים דלק פך השמן?', options: ['יום אחד', 'שמונה ימים', 'שבעה ימים'], correct: 'שמונה ימים' },
  purim: { question: 'באיזו עיר מתרחש סיפור המגילה?', options: ['שושן', 'ירושלים', 'בבל'], correct: 'שושן' },
  pesach: { question: 'כמה כוסות שותים בליל הסדר?', options: ['שתיים', 'ארבע', 'שבע'], correct: 'ארבע' },
  shavuot: { question: 'איזו מגילה קוראים בשבועות?', options: ['מגילת רות', 'מגילת אסתר', 'מגילת איכה'], correct: 'מגילת רות' },
  'tu-bishvat': { question: 'מה מציין ט"ו בשבט?', options: ['ראש השנה לאילנות', 'ראש השנה למלכים', 'חג הקציר'], correct: 'ראש השנה לאילנות' },
  torah: { question: 'כמה ספרים יש בחומש?', options: ['חמישה', 'שבעה', 'שלושה'], correct: 'חמישה' },
  tehillim: { question: 'כמה פרקים יש בספר תהילים?', options: ['100', '120', '150'], correct: '150' },
}

/** Daily challenge ideas (a different one each day; shown in the per-day message, the task stays one special task). */
export const CHALLENGES: Record<'default' | 'kids' | 'hanukkah' | 'calm' | 'remote', string[]> = {
  // ws-schools: one line a day for the daily message / flyer brief of a remote-learning campaign
  remote: ['להיכנס לשיעור בזמן, עם מצלמה פתוחה אם אפשר', 'להגיש את המטלה של היום לפני הערב', 'לשאול שאלה אחת בשיעור', 'לעזור לחבר שלא הבין את החומר', 'לסדר פינת למידה שקטה בבית', 'להגיד תודה למורה בסוף השיעור', 'לחזור על החומר עשר דקות עם בן משפחה'],
  default: ['לעזור למישהו בלי שיבקש', 'להגיד תודה לשלושה אנשים', 'ללמוד משהו חדש ולספר עליו', 'להתקשר לסבא, לסבתא או לקרוב משפחה', 'לפרגן בפומבי לחבר', 'לוותר בנחת למישהו', 'להשאיר מקום נקי יותר משמצאתם', 'לשמח מישהו בודד', 'להתפלל לשלום מישהו אחר', 'ללמוד חצי שעה עם חבר'],
  kids: ['לסדר את החדר בלי שיבקשו', 'לצייר ציור למישהו שאוהבים', 'להגיד תודה להורים', 'לעזור לאח או לאחות', 'לשתף בצעצוע או בממתק', 'לחייך לשלושה אנשים', 'לעזור לערוך שולחן', 'להגיד מילה טובה לגננת או למורה'],
  hanukkah: ['להדליק נר עם מישהו שלא מדליק לבד', 'לספר את סיפור הנס בארוחת הערב', 'לתת מתנה קטנה לחבר', 'ללמוד הלכה אחת של חנוכה', 'לשיר מעוז צור עם המשפחה', 'לעזור בהכנת הלביבות או הסופגניות', 'להוסיף מעשה טוב אחד בכל ערב', 'לפרסם את הנס: לשתף תמונה של החנוכייה'],
  calm: ['פרק תהילים בכוונה', 'מעשה חסד קטן בשקט', 'ללמוד משנה אחת', 'להתקשר למישהו שקשה לו', 'לעזור למשפחה שצריכה עזרה', 'רגע של שקט ותפילה', 'מילה טובה למשפחה'],
}
