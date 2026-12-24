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
      // אותה הודעה של הדפדפן בפיירפוקס, כשבקשה לשרת המדומה לא הגיעה בכלל (בדיקות "בלי רשת"): "CORS request did not succeed"
      // פירושו שאין תשובה, לא חסימה של מדיניות. הודעת CORS אחרת (למשל כותרת חסרה) עדיין מכשילה.
      if (m.text().includes(`resource at https://${MOCK_HOST}/`) && m.text().includes('(Reason: CORS request did not succeed)')) return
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
    const name = (el: Element) => {
      const r = el.getBoundingClientRect()
      const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
      return `${el.tagName.toLowerCase()}${cls} [${Math.round(r.left)}..${Math.round(r.right)}]`
    }
    const wide = Array.from(document.querySelectorAll('body *')).filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && (r.right > w + 1 || r.left < -1)
    })
    // the deepest ones first: an element sticking out with no child that sticks out is where the width comes from
    const leaves = wide.filter((el) => !wide.some((x) => x !== el && el.contains(x)))
    const path = (el: Element) => { const out: string[] = []; for (let x: Element | null = el; x && out.length < 5; x = x.parentElement) out.push(name(x).replace(/ \[.*\]$/, '')); return out.join(' < ') }
    // elements in the normal flow (not fixed) whose own content is wider than their box: where the extra width starts
    const inner = Array.from(document.querySelectorAll('body *')).filter((el) => {
      const cs = getComputedStyle(el)
      return cs.position !== 'fixed' && (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1 && cs.overflowX === 'visible' && (el as HTMLElement).clientWidth > 0
    }).filter((el, _i, all) => !all.some((x) => x !== el && el.contains(x)))
    return [...leaves.slice(0, 6).map((el) => 'עלה: ' + name(el) + ' (' + path(el) + ')'), ...inner.slice(0, 6).map((el) => `תוכן רחב: ${name(el)} ${(el as HTMLElement).scrollWidth}/${(el as HTMLElement).clientWidth} (${path(el)})`), ...wide.slice(0, 8).map(name)]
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
  if (!(test.info().project.use as Partial<Opts>).overflowOnly) await scanA11y(page, where)
}
