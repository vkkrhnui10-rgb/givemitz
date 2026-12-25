import { test } from '../fixtures'
import { createCampaign, skipTour } from '../flows'
test('diag', async ({ page, health }, info) => {
  test.setTimeout(120_000)
  test.skip(info.project.name !== 'desktop')
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 200)))
  await page.addInitScript(() => {
    const w = window as unknown as { __log: string[] }; w.__log = []
    let last = performance.now(); setInterval(() => { const n = performance.now(); if (n - last > 700) w.__log.push(`BLOCKED ${Math.round(n - last)}ms at ${Math.round(n)}`); last = n }, 100)
  })
  const { dashboard } = await createCampaign(page, health)
  await page.goto(`${dashboard}/quiz`); await skipTour(page)
  await page.getByRole('button', { name: /הפעלת חידון חנוכה/ }).click()
  await page.getByRole('radio', { name: /באירוע/ }).check({ force: true })
  await page.getByRole('button', { name: /מסך אחד/ }).click()
  const strip = page.getByRole('group', { name: 'ניהול החידון' })
  await strip.getByRole('button', { name: /מתחילים/ }).click()
  await strip.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 15_000 })
  await strip.getByRole('button', { name: 'לסגור את השאלה' }).click({ timeout: 15_000 })
  for (let i = 0; i < 40; i++) {
    console.log(i, await Promise.race([page.evaluate(() => JSON.stringify({ t: Math.round(performance.now()), hid: document.hidden, cls: document.querySelector('.qs')?.className, tiles: [...document.querySelectorAll('.qs-tiles > *')].map((x) => x.className), h2: document.querySelector('main')?.textContent?.slice(0, 90), log: (window as unknown as { __log: string[] }).__log.splice(0) })), new Promise((r) => setTimeout(() => r('NO ANSWER 5s'), 5000))]))
    await page.waitForTimeout(400)
  }
})
