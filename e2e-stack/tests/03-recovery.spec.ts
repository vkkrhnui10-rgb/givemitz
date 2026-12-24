import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, uniq, wizard } from '../flows'
import { approve, closeDone, meCard, note, openRestore, profilesNamed, report, restoreWith, strangerCode, submissionsOf, toasts } from '../flows-1a'

/**
 * מסע 3: יציאה וחזרה עם קוד שחזור.
 * משתתפת בקבוצה מדווחת ומקבלת נקודות, "יוצאת" (הנתונים בטלפון נמחקו), מנסה קוד שגוי, וחוזרת עם הקוד שקיבלה,
 * פעם בטלפון אחר ופעם באותו טלפון. בכל שלב: הנקודות, הקבוצה והדיווחים נשמרים, ואין פרופיל כפול.
 */
test('קוד שחזור: יציאה, קוד שגוי, חזרה מטלפון אחר ומאותו טלפון, בלי לאבד נקודות ובלי פרופיל כפול', async ({ page, device }) => {
  await signUp(page)
  const made = await wizard(page, { mode: /קבוצות מתחרות/ })
  await activate(page, made.dashboard)

  // משתתפת חדשה בקבוצה "שבט ב": דיווח שמחכה לאישור, והמנהל מאשר (40 נקודות)
  const a = await device('phone')
  const who = `חוזרת ${uniq()}`
  const code1 = await joinAndReport(a.page, made.campaign, 'שעת התנדבות', who, 'שבט ב')
  await closeDone(a.page)
  note('recovery-code-length', `${code1.length} תווים`)
  await approve(page, made.dashboard, who)
  await a.page.reload()
  await expect(meCard(a.page, who)).toContainText(/40\s*נקודות/, { timeout: 60_000 })
  const [prof] = await profilesNamed(made.slug, who)
  expect(prof.group).toBe('שבט ב')

  // "יציאה": הנתונים בדפדפן נמחקו (טלפון שאופס, דפדפן אחר, ניקוי היסטוריה)
  await a.page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await a.context.clearCookies()
  await a.page.reload()
  await expect(a.page.getByRole('button', { name: 'כניסה למשתתפים' })).toBeVisible()
  await expect(meCard(a.page, who)).toHaveCount(0)

  // קוד שגוי: קוד זר, והקוד האמיתי עם טעות של תו אחד (כמו בהעתקה ידנית). שניהם נדחים בהודעה ברורה, ואין כניסה
  await openRestore(a.page, made.campaign)
  for (const wrong of [strangerCode(), code1.slice(0, -1) + (code1.endsWith('0') ? '1' : '0')]) {
    const r = await restoreWith(a.page, wrong)
    expect(r.error, `קוד שגוי: ${wrong.slice(0, 12)}…`).toContain('לא מצאנו פרופיל')
  }
  await a.page.keyboard.press('Escape')
  await expect(meCard(a.page, who)).toHaveCount(0)

  // טלפון אחר: הקוד המקורי מחזיר את אותו פרופיל, עם הנקודות והקבוצה
  const b = await device('phone')
  await openRestore(b.page, made.campaign)
  const r2 = await restoreWith(b.page, code1)
  expect(r2.error, 'שחזור בטלפון אחר').toBeUndefined()
  const code2 = r2.next ?? code1
  note('recovery-code-rotates', code2 !== code1 ? 'כן: אחרי שחזור מוצג קוד חדש, והקוד שנרשם על דף כבר לא יעבוד בפעם הבאה' : 'לא')
  const card = meCard(b.page, who)
  await expect(card).toContainText(/40\s*נקודות/, { timeout: 30_000 })
  // הקבוצה בטלפון החדש (נבדק בנפרד בבדיקה הבאה)
  note('group-shown-after-restore', String((await card.innerText()).includes('שבט ב')))

  // דיווח מהטלפון החדש נרשם לאותו פרופיל
  await report(b.page, 'מעשה חסד')
  await expect.poll(async () => (await submissionsOf(prof.id)).map((s) => s.status).sort(), { timeout: 20_000 }).toEqual(['approved', 'approved'])
  await b.page.reload()
  await expect(card).toContainText(/50\s*נקודות/, { timeout: 30_000 })

  // אותו טלפון שאופס: חוזרת עם הקוד האחרון שקיבלה
  await openRestore(a.page, made.campaign)
  const r3 = await restoreWith(a.page, code2)
  expect(r3.error, 'שחזור באותו טלפון').toBeUndefined()
  await expect(meCard(a.page, who)).toContainText(/50\s*נקודות/, { timeout: 30_000 })

  // מה קורה לטלפון השני אחרי שהפרופיל שוחזר במכשיר אחר: רושמים את מה שהמשתתפת רואה
  const before = (await submissionsOf(prof.id)).length
  await b.page.reload()
  // מאז claude/integration (אחרי #81) הדף עצמו אומר שהפרופיל פתוח במכשיר אחר, עוד לפני דיווח
  await expect(b.page.getByText(/פתוח עכשיו במכשיר אחר/).first()).toBeVisible({ timeout: 30_000 })
  const doneBtn = b.page.getByRole('button', { name: 'עשיתי! דיווח על מעשה חסד' })
  if (await doneBtn.isVisible()) { await doneBtn.click(); await b.page.waitForTimeout(4_000) }
  const seen = [...await toasts(b.page).allInnerTexts(), ...await b.page.getByRole('dialog').allInnerTexts(), await b.page.locator('body').innerText()].join(' | ').replace(/\s+/g, ' ')
  note('old-device-after-restore', seen.match(/[^|.]*פתוח עכשיו במכשיר אחר[^|.]*/)?.[0] ?? '(שום הודעה)')
  // ההודעה אומרת מה קרה ומה לעשות (ולא "רק בעלי הקמפיין יכולים")
  expect(seen).toContain('פתוח עכשיו במכשיר אחר')
  expect(seen).not.toContain('בעלי הקמפיין')
  await closeDone(b.page)
  const afterOld = (await submissionsOf(prof.id)).length
  note('old-device-report-counted', String(afterOld - before))

  // אין פרופיל כפול; כל הדיווחים על אותו פרופיל, כל אחד פעם אחת; רק חיבור אחד פעיל
  const all = await profilesNamed(made.slug, who)
  expect(all.map((p) => p.id)).toEqual([prof.id])
  const subs = await submissionsOf(prof.id)
  expect(new Set(subs.map((s) => s.req)).size).toBe(subs.length)
  expect(subs.filter((s) => s.mission === 'שעת התנדבות').map((s) => s.status)).toEqual(['approved'])
  expect(subs.filter((s) => s.mission === 'מעשה חסד').length).toBeGreaterThanOrEqual(1)
  const [cred] = await sql<{ n: string }>('select count(*)::text as n from profile_credentials where profile_id = $1 and revoked_at is null', [prof.id])
  note('active-credentials', cred.n)

  // הקוד הראשון (זה שנרשם על דף) אחרי שני שחזורים
  const c = await device('phone')
  await openRestore(c.page, made.campaign)
  const r4 = await restoreWith(c.page, code1)
  note('first-code-after-two-restores', r4.error ? `נדחה: ${r4.error}` : 'עדיין עובד')
})

