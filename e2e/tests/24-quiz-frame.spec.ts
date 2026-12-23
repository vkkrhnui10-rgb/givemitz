import { test, expect } from '../fixtures'

/** הערת הלל (23.12): הפס סביב השאלה לא תאם לזמן. המסגרת והמספר נמדדים מאותו שעון, גם כשהאנימציות במחשב כבויות. */
for (const motion of ['no-preference', 'reduce'] as const) test(`חידון: הפס המקיף תואם לשעון (${motion})`, async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'מחשב')
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: motion })
  await page.goto('/#/')
  await page.getByRole('button', { name: /להנחות חידון/ }).click()
  const code = (await page.locator('.qh__code').first().innerText()).replace(/\D/g, '')
  const tv = await context.newPage()
  await tv.emulateMedia({ reducedMotion: motion })
  await tv.goto(`/#/qtv/${code}`)
  await page.bringToFront()
  await page.getByRole('button', { name: /מתחילים/ }).click()
  await page.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 20_000 })
  await tv.bringToFront()
  await tv.locator('.qs-clock b').first().waitFor({ timeout: 10_000 })
  for (let i = 0; i < 4; i++) {
    const { sec, share } = await tv.evaluate(() => ({ sec: Number(document.querySelector('.qs-clock b')!.textContent), share: 1 - parseFloat(getComputedStyle(document.querySelector('.qs-fuse rect:last-child')!).strokeDashoffset) / 100 }))
    // המספר מעוגל למעלה לשנייה שלמה, בשאלה של 20 שניות
    expect(Math.abs(share * 20 - (sec - 0.5)), `נשארו ${sec} שניות, הפס מראה ${(share * 20).toFixed(1)}`).toBeLessThanOrEqual(0.8)
    await tv.waitForTimeout(1800)
  }
})
