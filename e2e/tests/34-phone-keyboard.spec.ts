import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { PARTICIPANT, skipTour } from '../flows'

/**
 * חלק 2 של משימה 5: המקלדת בטלפון לא מסתירה את השדה שמקלידים בו.
 * אין מקלדת אמיתית בדפדפן של הבדיקה, אז מדמים אותה כמו שפיירפוקס ואנדרואיד עושים: המסך הגלוי מתקצר בגובה המקלדת
 * (336 נקודות, מקלדת אייפון עם שורת ההצעות), והדפדפן גולל את השדה שבפוקוס לתוך המסך (scrollIntoView, כולל scroll-padding).
 * אז בודקים: השדה כולו בתוך המסך הגלוי (visualViewport), ושום דבר (סרגל תחתון, כפתור צף, חלון) לא מכסה את מרכזו.
 * ועוד: הטקסט בשדה לפחות 16 פיקסלים. אחרת ספארי באייפון מגדיל את כל הדף בכניסה לשדה ולא מחזיר אותו.
 * רץ בטלפון (390x844) בכל מנוע; בכרום זה חלק מבדיקות כל בקשת מיזוג.
 */
const KEYBOARD = 336
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'phone', 'מקלדת וירטואלית קיימת רק בטלפון') })

type Hidden = { field: string; why: string }

/** כל שדה טקסט גלוי בתוך scope: פוקוס, "פתיחת מקלדת", גלילה כמו של הדפדפן, ובדיקה שהוא גלוי ולא מכוסה. */
async function typeable(page: Page, scope: Locator, max = 6): Promise<Hidden[]> {
  const out: Hidden[] = []
  const fields = scope.locator('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), [contenteditable="true"]')
  const n = Math.min(await fields.count(), 20)
  const size = page.viewportSize()!
  let done = 0
  for (let i = 0; i < n && done < max; i++) {
    const f = fields.nth(i)
    if (!(await f.isVisible())) continue
    done++
    await f.focus()
    await page.setViewportSize({ width: size.width, height: size.height - KEYBOARD })
    await page.waitForTimeout(200)
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return { name: '?', why: 'הפוקוס לא נשאר בשדה' }
      const name = el.getAttribute('aria-label') || (el as HTMLInputElement).labels?.[0]?.textContent?.trim() || el.getAttribute('placeholder') || el.getAttribute('name') || el.tagName.toLowerCase()
      // אייפון מגדיל את כל הדף כשנכנסים לשדה שהטקסט בו קטן מ-16 פיקסלים, ומשאיר אותו מוגדל
      const fs = parseFloat(getComputedStyle(el).fontSize)
      if (fs < 16) return { name, why: `גודל הטקסט ${fs}px: באייפון כל הדף מוגדל כשנכנסים לשדה` }
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const b = el.getBoundingClientRect()
      const vv = window.visualViewport
      const top = vv ? vv.offsetTop : 0, bottom = top + (vv ? vv.height : window.innerHeight)
      // שדה גבוה מהמסך (תיבת טקסט ארוכה): מספיק שתחילתו גלויה
      const need = Math.min(b.height, 40)
      if (b.top < top - 1 || b.top + need > bottom + 1) return { name, why: `מחוץ למסך הגלוי: ${Math.round(b.top)}..${Math.round(b.bottom)} מול ${Math.round(top)}..${Math.round(bottom)}` }
      const x = Math.min(Math.max(b.left + b.width / 2, 1), window.innerWidth - 1), y = b.top + need / 2
      const hit = document.elementFromPoint(x, y)
      const ok = !!hit && (hit === el || el.contains(hit) || hit.contains(el) || (hit as HTMLLabelElement).htmlFor === el.id || !!hit.closest('label')?.contains(el))
      if (!ok) {
        const d = (e: Element | null) => e ? `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}` : 'כלום'
        let c: Element | null = hit, path = d(hit)
        for (let k = 0; k < 3 && c?.parentElement; k++) { c = c.parentElement; path += ' < ' + d(c) }
        return { name, why: `מכוסה על ידי ${path}` }
      }
      return null
    })
    await page.setViewportSize(size)
    await page.waitForTimeout(100)
    if (r) out.push({ field: r.name, why: r.why })
  }
  return out
}

