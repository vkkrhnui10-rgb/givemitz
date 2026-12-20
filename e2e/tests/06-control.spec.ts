import { test, expect, checkPage } from '../fixtures'

// שלב 3: חמישה אזורים (בית, לקוחות, כסף, שירות, מערכת), ובכל אזור לשוניות משנה.
test('ממשק המפעיל (#/control): כל האזורים וכל לשוניות המשנה', async ({ page, health }) => {
  await page.goto('/#/control')
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול GiveMitz' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'ממשק הדגמה' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'מה מחכה לי' })).toBeVisible()
  await checkPage(page, health, 'ממשק המפעיל: בית')
  const areas = page.getByRole('tablist', { name: 'אזורי הניהול' }).getByRole('tab')
  expect(await areas.allInnerTexts()).toEqual(['בית', 'לקוחות', 'כסף', 'שירות', 'מערכת'])
  for (const area of ['לקוחות', 'כסף', 'שירות', 'מערכת']) {
    const tab = page.getByRole('tablist', { name: 'אזורי הניהול' }).getByRole('tab', { name: area, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const subs = page.getByRole('tablist', { name: area }).getByRole('tab')
    const names = (await subs.allInnerTexts()).map((n) => n.trim())
    // אזור עם לשונית אחת בלבד (בהדגמה: לקוחות) מוצג בלי שורת לשוניות משנה
    if (!names.length) await checkPage(page, health, `ממשק המפעיל: ${area}`)
    for (const name of names) {
      const sub = page.getByRole('tablist', { name: area }).getByRole('tab', { name, exact: true })
      await sub.click()
      await expect(sub).toHaveAttribute('aria-selected', 'true')
      await checkPage(page, health, `ממשק המפעיל: ${area} › ${name}`)
    }
  }
})
