import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { test as base, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { createCampaign, skipTour } from '../flows'
import { LIVE, MOCK_HOST, mockLive, newState, signedIn, STAFF, type MockState } from '../mock/live'

/**
 * סקירת עיצוב (משימה 5, חלק 11). מצלמים מסכים בכל רוחב (הפרויקטים ב-playwright.review.config.ts), בשבעת העיצובים,
 * עם שמות ארוכים, בלי נתונים, עם המון נתונים ובמצב שגיאה. הנתונים נכתבים לחנות ההדגמה של הדפדפן של הריצה בלבד.
 * הריצה לא נכשלת בגלל בעיה במסך: כל צילום שנכשל נרשם (review-out/<id>.fail.txt) והריצה ממשיכה.
 * לכל צילום נשמרים נתוני בדיקה: גלילה לצדדים, טקסט חתוך, יעדי מגע קטנים מ-40 פיקסלים, וניגודיות (axe, color-contrast).
 * כל בקשה לכתובת שאינה localhost נחסמת.
 */
const OUT = join(import.meta.dirname, '..', 'review-out')
const DESIGNS = ['branch', 'happy', 'night', 'luxury', 'garden', 'goodday', 'blank'] as const
type Design = (typeof DESIGNS)[number]

const test = base.extend<{ guard: void }>({
  guard: [async ({ context }, use) => {
    await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname) && url.hostname !== MOCK_HOST && url.protocol !== 'data:' && url.protocol !== 'blob:', (route) => route.abort('blockedbyclient'))
    await use()
  }, { auto: true }],
})

const W = () => test.info().project.name

