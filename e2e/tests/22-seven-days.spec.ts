import { test, expect } from '../fixtures'
import { createCampaign, skipTour } from '../flows'

/**
 * סריקה בעיניים (22.12): לוח החודש והגרף השבועי הציגו 5 עמודות במקום 7, וטבלאות הנתונים נחתכו בטלפון.
 * סריקת גלישה לא תופסת את זה (הכול נכנס למסך), ולכן כאן נבדק הסידור עצמו.
 */
test('סקירה: שבוע הוא 7 עמודות בשורה אחת, גם בלוח וגם בגרף', async ({ page, health }) => {
  await createCampaign(page, health)
  await page.goto('/#/dashboard/demo')
  await skipTour(page)
  const oneRow = async (css: string) => {
    await page.locator(css).first().waitFor()
    return page.locator(css).evaluateAll((els) => ({ n: els.length, rows: new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size }))
  }
  expect(await oneRow('.cal__h')).toEqual({ n: 7, rows: 1 })
  expect(await oneRow('.ch__bars > .ch__col')).toEqual({ n: 7, rows: 1 })
  // ה-1 בחודש עומד מתחת ליום הנכון
  const ok = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('.cal__h')], one = document.querySelector('.cal__d')!
    const x = (e: Element) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2 }
    const col = heads.findIndex((h) => Math.abs(x(h) - x(one)) < 3)
    const [m, y] = [...document.querySelectorAll('.ui-card__title')].map((e) => e.textContent ?? '').map((t) => t.match(/(\S+) (20\d\d)/)).filter(Boolean).map((r) => [r![1], +r![2]] as const)[0]
    const month = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString('he-IL', { month: 'long' })).indexOf(m)
    return { col, want: new Date(y, month, 1).getDay() }
  })
  expect(ok.col).toBe(ok.want)
})

test('נתונים: אף טבלה לא נחתכת בטלפון', async ({ page, health }, info) => {
  test.skip(info.project.name !== 'phone', 'טלפון בלבד')
  await createCampaign(page, health)
  await page.goto('/#/dashboard/demo/insights')
  await skipTour(page)
  const cut = () => page.locator('.op__scroll').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.getAttribute('aria-label') ?? e.textContent!.slice(0, 40)))
  await page.getByRole('region', { name: 'טבלת משתתפים' }).waitFor()
  expect(await cut()).toEqual([])
  await page.getByRole('tab', { name: 'הארגון' }).click()
  await page.locator('.op__cards').waitFor()
  expect(await cut()).toEqual([])
})

test('מסך הצוות: מדריך רואה בקופסאות רק את הקבוצה שלו', async ({ page, health }) => {
  await createCampaign(page, health)
  await page.goto('/#/staff/demo')
  const list = page.getByRole('list', { name: 'משתתפים' })
  await expect(list).toBeVisible()
  // בקבוצה הראשונה (ארזים) של הדוגמה אין את "אביב ף׳" מאלונים, המוביל של הקמפיין
  await expect(list.getByRole('button', { name: /הדס/ }).first()).toBeVisible()
  await expect(list.getByRole('button', { name: /אביב/ })).toHaveCount(0)
  await expect(page.getByText('משתתפים', { exact: true }).first().locator('xpath=..')).toContainText('12')
})

test('שם הלשונית בדפדפן לא נשאר של המסך הקודם', async ({ page }) => {
  await page.goto('/#/pricing')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto('/#/city')
  await expect(page).toHaveTitle('קמפיין עירוני · GiveMitz')
  await page.goto('/#/q')
  await expect(page.getByRole('heading', { level: 1, name: 'נכנסים לחידון' })).toBeVisible()
  await expect(page).not.toHaveTitle(/קמפיין עירוני/)
})
