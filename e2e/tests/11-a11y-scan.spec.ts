import { expect, test } from '@playwright/test'
import { scanA11y } from '../a11y'

/**
 * סריקת הנגישות עצמה (e2e/a11y.ts), בלי האפליקציה.
 * הודעה קופצת שמתחילה להופיע בדיוק כש-axe כבר רץ (כמו .pop בדף הקמפיין, ב-CI של claude/integration ב-21.12.2026)
 * נמדדת באמצע ה-fade, עם ניגודיות נמוכה שלא קיימת באמת. הסריקה צריכה לחכות ולמדוד שוב, ובעיה אמיתית עדיין צריכה להיתפס.
 */
const page = (body: string) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>בדיקה</title><style>
  body { font: 16px sans-serif; background: #fff; color: #222; }
  @keyframes fade { from { opacity: .2 } to { opacity: 1 } }
  .in { animation: fade 1.2s ease both; }
</style></head><body><main><h1>בדיקת סריקה</h1>${body}</main></body></html>`

test('a toast that starts fading in while axe runs is measured again after it settles', async ({ page: p }) => {
  await p.setContent(page('<p id="toast" hidden>עדכון: נוספו 10 נקודות</p>'))
  // ההודעה מופיעה ברגע ש-axe מוזרק לדף, כלומר אחרי שהסריקה כבר חיכתה לשקט
  await p.evaluate(() => {
    let v: unknown
    Object.defineProperty(window, 'axe', { configurable: true, get: () => v, set: (x) => { v = x; const t = document.getElementById('toast')!; t.hidden = false; t.classList.add('in') } })
  })
  const { blocking } = await scanA11y(p, 'בדיקת סריקה עם הודעה קופצת', { enforce: false })
  expect(blocking).toEqual([])
})

test('real low contrast is still reported', async ({ page: p }, info) => {
  // axe-core ב-WebKit ובפיירפוקס של Playwright לא מצליח למדוד ניגודיות בדף הזה בחלק מהגדלים ("partially obscured",
  // נמדד בריצות CI של חלק 2 במשימה 5), ומחזיר את הטקסט כ"לא הוכרע" ולא כבעיה. הצבעים זהים בכל מנוע, אז הניגודיות נבדקת בכרום.
  test.skip((process.env.E2E_BROWSER ?? 'chromium') !== 'chromium', `axe לא מודד ניגודיות ב-${process.env.E2E_BROWSER} (${info.project.name})`)
  await p.setContent(page('<p style="color:#bbb">טקסט אפור בהיר מדי</p>'))
  const { blocking } = await scanA11y(p, 'בדיקת סריקה עם ניגודיות אמיתית', { enforce: false })
  expect(blocking.some((b) => b.includes('color-contrast'))).toBe(true)
})
