import type { Page } from '@playwright/test'
import { test, expect, expectNoHorizontalScroll } from '../fixtures'
import { createCampaign, skipTour } from '../flows'

/**
 * אייפון עם מגרעת: viewport-fit=cover נותן לדף את כל המסך, ואז env(safe-area-inset-*) מקבל ערך אמיתי.
 * כרום מדמה את השוליים האלה (Emulation.setSafeAreaInsetsOverride). בודקים ששום כפתור, קישור או שדה לא נמצא מתחת לפס הבית
 * או מאחורי המגרעת, בטלפון עומד ובטלפון שוכב. זה לא מחליף מבט במכשיר אמיתי.
 */
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'phone', 'טלפון בלבד') })

type Insets = { top: number; right: number; bottom: number; left: number }
const STAND: Insets = { top: 0, right: 0, bottom: 34, left: 0 }
const LIE: Insets = { top: 0, right: 47, bottom: 21, left: 47 }

async function phone(page: Page, w: number, h: number, i: Insets) {
  await page.setViewportSize({ width: w, height: h })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { ...i, topMax: i.top, rightMax: i.right, bottomMax: i.bottom, leftMax: i.left } } as never)
}

/** מה שאפשר ללחוץ עליו ונמצא בשוליים. למטה: רק מה שקבוע למסך (תוכן רגיל נגלל משם). בצדדים: הכול. */
async function hidden(page: Page, i: Insets) {
  await page.waitForFunction(() => !document.querySelector('.ui-skel, .route-wait, .cp-wait, [aria-busy="true"]'), null, { timeout: 10_000, polling: 100 }).catch(() => {})
  await page.waitForTimeout(700)
  return page.evaluate((i) => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
    document.body.append(probe)
    const cs = getComputedStyle(probe), seen = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat)
    probe.remove()
    if (seen.join() !== [i.top, i.right, i.bottom, i.left].join()) return [`השוליים לא הודמו: ${seen}`]
    const out: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [role="tab"], h1, h2')) {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el)
      if (r.width < 2 || r.height < 2 || s.visibility === 'hidden' || Number(s.opacity) < .05) continue
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue
      let fixed = false, clipped = false
      for (let x: HTMLElement | null = el; x; x = x.parentElement) {
        const p = getComputedStyle(x)
        if (p.position === 'fixed') fixed = true
        if (x !== el && /auto|scroll|hidden|clip/.test(p.overflowX + p.overflowY)) { // נגלל בתוך אזור, או חתוך בו: האזור הוא מה שקובע
          const b = x.getBoundingClientRect()
          if (x !== document.body && x !== document.documentElement && (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1)) clipped = true
          if (/auto|scroll/.test(p.overflowY) && x.scrollHeight > x.clientHeight + 1 && x !== document.body && x !== document.documentElement) fixed = false
        }
      }
      if (clipped) continue
      const name = `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 30)}" [${Math.round(r.left)}..${Math.round(r.right)}, ${Math.round(r.top)}..${Math.round(r.bottom)}]`
      if (fixed && r.bottom > innerHeight - i.bottom + 1) out.push('למטה: ' + name)
      if (r.left < i.left - 1 || r.right > innerWidth - i.right + 1) out.push('בצד: ' + name)
    }
    return out
  }, i)
}

for (const [how, w, h, i] of [['עומד', 390, 844, STAND], ['שוכב', 844, 390, LIE]] as const) {
  test(`טלפון ${how}: שום כפתור לא מתחת לפס הבית או מאחורי המגרעת`, async ({ page, health }, info) => {
    test.setTimeout(240_000)
    await phone(page, w, h, i)
    const look = async (where: string) => {
      expect.soft(await hidden(page, i), `${where} (${how})`).toEqual([])
      await expectNoHorizontalScroll(page, `${where} (${how})`)
      await info.attach(`${how}: ${where}`, { body: await page.screenshot(), contentType: 'image/png' })
    }
    for (const [url, where] of [['/#/', 'דף הבית'], ['/#/help', 'עזרה'], ['/#/pricing', 'מחירים'], ['/#/c/demo', 'דף הקמפיין'], ['/#/c/demo/tv', 'מסך גדול'], ['/#/q', 'כניסה לחידון'], ['/#/teach/demo', 'מסך המורה']]) {
      await page.goto(url)
      await expect(page.locator('h1').first()).toBeVisible()
      await look(where)
    }
    await page.goto('/#/c/demo')
    await page.locator('#cp-tasks').scrollIntoViewIfNeeded() // הכפתור הצף עולה כשהכפתור הראשון יוצא מהמסך
    await expect(page.locator('.cp__dock')).toBeVisible()
    await look('דף הקמפיין, הכפתור הצף')
    await page.locator('.cp__dock button').click()
    await expect(page.getByRole('dialog', { name: 'על מה מדווחים?' })).toBeVisible()
    await look('חלון הדיווח')
    await page.keyboard.press('Escape')

    const { dashboard } = await createCampaign(page, health)
    for (const [tab, where] of [['', 'דשבורד'], ['/settings', 'דשבורד, הגדרות'], ['/people', 'דשבורד, אנשים']]) {
      await page.goto(dashboard + tab)
      await skipTour(page)
      await look(where)
    }
  })
}

test('לשוניות משנה: אזור המגע בגובה 44, והמראה נשאר 36', async ({ page, health }) => {
  const { dashboard } = await createCampaign(page, health)
  await page.goto(`${dashboard}/tasks`)
  await skipTour(page)
  const tab = page.locator('.ui-subtabs').first().getByRole('tab').first()
  await expect(tab).toBeVisible()
  const m = await tab.evaluate((el) => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2
    const hit = (y: number) => { const t = document.elementFromPoint(x, y); return !!t && el.contains(t) }
    const box = el.parentElement!
    return { look: r.height, above: hit(r.top - 3.5), below: hit(r.bottom + 3.5), grows: box.scrollHeight - box.clientHeight }
  })
  expect(m).toEqual({ look: 36, above: true, below: true, grows: 0 })
})

test('קישור פגום: הדף "לא נמצא", בלי מסך לבן ובלי שגיאה', async ({ page }) => {
  await page.goto('/#/c/%E0%A4%A')
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toBeVisible()
  const title = await h1.innerText()
  await page.goto('/#/c/demo')
  await expect(page.locator('.cp__hero')).toBeVisible()
  await page.evaluate(() => { location.hash = '#/c/%' })
  await expect(h1).toHaveText(title)
})
