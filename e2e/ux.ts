import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * סיום 3, חלק ג: בדיקות שימושיות ונגישות "ידניות-מדומות".
 * - קורא מסך מדומה: תמונת ARIA של הדף (Playwright ariaSnapshot). בודקים שאין כפתור, קישור, שדה או תמונה בלי שם נגיש,
 *   שיש אזור main ושיש כותרת h1 אחת.
 * - מקלדת בלבד: הולכים ב-Tab על כל הדף. כל אלמנט שמקבל פוקוס חייב להיראות (בתוך המסך, לא מוסתר), עם סימון פוקוס נראה,
 *   והפוקוס לא נתקע ולא נעלם ל-body באמצע.
 * - חלונות: נפתחים מהמקלדת, הפוקוס נכנס פנימה ונשאר בפנים ב-Tab וב-Shift+Tab, Escape סוגר והפוקוס חוזר לכפתור שפתח.
 * ממצא בחומרה serious מכשיל (אלא אם הוא ב-KNOWN למטה, עם סיבה). השאר נרשמים ב-test-results/ux/ לדוח.
 */
export type UxFinding = { severity: 'serious' | 'moderate'; rule: string; where: string; detail: string }

/** ממצאים ידועים שלא תוקנו בחלק ג, עם הסיבה. כל רשומה תופסת כלל, מסך וחלק מהפירוט. */
export const KNOWN: { rule: string; where: RegExp; detail: string; why: string }[] = [
  {
    rule: 'focus-obscured', where: /^משתתף: דף הקמפיין/, detail: '(pop__',
    why: 'ההודעות החיות ("X דיווח/ה עכשיו") צפות בצד ימין באמצע המסך ונעלמות אחרי כמה שניות. כשאחת עוברת מעל קישור בפוקוס, הוא מוסתר לרגע. '
      + 'התיקון (להזיז או להסתיר אותן כשיש פוקוס מקלדת בדף) משנה מה שמשתמש רואה, ולכן הוא תחת "דורש החלטה" בבקשת המיזוג.',
  },
]

const isKnown = (f: UxFinding) => KNOWN.some((k) => k.rule === f.rule && k.where.test(f.where) && f.detail.includes(k.detail))

/** כותב את הממצאים לקובץ ומכשיל (soft) על serious שלא ידוע. */
export function report(where: string, findings: UxFinding[], extra: Record<string, unknown> = {}) {
  const info = test.info()
  const dir = join(info.project.outputDir, 'ux')
  mkdirSync(dir, { recursive: true })
  const slug = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60)
  writeFileSync(join(dir, `${info.project.name}-${slug(where)}-${Date.now()}.json`), JSON.stringify({ where, project: info.project.name, findings, ...extra }, null, 1))
  const blocking = findings.filter((f) => f.severity === 'serious' && !isKnown(f)).map((f) => `${f.rule}: ${f.detail}`)
  expect.soft(blocking, `ממצאי מקלדת וקורא מסך חמורים ב${where}`).toEqual([])
  return findings
}

const NAMED = /^(\s*)- (button|link|textbox|combobox|checkbox|radio|switch|tab|slider|spinbutton|searchbox|menuitem|option|img)\b(.*)$/
/** קורא מסך מדומה: תמונת ARIA ובדיקת שמות נגישים, main ו-h1. */
export async function ariaAudit(page: Page, where: string, root: Locator = page.locator('body')): Promise<{ snapshot: string; findings: UxFinding[] }> {
  const snapshot = await root.ariaSnapshot()
  const findings: UxFinding[] = []
  for (const line of snapshot.split('\n')) {
    const m = NAMED.exec(line)
    if (!m) continue
    const rest = m[3].trim()
    // שם נגיש מופיע במירכאות או כ-/regex/ אחרי התפקיד. "- img" לבד, או "- button:" עם תוכן, בלי שם, הם בלי שם.
    const named = /^"[^"]*\S[^"]*"/.test(rest) || /^\/.+\//.test(rest)
    if (!named) findings.push({ severity: m[2] === 'img' ? 'moderate' : 'serious', rule: 'no-accessible-name', where, detail: `${m[2]} בלי שם נגיש (${line.trim().slice(0, 80)})` })
  }
  if (root === page.locator('body') || (await root.evaluate((e) => e === document.body))) {
    if (!/^\s*- main\b/m.test(snapshot)) findings.push({ severity: 'moderate', rule: 'no-main', where, detail: 'אין אזור main' })
    const h1 = (snapshot.match(/- heading .*\[level=1\]/g) ?? []).length
    if (h1 !== 1) findings.push({ severity: 'moderate', rule: 'h1-count', where, detail: `${h1} כותרות h1` })
  }
  return { snapshot, findings }
}