/**
 * ממצאים ידועים בקבצים שנעולים לעריכה (נרשמו בדוח עם הצעת תיקון). לא מכשילים; כשהשדה מוצג ותוקן,
 * הבדיקה למטה נכשלת ומבקשת למחוק אותו מכאן, כך שאף ממצא לא נשאר כאן בטעות.
 */
const KNOWN: { where: string; field: string; why: RegExp; id: string }[] = [
  // src/pages/campaign/campaign-page.css: .mg__chips input יורש 14.5px מ-.mg. הצעה: font-size: 16px לשדה הזה
  { where: 'דף הקמפיין', field: 'יעד אחר בנקודות', why: /גודל הטקסט 14\.5px/, id: 'F-5-2-02' },
]

function verdict(where: string, hidden: Hidden[]) {
  const known = KNOWN.filter((k) => k.where === where)
  const isKnown = (h: Hidden) => known.some((k) => k.field === h.field && k.why.test(h.why))
  for (const h of hidden.filter(isKnown)) test.info().annotations.push({ type: 'known-finding', description: `${known.find((k) => k.field === h.field)!.id}: ${h.field}: ${h.why}` })
  expect.soft(hidden.filter((h) => !isKnown(h)).map((h) => `${h.field}: ${h.why}`), `שדות שהמקלדת מסתירה ב${where}`).toEqual([])
}

test('משתתף: הצטרפות, קוד שחזור ודיווח', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()

  // כניסה עם קוד שחזור (חלון תחתון)
  await page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' }).click()
  const enter = page.getByRole('dialog').last()
  await enter.getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  await expect(enter.getByRole('textbox', { name: 'קוד שחזור' })).toBeVisible()
  verdict('חלון קוד השחזור', await typeable(page, enter))
  await page.keyboard.press('Escape')
  await expect(enter).toBeHidden()

  // יצירת פרופיל
  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  await page.getByRole('dialog', { name: 'על מה מדווחים?' }).getByRole('button', { name: /ביקור אצל קשיש/ }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await expect(who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' })).toBeVisible()
  verdict('חלון יצירת הפרופיל', await typeable(page, who))
  await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  const sent = page.getByRole('dialog', { name: 'הדיווח נשלח' })
  await expect(sent).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sent).toBeHidden()

  // דף הקמפיין עצמו אחרי ההצטרפות, עם הסרגל התחתון של המשתתף (דיווח נוסף נשלח בלי חלון, אז אין בו שדה)
  verdict('דף הקמפיין', await typeable(page, page.locator('body')))
  const goal = page.getByRole('textbox', { name: 'יעד אחר בנקודות' })
  if (await goal.isVisible()) expect.soft(await goal.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), 'F-5-2-02 תוקן: למחוק אותו מ-KNOWN').toBeLessThan(16)
})

test('מנהל: הרשמה, אשף ודשבורד עם הסרגל התחתון', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/#/start')
  await expect(page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  verdict('הרשמה לאשף', await typeable(page, page.locator('body')))

  await page.goto('/#/login')
  await page.waitForTimeout(500)
  verdict('כניסה', await typeable(page, page.locator('body')))

  for (const tab of ['settings', 'people', 'tasks', 'features']) {
    await page.goto(`/#/dashboard/demo/${tab}`)
    await skipTour(page)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    verdict(`דשבורד, ${tab}`, await typeable(page, page.locator('main'), 8))
  }
})

test('חידון: הצטרפות לחידון', async ({ page }) => {
  await page.goto('/#/q')
  await page.waitForTimeout(800)
  verdict('הצטרפות לחידון', await typeable(page, page.locator('body')))
})
