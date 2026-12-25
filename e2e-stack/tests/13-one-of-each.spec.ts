import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { approve, campaignId, closeDone } from '../flows-1a'
import { track } from '../flows-1b'

/** היום הראשון של קמפיין: משתתף אחד, דיווח אחד. בשום מסך לא כתוב "1 משתתפים", ואין undefined, NaN או סוגריים ריקים. */
const WRONG = /(?:^|[\s(·:])(1 (?!של|מתוך|עד|ב|ל|מ|ו)[א-ת׳"]+(?:ים|ות|יים)(?=[\s.,)·:]|$)[^\n]{0,30})/gm
const BROKEN = /undefined|NaN|\[object|Infinity|\(\s*\)|null/g

test('היום הראשון: משתתף אחד ודיווח אחד, הניסוח נכון בכל המסכים', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  await signUp(page)
  const made = await wizard(page, { mode: /קבוצות מתחרות/ })
  await activate(page, made.dashboard)
  const cid = (await campaignId(made.slug))!
  const bad: string[] = []
  const look = async (p: Page, where: string, url?: string) => {
    if (url) { await p.goto(url); await skipTour(p).catch(() => {}); await p.waitForTimeout(2500) }
    const t = await p.locator('body').innerText()
    for (const m of [...t.matchAll(WRONG)].map((x) => x[1]).concat([...t.matchAll(BROKEN)].map((x) => t.slice(Math.max(0, x.index! - 30), x.index! + 20)))) bad.push(`${where}: ${m.replace(/\s+/g, ' ')}`)
  }
  const kid = track('משתתף', await device('phone')), name = `יחיד ${uniq()}`
  await joinAndReport(kid.page, made.campaign, 'שעת התנדבות', name, 'שבט א')
  await look(kid.page, 'אחרי דיווח שמחכה')
  await closeDone(kid.page)
  const tabs = ['', '/tasks', '/tasks/reports', '/tasks/history', '/people', '/people/groups', '/people/privacy', '/people/school', '/insights', '/insights/automations', '/insights/org', '/insights/report', '/insights/city', '/features', '/features/all', '/quiz', '/studio', '/studio/message', '/settings', '/settings/rules', '/settings/publish', '/settings/team']
  for (const t of ['', '/tasks/reports', '/insights']) await look(page, `דשבורד לפני אישור ${t}`, made.dashboard + t)
  await approve(page, made.dashboard, name)
  for (const t of tabs) await look(page, `דשבורד ${t}`, made.dashboard + t)
  for (const [w, u] of [['הקמפיינים שלי', '/#/campaigns'], ['החשבון', '/#/account'], ['צוות', `/#/staff/${cid}`], ['מורה', `/#/teach/${cid}`], ['מסך גדול', `${made.campaign}/tv`]]) await look(page, w, u)
  await page.waitForTimeout(60_000)
  await look(kid.page, 'דף הקמפיין של המשתתף', made.campaign); await kid.page.reload(); await kid.page.waitForTimeout(3000); await look(kid.page, 'דף הקמפיין אחרי רענון')
  console.log(bad.join('\n') || 'הכול תקין')
  expect([...new Set(bad)]).toEqual([])
})