type Stop = { label: string; tag: string; visible: boolean; inView: boolean; hidden: boolean; cover?: string; ring: boolean; inBody: boolean; key: string }
/** מה שמקבל עכשיו פוקוס, איך הוא נקרא, האם הוא נראה, ויש לו סימון פוקוס. */
async function focused(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el || el === document.body || el === document.documentElement) return { label: '(body)', tag: 'body', visible: false, inView: false, hidden: false, ring: false, inBody: true, key: 'body' }
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || (el as HTMLInputElement).placeholder || el.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 50)
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const visible = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05
    const inView = r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
    // מוסתר לגמרי מאחורי אלמנט קבוע (סרגל תחתון, כותרת דביקה): WCAG 2.4.11. בודקים 5 נקודות בתוך האלמנט.
    const pts = [[.5, .5], [.15, .2], [.85, .2], [.15, .8], [.85, .8]].map(([x, y]) => [r.left + r.width * x, r.top + r.height * y])
    let cover = ''
    const hidden = inView && pts.every(([x, y]) => { const t = document.elementFromPoint(x, y); const c = !!t && !el.contains(t) && !t.contains(el); if (c && t && !cover) { const k = t.closest('[class]'); cover = t.tagName.toLowerCase() + (k && typeof k.className === 'string' ? ' (' + k.className.trim().split(/\s+/)[0] + ')' : '') } return c })
    // סימון פוקוס: outline, box-shadow, או רקע/מסגרת שמשתנים בפוקוס (נבדק מול מצב בלי :focus-visible של אח קרוב אי אפשר; לכן outline/shadow/border)
    const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || (cs.boxShadow !== 'none' && cs.boxShadow !== '')
    const path: string[] = []
    for (let x: Element | null = el; x && path.length < 4; x = x.parentElement) path.push(x.tagName.toLowerCase() + (x.id ? '#' + x.id : '') + (typeof x.className === 'string' && x.className ? '.' + x.className.trim().split(/\s+/)[0] : ''))
    return { label: `${el.tagName.toLowerCase()}${el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : ''} "${name}"`, tag: el.tagName.toLowerCase(), visible, inView, hidden, cover, ring, inBody: false, key: path.join('<') + '|' + Math.round(r.top + scrollY) + ',' + Math.round(r.left) }
  })
}

/** מקלדת בלבד: Tab עד שחוזרים להתחלה (או max). */
export async function tabWalk(page: Page, where: string, max = 80): Promise<{ order: string[]; findings: UxFinding[] }> {
  const findings: UxFinding[] = []
  // גלילה חלקה (html { scroll-behavior: smooth }) מזיזה את הדף אחרי הפוקוס; במצב תנועה מופחתת היא מיידית, וכך המדידה יציבה
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // מחכים שהמסך יסיים להיטען: תוכן שמגיע באמצע הסבב דוחף אלמנטים ממקומם, והמדידה תראה אותם מחוץ למסך
  await page.waitForFunction(() => !document.querySelector('.ui-skel, [aria-busy="true"], .route-wait'), null, { timeout: 8000, polling: 100 }).catch(() => {})
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0) })
  const order: string[] = []
  const seen = new Map<string, number>()
  let bodyRun = 0
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    // הדפדפן גולל אל האלמנט (לפעמים בגלילה חלקה): מחכים שהגלילה תיעצר לפני שמודדים
    await page.waitForFunction(() => new Promise<boolean>((res) => { const y = scrollY; requestAnimationFrame(() => requestAnimationFrame(() => res(Math.abs(scrollY - y) < 1))) }), null, { timeout: 2000, polling: 50 }).catch(() => {})
    let s = await focused(page)
    // מצב רגעי (תוכן שעוד נטען ודוחף, הודעה שחולפת, גלילה שעוד לא נגמרה) הוא לא ממצא: מודדים שוב אחרי רגע, ומדווחים רק אם נשאר
    if (!s.inBody && (!s.visible || !s.inView || s.hidden)) { await page.waitForTimeout(400); s = await focused(page) }
    if (s.inBody) { bodyRun++; if (bodyRun > 1 && i < max - 1 && order.length) break; continue }
    bodyRun = 0
    if (seen.has(s.key)) {
      // חזרנו לאלמנט שכבר היה: סוף הסבב. אם זה קרה מוקדם מאוד ובלי לעבור את כל הדף, זו מלכודת.
      if (order.length < 2 && i > 3) findings.push({ severity: 'serious', rule: 'focus-trap', where, detail: `הפוקוס נתקע על ${s.label}` })
      break
    }
    seen.set(s.key, i)
    order.push(s.label)
    if (!s.visible) findings.push({ severity: 'serious', rule: 'focus-invisible', where, detail: `פוקוס על אלמנט מוסתר: ${s.label}` })
    else if (!s.inView) findings.push({ severity: 'serious', rule: 'focus-offscreen', where, detail: `פוקוס מחוץ למסך: ${s.label}` })
    else if (s.hidden) findings.push({ severity: 'serious', rule: 'focus-obscured', where, detail: `האלמנט בפוקוס מוסתר מאחורי ${s.cover}: ${s.label}` })
    if (s.visible && !s.ring) findings.push({ severity: 'serious', rule: 'focus-not-visible', where, detail: `אין סימון פוקוס נראה: ${s.label}` })
  }
  await page.emulateMedia({ reducedMotion: null })
  return { order, findings }
}

