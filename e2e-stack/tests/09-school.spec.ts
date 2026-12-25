import { test, expect, sql } from '../fixtures'
import { activate, signUp, skipTour, uniq, wizard } from '../flows'
import { dumpTracked, markStart, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => {
  if (info.expectedStatus === 'failed') console.log(`[צפוי להיכשל: ${info.title}] ${info.status === 'failed' ? (info.error?.message ?? '').split('\n').slice(0, 3).join(' | ') : 'עבר!'}`)
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

/**
 * מסע 9: בית ספר. מנהלת יוצרת קמפיין לבית ספר, מייבאת רשימת תלמידים מקובץ (שתי כיתות), קובעת שמשימה אחת היא
 * "המורה מסמנת", יוצרת קוד כיתה. תלמידה בטלפון שלה נכנסת עם קוד הכיתה ובוחרת את שמה. מורה (חשבון אחר, מחשב אחר)
 * מקבלת הזמנה לכיתה, נכנסת למסך המורה, רואה רק את הכיתה שלה ומסמנת את התלמידה. הסימון נשמר כדיווח מאושר.
 */
test('בית ספר: ייבוא כיתות, קוד כיתה, תלמידה נכנסת, מורה מסמנת', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  const tag = uniq().slice(0, 4)
  const cls1 = `ז${tag}א`, cls2 = `ז${tag}ב`
  const kids = [[cls1, 'נועה כהן'], [cls1, 'איתי לוי'], [cls2, 'מיכל דוד']] as const

  // המורה פותחת חשבון קודם, כדי שאפשר יהיה להזמין אותה לפי האימייל שלה
  const teacher = track('מורה', await device('desktop'))
  track('מנהלת', page)
  const t = await signUp(teacher.page)

  await signUp(page)
  const made = await wizard(page, { org: 'בית ספר', goal: /משניות, דף יומי/, mode: /קבוצות מתחרות/, length: /יומיים/ })
  await activate(page, made.dashboard)
  const cid = made.dashboard.split('/').pop()!

  // ייבוא תלמידים מקובץ CSV
  await page.goto(`${made.dashboard}/people`)
  await skipTour(page)
  await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
  const school = page.getByRole('tablist', { name: 'בית ספר' })
  await school.getByRole('tab', { name: 'ייבוא תלמידים' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(`כיתה,שם\n${kids.map((k) => k.join(',')).join('\n')}\n`) })
  await expect(page.getByText(/3\s*תלמידים ב-\s*2\s*כיתות/)).toBeVisible()
  await page.getByRole('button', { name: 'בדיקה מול הקמפיין' }).click()
  await page.getByRole('button', { name: 'ייבוא 3 תלמידים' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'הייבוא הושלם' }).first()).toContainText('3 תלמידים חדשים')

  // משימה בסימון מורה
  const task = 'שיעור או למידה מרחוק'
  await school.getByRole('tab', { name: 'משימות ומי מדווח' }).click()
  const row = page.getByRole('listitem').filter({ has: page.getByRole('group', { name: `מי מדווח על ${task}` }) })
  await row.getByRole('button', { name: 'המורה מסמנת' }).click()
  await row.getByRole('button', { name: 'שמירה' }).click()
  await expect(row.getByRole('button', { name: 'שמירה' })).toBeHidden({ timeout: 20_000 })

  // קוד כיתה לכיתה הראשונה
  await school.getByRole('tab', { name: 'כניסה לתלמידים' }).click()
  await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: `${cls1} (0/2 נכנסו)` })
  await page.getByRole('button', { name: 'יצירת קוד כיתה' }).click()
  const codeEl = page.locator('.sch-code b.num')
  await expect(codeEl).toHaveText(/^[A-Z0-9-]{6,14}$/, { timeout: 20_000 })
  const code = (await codeEl.innerText()).trim()

  // הזמנת המורה לכיתה הראשונה
  await school.getByRole('tab', { name: 'מורות ומורים' }).click()
  await page.getByRole('textbox', { name: 'אימייל של המורה' }).fill(t.email)
  await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: cls1 })
  await page.getByRole('button', { name: 'יצירת הזמנה' }).click()
  const invite = await page.getByRole('link', { name: /#\/team\// }).getAttribute('href', { timeout: 20_000 })

  // התלמידה: קוד הכיתה מהמורה, בוחרת את השם שלה. השם שנבחר נעלם מהרשימה
  const kid = track('תלמידה', await device('phone'))
  await kid.page.goto(`/#/claim/${made.slug}`)
  await kid.page.getByRole('textbox', { name: 'קוד הכיתה מהמורה' }).fill(code)
  await kid.page.getByRole('button', { name: 'המשך' }).click()
  const names = kid.page.getByRole('group', { name: `כיתה ${cls1}: מי אתם?` })
  await expect(names.getByRole('radio')).toHaveCount(2)
  await expect(names.getByRole('radio', { name: 'מיכל דוד' })).toHaveCount(0)
  await names.getByRole('radio', { name: 'נועה כהן' }).check()
  await kid.page.getByRole('button', { name: 'זה אני' }).click()
  await kid.page.getByRole('button', { name: 'כן, זה השם שלי' }).click()
  await expect(kid.page.getByRole('heading', { name: 'ברוכים הבאים, נועה כהן!' })).toBeVisible({ timeout: 30_000 })
  // תלמיד אחר מאותה כיתה כבר לא רואה את "נועה כהן"
  const other = await device('phone')
  await other.page.goto(`/#/claim/${made.slug}?code=${code}`)
  await other.page.getByRole('button', { name: 'המשך' }).click()
  await expect(other.page.getByRole('radio', { name: 'איתי לוי' })).toBeVisible()
  await expect(other.page.getByRole('radio', { name: 'נועה כהן' })).toHaveCount(0)

  // המורה מקבלת את ההזמנה ונכנסת למסך המורה: רואה רק את הכיתה שלה
  await teacher.page.goto(invite!)
  await teacher.page.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(teacher.page.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible({ timeout: 20_000 })
  await teacher.page.goto(`/#/teach/${cid}`)
  await expect(teacher.page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible({ timeout: 30_000 })
  await teacher.page.getByRole('radio', { name: new RegExp(task) }).click()
  const list = teacher.page.getByRole('list', { name: new RegExp(`תלמידים, ${task}`) })
  await expect(list.locator('.sch__mark', { hasText: 'נועה כהן' })).toBeVisible()
  await expect(list.locator('.sch__mark', { hasText: 'מיכל דוד' })).toHaveCount(0)
  const mark = list.locator('.sch__mark', { hasText: 'נועה כהן' })
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(teacher.page.getByText(/ממתינים לשליחה/)).toHaveCount(0, { timeout: 20_000 })

  // הסימון נשמר בשרת: דיווח מאושר אחד לתלמידה על המשימה הזאת
  const rows = await sql<{ status: string }>(
    `select s.status from submissions s join participant_profiles p on p.id = s.profile_id join campaigns c on c.id = p.campaign_id
      join missions m on m.id = s.mission_id where c.slug = $1 and p.alias = $2 and m.title = $3`, [made.slug, 'נועה כהן', task])
  expect(rows.map((r) => r.status.toLowerCase())).toEqual(['approved'])
  // והנקודות מגיעות לתלמידה בדף הקמפיין
  await kid.page.getByRole('link', { name: 'לקמפיין' }).click()
  await expect(kid.page.getByText('נועה כהן').first()).toBeVisible({ timeout: 30_000 })
})
