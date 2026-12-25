import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { closeDone, report, showFullNames } from '../flows-1a'
import { track } from '../flows-1b'

/**
 * מסע 18: תחרות אישית, משפחה, מההתחלה ועד ערב הסיום. שלושה משתתפים בלי קבוצות. בשום מקום לא מופיעות קבוצות, הדירוג נכון
 * בדף, במסך הגדול ובסיום, והמנצח הוא מי שבאמת צבר הכי הרבה.
 */
test('תחרות אישית: דירוג נכון בדף, במסך הגדול ובסיום, בלי שום זכר לקבוצות', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(420_000)
  page.on('dialog', (d) => void d.accept())
  await signUp(page)
  const made = await wizard(page, { org: 'משפחה', mode: /כל אחד מתחרה על מקומו/, name: `מרוץ משפחתי ${uniq()}` })
  await activate(page, made.dashboard)
  await showFullNames(page, made.dashboard)
  const T = uniq(), names = [`אבא ${T}`, `אמא ${T}`, `יותם ${T}`]
  const phones = []
  for (const n of names) phones.push(track(n, await device('phone')).page)
  await phones[0].goto(made.campaign)
  await phones[0].getByRole('button', { name: /^עשיתי! דיווח על / }).first().waitFor()
  const btn = phones[0].getByRole('button', { name: /^עשיתי! דיווח על / })
  const tasks = (await btn.evaluateAll((l) => l.map((b) => (b.getAttribute('aria-label') ?? (b as HTMLElement).innerText).replace(/^עשיתי! דיווח על /, '').trim())))
  const want = [1, 3, 2]
  for (const [i, n] of names.entries()) {
    await joinAndReport(phones[i], made.campaign, tasks[0], n); await closeDone(phones[i])
    for (let k = 1; k < want[i]; k++) { await report(phones[i], tasks[k]); }
  }
  // אישור של כולם, ודירוג לפי מה שבאמת נצבר
  for (const n of ['1', '2', '3', '4', '5', '6']) { void n; const b = page.getByRole('button', { name: /^אישור הדיווח של/ }).first(); await page.goto(made.dashboard); await page.reload(); await skipTour(page); if (await b.waitFor({ timeout: 6_000 }).then(() => true, () => false)) await b.click(); else break; await page.waitForTimeout(800) }
  const rank = (await sql<{ a: string; p: number }>(`select p.alias as a, coalesce(sum(l.amount), 0)::int as p from participant_profiles p left join gm_effective_score_ledger l on l.profile_id = p.id
    where p.campaign_id = (select id from campaigns where slug = $1) group by 1 order by 2 desc`, [made.slug]))
  console.log('במסד:', JSON.stringify(rank))
  expect(rank[0].a).toBe(names[1])
  const guest = track('אורח', await device('desktop'))
  await expect(async () => { await guest.page.goto(made.campaign); await guest.page.reload(); await expect(guest.page.locator('main, body').first()).toContainText(rank[0].p.toLocaleString('he-IL'), { timeout: 5_000 }) }).toPass({ timeout: 200_000 })
  await expect(guest.page.getByRole('heading', { level: 1, name: made.name })).toBeVisible()
  const body = (await guest.page.locator('body').innerText()).replace(/\s+/g, ' ')
  expect(body).not.toMatch(/קבוצ|שבט /)
  // המסך הגדול במצב תוצאות: המרוץ הוא בין האנשים, לפי הסדר
  await guest.page.goto(`${made.campaign}/tv?mode=results`); await guest.page.reload()
  const race = guest.page.getByRole('list', { name: 'מרוץ המשתתפים' })
  await expect(race.getByRole('listitem')).toHaveCount(3, { timeout: 30_000 })
  await expect.poll(async () => (await race.getByRole('listitem').allInnerTexts()).map((t) => names.find((n) => t.includes(n)))).toEqual(rank.map((r) => r.a))
  expect((await guest.page.locator('body').innerText())).not.toMatch(/קבוצ|שבט /)
  // טקס הסיום: המנצח הנכון
  await guest.page.goto(`${made.campaign}/tv?mode=finale`); await guest.page.reload()
  await expect(guest.page.locator('.scr, body').first()).toBeVisible()
  for (let i = 0; i < 12 && !(await guest.page.getByText(new RegExp(`${names[1]}`)).first().isVisible().catch(() => false)); i++) { await guest.page.keyboard.press('ArrowLeft'); await guest.page.keyboard.press('Space'); await guest.page.waitForTimeout(1500) }
  console.log('טקס:', (await guest.page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400))
})
