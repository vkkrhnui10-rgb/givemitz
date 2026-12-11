/**
 * Ready-made campaign library: one click → a full, editable draft. Each template is a canonical Hebrew request run
 * through the SAME rules engine (so it gets the same validation, limits and derived texts), plus a hand-picked name.
 */
import type { Blueprint } from './types'
import { analyze } from './analyze'
import { buildBlueprint, finish } from './build'

export interface LibraryTemplate { id: string; emoji: string; title: string; tagline: string; prompt: string; name: string; for: string }

export const LIBRARY: LibraryTemplate[] = [
  { id: 'lib-tehillim', emoji: '📖', title: 'תהילים', tagline: 'כל הקהילה אומרת תהילים יחד ליעד משותף.', for: 'קהילה, בית ספר, סניף', name: 'אומרים תהילים יחד',
    prompt: 'מבצע תהילים לכל הקהילה לשבוע, יעד משותף, בלי תחרות, דרגות, הודעות לכל יום' },
  { id: 'lib-torah', emoji: '📚', title: 'לימוד תורה', tagline: 'מרתון לימוד עם חברותות, חידון ודרגות.', for: 'נוער, ישיבות, קהילה', name: 'מרתון הלימוד',
    prompt: 'מרתון לימוד תורה לשבוע לנוער, תחרות בין ארבע קבוצות, משימות יומיות, חידון, דרגות, תעודות' },
  { id: 'lib-good-deeds', emoji: '🤝', title: 'מעשים טובים', tagline: 'משימה יומית, דרגות ותיבות הפתעה למתמידים.', for: 'ילדים ונוער', name: 'שבוע של מעשים טובים',
    prompt: 'מבצע מעשים טובים לשבוע לילדים ונוער, שלוש קבוצות, משימות יומיות, דרגות, תיבות הפתעה בכל דרגה שנייה, הודעות לכל יום' },
  { id: 'lib-prayer', emoji: '🙏', title: 'תפילה', tagline: 'תפילה בכוונה וברכות, יחד ליעד משותף.', for: 'נוער, תיכון, קהילה', name: 'מתפללים בכוונה',
    prompt: 'מבצע תפילה לשבוע לנוער, תפילה בכוונה וברכות, משימה יומית, דרגות, בלי תחרות, יעד משותף' },
  { id: 'lib-hanukkah', emoji: '🕎', title: 'חנוכה', tagline: 'שמונה ימי אור: שבטים, אתגר יומי, הפתעות ופרס.', for: 'סניפים ובתי ספר', name: 'מבצע חנוכה: מוסיפים אור',
    prompt: 'מבצע חנוכה לסניף לשמונה ימים, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה, פרס לשבט המנצח, הפתעה בכל יום ופליירים' },
  { id: 'lib-purim', emoji: '🎭', title: 'פורים', tagline: 'משלוחי מנות, מגילה, חידון ופרס לכיתה.', for: 'בתי ספר וסניפים', name: 'מבצע פורים: ונהפוך הוא',
    prompt: 'מבצע פורים לשלושה ימים לבית הספר, ארבע כיתות, מעשים טובים ולימוד, חידון, פרס לכיתה המנצחת, הודעות לכל יום' },
  { id: 'lib-summer', emoji: '☀️', title: 'החופש הגדול', tagline: 'חודש של קריאה, לימוד ומעשים טובים בחופש.', for: 'ילדים ומשפחות', name: 'חופש של עשייה',
    prompt: 'החופש הגדול: חודש של קריאה, לימוד ומעשים טובים לילדים, אתגר יומי, דרגות, תיבות הפתעה בכל דרגה, יעד אישי' },
  { id: 'lib-tribes', emoji: '⚔️', title: 'בין שבטים', tagline: 'תחרות שבטים עם משימת בזק ושעת כפל.', for: 'תנועות נוער', name: 'מלחמת השבטים',
    prompt: 'תחרות בין ארבעה שבטים בסניף לשבוע, לימוד, מעשים טובים והתנדבות, משימות יומיות, משימת בזק, שעת כפל, דרגות, פרס לשבט המנצח' },
  { id: 'lib-school', emoji: '🏫', title: 'כל בית הספר', tagline: 'כל הכיתות יחד: קריאה, חסד וכיבוד הורים.', for: 'בתי ספר', name: 'בית ספר של טוב',
    prompt: 'קמפיין לכל בית הספר לשבוע, שש כיתות, קריאה, מעשים טובים וכיבוד הורים, חידון, דרגות, פרס לכיתה המנצחת, תעודות' },
  { id: 'lib-reading', emoji: '📕', title: 'קריאה', tagline: 'שבועיים של קריאה ליעד משותף, עם תעודות.', for: 'בתי ספר וספריות', name: 'קוראים יחד',
    prompt: 'מבצע קריאה לשבועיים לילדים, יעד משותף, בלי תחרות, דרגות, תעודות' },
  { id: 'lib-volunteer', emoji: '🧡', title: 'התנדבות', tagline: 'שעות התנדבות וחסד, צוותים ויעד משותף.', for: 'נוער, עמותות, קהילה', name: 'שבוע של נתינה',
    prompt: 'מבצע התנדבות לשבוע לנוער ולקהילה, התנדבות וחסד, שלושה צוותים, יעד משותף, תעודות' },
  { id: 'lib-sick', emoji: '💙', title: 'למען החולים', tagline: 'תהילים ותפילה לרפואה שלמה, בשקט ובכבוד.', for: 'קהילה, משפחה, בית ספר', name: 'תפילה לרפואה שלמה',
    prompt: 'תהילים ותפילה לרפואה שלמה לשבוע, כל הקהילה, יעד משותף, בלי תחרות, הודעות לכל יום' },
  { id: 'lib-emergency', emoji: '🤍', title: 'תקופת חירום', tagline: 'תהילים וחסד למשפחות המגויסים, בלי תחרות.', for: 'קהילה וסניפים', name: 'מחזקים זה את זה',
    prompt: 'תקופת חירום: תהילים וחסד למשפחות המגויסים לשבוע, יעד משותף, בלי תחרות, הודעות לכל יום' },
  { id: 'lib-memorial', emoji: '🕯️', title: 'לזכר', tagline: 'לימוד משניות ותהילים לעילוי נשמה.', for: 'משפחה וקהילה', name: 'לזכרו: לימוד ומעשים טובים',
    prompt: 'לימוד משניות ותהילים לזכר, לשבוע, יעד משותף, בלי תחרות, תעודות' },
  // ---- ws-schools ----
  { id: 'lib-remote', emoji: '💻', title: 'למידה מרחוק', tagline: 'שיעור בזום, הגשת מטלה ונוכחות לפי כיתה, ותהילים. על בסיס אמון.', for: 'בתי ספר', name: 'לומדים מרחוק, יחד',
    prompt: 'למידה מרחוק לבית הספר לשבוע, שש כיתות, כניסה לשיעור בזום, הגשת מטלות ונוכחות, וגם תהילים, משימות יומיות, דרגות, תיבות הפתעה, פליירים, הודעות לכל יום, תעודות' },
  { id: 'lib-shared', emoji: '🎯', title: 'יעד משותף בלי תחרות', tagline: 'כולם יחד ליעד אחד, בלי טבלאות ובלי לחץ.', for: 'כולם', name: 'כולנו יחד',
    prompt: 'יעד משותף בלי תחרות לשבוע: מעשים טובים, לימוד ותהילים, כולם יחד, דרגות, הודעות לכל יום' },
]

/** A library template as a full draft for `today` (dates follow the holiday when relevant). */
export function fromLibrary(id: string, today: string): Blueprint | null {
  const t = LIBRARY.find((x) => x.id === id)
  if (!t) return null
  const bp = buildBlueprint(analyze(t.prompt, today), today, { source: 'template', templateId: t.id })
  const named = { ...bp, name: t.name }
  return finish(named)
}
