import { test } from '../fixtures'
import { createCampaign, skipTour } from '../flows'
for (const kind of ['asis', 'nosound', 'nocss', 'nocanvas', 'still'])
test(`diag ${kind}`, async ({ page, health }, info) => {
  test.setTimeout(120_000)
  test.skip(info.project.name !== 'desktop')
  page.on('crash', () => console.log(kind, 'CRASH'))
  if (kind === 'still') await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((k) => {
    if (k === 'nosound') { const w = window as unknown as Record<string, unknown>; delete w.AudioContext; delete w.webkitAudioContext; w.AudioContext = undefined; w.webkitAudioContext = undefined }
    if (k === 'nocanvas') HTMLCanvasElement.prototype.getContext = (() => null) as never
    if (k === 'nocss') addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.qs-tile, .qs-tile * { animation: none !important; transition: none !important; filter: none !important }'; document.head.append(s) })
  }, kind)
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
  let last = ''
  for (let i = 0; i < 24; i++) {
    const r = await Promise.race([page.evaluate(() => [...document.querySelectorAll('.qs-tiles > *')].map((x) => x.className.replace(/qs-tile|is-/g, '')).join(',')).catch((e) => `DEAD ${String(e).slice(0, 60)}`), new Promise<string>((r) => setTimeout(() => r('NO ANSWER 5s'), 5000))])
    last = r; if (/DEAD/.test(r)) break
    await new Promise((x) => setTimeout(x, 400))
  }
  console.log('RESULT', kind, last)
})
