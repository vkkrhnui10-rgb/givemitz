import { test as base, expect, type Page } from '@playwright/test'
import { scanA11y } from './a11y'
import { MOCK_HOST } from './mock/live'

/**
 * בכל בדיקה:
 * - כל שגיאה בקונסול (console.error) וכל חריגה שלא נתפסה בדף נאספות, והבדיקה נכשלת אם יש כאלה.
 * - כל בקשה לכתובת שאינה localhost נחסמת ונרשמת כשגיאה. כך הבדיקות לעולם לא נוגעות בשרת אמיתי.
 * בנוסף, checkPage() בודקת בכל עמוד שאין גלילה לצדדים, שאין שגיאות עד אותו רגע, ושאין בעיות נגישות חמורות (e2e/a11y.ts).
 */
type Health = { errors: string[]; external: string[] }
/** overflowOnly: ברוחבים 320 ו-768 בודקים רק גלישה לצדדים (בלי axe), כדי לא להכפיל את דוח הנגישות. */
export type Opts = { overflowOnly: boolean }

export const test = base.extend<{ health: Health } & Opts>({
  overflowOnly: [false, { option: true }],
  health: [async ({ page, context }, use) => {
    const h: Health = { errors: [], external: [] }
    await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'data:' && url.protocol !== 'blob:', (route) => {
      h.external.push(route.request().url())
      return route.abort('blockedbyclient')
    })
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const loc = m.location()
      // הדפדפן עצמו רושם "Failed to load resource" על כל תשובת שגיאה מהשרת המדומה (403 מכוון, 500 בבדיקות התקלות).
      // זו לא שגיאה של האפליקציה. שגיאה אמיתית (console.error של הקוד או חריגה) עדיין מכשילה.
      if (loc.url?.startsWith(`https://${MOCK_HOST}/`) && m.text().startsWith('Failed to load resource')) return
      h.errors.push(`${m.text()}${loc.url ? ` (${loc.url}:${loc.lineNumber})` : ''}`)
    })
    page.on('pageerror', (e) => h.errors.push(`uncaught: ${e.message}`))
    await use(h)
    expect(h.external, 'בקשות לכתובות מחוץ ל-localhost (נחסמו)').toEqual([])
    expect(h.errors, 'שגיאות בקונסול').toEqual([])
  }, { auto: true }],
})

export { expect }

/** מה שגורם לגלילה לצדדים: אלמנטים שבולטים מעבר לרוחב המסך (לאבחון בלבד). */
async function overflowers(page: Page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth
    const out: string[] = []
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (r.right > w + 1 || r.left < -1) {
        const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
        out.push(`${el.tagName.toLowerCase()}${cls} [${Math.round(r.left)}..${Math.round(r.right)}]`)
        if (out.length >= 8) break
      }
    }
    return out
  })
}

/** אין גלילה לצדדים: רוחב הגלילה של הדף לא עולה על רוחב המסך, וניסיון לגלול הצידה לא זז. */
export async function expectNoHorizontalScroll(page: Page, where: string) {
  const m = await page.evaluate(() => {
    const se = document.scrollingElement ?? document.documentElement
    const y = window.scrollY
    window.scrollTo({ left: -100000, top: y, behavior: 'instant' as ScrollBehavior })
    const a = window.scrollX
    window.scrollTo({ left: 100000, top: y, behavior: 'instant' as ScrollBehavior })
    const b = window.scrollX
    window.scrollTo({ left: 0, top: y, behavior: 'instant' as ScrollBehavior })
    return { scrollWidth: se.scrollWidth, clientWidth: se.clientWidth, a, b }
  })
  const ok = m.scrollWidth <= m.clientWidth + 1 && Math.abs(m.a) < 1 && Math.abs(m.b) < 1
  expect(ok, `גלילה לצדדים ב${where}: רוחב ${m.scrollWidth} מול מסך ${m.clientWidth}. בולטים: ${ok ? '' : (await overflowers(page)).join(', ')}`).toBe(true)
}

/** בדיקת עמוד: אין גלילה לצדדים, עד עכשיו אין שגיאות קונסול, ואין בעיות נגישות חמורות (WCAG A/AA) שלא רשומות כידועות. */
export async function checkPage(page: Page, health: Health, where: string) {
  await page.waitForLoadState('domcontentloaded')
  await expect(page.locator('.route-wait')).toHaveCount(0)
  await expectNoHorizontalScroll(page, where)
  expect(health.errors, `שגיאות בקונסול ב${where}`).toEqual([])
  if ((test.info().project.use as Partial<Opts>).overflowOnly) return
  // הודעה קופצת (.ui-toast) נכנסת באנימציה של 0.45 שניות. axe שמודד אותה באמצע הכניסה רואה ניגודיות נמוכה, וזו בדיקה לא יציבה.
  // מחכים שהאנימציות של ההודעות יסתיימו (עד 2 שניות), ורק אז סורקים.
  await page.evaluate(() => Promise.race([
    Promise.all(Array.from(document.querySelectorAll('.ui-toast')).flatMap((e) => e.getAnimations().map((a) => a.finished.catch(() => undefined)))),
    new Promise((r) => setTimeout(r, 2000)),
  ]))
  await scanA11y(page, where)
}
