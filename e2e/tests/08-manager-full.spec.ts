import type { Page } from '@playwright/test'
import { test, expect, checkPage } from '../fixtures'
import { activate, createCampaign, joinAndReport, PARTICIPANT, skipTour } from '../flows'

/**
 * מסלול מנהל מלא במצב הדגמה: אשף, הפעלה, משימה חדשה (הוספה, כיבוי והדלקה), אישור דיווח, הגרלה,
 * ותוספות: כיבוי ב"פועלות אצלי", החזרה מ"להוסיף".
 */
const TASK = 'משימת בדיקה חדשה'
// השם של המתג משתנה עם המצב: "<משימה> פעילה" / "<משימה> כבויה"
const TASK_SWITCH = new RegExp(`^${TASK} (פעילה|כבויה)$`)
const activeCount = async (page: Page) => Number((await page.getByRole('tab', { name: /^פועלות אצלי/ }).innerText()).match(/\d+/)?.[0] ?? NaN)

test('מנהל: אשף, משימות, אישור דיווח, הגרלה ותוספות', async ({ page, health }) => {
  test.setTimeout(240_000)
  // באג ידוע (docs/reports/finish-abc-b.md): ברוחב 320 לשונית "משימות" רחבה ב-16 פיקסלים מהמסך, כי שם משימה ארוך
  // לא מתקצר (src/pages/dashboard/tabs/Tasks.tsx שורה 84: ui-ellipsis על <b> שהוא flex לפי dashboard.css שורה 87).
  // test.fail: הבדיקה צפויה להיכשל עד התיקון, ותהפוך לאדומה כשהבאג יתוקן, כדי להסיר את השורה הזו.
  test.fail(test.info().project.name === 'w320', 'לשונית המשימות גולשת לצדדים ברוחב 320')
  const { dashboard, campaign } = await createCampaign(page, health, { check: true })
  await activate(page, dashboard)
  await checkPage(page, health, 'דשבורד אחרי הפעלה')

  // משימה חדשה באישור ידני
  await page.goto(dashboard.replace(/\/?$/, '/tasks'))
  await skipTour(page)
  await expect(page.getByRole('tab', { name: 'משימות', exact: true })).toHaveAttribute('aria-selected', 'true')
  await checkPage(page, health, 'דשבורד: משימות')
  await page.getByRole('button', { name: 'משימה חדשה' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'משימה חדשה' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('button', { name: 'הוספה' })).toBeDisabled()
  await dlg.getByRole('radio', { name: 'התנדבות' }).check()
  await dlg.getByRole('textbox', { name: 'שם המשימה' }).fill(TASK)
  await dlg.getByRole('spinbutton', { name: 'נקודות' }).fill('25')
  await dlg.getByRole('group', { name: 'תדירות' }).getByRole('button', { name: 'ללא הגבלה' }).click()
  await dlg.getByRole('group', { name: 'אישור' }).getByRole('button', { name: 'ידני, על ידי המארגנים' }).click()
  await checkPage(page, health, 'דשבורד: משימה חדשה')
  await dlg.getByRole('button', { name: 'הוספה' }).click()
  await expect(dlg).toBeHidden()
  const row = page.getByRole('listitem').filter({ hasText: TASK })
  await expect(row).toContainText('+25')
  const sw = row.getByRole('switch', { name: TASK_SWITCH })
  await expect(sw).toBeChecked()
  // כיבוי והדלקה של המשימה
  await sw.click()
  await expect(sw).not.toBeChecked()
  await expect(sw).toHaveAccessibleName(`${TASK} כבויה`)
  await page.goto(campaign)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: `עשיתי! דיווח על ${TASK}` })).toHaveCount(0)
  await page.goto(dashboard.replace(/\/?$/, '/tasks'))
  await skipTour(page)
  await sw.click()
  await expect(sw).toBeChecked()
  await expect(sw).toHaveAccessibleName(`${TASK} פעילה`)
  await checkPage(page, health, 'דשבורד: משימות אחרי עריכה')

  // משתתף מדווח על המשימה החדשה, והיא ממתינה לאישור
  await joinAndReport(page, campaign, TASK)
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: TASK }) })).toContainText('ממתין לאישור')
  await checkPage(page, health, 'דף הקמפיין אחרי דיווח')

  // אישור בדשבורד
  await page.goto(dashboard)
  await skipTour(page)
  await expect(page.getByRole('button', { name: '1 ממתינים לאישור' })).toBeVisible()
  await page.getByRole('button', { name: `אישור הדיווח של ${PARTICIPANT}` }).click()
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible()
  await expect(page.getByText(/25\s*נקודות מאושרות/)).toBeVisible()
  await checkPage(page, health, 'דשבורד אחרי אישור')

  // תוספות: "פועלות אצלי"
  await page.goto(dashboard.replace(/\/?$/, '/features'))
  await skipTour(page)
  const mine = page.getByRole('tab', { name: /^פועלות אצלי/ })
  await expect(mine).toHaveAttribute('aria-selected', 'true')
  await checkPage(page, health, 'דשבורד: תוספות פועלות')
  const before = await activeCount(page)
  expect(before).toBeGreaterThan(0)
  const streak = page.getByRole('region', { name: 'תוספות שפועלות בקמפיין' }).getByRole('switch', { name: 'רצף יומי פעיל' })
  await expect(streak).toBeChecked()
  await streak.click()
  await expect.poll(() => activeCount(page)).toBe(before - 1)
  await expect(page.getByRole('region', { name: 'תוספות שפועלות בקמפיין' }).getByRole('switch', { name: 'רצף יומי פעיל' })).toHaveCount(0)

  // "להוסיף": מוצאים את הרצף בחיפוש ומפעילים שוב
  await page.getByRole('tab', { name: 'להוסיף' }).click()
  await expect(page.getByRole('tab', { name: 'להוסיף' })).toHaveAttribute('aria-selected', 'true')
  await checkPage(page, health, 'דשבורד: תוספות להוסיף (הגרלות)')
  await page.getByRole('searchbox', { name: 'חיפוש יכולת' }).fill('רצף')
  const add = page.getByRole('switch', { name: /^רצף יומי/ }).first()
  await expect(add).toBeVisible()
  await expect(add).not.toBeChecked()
  await add.click()
  await expect(add).toBeChecked()
  await page.getByRole('searchbox', { name: 'חיפוש יכולת' }).fill('')

  // הגרלה: הדיווח המאושר הוא כרטיס
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'הגרלות', level: 2 }) })
  await card.scrollIntoViewIfNeeded()
  await expect(card.getByText(/1\s*כרטיסים היום/)).toBeVisible()
  await card.getByRole('switch', { name: 'הגרלה יומית פעילה בעמוד הקמפיין' }).click()
  await card.getByRole('button', { name: 'עשיית הגרלה' }).click()
  const wheel = page.getByRole('dialog', { name: 'הגרלה' })
  await expect(wheel.getByText('הזוכה!')).toBeVisible()
  await expect(wheel).toContainText(PARTICIPANT)
  await checkPage(page, health, 'גלגל ההגרלה')
  await wheel.getByRole('button', { name: 'לשמור להגרלה הסופית' }).click()
  await expect(wheel).toBeHidden()
  await expect(card.getByText(/1\s*שמורים לסוף/)).toBeVisible()

  // חזרה ל"פועלות אצלי": הרצף חזר
  await page.getByRole('tab', { name: /^פועלות אצלי/ }).click()
  await expect(page.getByRole('region', { name: 'תוספות שפועלות בקמפיין' }).getByRole('switch', { name: 'רצף יומי פעיל' })).toBeChecked()
  expect(await activeCount(page)).toBeGreaterThanOrEqual(before)
  await checkPage(page, health, 'דשבורד: תוספות אחרי שינוי')

  // בדף הקמפיין: הנקודות והזוכה
  await page.goto(campaign)
  await expect(page.getByRole('region', { name: 'מה קורה עכשיו' })).toContainText('+25')
  await expect(page.locator('section', { has: page.getByRole('heading', { name: /הגרלה יומית/ }) })).toContainText(`הזוכה האחרון: ${PARTICIPANT}`)
  await checkPage(page, health, 'דף הקמפיין בסוף מסלול המנהל')
})