/** חלון: נפתח מהמקלדת, הפוקוס בפנים, Tab ו-Shift+Tab נשארים בפנים, Escape סוגר ומחזיר את הפוקוס לכפתור. */
export async function dialogKeys(page: Page, where: string, opener: Locator, dialog: Locator, opts: { escape?: boolean } = {}): Promise<UxFinding[]> {
  const findings: UxFinding[] = []
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(350)
  const inside = () => dialog.evaluate((d) => d.contains(document.activeElement))
  if (!(await inside())) findings.push({ severity: 'serious', rule: 'dialog-focus-start', where, detail: 'הפוקוס לא נכנס לחלון כשהוא נפתח' })
  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    if (!(await inside())) { findings.push({ severity: 'serious', rule: 'dialog-focus-escape', where, detail: `הפוקוס יצא מהחלון ב-${key}` }); break }
  }
  const { findings: a } = await ariaAudit(page, where, dialog)
  findings.push(...a)
  const named = await dialog.evaluate((d) => !!(d.getAttribute('aria-label') || d.getAttribute('aria-labelledby')))
  if (!named) findings.push({ severity: 'serious', rule: 'dialog-name', where, detail: 'לחלון אין שם נגיש' })
  if (opts.escape !== false) {
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await page.waitForTimeout(150)
    const back = await opener.evaluate((o) => o === document.activeElement || o.contains(document.activeElement)).catch(() => false)
    if (!back) findings.push({ severity: 'serious', rule: 'dialog-focus-return', where, detail: 'אחרי Escape הפוקוס לא חזר לכפתור שפתח את החלון' })
  }
  return findings
}

/** הודעת שגיאה מוקראת: בתוך role=alert או אזור aria-live, או מחוברת לשדה ב-aria-describedby / aria-errormessage. */
export async function errorAnnounced(page: Page, where: string, text: RegExp | string): Promise<UxFinding[]> {
  const msg = page.getByText(text).first()
  await expect(msg).toBeVisible()
  const ok = await msg.evaluate((el) => {
    for (let x: Element | null = el; x; x = x.parentElement) {
      const role = x.getAttribute('role'), live = x.getAttribute('aria-live')
      if (role === 'alert' || role === 'status' || (live && live !== 'off')) return true
    }
    const id = el.id || el.closest('[id]')?.id
    return !!id && !!document.querySelector(`[aria-describedby~="${id}"],[aria-errormessage="${id}"]`)
  })
  return ok ? [] : [{ severity: 'serious', rule: 'error-not-announced', where, detail: `הודעת השגיאה לא מוקראת: ${String(text)}` }]
}

/** מצב טעינה מוקרא: aria-busy או role=status / progressbar. */
export async function loadingAnnounced(page: Page, where: string, loc: Locator): Promise<UxFinding[]> {
  const ok = await loc.first().evaluate((el) => {
    for (let x: Element | null = el; x; x = x.parentElement) if (x.getAttribute('aria-busy') === 'true' || ['status', 'progressbar', 'alert'].includes(x.getAttribute('role') ?? '') || (x.getAttribute('aria-live') ?? 'off') !== 'off') return true
    return false
  })
  return ok ? [] : [{ severity: 'serious', rule: 'loading-not-announced', where, detail: 'מצב הטעינה לא מסומן לקורא מסך (aria-busy, role=status)' }]
}

/** בדיקה מלאה של מסך: קורא מסך + מקלדת, ודוח. */
export async function sweep(page: Page, where: string, extra: UxFinding[] = []) {
  const { snapshot, findings: a } = await ariaAudit(page, where)
  const { order, findings: k } = await tabWalk(page, where)
  return report(where, [...a, ...k, ...extra], { tabOrder: order, aria: snapshot })
}
