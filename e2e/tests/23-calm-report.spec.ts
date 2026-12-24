import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { PARTICIPANT } from '../flows'

/**
 * הערת הלל (23.12): אחרי "עשיתי!" כל הדף קפץ, נטען מחדש, והפס התמלא שוב מאפס. מעשה אחד הוא צעד קטן אחד.
 * מודדים כל פריים אחרי הלחיצה: הדף לא מתחלף, לא קופץ, והמספר בפס רק עולה.
 */
async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __f: { y: number; top: number; pct: number; now: number; same: boolean; wait: boolean }[]; __on: boolean }
    const h1 = document.querySelector('.cp h1'), n = (s: string) => Number((document.querySelector(s)?.textContent ?? '-1').replace(/[^\d-]/g, ''))
    w.__f = []; w.__on = true
    const f = () => {
      const t = document.querySelector('#cp-tasks')
      w.__f.push({ y: Math.round(scrollY), top: t ? Math.round(t.getBoundingClientRect().top) : -9999, pct: n('.gs__pct b'), now: n('.gs__now b'), same: document.querySelector('.cp h1') === h1, wait: !!document.querySelector('.is-settling, .ui-skel') })
      if (w.__on) next()
    }
    // אחרי שהפריים צויר, לא לפניו: מה שהעין רואה
    const next = () => requestAnimationFrame(() => setTimeout(f, 0))
    // מתחילים מרגע הלחיצה עצמה: לפניה הבדיקה גוללת אל הכפתור
    document.addEventListener('click', () => { w.__f = []; next() }, { capture: true, once: true })
  })
}
const frames = (page: Page) => page.evaluate(() => { const w = window as unknown as { __f: { y: number; top: number; pct: number; now: number; same: boolean; wait: boolean }[]; __on: boolean }; w.__on = false; return w.__f })

test('עשיתי!: הדף נשאר במקום, והפס זז רק צעד קטן קדימה', async ({ page }, info) => {
  test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב')
  await page.goto('/#/c/demo')
  const did = (t: string) => page.getByRole('button', { name: `עשיתי! דיווח על ${t}` })
  // גלילה מיידית לאמצע המסך, ולחיצה מתוך הדף: כלי הבדיקה גולל בעצמו לפני לחיצה, וזה נמדד כאילו הדף זז
  // פעם ראשונה: יוצרים פרופיל. רשימת המשימות לא זזה מתחת לאצבע גם כשכרטיס "ההתקדמות שלי" נוסף מעליה
  await did('פרק תהילים').evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(3600)
  await watch(page)
  await did('פרק תהילים').evaluate((b) => (b as HTMLElement).click())
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('group').getByRole('button').first().click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  await page.getByRole('dialog', { name: 'הפרופיל מוכן' }).getByRole('button', { name: 'המשך' }).click()
  // הדיווח הראשון היום: חגיגה מלאה, פעם אחת
  await expect(page.getByRole('dialog', { name: /כל הכבוד/ })).toBeVisible()
  await page.waitForTimeout(2500)
  const a = await frames(page)
  await page.getByRole('dialog', { name: /כל הכבוד/ }).getByRole('button', { name: 'מעולה' }).click()
  await page.waitForTimeout(500)
  // הדיווח השני: בלי חלון ובלי קונפטי
  await did('פרק תהילים').evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(400)
  await watch(page)
  await did('פרק תהילים').evaluate((b) => (b as HTMLElement).click())
  await expect(page.getByText(/נספר! \+\d+ נקודות/)).toBeVisible()
  await page.waitForTimeout(2500)
  const b = await frames(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const [name, f] of [['ראשון', a], ['שני', b]] as const) {
    expect(f.length, name).toBeGreaterThan(10)
    expect(f.every((x) => x.same), `${name}: הדף לא נבנה מחדש`).toBe(true)
    expect(f.some((x) => x.wait), `${name}: אין מסך טעינה`).toBe(false)
    const drops = f.filter((x, i) => i > 0 && (x.now < f[i - 1].now || x.pct < f[i - 1].pct))
    expect(drops, `${name}: המספר בפס לא יורד לרגע`).toEqual([])
    expect(f.at(-1)!.now - f[0].now, `${name}: מעשה אחד = צעד אחד`).toBe(1)
    const tops = f.map((x) => x.top)
    expect(Math.max(...tops) - Math.min(...tops), `${name}: רשימת המשימות לא זזה`).toBeLessThanOrEqual(4)
  }
})

test('במחשב: מי שגולל אחרי הטור הצדדי נשאר במקום כשמגיעות חדשות', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'הטור הצדדי נדבק רק במחשב')
  await page.goto('/#/c/demo')
  const task = page.getByRole('button', { name: 'עשיתי! דיווח על פרק תהילים' })
  await task.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(6000)
  const seen: number[] = []
  for (let i = 0; i < 20; i++) { seen.push(await task.evaluate((b) => Math.round(b.getBoundingClientRect().top))); await page.waitForTimeout(250) }
  expect(Math.max(...seen) - Math.min(...seen)).toBeLessThanOrEqual(2)
  expect(Math.abs(seen[0] - 450)).toBeLessThan(260) // עדיין באמצע המסך, לא נדחף משם
})
