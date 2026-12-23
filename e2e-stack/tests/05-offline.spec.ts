import { test, expect } from '../fixtures'
import { activate, joinAndReport, signUp, uniq, wizard } from '../flows'
import { campaignId, closeDone, meCard, profilesNamed, submissionsOf } from '../flows-1a'

/**
 * מסע 5: דיווח בלי רשת. משתתף מדווח כשאין קליטה, הרשת חוזרת והדיווח מגיע לשרת פעם אחת בדיוק.
 * שלב א: בלי לרענן (הדף מחזיק את הדיווח ושולח לבד כשהרשת חוזרת).
 * שלב ב: שני דיווחים בלי רשת, ואז רענון הדף עוד בלי רשת (האפליקציה המותקנת, עם ה-service worker), ורק אחר כך רשת.
 * בכל שלב בודקים במסד: כל דיווח נרשם פעם אחת, שום דבר לא אבד ושום דבר לא הוכפל.
 */
test('דיווח בלי רשת: נשמר, נשלח כשהרשת חוזרת, גם אחרי רענון בלי רשת, פעם אחת בדיוק', async ({ page, device }) => {
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  const cid = (await campaignId(made.slug))!

  const a = await device('phone', { serviceWorkers: 'allow' })
  const who = `בלי רשת ${uniq()}`
  await joinAndReport(a.page, made.campaign, 'מעשה חסד', who)
  await closeDone(a.page)
  const [prof] = await profilesNamed(made.slug, who)
  const count = async () => (await submissionsOf(prof.id)).length
  await expect.poll(count).toBe(1)
  const sw = await a.page.evaluate(() => Promise.race([navigator.serviceWorker?.ready.then(() => true) ?? false, new Promise<boolean>((r) => setTimeout(() => r(false), 10_000))]))
  test.info().annotations.push({ type: 'service-worker-ready', description: String(sw) })
  const outbox = () => a.page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '[]').length as number, `givemitz:outbox:${cid}`)

  // שלב א: אין רשת, דיווח אחד, הרשת חוזרת, בלי לגעת בכלום
  await a.context.setOffline(true)
  await expect(a.page.getByRole('status').filter({ hasText: 'אין חיבור' }).first()).toBeVisible()
  await a.page.getByRole('button', { name: 'עשיתי! דיווח על מעשה חסד' }).click()
  const dlg = a.page.getByRole('dialog')
  await expect(dlg.first()).toBeVisible()
  test.info().annotations.push({ type: 'offline-report-dialog', description: (await dlg.first().innerText()).replace(/\s+/g, ' ').slice(0, 200) })
  await closeDone(a.page)
  await expect(meCard(a.page, who)).toContainText('1 דיווחים עוד לא נשלחו')
  expect(await outbox()).toBe(1)
  expect(await count()).toBe(1)
  await a.context.setOffline(false)
  await expect.poll(count, { timeout: 30_000, message: 'הדיווח נשלח לבד כשהרשת חזרה' }).toBe(2)
  await expect(meCard(a.page, who)).not.toContainText('עוד לא נשלחו')
  expect(await outbox()).toBe(0)

  // שלב ב: שני דיווחים בלי רשת, רענון בלי רשת, ואז רשת
  await a.context.setOffline(true)
  for (let i = 0; i < 2; i++) {
    await a.page.getByRole('button', { name: 'עשיתי! דיווח על מעשה חסד' }).click()
    await closeDone(a.page)
  }
  await expect(meCard(a.page, who)).toContainText('2 דיווחים עוד לא נשלחו')
  expect(await outbox()).toBe(2)
  const reload = await a.page.reload().then(() => 'נטען', (e: Error) => `לא נטען: ${e.message.split('\n')[0]}`)
  test.info().annotations.push({ type: 'reload-offline', description: `${reload}; ${(await a.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}` })
  expect(await count()).toBe(2)
  await a.context.setOffline(false)
  // אדם אמיתי פותח שוב את הדף כשיש קליטה
  await a.page.goto(made.campaign)
  await expect.poll(count, { timeout: 30_000, message: 'שני הדיווחים מהרענון נשלחו' }).toBe(4)
  await expect(meCard(a.page, who)).not.toContainText('עוד לא נשלחו')
  // כל ארבעת הדיווחים אושרו אוטומטית בשרת
  await expect.poll(async () => (await submissionsOf(prof.id)).map((s) => s.status), { timeout: 20_000 }).toEqual(['approved', 'approved', 'approved', 'approved'])
  // האם הנקודות מתעדכנות במסך בלי רענון (בתוך 45 שניות)? נרשם; ואחרי רענון הן חייבות להיות נכונות
  const selfUpdated = await expect(meCard(a.page, who)).toContainText(/40\s*נקודות/, { timeout: 45_000 }).then(() => true, () => false)
  test.info().annotations.push({ type: 'points-after-replay-without-reload', description: selfUpdated ? 'התעדכנו לבד' : (await meCard(a.page, who).innerText()).replace(/\s+/g, ' ').slice(0, 80) })
  await a.page.reload()
  await expect(meCard(a.page, who)).toContainText(/40\s*נקודות/, { timeout: 30_000 })

  // עוד רענון ועוד המתנה: שום דבר לא נשלח שוב
  await a.page.reload()
  await a.page.waitForTimeout(6_000)
  await expect(meCard(a.page, who)).toContainText(/0\s*ממתינות לאישור/)
  const subs = await submissionsOf(prof.id)
  expect(subs.length).toBe(4)
  expect(new Set(subs.map((s) => s.req)).size).toBe(4)
  expect(subs.every((s) => s.mission === 'מעשה חסד')).toBe(true)
  expect(await outbox()).toBe(0)
})
