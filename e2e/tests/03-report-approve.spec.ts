import { test, expect, checkPage } from '../fixtures'
import { activate, createCampaign, joinAndReport, PARTICIPANT, skipTour } from '../flows'

test('דיווח על משימה ואישור בדשבורד', async ({ page, health }) => {
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  await checkPage(page, health, 'דשבורד אחרי הפעלה')

  // "שעת התנדבות" היא משימה באישור מארגן (+40)
  await joinAndReport(page, campaign, 'שעת התנדבות')
  const task = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'שעת התנדבות' }) })
  await expect(task).toContainText('ממתין לאישור')
  await checkPage(page, health, 'דף הקמפיין אחרי דיווח')

  await page.goto(dashboard)
  await skipTour(page)
  await expect(page.getByRole('button', { name: '1 ממתינים לאישור' })).toBeVisible()
  await checkPage(page, health, 'דשבורד עם דיווח ממתין')
  await page.getByRole('button', { name: `אישור הדיווח של ${PARTICIPANT}` }).click()
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible()
  await expect(page.getByText('אין דיווחים שמחכים')).toBeVisible()
  await expect(page.getByText(/40\s*נקודות מאושרות/)).toBeVisible()
  await checkPage(page, health, 'דשבורד אחרי אישור')

  // בדף הקמפיין: הדיווח כבר לא ממתין, והוא מופיע בפעילות עם הנקודות
  await page.goto(campaign)
  await expect(task).not.toContainText('ממתין לאישור')
  await expect(page.getByRole('region', { name: 'מה קורה עכשיו' })).toContainText(PARTICIPANT)
  await expect(page.getByRole('region', { name: 'מה קורה עכשיו' })).toContainText('+40')
  await checkPage(page, health, 'דף הקמפיין אחרי אישור')
})
