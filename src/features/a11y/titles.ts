/** The name of every screen, for the browser tab and for whoever hears the page instead of seeing it (WCAG 2.4.2). A page may set a fuller one of its own. */
import { pageTitle, SITE_PAGES } from '../../content/pages'
import type { Route } from '../../lib/router'
const T: Partial<Record<Route['name'], string>> = {
  login: 'התחברות', reset: 'איפוס סיסמה', help: 'עזרה ומדריכים', notfound: 'הדף לא נמצא', start: 'פתיחת קמפיין', campaigns: 'הקמפיינים שלי', dashboard: 'ניהול הקמפיין',
  team: 'הצטרפות לצוות', transfer: 'העברת קמפיין', staff: 'מסך צוות', control: 'ניהול המערכת', emergency: 'מצב חירום', pay: 'תוצאת התשלום', pricing: 'מסלולים ומחירים', features: 'כל היכולות',
  terms: 'תנאי שימוש', privacy: 'מדיניות פרטיות', accessibility: 'הצהרת נגישות', schools: 'לבתי ספר', branches: 'לסניפי תנועות נוער', generator: 'כתיבת קמפיין במילים', pack: 'חבילת קמפיין', duplicate: 'שכפול קמפיין',
  account: 'החשבון שלי', purchases: 'רכישות ושירות', teach: 'מסך מורה', claim: 'כניסת תלמידים', claudeConnect: 'חיבור ל-Claude', campaign: 'דף הקמפיין', group: 'דף הקבוצה', screen: 'מסך גדול',
  quiz: 'חידון חי', quizJoin: 'כניסה לחידון', quizHost: 'הנחיית חידון', quizScreen: 'חידון על המסך הגדול', cityHub: 'קמפיינים עירוניים', cityManage: 'ניהול קמפיין עירוני', cityJoin: 'הצטרפות לקמפיין עירוני', cityView: 'הלוח העירוני', cityScreen: 'הלוח העירוני על המסך הגדול',
}
const TAB: Record<string, string> = { tasks: 'משימות ודיווחים', people: 'משתתפים וקבוצות', insights: 'נתונים ואוטומציות', features: 'תוספות', quiz: 'חידונים חיים', studio: 'סטודיו ופליירים', settings: 'עיצוב והגדרות' }
const FULL: string[] = SITE_PAGES.map((p) => p.slug)
export function titleOf(r: Route, site: string): string {
  if (FULL.includes(r.name)) return pageTitle(r.name as (typeof SITE_PAGES)[number]['slug'])
  const t = (r.name === 'dashboard' && r.tab && TAB[r.tab]) || T[r.name]
  return t ? `${t} · GiveMitz` : site
}
