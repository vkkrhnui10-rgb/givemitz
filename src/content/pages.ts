/** The public pages with a fixed address, next to the audience pages (audiences.ts): what a search engine and a link preview say about each. */
export const PAGE_NAMES = ['pricing', 'features', 'schools', 'branches', 'help', 'terms', 'privacy', 'accessibility'] as const
export interface SitePage { slug: (typeof PAGE_NAMES)[number]; name: string; title: string; description: string; /** a file of src/assets/og */ image: string }
export const SITE_PAGES: SitePage[] = [
  { slug: 'schools', name: 'לבתי ספר', image: 'school-principals', title: 'קמפיין מעשים טובים ולימוד לבית הספר | GiveMitz', description: 'קמפיין בית ספרי של מעשים טובים, לימוד ונוכחות: כיתות, קוד לכל תלמיד, מסך מורה, חידונים חיים ומסך גדול. גם בלמידה מרחוק. מתחילים בחינם.' },
  { slug: 'branches', name: 'לסניפי תנועות נוער', image: 'youth-branches', title: 'קמפיין לסניף תנועת נוער: משימות ותחרות שבטים | GiveMitz', description: 'קמפיין מעשים טובים, תהילים ולימוד לסניף: שבטים מתחרים, משימות יומיות, חידונים, פליירים ומסך גדול. מקימים בכמה דקות ומתחילים בחינם.' },
  { slug: 'features', name: 'כל היכולות', image: 'home', title: 'כל היכולות של GiveMitz: משימות, חידונים, פליירים', description: 'משימות ודיווחים באישור, יעד משותף או תחרות בין קבוצות, חידון חי, סטודיו לפליירים, מסך גדול ותעודות. כל מה שצריך לקמפיין מעשים טובים.' },
  { slug: 'pricing', name: 'מסלולים ומחירים', image: 'home', title: 'מחירים: קמפיין מעשים טובים, מתחילים בחינם | GiveMitz', description: 'מתחילים בחינם עם עד 10 משתתפים ל-72 שעות. מסלול בתשלום הוא חד-פעמי, לקמפיין אחד ול-30 ימים, בלי מנוי ובלי חידוש אוטומטי.' },
  { slug: 'help', name: 'מרכז הדרכה', image: 'home', title: 'מרכז הדרכה: איך מקימים ומנהלים קמפיין | GiveMitz', description: 'מדריכים קצרים צעד אחר צעד: פתיחת קמפיין, משימות, אישור דיווחים, קבוצות, חידונים, פליירים והגרלות, ותשובות לשאלות נפוצות.' },
  { slug: 'accessibility', name: 'הצהרת נגישות', image: 'home', title: 'הצהרת נגישות | GiveMitz', description: 'מה עשינו כדי שהאתר יהיה נגיש, המגבלות הידועות, ואיך פונים לרכז הנגישות של GiveMitz.' },
  { slug: 'terms', name: 'תנאי שימוש', image: 'home', title: 'תנאי שימוש | GiveMitz', description: 'תנאי השימוש ב-GiveMitz: השירות, המסלולים והתשלום, ביטול עסקה, תוכן ואחריות.' },
  { slug: 'privacy', name: 'מדיניות פרטיות', image: 'home', title: 'מדיניות פרטיות | GiveMitz', description: 'איזה מידע נאסף ב-GiveMitz ממארגנים וממשתתפים, למה משתמשים בו, עם מי הוא משותף ואיך מבקשים לעיין, לתקן או למחוק.' },
]

/** the home page's title, the same as in index.html (a test keeps them equal) */
export const HOME_TITLE = 'GiveMitz · קמפיין מצוות, לימוד ומעשים טובים לקהילה'
export const pageTitle = (slug: SitePage['slug']) => SITE_PAGES.find((p) => p.slug === slug)!.title
