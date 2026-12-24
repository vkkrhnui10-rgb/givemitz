import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect, type Device } from '../fixtures'
import { activate, signUp, uniq, wizard } from '../flows'
import { QUIZ, answer, dumpTracked, markStart, hostGo, joinQuiz, openQuizRoom, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => { await dumpTracked(info.status !== info.expectedStatus, serverLog) })

/**
 * משימה 5, חלק 3: נגישות של חידון חי אמיתי, שבהדגמה אי אפשר להגיע אליו (שחקן אמיתי בזמן שאלה, אחרי תשובה ובטבלה).
 * בכל עצירה: axe (WCAG 2.x A/AA, כולל ניגודיות) ועץ הנגישות, ושני שחקנים בטלפון עם תנועה מופחתת ובלי.
 * השורות A11Y| ו-ARIA ביומן הן הראיה לדוח docs/A11Y_REPORT_HE.md (המסכים בקבצים חסומים: src/features/quiz/**).
 * הבדיקה נכשלת רק על מה שחשוב לשחקן עיוור: כפתורי התשובה עם שם, והודעה מוקראת אחרי שענה.
 */
async function look(p: Page, where: string, rows: string[]) {
  await p.waitForTimeout(600)
  const r = await new AxeBuilder({ page: p } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze().catch(() => null)
  for (const v of r?.violations ?? []) for (const n of v.nodes.slice(0, 4)) rows.push(`A11Y|stack|${where}|axe:${v.id}|${v.impact}|${n.target.join(' ')} ${n.html.replace(/\s+/g, ' ').slice(0, 120)}`)
  const snap = (await p.locator('body').ariaSnapshot()).split('\n').slice(0, 70).join('\n')
  console.log(`ARIA-BEGIN stack ${where}\n${snap}\nARIA-END`)
  return snap
}

test('נגישות בחידון חי: מסך השחקן בזמן שאלה, אחרי תשובה ובטבלה; המנחה והמסך הגדול', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  test.info().annotations.push({ type: 'known-uncaught', description: '^uncaught: UNCERTAIN$' })
  const rows: string[] = []
  track('מנחה', page)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  const title = `חידון ${uniq()}`
  const { code } = await openQuizRoom(page, made.dashboard, title)
  const tv = track('מסך', await device('desktop'))
  await tv.page.goto(`/#/qtv/${code}`)
  await expect(tv.page.getByRole('heading', { name: title })).toBeVisible({ timeout: 30_000 })
  const a = track('שחקן', await device('phone')), b = track('שחקן במצב תנועה מופחתת', await device('phone'))
  await b.page.emulateMedia({ reducedMotion: 'reduce' })
  const players: Device[] = [a, b]
  await Promise.all(players.map((p, i) => joinQuiz(p.page, code, `נגיש${i + 1} ${uniq().slice(0, 4)}`)))
  await look(a.page, 'שחקן: בחדר, לפני ההתחלה', rows)

  await hostGo(page, /מתחילים \(2\)/).click({ timeout: 30_000 })
  await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
  const tile = a.page.getByRole('button', { name: new RegExp(`: ${QUIZ[0].right}$`) })
  await expect(tile).toBeEnabled({ timeout: 30_000 })
  const q = await look(a.page, 'שחקן: בזמן שאלה', rows)
  await look(page, 'מנחה: בזמן שאלה', rows)
  await look(tv.page, 'מסך גדול: בזמן שאלה', rows)
  // השעון: role=timer (שקט) או טקסט שנקרא כשמגיעים אליו; ומה נשמע כשהזמן עובר
  const timer = await a.page.evaluate(() => [...document.querySelectorAll('[role=timer],[role=progressbar],[aria-live]:not([aria-live="off"]),[role=status]')].map((e) => `${e.getAttribute('role') ?? 'live=' + e.getAttribute('aria-live')}${e.getAttribute('aria-label') ? ' "' + e.getAttribute('aria-label') + '"' : ''}: ${(e.textContent ?? '').trim().slice(0, 40)}`))
  rows.push(`A11Y|stack|שחקן: בזמן שאלה|live-regions|info|${timer.join(' ; ') || 'אין אזור חי ואין שעון מסומן'}`)
  // מקלדת: Tab מגיע לכפתורי התשובה, ו-Enter עונה
  let reached = false
  for (let i = 0; i < 15 && !reached; i++) { await a.page.keyboard.press('Tab'); reached = await tile.evaluate((t) => t === document.activeElement || t.contains(document.activeElement)) }
  rows.push(`A11Y|stack|שחקן: בזמן שאלה|keyboard|${reached ? 'info' : 'high'}|${reached ? 'Tab מגיע לתשובה הנכונה' : 'Tab לא מגיע לכפתורי התשובה'}`)
  if (reached) await a.page.keyboard.press('Enter')
  else await tile.click()
  await expect(a.page.getByRole('status').filter({ hasText: /התשובה נקלטה|הזמן נגמר/ })).toBeVisible({ timeout: 20_000 })
  await look(a.page, 'שחקן: אחרי תשובה', rows)
  await answer(b.page, QUIZ[0].wrong)
  await expect(a.page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await look(a.page, 'שחקן: חשיפת התשובה', rows)
  await look(b.page, 'שחקן (תנועה מופחתת): חשיפת התשובה', rows)
  const moving = await b.page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running' && (x.effect?.getComputedTiming().iterations === Infinity || Number(x.effect?.getComputedTiming().duration) >= 400)).map((x) => `${(x as CSSAnimation).animationName ?? 'js'} על ${((x.effect as KeyframeEffect | null)?.target as Element | null)?.className ?? ''}`.slice(0, 80)))
  rows.push(`A11Y|stack|שחקן (תנועה מופחתת): חשיפת התשובה|reduced-motion|${moving.length ? 'medium' : 'info'}|${moving.length ? `עדיין זזים: ${moving.slice(0, 5).join(' ; ')}` : 'אין אנימציה ארוכה או אינסופית'}`)
  await hostGo(page, 'להמשיך').click()
  await expect(a.page.getByText('המקום שלך')).toBeVisible({ timeout: 30_000 })
  await look(a.page, 'שחקן: המקום שלך', rows)
  await look(tv.page, 'מסך גדול: טבלה', rows)
  console.log(`A11Y-BEGIN stack quiz (${rows.length})\n${rows.join('\n')}\nA11Y-END`)
  // מה שחייב לעבוד לשחקן עיוור: לכל תשובה שם (צורה + טקסט), ושגיאות axe חמורות לא נרשמות כאן כהצלחה
  expect(q).toMatch(new RegExp(`button ".*: ${QUIZ[0].right}"`))
  expect(rows.filter((r) => r.includes('|keyboard|high|'))).toEqual([])
})
