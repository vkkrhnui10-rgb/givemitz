import { test, expect, checkPage } from '../fixtures'
import { activate, createCampaign, joinAndReport, PARTICIPANT, skipTour } from '../flows'

/** מחיקת משתתף בקמפיין רגיל (לא בית ספר): שני שלבים, השם יורד מהרשימה, וביטול לא מוחק כלום. */
test('הסרת משתתף מתוך רשימת המשתתפים', async ({ page, health }) => {
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  await joinAndReport(page, campaign, 'שעת התנדבות')
  await page.goto(`${dashboard}/people`)
  await skipTour(page)
  const open = page.getByRole('button', { name: `ניהול ${PARTICIPANT}: שם, קבוצה, בונוס או תיקון נקודות` })
  await open.click()
  const box = page.getByRole('dialog', { name: PARTICIPANT })
  await box.getByRole('button', { name: 'הסרת המשתתף ומחיקת פרטיו' }).click()
  const sure = box.getByRole('group', { name: 'אישור הסרה' })
  await expect(sure).toContainText('אי אפשר לשחזר')
  if (process.env.SHOT) await page.screenshot({ path: `/tmp/rm-${test.info().project.name}.png` })
  await checkPage(page, health, 'חלון הסרת משתתף')
  await sure.getByRole('button', { name: 'ביטול' }).click()
  await expect(sure).toBeHidden()
  await box.getByRole('button', { name: 'הסרת המשתתף ומחיקת פרטיו' }).click()
  await sure.getByRole('button', { name: 'הסרה לצמיתות' }).click()
  await expect(box).toBeHidden()
  await expect(open).toHaveCount(0)
})
