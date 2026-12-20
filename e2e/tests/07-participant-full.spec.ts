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
  await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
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
  await restore.getByRole('textbox', { name: 'קוד שחזור' }).fill(code.toLowerCase())
  await restore.getByRole('button', { name: 'שחזור', exact: true }).click()
  await expect(restore).toBeHidden()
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
