import { test, expect, checkPage } from '../fixtures'

test('ממשק המפעיל (#/control): כל הלשוניות', async ({ page, health }) => {
  await page.goto('/#/control')
  await expect(page.getByRole('heading', { level: 1, name: 'לוח בקרה' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'ממשק הדגמה' })).toBeVisible()
  await checkPage(page, health, 'ממשק המפעיל')
  const tabs = page.getByRole('tablist', { name: 'ממשק המפעיל' }).getByRole('tab')
  const names = await tabs.allInnerTexts()
  expect(names.length).toBeGreaterThanOrEqual(8)
  for (const name of names) {
    const tab = page.getByRole('tab', { name: name.trim(), exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel').or(page.locator('main')).first()).toBeVisible()
    await checkPage(page, health, `ממשק המפעיל: ${name.trim()}`)
  }
})
