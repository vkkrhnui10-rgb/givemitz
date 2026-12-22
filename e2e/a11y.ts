import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

/**
 * בדיקת נגישות (axe-core) לפי WCAG 2.0/2.1/2.2 ברמות A ו-AA.
 * - בעיה ברמת חומרה critical או serious מכשילה את הבדיקה, אלא אם היא רשומה ב-e2e/a11y-known.json.
 * - כל הבעיות (כולל moderate ו-minor) נשמרות ב-test-results/a11y/ כדי לבנות מהן את הדוח.
 * רשומה ב-a11y-known.json תופסת רק את הכלל, העמוד והאלמנט (סלקטור או HTML) שהיא מתארת, לא "הכול".
 */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const BLOCKING = new Set(['critical', 'serious'])

export type KnownIssue = {
  /** מזהה הכלל של axe, למשל color-contrast */
  rule: string
  /** ביטוי רגולרי שמתאים לשם העמוד בבדיקה (הפרמטר where של checkPage) */
  page: string
  /** חלק מהסלקטור של האלמנט (כפי ש-axe מדווח) */
  target?: string
  /** חלק מה-HTML של האלמנט, למשל aria-label="..." או class="...". צריך לפחות אחד מ-target או html */
  html?: string
  /** למה זה עוד לא תוקן, ומה צריך לתקן. בעברית. */
  why: string
}

export type A11yNode = { target: string; html: string; summary: string; known: boolean }
export type A11yViolation = { rule: string; impact: string; help: string; helpUrl: string; tags: string[]; nodes: A11yNode[] }
export type A11yRecord = { where: string; url: string; project: string; test: string; violations: A11yViolation[] }

const KNOWN_FILE = join(import.meta.dirname, 'a11y-known.json')
let knownCache: KnownIssue[] | null = null
export function knownIssues(): KnownIssue[] {
  if (!knownCache) knownCache = (JSON.parse(readFileSync(KNOWN_FILE, 'utf8')) as { issues: KnownIssue[] }).issues
  return knownCache
}

export function isKnown(rule: string, where: string, target: string, html: string, list = knownIssues()) {
  return list.some((k) => k.rule === rule && new RegExp(k.page).test(where) && (!!k.target || !!k.html)
    && (!k.target || target.includes(k.target)) && (!k.html || html.includes(k.html)))
}

/** מחכים שאנימציות כניסה (סופיות) יסתיימו, כדי שבדיקת הניגודיות לא תמדוד טקסט באמצע הופעה הדרגתית. */
// מחכים שכל אנימציה סופית (כניסה של הודעה קופצת, fade-in של חלון קופץ) תסתיים, ושהמצב יישאר שקט גם 200 מ"ש אחר כך:
// חלון או הודעה שנפתחים רגע אחרי בדיקה ראשונה מתחילים אנימציה חדשה, ו-axe שמודד באמצע ה-fade רואה ניגודיות נמוכה (B8).
async function settle(page: Page) {
  await page.waitForFunction(() => {
    const w = window as unknown as { __gmQuietSince?: number }
    const busy = document.getAnimations().some((a) => (a.playState === 'running' || a.pending) && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
    if (busy) { w.__gmQuietSince = undefined; return false }
    w.__gmQuietSince ??= performance.now()
    return performance.now() - w.__gmQuietSince >= 200
  }, null, { timeout: 5000, polling: 50 }).catch(() => {})
  await page.evaluate(() => { (window as unknown as { __gmQuietSince?: number }).__gmQuietSince = undefined })
}

const slug = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80)

/** מסמנים כל אנימציה או מעבר שמתחילים מעכשיו. הודעה קופצת שמתחילה להופיע באמצע ריצת axe (למשל .pop בדף הקמפיין,
 *  שמופיעה בטיימר אקראי) נמדדת באמצע ה-fade עם ניגודיות שלא קיימת באמת. אז מחכים לשקט ומודדים שוב. */
