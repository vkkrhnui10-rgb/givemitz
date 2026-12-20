import { test, expect, checkPage } from '../fixtures'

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
})
