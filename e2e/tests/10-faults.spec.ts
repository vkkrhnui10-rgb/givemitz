import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { LIVE, mockLive, newState, signedIn, STAFF, type Fault } from '../mock/live'

/**
 * חלק ג: מצבי תקלה. כל מסך ראשי שמדבר עם השרת נטען במצב "חי" מול השרת המדומה (e2e/mock/live.ts), כשכל בקשה לשרת:
 * - offline: נכשלת כאילו אין רשת
 * - slow: מתעכבת 8 שניות ואז עונה כרגיל
 * - server500: עונה 500
 * - shape: עונה 200 עם JSON תקין במבנה לא צפוי
 * - garbage: עונה 200 עם JSON שבור
 * בודקים: אין מסך לבן, מוצגת הודעה בעברית, יש "לנסות שוב", ואחרי שהשרת חוזר הכפתור מחזיר את המסך. אין שגיאה לא תפוסה
 * ואין console.error של הקוד (fixtures.ts). מסכי ההדגמה לא נבדקים כאן: אין להם רשת.
 */
type Screen = { name: string; hash: string; owner: boolean; ready: (p: Page) => Promise<void> }
const SCREENS: Screen[] = [
  { name: 'דף הקמפיין', hash: `#/c/${STAFF.slug}`, owner: false, ready: async (p) => { await expect(p.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible({ timeout: 30_000 }); await expect(p.getByRole('region', { name: 'איך צוברים נקודות?' })).toBeVisible() } },
  { name: 'הקמפיינים שלי', hash: '#/campaigns', owner: true, ready: async (p) => { await expect(p.getByRole('link', { name: `ניהול ${STAFF.campaign}` })).toBeVisible({ timeout: 30_000 }) } },
  { name: 'דשבורד', hash: `#/dashboard/${STAFF.campaignId}`, owner: true, ready: async (p) => { await expect(p.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible({ timeout: 30_000 }) } },
  { name: 'מסך הצוות', hash: `#/staff/${STAFF.campaignId}`, owner: false, ready: async (p) => { await expect(p.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible({ timeout: 30_000 }); await expect(p.getByRole('heading', { name: 'דיווחים שממתינים לאישור' })).toBeVisible() } },
  { name: 'מסך המורה', hash: `#/teach/${STAFF.campaignId}`, owner: false, ready: async (p) => { await expect(p.getByRole('list', { name: /^תלמידים/ })).toBeVisible({ timeout: 30_000 }) } },
]
const FAULTS: Fault[] = ['offline', 'slow', 'server500', 'shape', 'garbage']
const HEB = /[\u0590-\u05FF]{3,}/

/** לא מסך לבן: יש טקסט גלוי בעברית, או (בזמן טעינה) שלד טעינה גלוי. */
async function notBlank(page: Page, where: string, { loading = false } = {}) {
  const text = await page.locator('#root').innerText({ timeout: 10_000 }).catch(() => '')
  if (loading && text.trim().length <= 10) {
    await expect(page.locator('#root .ui-skel').first(), `מסך לבן ב${where}: אין טקסט ואין שלד טעינה`).toBeVisible()
    return
  }
  expect(text.trim().length, `מסך לבן ב${where}`).toBeGreaterThan(10)
  expect(text, `אין טקסט בעברית ב${where}`).toMatch(HEB)
}

/**
 * באגים ידועים (docs/reports/finish-abc-c.md). test.fail: הבדיקה צפויה להיכשל עד התיקון, ותהפוך לאדומה כשיתוקן.
 */
const KNOWN: Record<string, string> = {
  'דשבורד:shape': 'תשובה במבנה לא צפוי מוצגת כקמפיין ריק ("טיוטה", "Invalid Date") בלי הודעת שגיאה: campaignFromAdmin לא בודק את המבנה (src/api/live/liveAdapter.ts שורה 190)',
  'הקמפיינים שלי:shape': 'תשובה במבנה לא צפוי מוצגת כ"עוד אין קמפיינים" בלי הודעת שגיאה (src/api/live/liveAdapter.ts שורה 289)',
}

for (const sc of SCREENS) {
  for (const fault of FAULTS) {
    test(`${sc.name}: ${fault}`, async ({ page, context }) => {
      test.setTimeout(120_000)
      test.fail(!!KNOWN[`${sc.name}:${fault}`], KNOWN[`${sc.name}:${fault}`])
      await signedIn(context)
      const s = newState(); s.owner = sc.owner
      await mockLive(page, s)
      s.fault = fault
      await page.goto(`${LIVE}/${sc.hash}`)

      if (fault === 'slow') {
        // בזמן ההמתנה: יש מסך (שלד, כותרת או הודעת טעינה), לא לבן
        await page.waitForTimeout(2500)
        await notBlank(page, `${sc.name} בזמן טעינה איטית`, { loading: true })
        expect(s.calls.length, 'לא נשלחה שום בקשה לשרת').toBeGreaterThan(0)
        await sc.ready(page)
        return
      }

      const retry = page.getByRole('button', { name: /לנסות שוב|נסו שוב/ }).first()
      await expect(retry, `אין כפתור "לנסות שוב" ב${sc.name} (${fault})`).toBeVisible({ timeout: KNOWN[`${sc.name}:${fault}`] ? 15_000 : 40_000 })
      await notBlank(page, `${sc.name} אחרי תקלה`)
      // ההודעה ליד הכפתור בעברית
      const msg = await page.locator('main, [role="alert"], [role="status"]').first().innerText()
      expect(msg).toMatch(HEB)

      // השרת חוזר: "לנסות שוב" מחזיר את המסך
      s.fault = null
      const before = s.calls.length
      await retry.click()
      await sc.ready(page)
      expect(s.calls.length, 'הכפתור לא שלח בקשה חדשה').toBeGreaterThan(before)
    })
  }
}
