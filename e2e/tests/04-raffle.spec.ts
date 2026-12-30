import { test, expect, checkPage } from '../fixtures'
import { activate, createCampaign, joinAndReport, PARTICIPANT, skipTour } from '../flows'

// ההגרלה בהדגמה מתנהלת בדפדפן בלבד (src/features/raffle/RaffleCard.tsx). אף אחד לא מקבל פרס.
test('כרטיסי הגרלה והגרלה', async ({ page, health }) => {
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  // "מעשה חסד" נספר מיד, ולכן הוא כרטיס הגרלה אחד
  await joinAndReport(page, campaign, 'מעשה חסד')
  await expect(page.getByRole('region', { name: 'מה קורה עכשיו' })).toContainText(PARTICIPANT)

  await page.goto(dashboard.replace(/\/?$/, '/features'))
  await skipTour(page)
  // לשונית התוספות נפתחת ב"כל התוספות"; כל נושא סגור עד שלוחצים עליו
  await page.getByRole('tab', { name: 'כל התוספות' }).click()
  await page.locator('summary', { hasText: 'הגרלות ופרסים' }).click()
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'הגרלות', level: 2 }) })
  await card.scrollIntoViewIfNeeded()
  await expect(card.getByText(/כרטיס אחד היום/)).toBeVisible()
  await expect(card.getByRole('row', { name: new RegExp(PARTICIPANT) })).toBeVisible()
  await checkPage(page, health, 'לשונית התוספות: הגרלות')

  await card.getByRole('switch', { name: 'הגרלה יומית פעילה בעמוד הקמפיין' }).or(card.getByRole('checkbox', { name: 'הגרלה יומית פעילה בעמוד הקמפיין' })).click()
  await card.getByRole('button', { name: 'עשיית הגרלה' }).click()
  const wheel = page.getByRole('dialog', { name: 'הגרלה' })
  await expect(wheel.getByText('הזוכה!')).toBeVisible()
  await expect(wheel).toContainText(PARTICIPANT)
  await checkPage(page, health, 'גלגל ההגרלה')
  await wheel.getByRole('button', { name: 'לשמור להגרלה הסופית' }).click()
  await expect(wheel).toBeHidden()
  await expect(card.getByText(/0\s*כרטיסים היום/)).toBeVisible()
  await expect(card.getByText(/1\s*שמורים לסוף/)).toBeVisible()
  await expect(card.getByRole('listitem').filter({ hasText: 'יומית' })).toContainText(PARTICIPANT)

  // הגרלה סופית מהכרטיס השמור
  await card.getByRole('button', { name: 'הגרלה סופית' }).click()
  await expect(wheel.getByText('הזוכה!')).toBeVisible()
  await expect(wheel).toContainText('ההגרלה הסופית')
  await wheel.getByRole('button', { name: 'סגירה' }).click()
  await expect(card.getByRole('listitem').filter({ hasText: 'סופית' })).toContainText(PARTICIPANT)
  await checkPage(page, health, 'אחרי ההגרלה הסופית')

  // בדף הקמפיין ההגרלה היומית מופיעה עם הזוכה האחרון
  await page.goto(campaign)
  const pub = page.locator('section', { has: page.getByRole('heading', { name: /הגרלה יומית/ }) })
  await expect(pub).toContainText(`הזוכה האחרון: ${PARTICIPANT}`)
  await checkPage(page, health, 'דף הקמפיין עם ההגרלה')
})
