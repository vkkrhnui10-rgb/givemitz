import { expect, test } from '../fixtures'

// During a question the screen shows no characters: whoever answers gets the name on it, once. The host sees the same stage.
test('שאלה פתוחה: בלי דמויות, ושם של מי שענה עולה פעם אחת', async ({ page, context }) => {
  test.setTimeout(90_000)
  await page.goto('/#/')
  await page.getByRole('button', { name: /להנחות חידון/ }).click()
  const code = (await page.locator('.qh__code').first().innerText()).replace(/\D/g, '')
  const tv = await context.newPage()
  await tv.goto(`/#/qtv/${code}`)
  await expect(tv.locator('.qs-crowd li').first()).toBeVisible()
  await page.bringToFront()
  await page.getByRole('button', { name: /מתחילים/ }).click()
  await page.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 20_000 })
  const stage = page.frameLocator('.qh__mirror iframe')
  await expect(stage.locator('.qs-tiles')).toBeVisible()
  await expect(page.locator('.qh__key')).toBeVisible()
  await expect(stage.locator('.qh__key')).toHaveCount(0)
  await tv.bringToFront()
  await expect(tv.locator('.qs-names li').first()).toBeAttached({ timeout: 20_000 })
  await expect(tv.locator('.qs-crowd')).toHaveCount(0)
  expect(await tv.locator('.qs-names li').count()).toBeLessThanOrEqual(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
