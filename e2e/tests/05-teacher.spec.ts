import { test, expect, checkPage } from '../fixtures'
import { PARTICIPANT } from '../flows'

test('מסך המורה (#/teach/demo)', async ({ page, health }) => {
  await page.goto('/#/teach/demo')
  await expect(page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible()
  await expect(page.getByText('סיירת עם כלביא')).toBeVisible()
  await checkPage(page, health, 'מסך המורה')
  const cls = page.getByRole('combobox', { name: 'כיתה' })
  await expect(cls).toHaveValue(/.*/)
  for (const name of ['ארזים', 'אלונים', 'תמרים', 'זיתים', 'כל הכיתות']) {
    await cls.selectOption({ label: name })
    await expect(cls.locator('option:checked')).toHaveText(name)
    await checkPage(page, health, `מסך המורה: ${name}`)
  }
  // משימה שהמורה מסמן (בקמפיין לדוגמה): קודם משתתף מצטרף לכיתה "אלונים", ואז המורה מסמן אותו
  await page.goto('/#/c/demo')
  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  await page.getByRole('dialog', { name: 'על מה מדווחים?' }).getByRole('button', { name: /ביקור אצל קשיש/ }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()

  await page.goto('/#/teach/demo')
  await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: 'אלונים' })
  const row = page.getByRole('button', { name: new RegExp(PARTICIPANT) }).first()
  await expect(row).toHaveAttribute('aria-pressed', 'false')
  await row.click()
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/ממתין לשליחה|סומן/).first()).toBeVisible()
  await checkPage(page, health, 'מסך המורה אחרי סימון')
})
