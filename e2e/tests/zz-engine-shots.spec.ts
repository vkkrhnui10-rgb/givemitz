// TEMP-5-2: מדידות השוואה בין מנועים, מודפסות ליומן (אין הורדת artifacts). נמחק לפני הסיום.
import { test } from '../fixtures'

test.skip(!process.env.GM_ENGINE_SHOTS, 'רק בריצת ההשוואה')

test('320x640 טעינה ראשונה: איפה כפתור הדיווח', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'פעם אחת')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/#/c/demo')
  await page.locator('.cp__ctas .cp__go').waitFor()
  await page.waitForTimeout(1500)
  const m = await page.evaluate(() => {
    const r = (s: string) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return `${Math.round(b.top)}+${Math.round(b.height)}` }
    const hero = document.querySelector('.cp__ctas')?.closest('section, header')
    const kids = hero ? [...hero.querySelectorAll(':scope > *, :scope > * > *')].slice(0, 20).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}=${Math.round(e.getBoundingClientRect().height)}`) : []
    return { go: r('.cp__ctas .cp__go'), inner: `${innerWidth}x${innerHeight}`, client: document.documentElement.clientWidth, vv: visualViewport ? `${visualViewport.width}x${visualViewport.height}@${visualViewport.scale}` : '', coarse: matchMedia('(pointer: coarse)').matches, hover: matchMedia('(hover: hover)').matches, y: scrollY, kids }
  })
  console.log(`MEASURE ${process.env.E2E_BROWSER ?? 'chromium'} ${JSON.stringify(m)}`)
})
