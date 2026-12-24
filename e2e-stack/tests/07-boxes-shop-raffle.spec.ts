import type { Page } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { dumpTracked, freshDashboard, markStart, open, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => {
  if (info.expectedStatus === 'failed') console.log(`[צפוי להיכשל: ${info.title}] ${info.status === 'failed' ? (info.error?.message ?? '').split('\n').slice(0, 3).join(' | ') : 'עבר!'}`)
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

/** לשונית התוספות, תצוגת "כל התוספות" */
async function features(page: Page, dashboard: string) {
  // אותה כתובת: טעינה מחדש, כדי שהנתונים יגיעו מהשרת ולא מהזיכרון של הדף
  if (page.url().endsWith(`${dashboard}/features`)) await page.reload(); else await page.goto(`${dashboard}/features`)
  await skipTour(page)
  // הלשונית נפתחת ב"כל התוספות" ועוברת ל"פועלות אצלי" כשהרשימה מגיעה מהשרת: מחכים לרשימה ואז בוחרים
  await page.getByRole('tab', { name: /^פועלות אצלי \(\d+\)$/ }).waitFor()
  const all = page.getByRole('tab', { name: 'כל התוספות' })
  if ((await all.getAttribute('aria-selected')) !== 'true') await all.click()
  await expect(all).toHaveAttribute('aria-selected', 'true')
}

/** "האזור שלי" של המשתתף, שבו גרות הקופסאות */
const myArea = (page: Page) => page.getByRole('dialog', { name: 'האזור שלי' })

/** פתיחת קופסה אצל המשתתף: מההודעה בדף הקמפיין אל האזור שלי, לוחצים עד שהיא נפתחת, ועוברים על מה שיצא עד הסיכום */
async function openBox(page: Page, title: string) {
  await page.getByRole('region', { name: 'קופסאות הפתעה' }).getByRole('button', { name: 'לפתיחה' }).click({ timeout: 30_000 })
  await myArea(page).getByRole('region', { name: 'קופסאות הפתעה' }).getByRole('button', { name: `לפתוח: ${title}` }).click()
  const op = page.getByRole('dialog', { name: title })
  const summary = op.getByRole('list', { name: 'מה היה בקופסה' })
  for (let i = 0; i < 40 && !(await summary.isVisible()); i++) {
    const step = op.getByRole('button', { name: /^(לפתוח את הקופסה|דלג|הבא|לכל מה שבקופסה)$/ }).first()
    if (await step.isVisible()) await step.click({ timeout: 2000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  await expect(summary).toBeVisible()
  return op
}

/**
 * מסע 7: קופסאות הפתעה, חנות פרסים, כרטיסים והגרלה סופית עד הזוכים, בקמפיין אחד.
 * שני צעדים נעשים במסד של הג'וב (מסד זמני שנמחק עם הג'וב), כי אין להם דרך במערכת המקומית:
 *  1. אישור התקנון על ידי צוות GiveMitz: מסוף המפעילים דורש אימות דו-שלבי, ולשער המקומי אין כזה.
 *  2. סוף הקמפיין: ההגרלה הסופית נפתחת רק כשהריצה הסתיימה (לפחות יום), וחלון הריצה נעול אחרי האישור.
 *     כאן מקדמים את השעון של הריצה הזאת בלבד: היא "מסתיימת" לפני דקה.
 * כל השאר עובר בדפדפן, אצל המנהל ואצל שני משתתפים בטלפונים נפרדים.
 */
test('קופסאות, חנות פרסים, כרטיסים והגרלה סופית עד הזוכים', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (אישור מפעיל ושעון): רק במסד הזמני של GitHub Actions')
  test.setTimeout(360_000)
  track('מנהל', page)
  await signUp(page)
  const made = await wizard(page)
  const cid = made.dashboard.split('/').pop()!

  // תקנון ההגרלה נקבע לפני ההפעלה: שני פרסים בהגרלה הסופית, וכל הכרטיסים משתתפים
  await features(page, made.dashboard)
  const draws = page.getByRole('region', { name: 'הגרלה בקמפיין' })
  await draws.getByRole('textbox', { name: /פרסים, מופרדים בפסיק/ }).fill('אופניים, קסדה')
  await draws.getByRole('switch', { name: 'כל הכרטיסים משתתפים בסופית' }).click()
  await draws.getByRole('button', { name: 'שמירה בתקנון ושליחה לאישור' }).click()
  await expect(draws.getByText('נשמר בתקנון וממתין לאישור.')).toBeVisible({ timeout: 20_000 })

  // צעד 1 במסד: צוות GiveMitz מאשר את התקנון (ראו למעלה)
  const [{ owner }] = await sql<{ owner: string }>(`select o.owner_id owner from campaigns c join organizations o on o.id = c.organization_id where c.id = $1`, [cid])
  await sql(`insert into gm_platform_operators(user_id) select $1 where not exists (select 1 from gm_platform_operators where user_id = $1)`, [owner])
  await sql(`select gm_r36_approve_final($1, $2, '["אופניים","קסדה"]'::jsonb, (select rules_text from gm_campaign_story where campaign_id = $2))`, [owner, cid])
  await features(page, made.dashboard)
  await expect(draws.getByText('התקנון אושר וננעל.')).toBeVisible({ timeout: 20_000 })
  await activate(page, made.dashboard)

  // שני משתתפים מדווחים, המנהל מאשר: 40 נקודות לכל אחד
  const a = track('משתתף א', await device('phone')), b = track('משתתף ב', await device('phone'))
  const nameA = `רותם ${uniq().slice(0, 4)}`, nameB = `שקד ${uniq().slice(0, 4)}`
  await joinAndReport(a.page, made.campaign, 'שעת התנדבות', nameA)
  await joinAndReport(b.page, made.campaign, 'שעת התנדבות', nameB)
  await freshDashboard(page, made.dashboard)
  await page.getByRole('button', { name: `אישור הדיווח של ${nameA}` }).click()
  await page.getByRole('button', { name: `אישור הדיווח של ${nameB}` }).click()
  // בלי רענון: הדשבורד קורא שוב את המספרים אחרי אישור (תוקן כאן, F-1b-04). השרת מפרסם אותם מחדש עד 90 שניות אחרי שינוי
  await expect(page.getByText(/80\s*נקודות מאושרות/)).toBeVisible({ timeout: 150_000 })

  // קופסת הפתעה: 50 נקודות ופרס פיזי, ניתנת ידנית למשתתף א
  const boxTitle = `אוצר ${uniq().slice(0, 4)}`
  await features(page, made.dashboard)
  await page.getByRole('region', { name: 'קופסאות הפתעה' }).getByRole('button', { name: 'ניהול הקופסאות' }).click()
  const mg = page.getByRole('dialog', { name: /קופסאות הפתעה/ })
  await mg.getByRole('button', { name: '+ קופסה חדשה' }).click()
  await mg.getByRole('textbox', { name: 'שם הקופסה' }).fill(boxTitle)
  await mg.getByRole('button', { name: '+ פרס פיזי' }).click()
  await mg.getByRole('textbox', { name: 'שם הפרס' }).fill('כדורגל')
  await mg.getByRole('button', { name: 'שמירה' }).click()
  await expect(mg.getByText(boxTitle)).toBeVisible({ timeout: 20_000 })
  await mg.getByRole('group', { name: 'אזורי הקופסאות' }).getByRole('button', { name: 'הענקה' }).click()
  await mg.getByRole('radio', { name: new RegExp(nameA) }).check()
  await mg.getByRole('button', { name: 'הענקת הקופסה' }).click()
  await expect(page.getByText(/הקופסה ניתנה/)).toBeVisible({ timeout: 20_000 })

  // המשתתף פותח את הקופסה: 50 נקודות וכדורגל שמחכה למסירה
  await open(a.page, made.campaign)
  const op = await openBox(a.page, boxTitle)
  await expect(op.getByRole('list', { name: 'מה היה בקופסה' })).toContainText('כדורגל')
  await expect(op.getByRole('list', { name: 'מה היה בקופסה' })).toContainText('50')
  await op.getByRole('button', { name: 'יופי, תודה!' }).click()
  const myBoxes = myArea(a.page).getByRole('region', { name: 'קופסאות הפתעה' })
  await expect(myBoxes.getByRole('listitem').filter({ hasText: 'כדורגל' })).toContainText('מחכה למסירה')

  // המנהל מוסר את הפרס, והמשתתף רואה "נמסר"
  await mg.getByRole('group', { name: 'אזורי הקופסאות' }).getByRole('button', { name: 'פרסים למסירה' }).click()
  await mg.getByRole('button', { name: 'נמסר' }).click()
  await mg.getByRole('button', { name: 'סגירה' }).first().click()
  await a.page.reload()
  await a.page.getByRole('button', { name: 'האזור שלי' }).click()
  await expect(myBoxes.getByRole('listitem').filter({ hasText: 'כדורגל' })).toContainText('נמסר', { timeout: 20_000 })
  await myArea(a.page).getByRole('button', { name: 'סגירה' }).first().click()

  // חנות הפרסים: המנהל פותח את החנות ומוסיף פרס ב-60 נקודות
  await features(page, made.dashboard)
  await page.getByRole('button', { name: 'ניהול החנות: פריטים והזמנות' }).click()
  const shop = page.getByRole('dialog', { name: 'ניהול חנות הפרסים' })
  await shop.getByRole('switch', { name: 'חנות פתוחה למשתתפים' }).click()
  await expect(shop.getByRole('heading', { name: /החנות פתוחה/ })).toBeVisible({ timeout: 20_000 })
  await shop.getByRole('button', { name: 'פרס חדש' }).click()
  await shop.getByRole('textbox', { name: 'שם הפרס' }).fill('מחברת')
  await shop.getByRole('spinbutton', { name: 'מחיר בנקודות' }).fill('60')
  await shop.getByRole('spinbutton', { name: 'כמות במלאי' }).fill('5')
  await shop.getByRole('button', { name: 'הוספה' }).click()
  await expect(shop.getByText('מחברת')).toBeVisible({ timeout: 20_000 })

  // המשתתף: 90 נקודות (40 מהדיווח ו-50 מהקופסה), מממש את המחברת ונשארות 30
  await a.page.reload()
  await a.page.getByRole('region', { name: 'חנות הפרסים' }).getByRole('button', { name: 'לחנות' }).click()
  const store = a.page.getByRole('dialog', { name: 'חנות הפרסים' })
  await expect(store.getByRole('region', { name: 'הנקודות שלך' })).toContainText('90', { timeout: 20_000 })
  await store.getByRole('button', { name: 'לממש: מחברת, 60 נקודות' }).click()
  await store.getByRole('button', { name: 'כן, לממש' }).click()
  await expect(store.getByRole('heading', { name: 'הפרס שמור לך!' })).toBeVisible({ timeout: 20_000 })
  await store.getByRole('button', { name: 'חזרה לחנות' }).click()
  await expect(store.getByRole('region', { name: 'הנקודות שלך' })).toContainText('30', { timeout: 20_000 })

  // המנהל מסמן שהמחברת נמסרה
  await shop.getByRole('tab', { name: /למסירה/ }).click()
  await shop.getByRole('button', { name: `סימון ההזמנה של ${nameA} כנמסרה` }).click()
  await expect(shop.getByRole('tab', { name: 'למסירה (0)' })).toBeVisible({ timeout: 20_000 })
  await shop.getByRole('button', { name: 'סגירה' }).last().click()

  // כרטיסי הגרלה מהמנהל: 5 למשתתף א, 3 למשתתף ב. כל אחד רואה את שלו
  await features(page, made.dashboard)
  const tix = page.getByRole('region', { name: 'כרטיסי הגרלה' })
  const give = async (who: string, n: number) => {
    await tix.getByRole('combobox', { name: 'למי' }).selectOption({ label: who })
    await tix.getByRole('spinbutton', { name: /כמה כרטיסים/ }).fill(String(n))
    await tix.getByRole('textbox', { name: /על מה/ }).fill('עזרה בארגון האירוע')
    await tix.getByRole('button', { name: 'מתן כרטיסים' }).click()
    await expect(tix.getByRole('row', { name: new RegExp(who) })).toContainText(String(n), { timeout: 20_000 })
  }
  await give(nameA, 5)
  await give(nameB, 3)
  await a.page.reload()
  await expect(a.page.getByRole('region', { name: /הכרטיסים שלך להגרלה/ })).toContainText('5')

  // צעד 2 במסד: הריצה מסתיימת לפני דקה (ראו למעלה). רק הריצה של הקמפיין הזה
  const [{ run }] = await sql<{ run: string }>(`select id run from campaign_runs where campaign_id = $1`, [cid])
  expect(run).toMatch(/^[0-9a-f-]{36}$/)
  // ריצה חינמית: ends_at הוא המוקדם מבין הסוף המתוכנן לסוף הזכאות (אילוץ gm_free_entitlement_bounds), ולכן שניהם.
  // session_replication_role עוקף רק את הטריגר שנועל את חלון הריצה אחרי אישור ההגרלה, בטרנזקציה הזאת בלבד
  await sql(`begin; set local session_replication_role = replica; update campaign_runs set scheduled_end_at = now() - interval '1 minute', ends_at = now() - interval '1 minute' where id = '${run}'; commit;`)

  // ההגרלה הסופית: שני פרסים, שני זוכים שונים, מתוך 8 כרטיסים
  await features(page, made.dashboard)
  await draws.getByRole('button', { name: 'הגרלה סופית' }).click({ timeout: 30_000 })
  const ask = page.getByRole('dialog', { name: 'לבצע את ההגרלה הסופית?' })
  await ask.getByRole('button', { name: 'כן, להגריל' }).click()
  await expect(ask).toBeHidden({ timeout: 20_000 })
  const win = draws.getByRole('listitem')
  await expect(win.filter({ hasText: 'אופניים' })).toContainText(new RegExp(`${nameA}|${nameB}`), { timeout: 20_000 })
  await expect(win.filter({ hasText: 'קסדה' })).toContainText(new RegExp(`${nameA}|${nameB}`))
  const [res] = await sql<{ awards: { prize: string; awarded?: boolean }[] }>(`select awards from gm_r36_final_results where campaign_id = $1`, [cid])
  expect(res.awards.length).toBe(2)
})