/** נתוני בדיקה למסך הנוכחי (לאבחון בלבד, לא מכשיל). */
async function probe(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const se = document.scrollingElement ?? document.documentElement
    const name = (el: Element) => {
      const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
      return `${el.tagName.toLowerCase()}${cls}${t ? ` "${t}"` : ''}`
    }
    const vis = (el: Element) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 }
    const wide: string[] = [], clipped: string[] = [], small: string[] = []
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (!vis(el)) continue
      const r = el.getBoundingClientRect()
      if ((r.right > vw + 1 || r.left < -1) && wide.length < 8) {
        // רק אם אף הורה לא חותך (גלילה פנימית מכוונת לא נחשבת)
        let p = el.parentElement, cut = false
        while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') { cut = true; break } p = p.parentElement }
        if (!cut) wide.push(`${name(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`)
      }
      const cs = getComputedStyle(el)
      const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim())
      if (hasText && clipped.length < 12 && (cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) && el.tagName !== 'TEXTAREA' && el.tagName !== 'INPUT')
        clipped.push(`${name(el)} ${el.scrollWidth}x${el.scrollHeight}>${el.clientWidth}x${el.clientHeight}`)
      if (small.length < 12 && el.matches('button, a[href], [role="button"], [role="tab"], [role="switch"], input[type="checkbox"], input[type="radio"], select') && !el.closest('[aria-hidden="true"]')) {
        // קישור בתוך שורת טקסט לא נמדד (WCAG 2.5.8: חריג לקישור בתוך משפט)
        const inline = el.tagName === 'A' && cs.display === 'inline'
        if (!inline && (r.width < 40 || r.height < 40)) small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`)
      }
    }
    return { overflow: se.scrollWidth > se.clientWidth + 1, scrollWidth: se.scrollWidth, wide, clipped, small }
  })
}

/** מצלם את המסך הנוכחי (עד 7000 פיקסלים לגובה) ושומר את נתוני הבדיקה. */
async function shot(page: Page, id: string, opts: { full?: boolean; settle?: number } = {}) {
  const name = `${W()}__${id}`
  try {
    await page.locator('.route-wait').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
    await page.evaluate(() => document.fonts.ready)
    if (opts.full !== false) {
      await page.evaluate(async () => {
        const se = document.scrollingElement ?? document.documentElement
        const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
        for (let y = 0, i = 0; y < se.scrollHeight && i < 60; y += Math.round(innerHeight * 0.8), i++) { window.scrollTo(0, y); await pause(70) }
        window.scrollTo(0, 0)
      })
    }
    await page.waitForTimeout(opts.settle ?? 700)
    const data = await probe(page)
    let contrast: { target: string; html: string; summary: string }[] = []
    try {
      const res = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
      contrast = res.violations.flatMap((v) => v.nodes.slice(0, 10).map((n) => ({ target: String(n.target[0]), html: n.html.slice(0, 120), summary: (n.failureSummary ?? '').split('\n').slice(1, 2).join(' ').slice(0, 160) })))
    } catch (e) { contrast = [{ target: 'AXE-FAILED', html: '', summary: String(e).slice(0, 150) }] }
    mkdirSync(OUT, { recursive: true })
    const h = await page.evaluate(() => Math.min((document.scrollingElement ?? document.documentElement).scrollHeight, 7000))
    const vp = page.viewportSize()!
    if (opts.full === false) await page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 60, animations: 'disabled', caret: 'hide' })
    else await page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 60, fullPage: true, clip: { x: 0, y: 0, width: vp.width, height: Math.max(h, vp.height) }, animations: 'disabled', caret: 'hide' })
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ id, w: W(), url: page.url().replace(/^https?:\/\/[^/]+/, ''), ...data, contrast }))
  } catch (e) {
    mkdirSync(OUT, { recursive: true })
    writeFileSync(join(OUT, `${name}.fail.txt`), String(e).slice(0, 800))
  }
}

/** צעד שמותר לו להיכשל: נרשם והריצה ממשיכה. */
async function step(id: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `${W()}__${id}.fail.txt`), String(e).slice(0, 800)) }
}

// ---------- נתונים לחנות ההדגמה ----------
const LONG = {
  name: 'מבצע החסד הגדול של סניף גבעת שמואל צפון – שבוע המעשים הטובים לזכר החיילים',
  groups: ['שבט הארזים הגבוהים של השכבה הבוגרת', 'גדוד האלונים (שכבה ט׳)', 'תמרים – הבוגרים מהגבעה', 'זיתים וענפים ירוקים לעד'],
  tasks: [
    'פרק תהילים לרפואת כל החולים והפצועים בכל מקום שהם',
    'עזרה לשכן מבוגר בקניות לשבת, בסחיבת סלים ובסידור הבית',
    'חצי שעה לימוד משותף עם חבר או בן משפחה (גמרא, משנה או הלכה)',
    'ביקור אצל קשיש בבית האבות השכונתי, שיחה, שירה ומשחק',
    'חידת השבוע: מי היה הראשון שהדליק נר חנוכה בבית המקדש?',
    'הכנת כריכים וחבילות שי לחיילים בבסיסים בצפון ובדרום',
  ],
  people: ['אביגיל־שירה בת־שבע רוזנבלום־כהן', 'יהונתן־מאיר (יוני) אלקבץ־גולדשטיין', 'שלומציון עדי-אל בן־חיים', 'מתתיהו 2 הקטן מהשכונה'],
  announcement: 'מחר בשמונה בערב: פעולה מיוחדת בסניף עם הרבה הפתעות, כיבוד ומוזיקה. מי שמגיע עם חבר חדש מקבל בונוס כפול לקבוצה, ומי שמביא גם את ההורים מקבל עוד בונוס! נא להגיע בזמן ולהביא כלי כתיבה.',
  description: 'קמפיין של כל הסניף לשבוע שלם: כל מעשה טוב, כל פרק תהילים וכל שעת התנדבות מקרבים את כולנו ליעד המשותף. הנקודות נספרות לקבוצה ולכל אחד ואחת, והקבוצה המנצחת יוצאת לטיול שנתי מיוחד.',
}

type LongT = typeof LONG
type Variant = { design?: Design; long?: boolean; empty?: boolean; many?: boolean; results?: boolean }

/** משנה את קמפיין ההדגמה בחנות של הדפדפן (localStorage). רץ בתחילת כל טעינה של הדף, לפני קוד האתר, כדי שהאתר לא ידרוס את השינוי. */
function mutate({ v, LONG }: { v: Variant; LONG: LongT }) {
    const KEY = 'givemitz:db:v1'
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!d) return
    const c = d.campaigns.find((x: { id: string }) => x.id === 'demo')
    if (v.design) c.template = v.design
    d.exampleAt = Date.now() // שהדוגמה לא תיכתב מחדש מעל השינויים
    if (v.long) {
      c.name = LONG.name; c.description = LONG.description; c.announcement = LONG.announcement
      c.groups.forEach((g: { name: string }, i: number) => { g.name = LONG.groups[i] ?? g.name })
      c.tasks.forEach((t: { title: string }, i: number) => { t.title = LONG.tasks[i] ?? t.title })
      if (c.prizes) c.prizes = [{ title: 'הפרס הגדול לשבט המנצח בסוף השבוע', desc: 'ערב שבט מיוחד עם צ׳יפס, נקניקיות, מדורה ושירה עד מאוחר בלילה' }, ...c.prizes.slice(1)]
      c.goal.label = 'מעשים טובים ופרקי תהילים של כל הסניף'
      const top = new Map<string, number>()
      for (const r of d.reports) if (r.campaignId === 'demo' && r.status === 'approved') top.set(r.profileId, (top.get(r.profileId) ?? 0) + r.points)
      const ids = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, LONG.people.length).map((e) => e[0])
      const rename = new Map(ids.map((id, i) => [id, LONG.people[i]]))
      for (const p of d.profiles.demo ?? []) if (rename.has(p.id)) p.name = rename.get(p.id)
      for (const r of d.reports) if (rename.has(r.profileId)) r.profileName = rename.get(r.profileId)
      for (const r of d.reports) if (r.campaignId === 'demo') { const t = c.tasks.find((x: { id: string }) => x.id === r.taskId); if (t) r.taskTitle = t.title }
    }
    if (v.empty) {
      d.profiles.demo = []
      d.reports = d.reports.filter((r: { campaignId: string }) => r.campaignId !== 'demo')
      c.announcement = ''
    }
    if (v.many && !(d.profiles.demo ?? []).some((p: { id: string }) => p.id === 'zz0')) {
      const kinds = ['tehillim', 'good-deed', 'torah', 'volunteer', 'group', 'event', 'custom']
      for (let i = c.tasks.length; i < 18; i++) c.tasks.push({ id: `m${i}`, kind: kinds[i % kinds.length], title: `משימה נוספת מספר ${i + 1}`, points: 5 + (i % 6) * 5, repeat: 'daily', approval: i % 3 ? 'auto' : 'manual', active: true })
      const colors = ['spark', 'sky', 'coral', 'sun']
      const gn = ['ארזים', 'אלונים', 'תמרים', 'זיתים', 'ברושים', 'אורנים', 'שקדים', 'רימונים']
      for (let i = c.groups.length; i < 8; i++) c.groups.push({ id: `g${i + 1}`, name: gn[i], color: colors[i % 4] })
      c.entitlement.maxParticipants = 800
      const first = ['נועה', 'יוסף', 'תמר', 'אריאל', 'שירה', 'דוד', 'מיכל', 'איתן', 'רחל', 'עומר', 'הדס', 'משה']
      const last = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'פרידמן', 'דהן']
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      d.profiles.demo = d.profiles.demo ?? []
      const t0 = Date.now() - 3 * 864e5
      for (let i = 0; i < 420; i++) {
        const g = c.groups[i % c.groups.length]
        const p = { id: `zz${i}`, name: `${first[i % first.length]} ${last[(i * 7) % last.length]} ${i + 1}`, groupId: g.id, color: g.color, restoreCode: `ZZ${String(i).padStart(4, '0')}` }
        d.profiles.demo.push(p)
        for (let k = 0; k < 7; k++) {
          const t = c.tasks[Math.floor(rnd() * c.tasks.length)]
          const st = rnd() < 0.8 ? 'approved' : rnd() < 0.7 ? 'pending' : 'rejected'
          d.reports.push({ id: `zz${i}-${k}`, campaignId: 'demo', taskId: t.id, taskTitle: t.title, profileId: p.id, profileName: p.name, groupId: g.id, createdAt: t0 + rnd() * 3 * 864e5, status: st, points: t.points })
        }
      }
    }
    if (v.results) c.state = 'results'
    localStorage.setItem(KEY, JSON.stringify(d))
}

/** אחרי שחנות ההדגמה קיימת: מוסיף את השינוי לכל טעינה וטוען מחדש. */
async function setDemo(page: Page, v: Variant) {
  await page.waitForTimeout(1200) // שקריאות ההדגמה שבדרך יסתיימו
  await page.context().addInitScript(mutate, { v, LONG })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
}

/** פותח את האתר כדי שחנות ההדגמה תיווצר, ואז משנה אותה. */
async function prepare(page: Page, v: Variant) {
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
  await setDemo(page, v)
}

const tag = (v: Variant) => [v.design ?? 'branch', v.long && 'long', v.empty && 'empty', v.many && 'many', v.results && 'results'].filter(Boolean).join('-')

// ================= דף הקמפיין הציבורי =================
const CAMPAIGN_VARIANTS: Variant[] = [
  ...DESIGNS.map((design) => ({ design })),
  ...DESIGNS.map((design) => ({ design, long: true })),
  { design: 'branch', empty: true }, { design: 'night', empty: true },
  { design: 'branch', many: true }, { design: 'luxury', many: true },
]
test.describe('campaign', () => {
  for (const v of CAMPAIGN_VARIANTS) {
    test(`campaign ${tag(v)}`, async ({ page }) => {
      await prepare(page, v)
      await shot(page, `c-${tag(v)}`)
      if (!v.long && !v.empty && !v.many && ['branch', 'night', 'luxury', 'happy'].includes(v.design!)) {
        await step(`cg-${tag(v)}`, async () => { await page.goto('/#/c/demo/g/g1'); await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 }); await shot(page, `cg-${tag(v)}`) })
      }
    })
  }
})

// ================= תוצאות =================
test.describe('results', () => {
  for (const v of [...DESIGNS.map((design) => ({ design, results: true })), { design: 'branch' as Design, results: true, long: true }, { design: 'blank' as Design, results: true, empty: true }] as Variant[]) {
    test(`results ${tag(v)}`, async ({ page }) => {
      await prepare(page, v)
      await shot(page, `r-${tag(v)}`)
    })
  }
})

// ================= משתתף: חלונות והאזור שלי =================
test.describe('participant', () => {
  for (const v of [{ design: 'branch', long: true }, { design: 'night', long: true }, { design: 'happy' }, { design: 'luxury' }] as Variant[]) {
    test(`participant ${tag(v)}`, async ({ page }) => {
      await prepare(page, v)
      const t = tag(v)
      // חלון "על מה מדווחים?" (כפתור דיווח מהיר), אם יש
      await step(`p-${t}-quick`, async () => {
        const quick = page.getByRole('button', { name: /^(דיווח|לדווח|דיווח מהיר|עשיתי משהו טוב)/ }).first()
        if (await quick.isVisible({ timeout: 2000 })) {
          await quick.click()
          const dlg = page.getByRole('dialog').first()
          await expect(dlg).toBeVisible()
          await shot(page, `p-${t}-01-quick`, { full: false })
          await page.keyboard.press('Escape')
          await expect(dlg).toBeHidden()
        }
      })
      const report = page.getByRole('button', { name: /^עשיתי! דיווח על/ }).nth(1)
      await report.click()
      const who = page.getByRole('dialog', { name: 'מי משתתף?' })
      await expect(who).toBeVisible()
      await shot(page, `p-${t}-02-who`, { full: false })
      // שגיאה: יצירה בלי שם
      await step(`p-${t}-03-who-error`, async () => {
        await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
        await page.waitForTimeout(400)
        await shot(page, `p-${t}-03-who-error`, { full: false })
      })
      await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(v.long ? 'אביטל־נחמה (טלי) בן־דוד־שטרנברג מהגבעה' : 'נועה כהן')
      await step(`p-${t}-grp`, async () => { await who.locator('.ui-chip, [aria-pressed]').first().click({ timeout: 3000 }) })
      await shot(page, `p-${t}-04-who-filled`, { full: false })
      await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
      const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
      await expect(ready).toBeVisible({ timeout: 15_000 })
      await shot(page, `p-${t}-05-ready`, { full: false })
      await ready.getByRole('button', { name: 'המשך' }).click()
      await step(`p-${t}-06-done`, async () => {
        const done = page.getByRole('dialog').filter({ hasText: /כל הכבוד|הדיווח נשלח|נשמר/ }).first()
        await expect(done).toBeVisible({ timeout: 15_000 })
        await shot(page, `p-${t}-06-done`, { full: false })
        await done.getByRole('button').filter({ hasText: /מעולה|אחר כך/ }).first().click()
      })
      await page.waitForTimeout(800)
      await shot(page, `p-${t}-07-page-joined`)
      await page.getByRole('button', { name: /האזור שלי/ }).first().click()
      const area = page.getByRole('dialog', { name: 'האזור שלי' })
      await expect(area).toBeVisible()
      for (const [k, label] of [['08', 'התקדמות'], ['09', 'משימות'], ['10', 'היסטוריה'], ['11', 'עוד']]) {
        await step(`p-${t}-${k}`, async () => {
          await area.getByRole('tab', { name: label }).click()
          await page.waitForTimeout(500)
          await shot(page, `p-${t}-${k}-area-${label}`, { full: false })
          // תוכן החלון גולל: מצלמים גם את התחתית
          await area.evaluate((el) => { const s = [el, ...Array.from(el.querySelectorAll('*'))].find((x) => x.scrollHeight > x.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(x).overflowY)); if (s) s.scrollTop = s.scrollHeight })
          await shot(page, `p-${t}-${k}b-area-${label}-bottom`, { full: false, settle: 300 })
        })
      }
      await page.keyboard.press('Escape')
      // שגיאה: דיווח בלי רשת
      await step(`p-${t}-12-offline`, async () => {
        await page.context().setOffline(true)
        await page.getByRole('button', { name: /^עשיתי! דיווח על/ }).nth(2).click()
        const dlg = page.getByRole('dialog').filter({ hasText: /נשמר|רשת|חיבור/ }).first()
        await expect(dlg).toBeVisible({ timeout: 15_000 })
        await shot(page, `p-${t}-12-offline`, { full: false })
        await page.context().setOffline(false)
      })
    })
  }
})

// ================= דשבורד =================
const DASH_TABS: [string, string][] = [
  ['overview', 'סקירה'], ['tasks', 'משימות ודיווחים'], ['people', 'משתתפים וקבוצות'], ['insights', 'נתונים ואוטומציות'],
  ['features', 'תוספות'], ['quiz', 'חידונים חיים'], ['studio', 'סטודיו'], ['settings', 'עיצוב והגדרות'],
]
async function dashBase(page: Page): Promise<{ base: string; mine: string; demoOk: boolean }> {
  const created = await createCampaign(page, { errors: [], external: [] })
  await page.goto('/#/dashboard/demo')
  await skipTour(page)
  const demoOk = !(await page.getByText('הקמפיין לא נמצא').isVisible())
  return { base: demoOk ? '/#/dashboard/demo' : created.dashboard, mine: created.dashboard, demoOk }
}
async function dashTabs(page: Page, base: string, prefix: string, opts: { subs: boolean; only?: string[] }) {
  for (const [i, [tab]] of DASH_TABS.entries()) {
    if (opts.only && !opts.only.includes(tab)) continue
    await step(`${prefix}-${tab}`, async () => {
      await page.goto(tab === 'overview' ? base : `${base}/${tab}`)
      await skipTour(page)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 })
      await page.waitForFunction(() => !document.querySelector('.ui-skel, [aria-busy="true"]'), null, { timeout: 8000 }).catch(() => {})
      const id = `${prefix}-${String(i + 1).padStart(2, '0')}-${tab}`
      await shot(page, id)
      if (!opts.subs) return
      const subs = page.locator('.ui-subtabs').first().getByRole('tab')
      for (let k = 1; k < await subs.count(); k++) {
        await subs.nth(k).click()
        await page.waitForFunction(() => !document.querySelector('.ui-skel, [aria-busy="true"]'), null, { timeout: 8000 }).catch(() => {})
        await shot(page, `${id}-s${k}`)
      }
    })
  }
}
test.describe('dashboard', () => {
  test('dash demo', async ({ page }) => {
    const { base } = await dashBase(page)
    await dashTabs(page, base, 'd-demo', { subs: true })
  })
  test('dash empty (new campaign)', async ({ page }) => {
    const { mine } = await dashBase(page)
    await dashTabs(page, mine, 'd-empty', { subs: true, only: ['overview', 'tasks', 'people', 'insights', 'quiz'] })
  })
  test('dash long', async ({ page }) => {
    const { base, demoOk } = await dashBase(page)
    if (demoOk) await setDemo(page, { long: true })
    await dashTabs(page, base, 'd-long', { subs: true, only: ['overview', 'tasks', 'people', 'settings'] })
  })
  test('dash many', async ({ page }) => {
    const { base, demoOk } = await dashBase(page)
    if (demoOk) await setDemo(page, { many: true })
    await dashTabs(page, base, 'd-many', { subs: true, only: ['overview', 'tasks', 'people', 'insights'] })
  })
  test('dash results', async ({ page }) => {
    const { base, demoOk } = await dashBase(page)
    if (demoOk) await setDemo(page, { results: true })
    await dashTabs(page, base, 'd-results', { subs: false, only: ['overview'] })
  })
  test('campaigns list', async ({ page }) => {
    await dashBase(page)
    await page.goto('/#/campaigns')
    await page.waitForTimeout(1500)
    await shot(page, 'campaigns-list')
  })
})

// ================= אשף הפתיחה =================
test.describe('wizard', () => {
  test('wizard steps', async ({ page }) => {
    await page.goto('/#/start')
    await expect(page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
    await shot(page, 'wz-01-signup')
    await step('wz-01b-signup-error', async () => {
      await page.getByRole('button', { name: 'המשך', exact: true }).click()
      await page.waitForTimeout(400)
      await shot(page, 'wz-01b-signup-error')
    })
    await page.getByRole('textbox', { name: 'אימייל' }).fill('review@example.com')
    await page.getByRole('textbox', { name: 'סיסמה' }).fill(`rv-${randomUUID()}`)
    await page.getByRole('button', { name: 'המשך', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'למי הקמפיין?' })).toBeVisible()
    await shot(page, 'wz-02-who')
    await page.getByRole('button', { name: 'תנועת נוער' }).click()
    await expect(page.getByRole('heading', { name: 'מה רוצים לעודד?' })).toBeVisible()
    await shot(page, 'wz-03-what')
    await page.getByRole('button', { name: /חסד ומעשים טובים/ }).click()
    await expect(page.getByRole('heading', { name: 'איך זה יתנהל?' })).toBeVisible()
    await shot(page, 'wz-04-how')
    await page.getByRole('button', { name: /כולם יחד ליעד אחד/ }).click()
    await expect(page.getByRole('heading', { name: 'כמה זמן?' })).toBeVisible()
    await shot(page, 'wz-05-when')
    await page.getByRole('button', { name: /יומיים/ }).click()
    await expect(page.getByRole('heading', { name: 'איך קוראים לו?' })).toBeVisible()
    await shot(page, 'wz-06-name')
    await step('wz-06b-name-error', async () => {
      await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
      await page.waitForTimeout(400)
      await shot(page, 'wz-06b-name-error')
    })
    await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(LONG.name)
    await shot(page, 'wz-06c-name-long')
    await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
    await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible()
    await shot(page, 'wz-07-ready')
  })
  test('home and pricing', async ({ page }) => {
    await page.goto('/#/')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await shot(page, 'home')
    await page.goto('/#/pricing')
    await page.waitForTimeout(1200)
    await shot(page, 'pricing')
    await page.goto('/#/c/no-such-campaign-here')
    await page.waitForTimeout(2500)
    await shot(page, 'err-campaign-notfound')
    await page.goto('/#/nothing-here')
    await page.waitForTimeout(1200)
    await shot(page, 'err-404')
  })
  test('teacher and tv', async ({ page }) => {
    await page.goto('/#/teach/demo')
    await page.waitForTimeout(2500)
    await shot(page, 'teacher')
    for (const design of ['branch', 'night', 'goodday'] as Design[]) {
      await step(`tv-${design}`, async () => {
        await prepare(page, { design })
        await page.goto('/#/c/demo/tv')
        await page.waitForTimeout(3500)
        await shot(page, `tv-${design}`, { full: false })
      })
    }
  })
})

// ================= חידון חי: טלפון ומסך =================
test.describe('quiz', () => {
  test('quiz phone and screen', async ({ page, context }) => {
    await page.goto('/#/')
    await page.getByRole('button', { name: /להנחות חידון/ }).click()
    const code = (await page.locator('.qh__code').first().innerText({ timeout: 20_000 })).replace(/\D/g, '')
    await shot(page, 'q-01-host-lobby')
    const tv = await context.newPage()
    await tv.goto(`/#/qtv/${code}`)
    await tv.waitForTimeout(2500)
    await shot(tv, 'q-02-screen-lobby', { full: false })
    const ph = await context.newPage()
    await ph.goto('/#/q')
    await step('q-03', async () => {
      const field = ph.getByRole('textbox', { name: 'קוד המשחק' })
      await field.fill('911111'); await field.press('Enter')
      await expect(ph.getByRole('alert')).toBeVisible()
      await shot(ph, 'q-03-phone-code-error', { full: false })
    })
    await ph.goto(`/#/q/${code}`)
    await step('q-04', async () => {
      const nameBox = ph.getByRole('textbox', { name: /שם שיוצג/ })
      await expect(nameBox).toBeVisible({ timeout: 15_000 })
      await nameBox.fill('אביטל־נחמה (טלי) בן־דוד־שטרנברג')
      await shot(ph, 'q-04-phone-join', { full: false })
      await ph.getByRole('button', { name: /^(נכנסים|כניסה|הצטרפות|מצטרפים|יאללה)/ }).first().click()
      await ph.waitForTimeout(1500)
      await shot(ph, 'q-05-phone-lobby', { full: false })
    })
    await page.bringToFront()
    await page.getByRole('button', { name: /מתחילים/ }).click()
    await page.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 20_000 })
    await page.waitForTimeout(1200)
    await shot(page, 'q-06-host-question')
    await ph.bringToFront(); await ph.waitForTimeout(800)
    await shot(ph, 'q-07-phone-question', { full: false })
    await step('q-07b', async () => { await ph.locator('button').filter({ hasText: /\S/ }).nth(1).click({ timeout: 3000 }); await ph.waitForTimeout(600); await shot(ph, 'q-07b-phone-answered', { full: false }) })
    await tv.bringToFront(); await tv.waitForTimeout(800)
    await shot(tv, 'q-08-screen-question', { full: false })
    await page.bringToFront()
    await page.getByRole('button', { name: 'לסגור את השאלה' }).click({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    await shot(page, 'q-09-host-reveal')
    await tv.bringToFront(); await tv.waitForTimeout(800)
    await shot(tv, 'q-10-screen-reveal', { full: false })
    await ph.bringToFront(); await ph.waitForTimeout(800)
    await shot(ph, 'q-11-phone-reveal', { full: false })
  })
})

// ================= מצבי שגיאה מול שרת מדומה (500) =================
test.describe('errors', () => {
  const SCREENS: [string, string, boolean][] = [
    ['campaign', `#/c/${STAFF.slug}`, false], ['dashboard', `#/dashboard/${STAFF.campaignId}`, true],
    ['staff', `#/staff/${STAFF.campaignId}`, false], ['teacher', `#/teach/${STAFF.campaignId}`, false], ['campaigns', '#/campaigns', true],
  ]
  for (const [name, hash, owner] of SCREENS) {
    test(`error ${name}`, async ({ page, context }) => {
      await signedIn(context)
      const s: MockState = newState(); s.owner = owner
      await mockLive(page, s)
      s.fault = 'server500'
      await page.goto(`${LIVE}/${hash}`)
      await page.waitForTimeout(6000)
      await shot(page, `err-${name}-500`)
      // ואותו מסך כשהשרת תקין (לבסיס השוואה)
      s.fault = null
      await page.goto(`${LIVE}/${hash}`)
      await page.waitForTimeout(5000)
      await shot(page, `live-${name}`)
    })
  }
})

