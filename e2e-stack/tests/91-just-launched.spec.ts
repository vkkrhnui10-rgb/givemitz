import { test, expect, HOST } from '../fixtures'
import { activate, signUp, wizard } from '../flows'

/**
 * ממצא (חלק 6): מסך "הקמפיין שלכם מוכן!" מציע לשלוח את הקישור בוואטסאפ עוד לפני ההפעלה. מי שפותח את הקישור לפני
 * ההפעלה, או בשניות שאחריה (לפני שהקובץ הציבורי מתפרסם), רואה "הקישור לא תקין". אחרי שהקמפיין מתפרסם, הדף הפתוח לא
 * מתעדכן לבד עוד כ-90 עד 105 שניות (POLL=90_000 בלקוח של הקובץ הציבורי), אלא אם המשתתף מרענן בעצמו.
 * הבדיקה מצפה שהדף הפתוח יראה את הקמפיין תוך 20 שניות מהפרסום. היום זה לא קורה, ולכן היא מסומנת כנכשלת-צפויה.
 */
test('91: דף שנפתח לפני ההפעלה מציג את הקמפיין זמן קצר אחרי שהוא מתפרסם', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.fail(true, 'F-6-01: הדף הציבורי בודק שוב רק אחרי 90 שניות, ולכן מי שפתח את הקישור מוקדם רואה "הקישור לא תקין" עוד דקה וחצי')
  test.setTimeout(240_000)
  await signUp(page)
  const made = await wizard(page)

  const phone = await device('phone')
  await phone.page.goto(made.campaign)
  await expect(phone.page.getByRole('heading', { name: 'הקישור לא תקין' })).toBeVisible({ timeout: 30_000 })

  await activate(page, made.dashboard)
  const url = `https://${HOST}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${made.slug}.json`
  await expect.poll(async () => (await phone.page.request.get(url)).status(), { timeout: 30_000 }).toBe(200)
  const t0 = Date.now()
  // הקובץ קיים. עכשיו: האם הדף שכבר פתוח אצל המשתתף מראה את הקמפיין?
  const live = phone.page.getByRole('region', { name: 'מה קורה עכשיו' })
  const inTime = await live.waitFor({ timeout: 20_000 }).then(() => true, () => false)
  console.log(`[note] 91: הדף הפתוח ${inTime ? 'התעדכן' : 'לא התעדכן'} תוך ${Math.round((Date.now() - t0) / 1000)} שניות מהפרסום`)
  // רענון ידני כן עובד, כדי שיהיה ברור שהבעיה היא רק ההמתנה
  await phone.page.reload()
  await expect(live).toBeVisible({ timeout: 30_000 })
  expect(inTime, 'הדף שנפתח מוקדם מציג את הקמפיין תוך 20 שניות מהפרסום').toBe(true)
})
    .finally(() => console.log(`[note] 91: הדף הפתוח ${Date.now() - t0 < 20_000 ? 'התעדכן' : 'לא התעדכן'} תוך ${Math.round((Date.now() - t0) / 1000)} שניות מהפרסום`))
  // ורענון ידני כן עובד (כדי שיהיה ברור שהבעיה היא רק ההמתנה)
  await phone.page.reload()
  await expect(phone.page.getByRole('heading', { name: made.name, level: 1 })).toBeVisible()
})