async function watchMotion(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __gmMoved?: boolean; __gmMotionHook?: boolean }
    w.__gmMoved = false
    if (w.__gmMotionHook) return
    w.__gmMotionHook = true
    const on = () => { w.__gmMoved = true }
    for (const ev of ['animationstart', 'transitionrun', 'transitionstart']) document.addEventListener(ev, on, true)
  })
}
const movedDuringScan = (page: Page) => page.evaluate(() => !!(window as unknown as { __gmMoved?: boolean }).__gmMoved)
const blockingCount = (r: { violations: { impact?: string | null; nodes: unknown[] }[] }) => r.violations.filter((v) => BLOCKING.has(v.impact ?? '')).reduce((n, v) => n + v.nodes.length, 0)

/**
 * target-size מודד גם כמה מהכפתור מכוסה, ולכן כפתור תקין שנמצא במקרה מתחת לסרגל קבוע (או מאחורי חלון פתוח) נראה קטן מדי.
 * הכפתור תקין רק אם הוא עצמו לפחות 24×24, ואין בתוך ריבוע ה-24 שלו רכיב לחיץ אחר מהדף עצמו (לא מסרגל קבוע או מחלון).
 */
const onlyCoveredByFixed = (page: Page, selector: string) => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  if (!el) return false
  const fixed = (e: Element | null) => { for (; e; e = e.parentElement) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) return true; return false }
  const r = el.getBoundingClientRect()
  if (r.width < 24 || r.height < 24 || fixed(el)) return false
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2
  return ![...document.querySelectorAll('a[href],button,input,select,textarea,summary,[role=button],[role=switch],[role=tab],[tabindex="0"]')].some((o) => {
    if (o === el || o.contains(el) || el.contains(o) || fixed(o)) return false
    const b = o.getBoundingClientRect()
    return b.width > 0 && b.left < cx + 12 && b.right > cx - 12 && b.top < cy + 12 && b.bottom > cy - 12
  })
}, selector)

/** מריץ axe על מה שמוצג עכשיו, שומר את התוצאה, ומחזיר את כל הבעיות ואת החמורות שלא רשומות כידועות. */
export async function scanA11y(page: Page, where: string, opts: { enforce?: boolean } = {}) {
  const info = test.info()
  // עד 3 מדידות: מדידה חוזרת רק כשנמצאה בעיה חמורה וגם משהו זז בזמן הסריקה. בעיה אמיתית נשארת גם במדידה השקטה.
  let res = null as Awaited<ReturnType<AxeBuilder['analyze']>> | null
  for (let attempt = 0; attempt < 3; attempt++) {
    await settle(page)
    await watchMotion(page)
    res = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    if (blockingCount(res) === 0 || !(await movedDuringScan(page))) break
  }
  const violations: A11yViolation[] = res!.violations.map((v) => ({
    rule: v.id,
    impact: v.impact ?? 'unknown',
    help: v.help,
    helpUrl: v.helpUrl,
    tags: v.tags,
    nodes: v.nodes.map((n) => {
      const target = n.target.map((t) => (Array.isArray(t) ? t.join(' >> ') : String(t))).join(' | ')
      return { target, html: n.html.slice(0, 300), summary: (n.failureSummary ?? '').slice(0, 400), known: isKnown(v.id, where, target, n.html) }
    }),
  }))
  for (const v of violations) if (v.rule === 'target-size') for (const n of v.nodes) if (!n.known && !/ >> | \| /.test(n.target)) n.known = await onlyCoveredByFixed(page, n.target)
  const rec: A11yRecord = { where, url: page.url().replace(/^https?:\/\/[^/]+/, ''), project: info.project.name, test: info.title, violations }
  const dir = join(info.project.outputDir, 'a11y')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${info.project.name}-${slug(info.title)}-${slug(where)}-${info.testId}-${Date.now()}.json`), JSON.stringify(rec, null, 1))

  const blocking = violations.filter((v) => BLOCKING.has(v.impact)).flatMap((v) => v.nodes.filter((n) => !n.known).map((n) => `${v.impact} ${v.rule} (${v.help}) ב-${n.target}`))
  if (opts.enforce !== false) {
    // soft: הבדיקה ממשיכה לעמודים הבאים כדי לאסוף את כל הבעיות, ונכשלת בסוף.
    expect.soft(blocking, `בעיות נגישות חמורות ב${where} שלא רשומות ב-e2e/a11y-known.json`).toEqual([])
  }
  return { blocking, violations }
}
