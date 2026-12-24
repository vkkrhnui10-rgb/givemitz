import { test, expect, checkPage } from '../fixtures'
import { PARTICIPANT } from '../flows'

/**
 * מסלול משתתף מלא בקמפיין לדוגמה (#/c/demo, מצב הדגמה): הצטרפות, דיווח, קוד שחזור, ואז "מכשיר אחר":
 * מוחקים את הפרופיל מהמכשיר, נכנסים מחדש עם קוד השחזור, ומדווחים שוב.
 */
test('משתתף: הצטרפות, דיווח, קוד שחזור וחזרה ממכשיר אחר', async ({ page, health }) => {
  test.setTimeout(150_000)
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין לדוגמה')

  // הצטרפות + דיווח ראשון
  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  await page.getByRole('dialog', { name: 'על מה מדווחים?' }).getByRole('button', { name: /ביקור אצל קשיש/ }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
  // בדפדפנים איטיים יותר הכפתור נשאר כבוי לפעמים: אומרים מה יש בשדה ואיזו קבוצה מסומנת, במקום לחכות עד סוף הזמן
  await expect(who.getByRole('button', { name: 'יצירת פרופיל' })).toBeEnabled({ timeout: 20_000 }).catch(async (e) => {
    throw new Error(`"יצירת פרופיל" נשאר כבוי. השם בשדה: "${await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).inputValue().catch(() => '?')}", "אלונים" לחוץ: ${await who.getByRole('button', { name: 'אלונים' }).getAttribute('aria-pressed').catch(() => '?')}\n${e}`)
  })
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  const codeEl = ready.getByText(/^[A-Z0-9]{6}$/)
  await expect(codeEl).toBeVisible()
  const code = (await codeEl.innerText()).trim()
  await checkPage(page, health, 'קוד שחזור')
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  const visit = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'ביקור אצל קשיש' }) })
  await expect(visit).toContainText('ממתין לאישור')
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין אחרי דיווח')

  // הפרופיל נשמר בנתוני הקמפיין (בהדגמה: givemitz:db:v1 בדפדפן), אחרת אין ממה לשחזר
  const saved = () => page.evaluate((c) => (localStorage.getItem('givemitz:db:v1') ?? '').includes(`"restoreCode":"${c}"`), code)
  await expect.poll(saved, { message: 'הפרופיל לא נשמר בנתוני הקמפיין' }).toBe(true)

  // "מכשיר אחר": הפרופיל נמחק מהמכשיר הזה. נתוני הקמפיין (מצב הדגמה) נשארים, כמו בשרת.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('givemitz:device:') || k.startsWith('givemitz:outbox:')) localStorage.removeItem(k) })
  await page.reload()
  await expect(page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toHaveCount(0)
  await checkPage(page, health, 'דף הקמפיין במכשיר חדש')

  // חזרה עם קוד שחזור שגוי ואז עם הקוד הנכון
  await page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' }).click()
  const sheet = page.getByRole('dialog').last()
  await sheet.getByRole('button', { name: /קוד שחזור|פרופיל ממכשיר אחר/ }).first().click()
  const restore = page.getByRole('dialog', { name: 'שחזור פרופיל' })
  await expect(restore).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין: שחזור פרופיל')
  await restore.getByRole('textbox', { name: 'קוד שחזור' }).fill('ZZZZZZ')
  await restore.getByRole('button', { name: 'שחזור', exact: true }).click()
  await expect(restore.getByText('לא מצאנו פרופיל עם הקוד הזה בקמפיין.')).toBeVisible()
  expect(await saved(), 'הפרופיל נמחק מנתוני הקמפיין לפני השחזור').toBe(true)
  // באותיות קטנות: השדה הופך לגדולות. בגלל באג הפוקוס (הבדיקה הנפרדת למטה) ההקלדה לפעמים מאבדת אותיות,
  // ולכן כאן ממלאים שוב עד שהערך שלם. הבדיקה הנפרדת היא זו שתופסת את הבאג עצמו.
  const field = restore.getByRole('textbox', { name: 'קוד שחזור' })
  await expect(async () => { await field.fill(code.toLowerCase()); await expect(field).toHaveValue(code, { timeout: 1000 }) }).toPass({ timeout: 15_000 })
  await restore.getByRole('button', { name: 'שחזור', exact: true }).click()
  await expect(restore, 'חלון השחזור נשאר פתוח').toBeHidden({ timeout: 15_000 }).catch(async (e) => {
    throw new Error(`${(e as Error).message}\nבחלון: ${await restore.innerText().catch(() => '')}\nהפרופיל בנתוני הקמפיין: ${await saved()}`)
  })
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
  // הדיווח הקודם עדיין ממתין לאישור
  await expect(visit).toContainText('ממתין לאישור')
  await checkPage(page, health, 'דף הקמפיין אחרי שחזור')

  // דיווח נוסף אחרי החזרה (משימה שנספרת מיד), בלי ליצור פרופיל חדש
  await page.getByRole('button', { name: 'עשיתי! דיווח על עזרה לשכן' }).click()
  await expect(page.getByRole('dialog', { name: 'מי משתתף?' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'מה קורה עכשיו' })).toContainText(PARTICIPANT, { timeout: 20_000 })
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
  await checkPage(page, health, 'דף הקמפיין אחרי דיווח שני')

  // רענון: עדיין מחובר
  await page.reload()
  await expect(page.getByRole('banner').getByRole('button', { name: PARTICIPANT })).toBeVisible()
})

/**
 * שמירה מפני חזרה: Modal ב-src/components/ui/kit.tsx הריץ את האפקט שלו מחדש בכל רינדור (השעון בדף הקמפיין),
 * והשדה איבד פוקוס בערך פעם בשנייה. תוקן (onClose נשמר ב-ref). הבדיקה שומרת שזה לא יחזור.
 */
test('שדה בחלון בדף הקמפיין שומר על הפוקוס בזמן הקלדה', async ({ page }) => {
  // בטלפון ובטאבלט (מסך מגע) זה קורה כל פעם. במחשב הפוקוס בורח לפעמים בלבד, ולכן כאן בודקים רק במסך מגע.
  test.skip(!test.info().project.use.hasTouch, 'נבדק במסך מגע')
  await page.goto('/#/c/demo')
  await page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  const field = page.getByRole('dialog', { name: 'שחזור פרופיל' }).getByRole('textbox', { name: 'קוד שחזור' })
  await field.focus()
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(200)
    await expect(field, `השדה איבד את הפוקוס אחרי ${((i + 1) * 0.2).toFixed(1)} שניות`).toBeFocused({ timeout: 50 })
  }
})
