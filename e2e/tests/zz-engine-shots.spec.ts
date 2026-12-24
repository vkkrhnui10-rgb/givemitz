// TEMP-5-2: צילומי השוואה בין מנועים, מודפסים ליומן (אין הורדת artifacts). נמחק לפני הסיום.
import { test, expect } from '../fixtures'
import { PARTICIPANT, skipTour } from '../flows'

test.skip(!process.env.GM_ENGINE_SHOTS, 'רק בריצת ההשוואה')
test.beforeEach(({}, info) => { test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב') })

async function shot(page: import('@playwright/test').Page, name: string) {
  await page.waitForTimeout(700)
  await page.evaluate(() => document.fonts.ready)
  const b = await page.screenshot({ type: 'jpeg', quality: 45, fullPage: false })
  const p = test.info().project.name
  console.log(`--- PNG-BEGIN ${process.env.E2E_BROWSER ?? 'chromium'}-${p}-${name}\n${b.toString('base64')}\n--- PNG-END`)
}

test('צילומים', async ({ page }) => {
  test.setTimeout(180_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/'); await shot(page, 'home')
  await page.goto('/#/c/demo'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await shot(page, 'campaign')
  if (test.info().project.name === 'phone') {
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(500)
    await shot(page, 'campaign-320')
    const m = await page.evaluate(() => {
      const go = document.querySelector('.cp__ctas .cp__go')?.getBoundingClientRect()
      const rows = [...document.querySelectorAll('main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < 700 && r.height > 20 && e.children.length < 4 }).slice(0, 40)
        .map((e) => `${e.tagName.toLowerCase()}.${(typeof e.className === 'string' ? e.className : '').split(' ')[0]} top=${Math.round(e.getBoundingClientRect().top)} h=${Math.round(e.getBoundingClientRect().height)} font=${getComputedStyle(e).fontFamily.split(',')[0]} lh=${getComputedStyle(e).lineHeight}`)
      return { go: go && { top: Math.round(go.top), h: Math.round(go.height) }, vh: innerHeight, rows }
    })
    console.log(`MEASURE ${process.env.E2E_BROWSER ?? 'chromium'} campaign-320 ${JSON.stringify(m.go)} vh=${m.vh}\n  ${m.rows.join('\n  ')}`)
    await page.setViewportSize(size); await page.waitForTimeout(300)
  }
  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  await page.getByRole('dialog', { name: 'על מה מדווחים?' }).getByRole('button', { name: /ביקור אצל קשיש/ }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(PARTICIPANT)
  await shot(page, 'join')
  await who.getByRole('button', { name: 'אלונים' }).click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready).toBeVisible(); await shot(page, 'code')
  await ready.getByRole('button', { name: 'המשך' }).click()
  await page.keyboard.press('Escape'); await page.waitForTimeout(400); await shot(page, 'campaign-joined')
  await page.goto('/#/dashboard/demo'); await skipTour(page); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await shot(page, 'dashboard')
  await page.goto('/#/dashboard/demo/settings'); await skipTour(page); await shot(page, 'settings')
  await page.goto('/#/start'); await shot(page, 'start')
  await page.goto('/#/q'); await shot(page, 'quiz-join')
  await page.goto('/#/c/demo/tv'); await page.waitForTimeout(1500); await shot(page, 'tv')
  await page.goto('/#/campaigns'); await shot(page, 'campaigns')
})

// TEMP-5-2: למה axe לא מדווח ניגודיות נמוכה ב-WebKit/Firefox (בדיקה 11)
test('axe contrast probe', async ({ page }) => {
  const { AxeBuilder } = await import('@axe-core/playwright')
  for (let i = 0; i < 3; i++) {
    await page.setContent('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>בדיקה</title><style>body { font: 16px sans-serif; background: #fff; color: #222; }</style></head><body><main><h1>בדיקת סריקה</h1><p style="color:#bbb">טקסט אפור בהיר מדי</p></main></body></html>')
    const r = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
    const pick = (k: 'violations' | 'incomplete' | 'passes') => r[k].map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} ${JSON.stringify(n.any.map((a) => [a.id, a.message, a.data]))}`).join(' | ')}`)
    console.log(`AXE ${process.env.E2E_BROWSER ?? 'chromium'} ${test.info().project.name} #${i}\n  V: ${pick('violations').join('\n  V: ')}\n  I: ${pick('incomplete').join('\n  I: ')}\n  P: ${pick('passes').join('\n  P: ')}`)
    await page.waitForTimeout(300)
  }
})
