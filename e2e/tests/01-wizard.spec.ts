import { test, expect, checkPage } from '../fixtures'
import { createCampaign, CAMPAIGN, skipTour } from '../flows'

test('יצירת קמפיין באשף, מההרשמה ועד הדשבורד', async ({ page, health }) => {
  const { dashboard, campaign } = await createCampaign(page, health, { check: true })

  await page.goto(dashboard)
  await skipTour(page)
  await expect(page.getByRole('heading', { level: 1, name: CAMPAIGN })).toBeVisible()
  await expect(page.getByText('מוכן להפעלה').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'הפעלת הקמפיין' }).first()).toBeVisible()
  await checkPage(page, health, 'דשבורד אחרי האשף')

  await page.goto(campaign)
  await expect(page.getByRole('heading', { level: 1, name: CAMPAIGN })).toBeVisible()
  await expect(page.getByText('הקמפיין עוד לא הופעל.', { exact: false })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'מצב הדגמה' })).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין החדש')
})
