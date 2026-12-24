import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, HOST, sql, test } from './fixtures'
import { skipTour } from './flows'

/** עזרים למסעות 3, 4, 5 ו-10 (חלק 1א). בלי page.route ובלי mock: רק לחיצות על המסך וקריאה מהמסד המקומי. */

/** חלון "כל הכבוד" / "הדיווח נשלח" / "לא בטוח שהדיווח נקלט" שנפתח אחרי דיווח: סוגרים אותו אם הוא פתוח. */
export async function closeDone(page: Page) {
  const btn = page.getByRole('dialog').getByRole('button', { name: /^(מעולה|אחר כך)$/ })
  await btn.first().waitFor({ timeout: 8_000 }).catch(() => {})
  if (await btn.first().isVisible().catch(() => false)) await btn.first().click()
  await expect(btn).toHaveCount(0)
}

/** "עשיתי!" על משימה כשכבר יש פרופיל פעיל. */
export async function report(page: Page, task: string) {
  await page.getByRole('button', { name: `עשיתי! דיווח על ${task}` }).click()
  await closeDone(page)
}

/** המשבצת "שלי" בדף הקמפיין (שם, נקודות, ממתינות). */
export const meCard = (page: Page, who: string) => page.getByRole('region', { name: who })

/**
 * המנהל מאשר דיווח של משתתף מתוך הסקירה בדשבורד. הדשבורד טוען את הדיווחים פעם אחת ולא מתעדכן לבד (ממצא),
 * ולכן כמו מנהל אמיתי: פותחים ומרעננים.
 */
export async function approve(page: Page, dashboard: string, who: string) {
  await page.goto(dashboard)
  await page.reload()
  await skipTour(page)
  await page.getByRole('button', { name: `אישור הדיווח של ${who}` }).first().click()
  await expect(page.getByRole('button', { name: `אישור הדיווח של ${who}` })).toHaveCount(0)
}

/** "כניסה למשתתפים" ← "יש לי קוד שחזור". מחזיר את חלון השחזור. */
export async function openRestore(page: Page, campaign: string) {
  await page.goto(campaign)
  await page.getByRole('button', { name: 'כניסה למשתתפים' }).click()
  await page.getByRole('dialog', { name: 'מי משתתף?' }).getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  const dlg = page.getByRole('dialog', { name: 'שחזור פרופיל' })
  await expect(dlg).toBeVisible()
  return dlg
}

/** מזינים קוד בחלון השחזור. מחזיר את הקוד החדש שהשרת נתן (אם הוצג "הפרופיל מוכן"), או את הודעת השגיאה. */
export async function restoreWith(page: Page, code: string): Promise<{ next?: string; error?: string }> {
  const dlg = page.getByRole('dialog', { name: 'שחזור פרופיל' })
  await dlg.getByRole('textbox', { name: 'קוד שחזור' }).fill(code)
  await dlg.getByRole('button', { name: 'שחזור', exact: true }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  const err = dlg.getByRole('alert')
  await expect(ready.or(err).first()).toBeVisible({ timeout: 30_000 })
  if (await err.isVisible().catch(() => false)) return { error: (await err.innerText()).trim() }
  await ready.getByRole('button', { name: 'להציג את הקוד' }).click({ timeout: 30_000 })
  const codeEl = ready.getByText(/^[A-Za-z0-9.-]{6,}$/)
  const next = (await codeEl.innerText()).trim()
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  return { next }
}

/** קוד שחזור במבנה נכון שלא שייך לאף אחד. */
export const strangerCode = () => `${randomUUID()}.${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '')}`

/* ---------- המסד המקומי (קריאה בלבד) ---------- */
export async function campaignId(slug: string) {
  const [r] = await sql<{ id: string }>('select id from campaigns where slug = $1', [slug])
  return r?.id
}
export async function profilesNamed(slug: string, alias: string) {
  return sql<{ id: string; archived: boolean; group: string | null }>(
    `select p.id, p.archived_at is not null as archived, g.name as group from participant_profiles p join campaigns c on c.id = p.campaign_id
     left join campaign_groups g on g.id = p.group_id where c.slug = $1 and p.alias = $2`, [slug, alias])
}
export async function submissionsOf(profileId: string) {
  return sql<{ id: string; req: string; status: string; mission: string }>(
    `select s.id, s.client_request_id::text as req, lower(s.status) as status, m.title as mission from submissions s join missions m on m.id = s.mission_id
     where s.profile_id = $1 order by s.created_at`, [profileId])
}

/**
 * כל מקום במסד שבו מופיע הטקסט: כל טבלה בסכמות public, realtime ו-storage, כל השורה כטקסט.
 * מחזיר "טבלה: מספר שורות". ב-CI המסד חדש ולכן הסריקה מהירה.
 */
export async function dbMentions(text: string): Promise<string[]> {
  const tables = await sql<{ t: string }>(
    `select format('%I.%I', table_schema, table_name) as t from information_schema.tables
     where table_type = 'BASE TABLE' and table_schema in ('public', 'realtime', 'storage', 'auth')`)
  const out: string[] = []
  for (const { t } of tables) {
    const [r] = await sql<{ n: string }>(`select count(*)::text as n from ${t} x where x::text like $1`, [`%${text}%`])
    if (r && r.n !== '0') out.push(`${t}: ${r.n}`)
  }
  return out
}

/** הקבצים הציבוריים של הקמפיין (תמונת המצב שהדף הציבורי קורא). מחזיר את התוכן כטקסט, או '' אם הקובץ לא קיים. */
export async function publicFiles(request: APIRequestContext, slug: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const f of [`snapshots/${slug}.json`, `snapshots-v2/${slug}.json`]) {
    const r = await request.get(`https://${HOST}/storage/v1/object/public/givemitz-public-snapshots/${f}`, { headers: { 'cache-control': 'no-cache' } })
    out[f] = r.ok() ? await r.text() : ''
  }
  return out
}

/** מנהל: משתתפים וקבוצות ← פרטיות והרשאות ← "שם מלא" (ברירת המחדל היא בלי שמות בדף הציבורי). */
export async function showFullNames(page: Page, dashboard: string) {
  await page.goto(`${dashboard}/people`)
  await page.reload()
  await skipTour(page)
  await page.getByRole('tab', { name: 'פרטיות והרשאות' }).click()
  await page.getByRole('group', { name: 'תצוגת שמות' }).getByRole('button', { name: 'שם מלא' }).click()
  await expect(page.locator('.ui-toasts .ui-toast').filter({ hasText: 'הגדרת הפרטיות נשמרה' })).toBeVisible()
}

/** כל הטקסט של דף הקמפיין אצל אורח, אחרי רענון ואחרי שהדף נטען באמת (ולא "טוען את הקמפיין…"). */
export async function guestText(page: Page) {
  await page.reload()
  await page.getByRole('region', { name: 'מה קורה עכשיו' }).waitFor()
  await page.waitForTimeout(1_000)
  return page.locator('body').innerText()
}

/** תצפית שנרשמת גם כהערה לבדיקה וגם ביומן ה-CI (שם אי אפשר להוריד את הדוח). */
export function note(type: string, description: string) {
  test.info().annotations.push({ type, description })
  console.log(`[note] ${test.info().project.name} ${type}: ${description}`)
}

/** הודעות קצרות (toast) שמוצגות עכשיו. */
export const toasts = (page: Page) => page.locator('.ui-toasts .ui-toast')
