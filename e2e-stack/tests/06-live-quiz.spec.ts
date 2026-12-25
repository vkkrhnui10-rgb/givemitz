import { test, expect, sql, type Device } from '../fixtures'
import { activate, readCode, signUp, uniq, wizard, NAME_FIELD } from '../flows'
import { QUIZ, answer, dumpTracked, enterRoom, markStart, hostGo, joinQuiz, openQuizRoom, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => {
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})


/**
 * מסע 6: חידון חי אמיתי. מנחה במחשב, מסך גדול במחשב אחר, ו-8 שחקנים בטלפונים נפרדים (כל אחד הקשר דפדפן משלו).
 * שלוש שאלות. בשאלה 2 שחקן אחד מאבד רשת: האחרים עונים, המנחה סוגר, והשחקן חוזר לאותו מקום (בלי להיספר פעמיים).
 * לפני שאלה 3 המנחה נעלם (בלי רשת ויוצא מהדף) וחוזר, והמשחק ממשיך מאותה נקודה. בסוף: פודיום, נקודות לקמפיין, ובמסד
 * 8 שחקנים בלבד ו-23 תשובות (8+7+8).
 * רץ פעם אחת לכל דפדפן (בפרויקט של המחשב): כל המכשירים כאן קובעים את הגודל שלהם בעצמם.
 */
test('חידון חי: מנחה, מסך, 8 שחקנים, ניתוק וחזרה של שחקן ושל מנחה', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(420_000)
  // F-1b-02: כשטלפון או המנחה בלי רשת ומגיעה דחיפה, הדף זורק דחייה שלא נתפסה (UNCERTAIN). לא נראה למשתמש; מתועד בדוח
  test.info().annotations.push({ type: 'known-uncaught', description: '^uncaught: UNCERTAIN$' })
  track('מנחה', page)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  const title = `חידון ${uniq()}`
  const { code, hostUrl, tvUrl } = await openQuizRoom(page, made.dashboard, title)

  // המסך הגדול: קוד וברקוד, ומונה המצטרפים
  const tv = track('מסך', await device('desktop'))
  await tv.page.goto(tvUrl)
  await expect(tv.page.getByRole('heading', { name: title })).toBeVisible({ timeout: 30_000 })

  // 8 טלפונים מצטרפים בבת אחת
  const names = Array.from({ length: 8 }, (_, i) => `שחקן${i + 1} ${uniq().slice(0, 4)}`)
  const phones: Device[] = []
  for (let i = 0; i < 8; i++) phones.push(track(`טלפון ${i + 1}`, await device('phone')))
  await Promise.all(phones.map((p, i) => joinQuiz(p.page, code, names[i])))
  for (const p of phones) await expect(p.page.getByRole('heading', { name: 'נכנסת!' })).toBeVisible({ timeout: 30_000 })
  await expect(tv.page.getByText(/8\s*משתתפים בחדר/)).toBeVisible({ timeout: 30_000 })

  // שאלה 1: כולם עונים. 1-5 נכון, 6-8 טועים. השאלה נסגרת לבד כשכולם ענו, והתשובה נחשפת
  await hostGo(page, /מתחילים \(8\)/).click({ timeout: 30_000 })
  const round = async (qi: number, who: Device[], right: (i: number) => boolean) => {
    await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
    await Promise.all(who.map((p, i) => answer(p.page, right(i) ? QUIZ[qi].right : QUIZ[qi].wrong)))
  }
  await round(0, phones, (i) => i < 5)
  await expect(phones[0].page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await expect(phones[7].page.getByText('לא הפעם')).toBeVisible({ timeout: 30_000 })
  await expect(tv.page.getByRole('status').filter({ hasText: /5\s*מתוך\s*8\s*צדקו/ })).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'להמשיך').click()
  await expect(phones[0].page.getByText('המקום שלך')).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'לשאלה הבאה').click()

  // שאלה 2: שחקן 8 מאבד רשת. שבעה עונים, השאלה לא נסגרת לבד (מחכה לו), והמנחה סוגר ידנית
  const lost = phones[7]
  await lost.context.setOffline(true)
  await round(1, phones.slice(0, 7), () => true)
  await hostGo(page, 'לסגור את השאלה').click({ timeout: 30_000 })
  await expect(phones[0].page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'להמשיך').click()
  await expect(phones[0].page.getByText('המקום שלך')).toBeVisible({ timeout: 30_000 })
  // הרשת חוזרת: בלי לגעת בטלפון הוא מגיע לטבלה. ואחר כך גם יוצא מהדף ונכנס שוב מהקישור, לאותו מקום
  await lost.context.setOffline(false)
  await expect(lost.page.getByRole('heading', { name: 'טבלת המובילים' })).toBeAttached({ timeout: 45_000 })
  await lost.page.goto('about:blank')
  await lost.page.goto(`/#/q/${code}`)
  await enterRoom(lost.page)
  await expect(lost.page.getByRole('heading', { name: 'טבלת המובילים' })).toBeAttached({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: /משתתפים\s*8/ })).toBeVisible()

  // לפני שאלה 3 המנחה נעלם: בלי רשת, ויוצא מחדר הבקרה. השחקנים נשארים באותה שאלה
  await hostGo(page, 'לשאלה הבאה').click()
  await expect(phones[0].page.getByText('3 / 3')).toBeVisible({ timeout: 30_000 })
  await page.context().setOffline(true)
  await page.goto('about:blank')
  await phones[0].page.waitForTimeout(5000)
  await expect(phones[0].page.getByText('3 / 3')).toBeVisible()
  await page.context().setOffline(false)
  await page.goto(hostUrl)
  // חוזר לאותה נקודה וממשיך. שאלה 3: כולם עונים נכון, גם מי שחזר
  await round(2, phones, () => true)
  await expect(lost.page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'להמשיך').click()
  await hostGo(page, 'לפודיום').click()
  await hostGo(page, 'לסיים ולשמור נקודות').click({ timeout: 30_000 })
  await page.getByRole('dialog', { name: 'לסיים ולשמור?' }).getByRole('button', { name: 'לסיים ולשמור' }).click()
  await expect(page.getByRole('heading', { name: '🎉 החידון הסתיים' })).toBeVisible({ timeout: 30_000 })

  // המסך: הניקוד של כולם. הטלפון: סיכום אישי ונקודות שנכנסו לקמפיין
  await expect(tv.page.getByRole('heading', { name: 'הניקוד של כולם' })).toBeVisible({ timeout: 30_000 })
  await expect(tv.page.getByText(names[0])).toBeVisible()
  // F-01: מי שיש לו רק את הקוד רואה דמויות בלי שמות, ומשפט שמסביר למנחה איך פותחים עם שמות
  const stranger = track('זר עם הקוד', await device('desktop'))
  await stranger.page.goto(`/#/qtv/${code}`)
  await expect(stranger.page.getByRole('note')).toContainText('בלי שמות', { timeout: 30_000 })
  await expect(stranger.page.getByRole('heading', { name: title })).toBeVisible()
  for (const n of names) await expect(stranger.page.getByText(n)).toHaveCount(0)
  const end = phones[0].page.getByRole('region', { name: 'הסיכום שלך' })
  await expect(end).toContainText(`כל הכבוד, ${names[0]}!`, { timeout: 30_000 })
  await expect(end).toContainText(/3\s*תשובות נכונות/)
  await expect(end).toContainText(/\+\d+ נקודות נכנסות לקמפיין/)

  // במסד: 8 שחקנים (שחקן 8 לא נכפל), 23 תשובות, ופרס קמפיין לכל אחד
  const [db] = await sql<{ players: number; answers: number; awards: number; state: string }>(
    `select (select count(*) from gm_r72_players p where p.run_id = r.id)::int players,
            (select count(*) from gm_r72_answers a where a.run_id = r.id)::int answers,
            (select count(*) from gm_r72_awards w where w.run_id = r.id)::int awards, r.state
       from gm_r72_runs r where r.code = $1 order by r.created_at desc limit 1`, [code])
  expect(db).toEqual({ players: 8, answers: 23, awards: 8, state: 'COMPLETED' })
})

