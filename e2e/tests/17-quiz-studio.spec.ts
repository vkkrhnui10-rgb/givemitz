import { test, expect } from '../fixtures'
import { createCampaign, skipTour } from '../flows'

/**
 * סטודיו החידונים וחדר הבקרה: מדביקים שאלות, משלימים מה שחסר, הכול נשמר לבד, מפעילים, ומנחים עד שאלה פתוחה.
 * בקצב "חכם" לחיצה אחת פותחת את השאלה, והיא נסגרת ונחשפת לבד כשכולם ענו (המשתתפים המדומים של ההדגמה).
 * רץ בטלפון, במחשב וב-320.
 */
test.beforeEach(({}, info) => { test.skip(info.project.name === 'w768', '768 נבדק בסריקת המקלדת (12)') })

const TEXT = `1. מהי בירת ישראל?
א. חיפה
ב. ירושלים
תשובה: ב

2. בחנוכה מדליקים נרות (נכון)

3. כמה ימים בשבוע?
א. שישה
ב. שבעה`

test('מהדבקת טקסט ועד חשיפת התשובה', async ({ page, health }) => {
  test.setTimeout(120_000)
  const { dashboard } = await createCampaign(page, health)
  await page.goto(`${dashboard}/quiz`)
  await skipTour(page)
  await page.getByRole('button', { name: /להדביק שאלות/ }).click()
  const add = page.getByRole('dialog', { name: 'הוספת שאלות' })
  await add.getByRole('textbox', { name: /הדביקו שאלות/ }).fill(TEXT)
  await expect(add.getByText('נמצאו 3 שאלות')).toBeVisible()
  await add.getByRole('button', { name: 'הוספת 3 שאלות' }).click()

  const ed = page.getByRole('dialog', { name: 'עורך החידון' })
  await ed.getByRole('textbox', { name: 'שם החידון' }).fill('חידון בדיקה')
  // לשאלה 3 אין תשובה מסומנת: הכפתור מוביל אליה, וסימון אחד משלים
  await ed.getByRole('button', { name: 'הפעלה', exact: true }).click()
  await expect(ed.getByRole('textbox', { name: 'שאלה 3' })).toHaveValue('כמה ימים בשבוע?')
  await ed.getByRole('radio', { name: 'תשובה 2 נכונה' }).click()
  await expect(ed.getByText('החידון מוכן')).toBeVisible()
  await expect(ed.getByText('נשמר', { exact: true })).toBeVisible({ timeout: 10_000 })
  // מחיקה וביטול
  await ed.getByRole('button', { name: 'פעולות על השאלה' }).click()
  await page.getByRole('menuitem', { name: 'מחיקת השאלה' }).click()
  await expect(ed.getByText('2 שאלות', { exact: false }).last()).toBeVisible()
  await ed.getByRole('button', { name: 'ביטול פעולה' }).click()
  await expect(ed.getByText('3 שאלות', { exact: false }).last()).toBeVisible()
  await expect(ed.getByText('נשמר', { exact: true })).toBeVisible({ timeout: 10_000 })
  // כפתור "חזרה" של הטלפון סוגר את העורך ולא יוצא מהמסך, והחידון ברשימה אחרי רענון
  await page.goBack()
  await expect(ed).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'חידון בדיקה' })).toBeVisible()

  await page.getByRole('main').getByRole('button', { name: 'הפעלה', exact: true }).click()
  await page.waitForURL(/#\/host\//)
  await page.getByRole('button', { name: /מתחילים \(/ }).click()
  await page.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 15_000 })
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 15_000 })
  // כולם ענו: נסגר ונחשף לבד, ומכאן המנחה ממשיך
  await expect(page.getByText('חשיפת התשובה')).toBeVisible({ timeout: 40_000 })
  await expect(page.getByText('ירושלים').first()).toBeVisible()
  await page.getByRole('button', { name: 'השהיה', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'החידון מושהה' })).toBeVisible()
  await page.getByRole('button', { name: 'ממשיכים' }).click()
  await expect(page.getByText('חשיפת התשובה')).toBeVisible()
})
