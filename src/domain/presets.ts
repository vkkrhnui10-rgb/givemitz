import type { Competition, OrgKind, TaskKind, TemplateId, Task } from './app'

/**
 * Ready-made campaign models. A preset only pre-fills the wizard (tasks, points, goal,
 * competition, groups, look). Everything stays editable, and the server still decides
 * what counts: points are config for the scoring engine, never computed here.
 */
export interface PresetTask { kind: TaskKind; title: string; points: number; description?: string; repeat?: Task['repeat']; dailyLimit?: number; approval?: Task['approval']; special?: boolean; /** school: the teacher marks it, the student does not report it */ marker?: 'teacher' }

export interface Preset {
  id: string
  emoji: string
  title: string
  tagline: string
  /** org kinds this model is recommended for; empty = suits everyone */
  orgs: OrgKind[]
  nameIdea: string
  template: TemplateId
  competition: Competition
  groups: string[]
  goal?: { label: string; target: number }
  tasks: PresetTask[]
  /** one practical recommendation shown with the model */
  tip: string
}

export const PRESETS: Preset[] = [
  {
    id: 'tribes', emoji: '⚔️', title: 'מלחמת השבטים', tagline: 'תחרות בין שבטים על נקודות. כל מעשה שווה מספר נקודות אחר.',
    orgs: ['youth', 'community'], nameIdea: 'מלחמת השבטים', template: 'branch', competition: 'both',
    groups: ['שבט האש', 'שבט המים', 'שבט הרוח', 'שבט האדמה'], goal: { label: 'נקודות לשבטים', target: 5000 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה טוב בבית', points: 10, repeat: 'daily', dailyLimit: 3, special: true, description: 'עזרה בבית, מילה טובה, חסד קטן' },
      { kind: 'torah', title: 'חצי שעה לימוד', points: 30, repeat: 'daily', dailyLimit: 2, special: true },
      { kind: 'tehillim', title: 'פרק תהילים', points: 5, repeat: 'daily', dailyLimit: 10, approval: 'auto' },
      { kind: 'volunteer', title: 'שעת התנדבות', points: 50, repeat: 'unlimited', approval: 'manual' },
      { kind: 'event', title: 'הגעה לפעולת הסניף', points: 25, repeat: 'unlimited', approval: 'manual' },
      { kind: 'group', title: 'השתתפות במשימה של השבט', points: 25, repeat: 'once', approval: 'manual', description: 'השבט עושה משהו יחד, וכל מי שהשתתף מדווח. הנקודות של כולם מצטרפות לשבט.' },
    ],
    tip: 'שלושה עד ארבעה שבטים עובדים הכי טוב. עדיף משימה שבטית אחת גדולה בשבוע, כדי שכולם ירגישו שהם חלק.',
  },
  {
    id: 'tehillim-war', emoji: '📖', title: 'תהילים בימי מלחמה', tagline: 'תחרות תהילים: כל פרק מקרב את היעד, וכל קבוצה מנסה להוביל.',
    orgs: [], nameIdea: 'תהילים לשמירת חיילינו', template: 'night', competition: 'group',
    groups: ['בנים', 'בנות', 'הורים', 'סבים וסבתות'], goal: { label: 'פרקי תהילים', target: 10000 },
    tasks: [
      { kind: 'tehillim', title: 'פרק תהילים', points: 1, repeat: 'daily', dailyLimit: 50, description: 'אמרתם פרק? לחיצה אחת והוא נספר.', approval: 'auto' },
      { kind: 'tehillim', title: 'ספר תהילים שלם', points: 150, repeat: 'daily', dailyLimit: 1, description: 'סיום ספר שלם ביום אחד', approval: 'manual' },
      { kind: 'good-deed', title: 'תפילה או מעשה טוב לזכות חייל', points: 10, repeat: 'daily', dailyLimit: 3, special: true },
      { kind: 'group', title: 'השתתפות בסיום תהילים משותף', points: 40, description: 'מסיימים יחד, וכל מי שהשתתף מדווח.', repeat: 'once', approval: 'manual' },
    ],
    tip: 'מי שאמר ספר שלם מדווח על "ספר תהילים שלם" במקום פרק אחר פרק. קבוצות לפי גילאים או משפחות הן החלוקה הכי טבעית.',
  },
  {
    id: 'school-remote', emoji: '🎓', title: 'למידה וחסד בכיתה', tagline: 'מעודד למידה מרחוק, התמדה ומעשים טובים. תחרות בין כיתות.',
    orgs: ['school'], nameIdea: 'כיתות מנצחות בלמידה ובחסד', template: 'happy', competition: 'group',
    groups: ['כיתה ד׳', 'כיתה ה׳', 'כיתה ו׳'], goal: { label: 'שעות למידה ומעשים טובים', target: 3000 },
    tasks: [
      { kind: 'event', title: 'נוכחות בשיעור', points: 10, repeat: 'daily', dailyLimit: 1, approval: 'manual', marker: 'teacher', description: 'המורה מסמנת מי נכח. אין צורך לדווח.' },
      { kind: 'torah', title: 'שיעור או למידה מרחוק', points: 20, repeat: 'daily', dailyLimit: 3, description: 'צפייה בשיעור או למידה עצמית' },
      { kind: 'quiz', title: 'הגשת משימה או חידון', points: 30, repeat: 'daily', dailyLimit: 2, approval: 'manual' },
      { kind: 'good-deed', title: 'עזרה לחבר בלימודים', points: 25, repeat: 'daily', dailyLimit: 1, approval: 'manual', special: true },
      { kind: 'good-deed', title: 'מעשה טוב בבית', points: 10, repeat: 'daily', dailyLimit: 3 },
      { kind: 'custom', title: 'התמדה: שלושה ימים ברצף בלי להחמיץ שיעור', points: 60, repeat: 'once', approval: 'manual' },
    ],
    tip: 'מעשה טוב ועזרה לחבר שווים נקודות נדיבות כדי שהתחרות לא תהיה רק על מי שלומד הכי הרבה. כדאי שהמורה תאשר את ההגשות.',
  },
  {
    id: 'chesed-week', emoji: '🤝', title: 'קמפיין חסד', tagline: 'אתגר מעשים טובים משותף, בלי תחרות. כולם מתקדמים ליעד אחד.',
    orgs: [], nameIdea: 'קמפיין חסד', template: 'garden', competition: 'none',
    groups: [], goal: { label: 'מעשי חסד', target: 1000 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה חסד', points: 10, repeat: 'daily', dailyLimit: 5 },
      { kind: 'volunteer', title: 'שעת התנדבות', points: 40, repeat: 'unlimited', approval: 'manual' },
      { kind: 'good-deed', title: 'ביקור או טלפון למישהו בודד', points: 20, repeat: 'daily', dailyLimit: 1, approval: 'manual' },
      { kind: 'custom', title: 'להפתיע מישהו לטובה', points: 30, repeat: 'daily', dailyLimit: 1, special: true, description: 'מחמאה, פתק או עזרה קטנה למי שלא מצפה' },
    ],
    tip: 'בלי תחרות, מה שמניע הוא היעד הנראה לעין והחגיגות באבני הדרך. כדאי להכריז על כל 25% בקבוצת הוואטסאפ.',
  },
  {
    id: 'refuah', emoji: '💙', title: 'רפואה לחולה', tagline: 'כולם מתאחדים לרפואה שלמה: תהילים, מעשים טובים, חסד וצדקה, עד שמסיימים ספרי תהילים שלמים.',
    orgs: [], nameIdea: 'רפואה שלמה: מתאחדים בתפילה ובמעשים טובים', template: 'garden', competition: 'none',
    groups: [], goal: { label: 'פרקי תהילים ומעשים טובים', target: 1500 },
    tasks: [
      { kind: 'tehillim', title: 'פרק תהילים לרפואה', points: 10, repeat: 'daily', dailyLimit: 20, description: 'קוראים פרק (באתר או בספר) ומסמנים "קראתי". אפשר גם להשלים ספר תהילים שלם ביחד' },
      { kind: 'good-deed', title: 'מעשה טוב לזכות החולה', points: 10, repeat: 'daily', dailyLimit: 5 },
      { kind: 'volunteer', title: 'מעשה חסד: ביקור, טלפון או עזרה', points: 25, repeat: 'daily', dailyLimit: 2, approval: 'manual' },
      { kind: 'custom', title: 'נתינת צדקה', points: 15, repeat: 'daily', dailyLimit: 3, special: true, description: 'כל סכום, לצדקה שבחרתם' },
      { kind: 'custom', title: 'השלמת ספר תהילים שלם', points: 150, repeat: 'unlimited', approval: 'manual' },
    ],
    tip: 'כדאי לפתוח את הקמפיין עם שם החולה (באישור המשפחה), ולהפעיל את "מבצע תהילים" בתוספות כדי לעקוב אחרי הספרים שהושלמו. בלי תחרות, רק יעד משותף.',
  },
  {
    id: 'torah-marathon', emoji: '📚', title: 'מרתון לימוד', tagline: 'תחרות לימוד אישית וקבוצתית, לשבוע או לחודש.',
    orgs: ['school', 'youth', 'community'], nameIdea: 'מרתון הלימוד', template: 'luxury', competition: 'both',
    groups: ['חברותא א׳', 'חברותא ב׳', 'חברותא ג׳'], goal: { label: 'שעות לימוד', target: 1500 },
    tasks: [
      { kind: 'torah', title: 'חצי שעה לימוד', points: 20, repeat: 'daily', dailyLimit: 6 },
      { kind: 'torah', title: 'לימוד בחברותא', points: 35, repeat: 'daily', dailyLimit: 2, approval: 'manual' },
      { kind: 'quiz', title: 'חידון על החומר', points: 40, repeat: 'daily', dailyLimit: 1 },
      { kind: 'event', title: 'שיעור או סיום מסכת', points: 60, repeat: 'unlimited', approval: 'manual' },
    ],
    tip: 'חברותא שווה יותר נקודות מלימוד לבד: זה מעודד לימוד משותף ומחבר בין משתתפים.',
  },
  {
    id: 'volunteer-drive', emoji: '🧡', title: 'קמפיין התנדבות', tagline: 'לעמותות ומתנדבים: כל שעת התנדבות נספרת ליעד משותף.',
    orgs: ['nonprofit', 'community'], nameIdea: 'מבצע שעות נתינה', template: 'happy', competition: 'group',
    groups: ['צוות צפון', 'צוות מרכז', 'צוות דרום'], goal: { label: 'שעות התנדבות', target: 500 },
    tasks: [
      { kind: 'volunteer', title: 'שעת התנדבות', points: 30, repeat: 'unlimited', approval: 'manual' },
      { kind: 'event', title: 'השתתפות באירוע עמותה', points: 50, repeat: 'unlimited', approval: 'manual' },
      { kind: 'good-deed', title: 'גיוס מתנדב חדש', points: 80, repeat: 'unlimited', approval: 'manual' },
      { kind: 'good-deed', title: 'מעשה טוב ליד הבית', points: 10, repeat: 'daily', dailyLimit: 2, special: true },
    ],
    tip: 'אישור ידני לשעות התנדבות שומר על אמינות הנתונים, וכדאי להשאיר אותו מופעל.',
  },
  {
    id: 'family', emoji: '🏠', title: 'אתגר משפחתי', tagline: 'משפחות וחברים מתחרים בנחת ועושים טוב יחד.',
    orgs: ['family', 'other'], nameIdea: 'אתגר המשפחות', template: 'garden', competition: 'group',
    groups: ['משפחת כהן', 'משפחת לוי', 'משפחת ישראלי'], goal: { label: 'מעשים טובים', target: 600 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'daily', dailyLimit: 5 },
      { kind: 'torah', title: 'לימוד משפחתי', points: 30, repeat: 'daily', dailyLimit: 1, special: true },
      { kind: 'group', title: 'השתתפות במשימה משפחתית', points: 30, description: 'עושים יחד, וכל מי שהשתתף מדווח.', repeat: 'once', approval: 'manual' },
    ],
    tip: 'קבוצה לכל משפחה, והמשפחה כולה מדווחת באותו פרופיל. כל מי שבמשפחה רואה את הנקודות עולות.',
  },
  {
    id: 'hanukkah', emoji: '🕎', title: 'שמונה ימי אור', tagline: 'לחנוכה: משימה חדשה בכל יום, ויעד שגדל לאורך החג.',
    orgs: [], nameIdea: 'שמונה ימי אור', template: 'night', competition: 'group',
    groups: ['נר ראשון', 'שמש', 'נס', 'אור'], goal: { label: 'נרות של טוב', target: 2000 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה טוב לכבוד הנר', points: 10, repeat: 'daily', dailyLimit: 3 },
      { kind: 'custom', title: 'האתגר של הערב', points: 40, repeat: 'daily', dailyLimit: 1, special: true, description: 'אתגר קטן שמתחלף כל ערב' },
      { kind: 'volunteer', title: 'לשמח מישהו', points: 30, repeat: 'unlimited', approval: 'manual' },
    ],
    tip: 'כדאי להגדיר את משך הקמפיין ל-8 ימים ולהפעיל בערב הראשון. כל ערב אפשר לעדכן את "האתגר של הערב".',
  },
  {
    id: 'good-deeds-day', emoji: '💗', title: 'יום המעשים הטובים', tagline: 'יום אחד, כמה שיותר מעשים טובים. מתאים לבתי ספר, רשויות וסניפים.',
    orgs: ['school', 'community', 'youth'], nameIdea: 'יום המעשים הטובים', template: 'goodday', competition: 'both',
    groups: ['כיתה א׳', 'כיתה ב׳', 'כיתה ג׳', 'כיתה ד׳'], goal: { label: 'מעשים טובים', target: 5000 },
    tasks: [
      { kind: 'good-deed', title: 'מילה טובה או חיוך למישהו', points: 5, repeat: 'daily', dailyLimit: 10, approval: 'auto', description: 'מחמאה, תודה, חיבוק. כל אחד נספר.' },
      { kind: 'good-deed', title: 'עזרה בבית', points: 10, repeat: 'daily', dailyLimit: 5, approval: 'auto' },
      { kind: 'good-deed', title: 'ביקור או שיחה עם קשיש, חולה או בודד', points: 30, repeat: 'unlimited', approval: 'manual' },
      { kind: 'volunteer', title: 'איסוף או חלוקת מזון וציוד', points: 30, repeat: 'unlimited', approval: 'manual' },
      { kind: 'volunteer', title: 'ניקיון וסידור מקום ציבורי', points: 20, repeat: 'unlimited', approval: 'manual' },
      { kind: 'good-deed', title: 'מעשה טוב שהמצאתם בעצמכם', points: 15, repeat: 'unlimited', approval: 'manual', special: true, description: 'ספרו מה עשיתם. ההמצאות הכי יפות יעלו לכותרות.' },
      { kind: 'group', title: 'השתתפות במעשה טוב של הכיתה או הסניף', points: 25, description: 'עושים יחד, וכל מי שהשתתף מדווח.', repeat: 'once', approval: 'manual' },
    ],
    tip: 'כרטיסי הגרלה למי שעשה מעשים טובים הם אופציונליים: מפעילים בלשונית תוספות, והם טעונים אישור משפטי. כדאי להכין מראש את התחרות ושלושה פרסים.',
  },
  {
    id: 'mixed', emoji: '🌈', title: 'קצת מהכול', tagline: 'לימוד, חסד ותהילים יחד. מתאים לכל מי שרוצה שלכולם יהיה מה לעשות.',
    orgs: [], nameIdea: 'עושים טוב ביחד', template: 'happy', competition: 'group',
    groups: [], goal: { label: 'מעשים טובים', target: 1000 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה טוב בבית', points: 10, repeat: 'daily', dailyLimit: 3, special: true, description: 'עזרה בבית, מילה טובה, חסד קטן' },
      { kind: 'torah', title: 'חצי שעה לימוד', points: 30, repeat: 'daily', dailyLimit: 2 },
      { kind: 'tehillim', title: 'פרק תהילים', points: 5, repeat: 'daily', dailyLimit: 10, approval: 'auto' },
      { kind: 'good-deed', title: 'עזרה לחבר או לשכן', points: 15, repeat: 'daily', dailyLimit: 2 },
      { kind: 'volunteer', title: 'שעת התנדבות', points: 40, repeat: 'unlimited', approval: 'manual' },
    ],
    tip: 'כדאי להתחיל עם מעט משימות, לראות מה תופס, ולהוסיף עוד מהדשבורד.',
  },
  {
    id: 'simple', emoji: '✨', title: 'קמפיין פשוט', tagline: 'מתחילים נקי: כמה משימות וקישור לשיתוף. את השאר בונים בדשבורד.',
    orgs: [], nameIdea: 'מעשים טובים', template: 'branch', competition: 'none',
    groups: [], goal: { label: 'מעשים טובים', target: 500 },
    tasks: [
      { kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'daily', dailyLimit: 5 },
      { kind: 'torah', title: 'חצי שעה לימוד', points: 20, repeat: 'daily', dailyLimit: 2 },
      { kind: 'tehillim', title: 'פרק תהילים', points: 5, repeat: 'daily', dailyLimit: 20 },
    ],
    tip: 'אפשר להוסיף תחרות בין קבוצות, פרסים ומשימות מיוחדות בכל רגע מהדשבורד.',
  },
]