/**
 * 06b: מי שמצטרף לקמפיין דרך קישור של חידון (טלפון חדש) אמור לקבל את קוד השחזור, כמו בהצטרפות רגילה.
 * היום הכרטיס "הפרופיל מוכן" נעלם מיד והטלפון עובר למסך הדמות, כך שהקוד לא מוצג אף פעם.
 */
test('06b: קוד השחזור מוצג גם למי שמצטרף דרך קישור החידון', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  const { code } = await openQuizRoom(page, made.dashboard, `חידון ${uniq()}`)
  const phone = await device('phone')
  await phone.page.goto(`/#/q/${code}`)
  const card = phone.page.getByRole('region', { name: 'נכנסים לחידון! 🎮' })
  await card.getByRole('textbox', { name: NAME_FIELD }).fill(`שחקן ${uniq().slice(0, 4)}`)
  await card.getByRole('button', { name: 'נכנסים לחידון 🎮' }).click()
  const ready = phone.page.getByRole('region', { name: 'הפרופיל מוכן' })
  // only this check is the known finding: the host, the room and the join above must work
  test.fail(true, 'F-1b-01: בהצטרפות דרך קישור חידון קוד השחזור לא מוצג (CampaignPage מעביר לחידון ברגע שיש פרופיל)')
  await readCode(ready, 20_000)
})
