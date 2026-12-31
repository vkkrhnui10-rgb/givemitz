import { test, expect, checkPage } from '../fixtures'
import { PARTICIPANT } from '../flows'

// הקמפיין לדוגמה (#/c/demo) מסומן כהדגמה, והדיווח נשמר רק בדפדפן של הבדיקה.
test('הצטרפות משתתף בדף הקמפיין', async ({ page, health }) => {
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'קמפיין לדוגמה' })).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין לדוגמה')

  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await expect(who.getByRole('button', { name: 'יצירת פרופיל' })).toBeDisabled()
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
  await checkPage(page, health, 'יצירת פרופיל')
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()

  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready.getByText(/^[A-Z0-9]{6}$/)).toBeVisible()
  await checkPage(page, health, 'קוד שחזור')
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  // קודם שם וקבוצה, ואז המשימה
  const pick = page.getByRole('dialog', { name: 'על מה מדווחים?' })
  await expect(pick).toBeVisible()
  await checkPage(page, health, 'בחירת משימה')
  await pick.getByRole('button', { name: /ביקור אצל קשיש/ }).click()

  // אחרי ההצטרפות כפתור הכניסה בראש הדף מציג את שם המשתתף
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
  // המשימה שנבחרה דווחה מיד אחרי יצירת הפרופיל, והיא מחכה לאישור מארגן
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'ביקור אצל קשיש' }) })).toContainText('ממתין לאישור')
  await checkPage(page, health, 'דף הקמפיין אחרי ההצטרפות')

  // רענון: המשתתף נשאר מחובר בדפדפן הזה
  await page.reload()
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'ביקור אצל קשיש' }) })).toContainText('ממתין לאישור')
})
