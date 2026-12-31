import { test, expect, checkPage } from '../fixtures'
import { LIVE, mockLive, newState, signedIn, STAFF, STUDENTS } from '../mock/live'

/**
 * מדריך ומורה. בהדגמה אין צוות (src/api/demoAdapter.ts: team.overview זורק DEMO_TEAM), ולכן המסלול רץ על שרת הפיתוח
 * השני במצב "חי" מול שרת Supabase מדומה (e2e/mock/live.ts): מדריכה מחוברת לקבוצה "אלונים", דיווח אחד ממתין.
 * שום בקשה לא יוצאת לרשת: כל בקשה לכתובת הפרויקט המומצאת נענית בתוך הבדיקה, וכל כתובת אחרת נחסמת.
 */
test('מדריך ומורה: מסך הצוות, אישור דיווח, כרטיסי הגרלה, מסך המורה וצ׳ופר', async ({ page, context, health }) => {
  test.setTimeout(150_000)
  await signedIn(context)
  const s = await mockLive(page, newState())

  // מסך הצוות
  await page.goto(`${LIVE}/#/staff/${STAFF.campaignId}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible()
  await expect(page.getByText('אתם רואים את הקבוצה שלכם בלבד.')).toBeVisible()
  await expect(page.getByText(/1\s*ממתינים לאישור/)).toBeVisible()
  await checkPage(page, health, 'מסך הצוות')

  // מי הצטרף לקבוצה, וקישור חזרה למי שהחליף טלפון
  await page.getByRole('button', { name: /קוד QR ומי הצטרף/ }).click()
  await page.getByRole('button', { name: STUDENTS[2], exact: true }).click()
  await expect(page.getByRole('button', { name: 'קישור חזרה לטלפון חדש' })).toBeVisible()
  await checkPage(page, health, 'מסך הצוות: מי הצטרף וקישור חזרה')

  // אישור הדיווח הממתין
  await page.getByRole('button', { name: `אישור הדיווח של ${STUDENTS[0]}` }).click()
  await expect(page.getByText('אין דיווחים שממתינים')).toBeVisible()
  await expect(page.getByText(/0\s*ממתינים לאישור/)).toBeVisible()
  expect(s.approved).toHaveLength(1)
  expect(s.calls).toContain('campaign-api:approve-submissions-batch')
  await checkPage(page, health, 'מסך הצוות אחרי אישור')

  // כרטיסי הגרלה לקבוצה
  const tickets = page.getByRole('region', { name: 'כרטיסי הגרלה לקבוצה שלי' })
  await expect(tickets).toContainText('נשארו לך היום 30 כרטיסים')
  await tickets.getByRole('button', { name: `לתת כרטיסים ל${STUDENTS[1]}` }).click()
  const give = page.getByRole('dialog', { name: `כרטיסים ל${STUDENTS[1]}` })
  await expect(give).toBeVisible()
  await checkPage(page, health, 'מסך הצוות: מתן כרטיסים')
  // לוחצים על התווית (הצ'יפ), כמו משתמש. העיגול של הרדיו עצמו מוסתר מאחוריה.
  await give.locator('label').filter({ hasText: /^\s*3\s*$/ }).click()
  await expect(give.getByRole('radio', { name: '3' })).toBeChecked()
  await give.locator('label').filter({ hasText: 'עזרה לחבר' }).click()
  await expect(give.getByRole('radio', { name: 'עזרה לחבר' })).toBeChecked()
  await give.getByRole('button', { name: /לתת 3 כרטיסים/ }).click()
  await expect(give).toBeHidden()
  await expect(tickets).toContainText('נשארו לך היום 27 כרטיסים')
  expect(s.tickets.get([...s.tickets.keys()][0]!)).toBe(3)
  await checkPage(page, health, 'מסך הצוות אחרי מתן כרטיסים')

  // מסך המורה (מהכפתור במסך הצוות)
  await page.getByRole('link', { name: 'מסך המורה' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'מסך המורה' })).toBeVisible()
  const list = page.getByRole('list', { name: /^תלמידים/ })
  // שם הכפתור משתנה אחרי סימון, ולכן מאתרים לפי תחילת השם
  const first = list.getByRole('button', { name: new RegExp(`^${STUDENTS[0]}`) })
  await expect(first).toHaveAttribute('aria-pressed', 'false')
  await checkPage(page, health, 'מסך המורה')
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  // הסימון נשלח אחרי חלון הביטול (5 שניות) ונשמר בשרת
  await expect.poll(() => s.marks.size, { timeout: 20_000 }).toBe(1)
  await checkPage(page, health, 'מסך המורה אחרי סימון')

  // צ׳ופר לתלמידה
  await list.getByRole('button', { name: new RegExp(`^צ'ופר ל${STUDENTS[2]}`) }).click()
  const bonus = page.getByRole('dialog', { name: `צ'ופר ל${STUDENTS[2]}` })
  await expect(bonus).toBeVisible()
  await checkPage(page, health, 'מסך המורה: צ׳ופר')
  await bonus.locator('label').filter({ hasText: /^\s*\+5\s*$/ }).click()
  await expect(bonus.getByRole('radio', { name: '+5' })).toBeChecked()
  await bonus.getByRole('button', { name: 'לתת 5 נקודות' }).click()
  await expect(bonus).toBeHidden()
  await expect.poll(() => s.bonus).toBe(5)

  // כרטיסי הגרלה גם במסך המורה
  await expect(page.getByRole('region', { name: 'כרטיסי הגרלה לקבוצה שלי' })).toContainText('נשארו לך היום 27 כרטיסים')
  await checkPage(page, health, 'מסך המורה בסוף')

  expect(s.unmocked, 'בקשות שאין להן תשובה בשרת המדומה').toEqual([])
})
