/** R84: the kinds of organization and the add-ons the operator can recommend for each. Shared by the console and its tests. */
export const KIND_LABEL: Record<string, string> = {
  school: 'בית ספר / כיתה', youth: 'סניף / תנועת נוער', community: 'קהילה', nonprofit: 'ארגון / עמותה', family: 'משפחה', other: 'אחר',
}
export const KIND_ORDER = ['school', 'youth', 'community', 'nonprofit', 'family', 'other']
/** `starts`: switched on by the server when a new campaign of that kind is created. Without it the add-on is only recommended. */
export const ADDON_CHOICES: { id: string; label: string; starts: boolean }[] = [
  { id: 'achievements', label: 'הישגים', starts: true },
  { id: 'streak', label: 'רצף יומי', starts: true },
  { id: 'milestones', label: 'אבני דרך', starts: true },
  { id: 'goals', label: 'יעדים', starts: true },
  { id: 'announcements', label: 'הודעות מנהל', starts: true },
  { id: 'prizes', label: 'גלריית פרסים', starts: true },
  { id: 'hall-of-fame', label: 'היכל תהילה', starts: true },
  { id: 'group-alerts', label: 'התראות על קבוצות', starts: true },
  { id: 'surprise-button', label: 'כפתור הפתעה', starts: true },
  { id: 'daily-challenge', label: 'אתגר יומי', starts: false },
  { id: 'raffle', label: 'הגרלות', starts: false },
  { id: 'tehillim', label: 'מבצע תהילים', starts: false },
  { id: 'wheel', label: 'גלגל מזל', starts: false },
  { id: 'boxes', label: 'קופסאות הפתעה', starts: false },
  { id: 'catch', label: 'תפיסה יומית', starts: false },
  { id: 'live-quiz', label: 'חידונים חיים', starts: false },
]
export const MAX_RECOMMENDED = 6