/**
 * ממצא F-1a-03: אחרי שחזור במכשיר אחר, הקבוצה של המשתתפת לא מוצגת (השרת לא מחזיר אותה בתשובת השחזור).
 * הבדיקה מצפה להתנהגות הנכונה ומסומנת כנכשלת עד התיקון; כשהשרת יחזיר את הקבוצה היא תתהפך ותתריע.
 */
test('קוד שחזור בקמפיין קבוצות: הקבוצה מוצגת גם בטלפון החדש', async ({ page, device }) => {
  await signUp(page)
  const made = await wizard(page, { mode: /קבוצות מתחרות/ })
  await activate(page, made.dashboard)
  const a = await device('phone')
  const who = `קבוצה ${uniq()}`
  const code = await joinAndReport(a.page, made.campaign, 'מעשה חסד', who, 'שבט ג')
  await closeDone(a.page)
  await expect(meCard(a.page, who)).toContainText('שבט ג')
  const b = await device('phone')
  await openRestore(b.page, made.campaign)
  expect((await restoreWith(b.page, code)).error).toBeUndefined()
  // only the last check is the known finding: a failure anywhere before it (sign-up, wizard, join, restore) is a real failure
  test.fail(true, 'F-1a-03: שחזור במכשיר אחר מאבד את הקבוצה במסך (campaign-api recover-profile לא מחזיר group_id)')
  await expect(meCard(b.page, who)).toContainText('שבט ג', { timeout: 15_000 })
})
