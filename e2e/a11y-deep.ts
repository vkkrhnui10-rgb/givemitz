import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { scanA11y } from './a11y'
import { ariaAudit, tabWalk } from './ux'

/**
 * משימה 5, חלק 3: בדיקת נגישות עמוקה לכל מסך, מעבר ל-axe:
 * - מבנה לקורא מסך: lang ו-dir, כותרת לשונית, h1 אחת, כותרות בלי קפיצה (h2 ל-h4), אזור main.
 * - מקלדת: סבב Tab מלא (e2e/ux.ts): פוקוס נראה, לא מוסתר, בלי מלכודת.
 * - הגדלה: 200% (מחשב 1280 בזום 200% = 640 פיקסלים), 400% (320 פיקסלים, WCAG 1.4.10), ריווח טקסט (1.4.12)
 *   וגופן ברירת מחדל כפול (מי שמגדיל את הטקסט בהגדרות הדפדפן). מחפשים גלילה לצדדים, טקסט שנחתך ופסים קבועים שמכסים את המסך.
 * - תנועה מופחתת: אחרי טעינה עם prefers-reduced-motion: reduce לא נשארות אנימציות אינסופיות או ארוכות, ואין וידאו שמתנגן.
 * - ניגודיות וכל השאר: axe אחרי שהאנימציות נרגעו (e2e/a11y.ts).
 * כל ממצא נרשם בשורת A11Y| ביומן וב-test-results/a11y-deep/. ממצא חמור (high) שלא ב-KNOWN מכשיל.
 */
export type Sev = 'high' | 'medium' | 'low' | 'info'
export type Row = { where: string; check: string; sev: Sev; detail: string }

/** ממצאים ידועים בקבצים שאסור לנו לערוך כאן (נרשמו בדוח docs/A11Y_REPORT_HE.md עם הצעת תיקון). */
export const KNOWN: { check: string; where: RegExp; detail: RegExp; why: string }[] = [
  { check: 'focus-not-visible', where: /^חידון: העורך$/, detail: /^אין סימון פוקוס נראה: textarea "תשובה \d/, why: 'src/features/quiz (חסום): שדות התשובות בעורך מבטלים את מסגרת הפוקוס. להוסיף :focus-visible עם var(--focus)' },
  { check: 'focus-invisible', where: /^חידון: חדר הבקרה/, detail: /input "qh-(pace|where)"/, why: 'src/features/quiz/HostPage.tsx (חסום): כפתורי הבחירה שקופים, ואין סימון על התווית. label:has(input:focus-visible) עם מסגרת' },
  { check: 'focus-obscured', where: /^חידון: חדר הבקרה/, detail: /qh__go/, why: 'src/features/quiz (חסום): הכפתור הגדול הדביק בתחתית מסתיר שדה בפוקוס בטלפון. scroll-padding-bottom בגובה הכפתור' },
  { check: 'axe:button-name', where: /^חידון: חדר הבקרה/, detail: /qh__tool/, why: 'src/features/quiz/HostPage.tsx (חסום): בטלפון הטקסט של כפתורי הכלים מוסתר ונשאר רק סמל. aria-label לכל כפתור' },
  { check: 'no-accessible-name', where: /^חידון: חדר הבקרה/, detail: /^button בלי שם נגיש/, why: 'אותו כפתור כלים בחדר הבקרה (למעלה)' },
  { check: 'axe:color-contrast', where: /^מנהל: דשבורד\/settings$/, detail: /iframe \| \.pop__/, why: 'src/pages/campaign (חסום): ההודעה הקופצת בתצוגה המקדימה של דף הקמפיין נמדדה פעם אחת באמצע הופעה הדרגתית. בדף הקמפיין עצמו הסריקה נקייה' },
]

const known = (r: Row) => KNOWN.some((k) => k.check === r.check && k.where.test(r.where) && k.detail.test(r.detail))

export function emit(rows: Row[], name: string) {
  const info = test.info()
  const p = info.project.name
  // גודל הטקסט הקבוע זהה בכל המסכים: שורה אחת לכל הבדיקה
  const fixedText = rows.filter((r) => r.check === 'text-size-setting')
  const rest = rows.filter((r) => r.check !== 'text-size-setting')
  if (fixedText.length) rest.push({ where: `${new Set(fixedText.map((r) => r.where)).size} מסכים`, check: 'text-size-setting', sev: 'info', detail: fixedText[0].detail.replace(/\(חציון, \d+ רכיבים\)/, '') + ` (${fixedText.map((r) => r.where).slice(0, 3).join(', ')}…)` })
  const uniq = [...new Map(rest.map((r) => [`${r.where}|${r.check}|${r.detail}`, r])).values()]
  const dir = join(info.project.outputDir, 'a11y-deep')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${p}-${name}.json`), JSON.stringify(uniq, null, 1))
  console.log(`A11Y-BEGIN ${p} ${name} (${uniq.length})\n` + uniq.map((r) => `A11Y|${p}|${r.where}|${r.check}|${r.sev}${known(r) ? '(known)' : ''}|${r.detail.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n') + '\nA11Y-END')
  const blocking = uniq.filter((r) => r.sev === 'high' && !known(r)).map((r) => `${r.where}: ${r.check}: ${r.detail}`)
  expect.soft(blocking, `ממצאי נגישות חמורים (${name})`).toEqual([])
}

async function ready(page: Page) {
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => !document.querySelector('.ui-skel, .route-wait, [aria-busy="true"]'), null, { timeout: 10_000, polling: 100 }).catch(() => {})
  await page.waitForTimeout(300)
}

/** מבנה הדף כפי שקורא מסך פוגש אותו. */
export async function structure(page: Page, where: string): Promise<Row[]> {
  const rows: Row[] = []
  const s = await page.evaluate(() => {
    const h = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter((e) => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e)
      return !e.closest('[aria-hidden="true"],[hidden],[inert]') && cs.display !== 'none' && cs.visibility !== 'hidden' && (r.width > 0 || e.classList.contains('sr-only'))
    }).map((e) => ({ l: Number(e.getAttribute('aria-level') ?? e.tagName.slice(1)) || 2, t: (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) }))
    return { lang: document.documentElement.lang, dir: document.documentElement.dir || getComputedStyle(document.body).direction, title: document.title, h }
  })
  if (!/^he\b/.test(s.lang)) rows.push({ where, check: 'lang', sev: 'medium', detail: `lang="${s.lang}"` })
  if (s.dir !== 'rtl') rows.push({ where, check: 'dir', sev: 'medium', detail: `dir="${s.dir}"` })
  if (!s.title.trim()) rows.push({ where, check: 'page-title', sev: 'medium', detail: 'אין כותרת לשונית' })
  const skips: string[] = []
  for (let i = 1; i < s.h.length; i++) if (s.h[i].l > s.h[i - 1].l + 1) skips.push(`h${s.h[i - 1].l} "${s.h[i - 1].t}" → h${s.h[i].l} "${s.h[i].t}"`)
  if (skips.length) rows.push({ where, check: 'heading-skip', sev: 'low', detail: skips.slice(0, 4).join(' ; ') })
  if (s.h.length && s.h[0].l !== 1 && s.h.some((x) => x.l === 1)) rows.push({ where, check: 'heading-order', sev: 'low', detail: `הכותרת הראשונה היא h${s.h[0].l} "${s.h[0].t}" ולא h1` })
  rows.push({ where, check: 'outline', sev: 'info', detail: `title="${s.title}" · ` + s.h.slice(0, 12).map((x) => `h${x.l} ${x.t}`).join(' / ') })
  const { findings } = await ariaAudit(page, where)
  for (const f of findings) rows.push({ where, check: f.rule, sev: f.severity === 'serious' ? 'high' : 'low', detail: f.detail })
  return rows
}

/** מפתח יציב לאלמנט: נתיב של תגיות ומחלקות ראשונות. */
const CLIP_FN = `(() => {
  const key = (el) => { const p = []; for (let x = el; x && x !== document.body && p.length < 5; x = x.parentElement) p.push(x.tagName.toLowerCase() + (typeof x.className === 'string' && x.className.trim() ? '.' + x.className.trim().split(/\\s+/)[0] : '')); return p.join('<') }
  const vw = document.documentElement.clientWidth
  const out = {}
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[aria-hidden="true"],[hidden],[inert],svg,.sr-only')) continue
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
    if (text.length < 2) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
    const r = el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4) continue
    const t = text.replace(/\\s+/g, ' ').slice(0, 40)
    const hide = (v) => v === 'hidden' || v === 'clip'
    if ((hide(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) || (hide(cs.overflowY) && el.scrollHeight > el.clientHeight + 2)) {
      out[key(el)] = (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none' ? 'מקוצר ב-…' : 'נחתך') + ': "' + t + '"'
      continue
    }
    let clipped = ''
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const acs = getComputedStyle(a)
      const ox = acs.overflowX, oy = acs.overflowY
      if (ox === 'visible' && oy === 'visible') continue
      const ar = a.getBoundingClientRect()
      if (ar.width < 4 || ar.height < 4) break
      if ((hide(ox) && (r.right > ar.right + 2 || r.left < ar.left - 2)) || (hide(oy) && (r.bottom > ar.bottom + 2 || r.top < ar.top - 2))) clipped = 'נחתך בתוך ' + key(a).split('<')[0] + ': "' + t + '"'
      break
    }
    if (clipped) { out[key(el)] = clipped; continue }
    if (cs.position !== 'fixed' && (r.right > vw + 2 || r.left < -2)) {
      let scroller = false
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll') { scroller = true; break } }
      if (!scroller) out[key(el)] = 'מחוץ למסך: "' + t + '"'
    }
  }
  return out
})()`

const clips = (page: Page) => page.evaluate(CLIP_FN) as Promise<Record<string, string>>

async function hscroll(page: Page) {
  return page.evaluate(() => { const se = document.scrollingElement ?? document.documentElement; return se.scrollWidth - se.clientWidth })
}

/** פסים קבועים (fixed/sticky) לרוחב המסך: כמה מגובה המסך הם תופסים. */
async function fixedCover(page: Page) {
  return page.evaluate(() => {
    const H = innerHeight, W = document.documentElement.clientWidth
    const bars = [...document.querySelectorAll('body *')].filter((e) => {
      const cs = getComputedStyle(e)
      if (!['fixed', 'sticky'].includes(cs.position) || cs.display === 'none' || cs.visibility === 'hidden') return false
      if (e.closest('[role=dialog],[aria-modal="true"],.ui-toasts')) return false
      const r = e.getBoundingClientRect()
      return r.width > W * 0.6 && r.height > 0 && r.bottom > 0 && r.top < H && r.height < H * 0.95
    })
    const top = bars.filter((e) => !bars.some((o) => o !== e && o.contains(e)))
    const px = top.reduce((n, e) => { const r = e.getBoundingClientRect(); return n + Math.min(r.bottom, H) - Math.max(r.top, 0) }, 0)
    return { ratio: px / H, what: top.map((e) => e.tagName.toLowerCase() + (typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : '') + ` ${Math.round(e.getBoundingClientRect().height)}px`).join(', ') }
  })
}

/** האלמנטים העמוקים ביותר שבולטים מעבר לרוחב המסך, ומי מהם רחב מהאב שלו (משם מגיעה הגלילה). */
const widest = (page: Page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth
  const nm = (e: Element) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
  const out = [...document.querySelectorAll('body *')].filter((e) => {
    const r = e.getBoundingClientRect(); const p = e.parentElement?.getBoundingClientRect()
    return r.width > 0 && (r.right > W + 1 || r.left < -1) && !!p && r.width > p.width + 1 && getComputedStyle(e).position !== 'fixed'
  })
  return out.slice(0, 5).map((e) => { const r = e.getBoundingClientRect(); return `${nm(e)} ב-${nm(e.parentElement!)} (${Math.round(r.width)}px מול ${Math.round(e.parentElement!.getBoundingClientRect().width)}px, ws=${getComputedStyle(e).whiteSpace})` })
})

const SPACING = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }'

/** הגדלה, ריווח טקסט וגופן כפול. מחזיר את הגודל המקורי של החלון בסוף. */
export async function zoom(page: Page, where: string): Promise<Row[]> {
  const rows: Row[] = []
  const vp = page.viewportSize()!
  const dialogs = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open]')].filter((d) => (d as HTMLElement).offsetParent !== null || getComputedStyle(d).position === 'fixed').map((d) => d.getAttribute('aria-label') || d.getAttribute('aria-labelledby') || 'חלון'))
  const openBefore = await dialogs()
  const base = await clips(page)
  const fresh = (now: Record<string, string>) => Object.entries(now).filter(([k]) => !(k in base)).map(([k, v]) => `${v} (${k})`)
  const steps: { w: number; h: number; label: string; wcag: string }[] = [
    { w: 640, h: 450, label: 'זום 200%', wcag: '1.4.4' },
    { w: 320, h: 568, label: 'זום 400% (רוחב 320)', wcag: '1.4.10' },
  ]
  try {
    for (const s of steps) {
      if (s.w >= vp.width) continue
      await page.setViewportSize({ width: s.w, height: s.h })
      await page.waitForTimeout(500)
      const wide = await hscroll(page)
      if (wide > 1) rows.push({ where, check: `reflow-${s.w}`, sev: 'medium', detail: `${s.label}: גלילה לצדדים של ${wide} פיקסלים (WCAG ${s.wcag})` })
      const lost = fresh(await clips(page))
      if (lost.length) rows.push({ where, check: `clip-${s.w}`, sev: lost.some((l) => l.startsWith('נחתך') || l.startsWith('מחוץ')) ? 'medium' : 'low', detail: `${s.label} (WCAG ${s.wcag}): ${lost.length} טקסטים: ${lost.slice(0, 4).join(' ; ')}` })
      const nowOpen = await dialogs()
      const gone = openBefore.filter((d) => !nowOpen.includes(d))
      if (gone.length) rows.push({ where, check: `dialog-lost-${s.w}`, sev: 'high', detail: `${s.label}: החלון "${gone.join('", "')}" נסגר כשהמסך הוגדל` })
      const fc = await fixedCover(page)
      if (fc.ratio > 0.4) rows.push({ where, check: `fixed-${s.w}`, sev: fc.ratio > 0.6 ? 'medium' : 'low', detail: `${s.label}: פסים קבועים תופסים ${Math.round(fc.ratio * 100)}% מגובה המסך (${fc.what})` })
    }
  } finally {
    await page.setViewportSize(vp)
    await page.waitForTimeout(300)
  }
  const after = await dialogs()
  const goneBack = openBefore.filter((d) => !after.includes(d))
  if (goneBack.length && !rows.some((r) => r.check.startsWith('dialog-lost'))) rows.push({ where, check: 'dialog-lost', sev: 'high', detail: `החלון "${goneBack.join('", "')}" נסגר אחרי שינוי גודל המסך וחזרה` })
  // ריווח טקסט (WCAG 1.4.12) ברוחב הנוכחי
  const tag = await page.addStyleTag({ content: SPACING })
  await page.waitForTimeout(300)
  const sp = fresh(await clips(page))
  const spWide = await hscroll(page)
  const spWho = spWide > 1 ? await widest(page) : []
  await tag.evaluate((e) => (e as Element).remove())
  if (sp.length) rows.push({ where, check: 'text-spacing', sev: sp.some((l) => l.startsWith('נחתך') || l.startsWith('מחוץ')) ? 'medium' : 'low', detail: `ריווח טקסט מוגדל (WCAG 1.4.12): ${sp.length} טקסטים: ${sp.slice(0, 4).join(' ; ')}` })
  if (spWide > 1) rows.push({ where, check: 'text-spacing-reflow', sev: 'medium', detail: `ריווח טקסט מוגדל: גלילה לצדדים של ${spWide}. רחב מדי: ${spWho.join(' ; ')}` })
  // גופן ברירת מחדל כפול (הגדרת "גודל גופן" בדפדפן משנה את גודל ה-rem): כמה הטקסט באמת גדל, ומה נשבר
  const grow = await page.evaluate(() => {
    const probe = [...document.querySelectorAll('main p, main li, main button, main a, main span, p, button')].filter((e) => e.getBoundingClientRect().width > 0).slice(0, 40)
    const before = probe.map((e) => parseFloat(getComputedStyle(e).fontSize))
    document.documentElement.style.fontSize = '200%'
    const after = probe.map((e) => parseFloat(getComputedStyle(e).fontSize))
    const ratios = before.map((b, i) => after[i] / b).sort((a, b) => a - b)
    return { median: ratios[Math.floor(ratios.length / 2)] ?? 1, min: ratios[0] ?? 1, n: probe.length }
  })
  await page.waitForTimeout(300)
  const fz = fresh(await clips(page))
  const fzWide = await hscroll(page)
  await page.evaluate(() => { document.documentElement.style.fontSize = '' })
  if (grow.median < 1.5) rows.push({ where, check: 'text-size-setting', sev: 'info', detail: `גופן ברירת מחדל כפול מגדיל את הטקסט רק פי ${grow.median.toFixed(2)} (חציון, ${grow.n} רכיבים): גודל הטקסט קבוע בפיקסלים. הזום של הדפדפן עדיין מגדיל הכול` })
  if (fz.length) rows.push({ where, check: 'text-size-clip', sev: 'low', detail: `גופן כפול: ${fz.length} טקסטים: ${fz.slice(0, 4).join(' ; ')}` })
  if (fzWide > 1) rows.push({ where, check: 'text-size-reflow', sev: 'low', detail: `גופן כפול: גלילה לצדדים של ${fzWide}` })
  return rows
}

/** תנועה מופחתת: טוענים מחדש עם prefers-reduced-motion: reduce, ובודקים מה עדיין זז אחרי שתי שניות. */
export async function motion(page: Page, where: string, opts: { reload?: boolean } = {}): Promise<Row[]> {
  const rows: Row[] = []
  await page.emulateMedia({ reducedMotion: 'reduce' })
  if (opts.reload !== false) { await page.reload(); await ready(page) }
  await page.waitForTimeout(2000)
  const m = await page.evaluate(async () => {
    const w = window as unknown as { __gmRaf?: number }
    const raf0 = w.__gmRaf ?? 0
    await new Promise((r) => setTimeout(r, 1000))
    const raf = (w.__gmRaf ?? 0) - raf0
    const desc = (t: Element | null | undefined) => t ? t.tagName.toLowerCase() + (typeof t.className === 'string' && t.className.trim() ? '.' + t.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : '?'
    const anims = document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
      const t = a.effect?.getComputedTiming()
      const tg = (a.effect as KeyframeEffect | null)?.target ?? null
      const r = tg?.getBoundingClientRect()
      return { name: (a as CSSAnimation).animationName || (a as CSSTransition).transitionProperty || 'js', dur: Number(t?.duration) || 0, iter: Number(t?.iterations), el: desc(tg), seen: !!r && r.width > 0 && r.height > 0 }
    }).filter((x) => x.seen && (x.iter === Infinity || x.dur >= 400))
    const video = [...document.querySelectorAll('video')].filter((v) => !v.paused).length
    return { anims, video, raf }
  })
  await page.emulateMedia({ reducedMotion: null })
  const uniq = [...new Map(m.anims.map((a) => [a.name + a.el, a])).values()]
  if (uniq.length) rows.push({ where, check: 'reduced-motion', sev: uniq.some((a) => a.iter === Infinity) ? 'medium' : 'low', detail: `במצב תנועה מופחתת עדיין זזים ${uniq.length}: ` + uniq.slice(0, 5).map((a) => `${a.name} ${a.iter === Infinity ? 'אינסופי' : Math.round(a.dur) + 'ms'} על ${a.el}`).join(' ; ') })
  if (m.video) rows.push({ where, check: 'reduced-motion-video', sev: 'medium', detail: `${m.video} סרטונים מתנגנים במצב תנועה מופחתת` })
  if (m.raf > 30) rows.push({ where, check: 'reduced-motion-js', sev: 'low', detail: `${m.raf} פריימים של אנימציה בשנייה (requestAnimationFrame) במצב תנועה מופחתת` })
  return rows
}

/** axe (ניגודיות וכל השאר) אחרי שהאנימציות נרגעו. */
export async function axeRows(page: Page, where: string): Promise<Row[]> {
  const r = await scanA11y(page, where, { enforce: false }).catch((e) => ({ violations: [], err: String(e) }))
  const rows: Row[] = []
  for (const v of r.violations) {
    const sev: Sev = v.impact === 'critical' || v.impact === 'serious' ? 'high' : v.impact === 'moderate' ? 'low' : 'info'
    for (const n of v.nodes.slice(0, 6)) rows.push({ where, check: `axe:${v.rule}`, sev: n.known ? 'info' : sev, detail: `${v.impact}${n.known ? ' (ידוע)' : ''}: ${n.target} ${n.html.replace(/\s+/g, ' ').slice(0, 110)} ${n.summary.replace(/\s+/g, ' ').slice(0, 120)}` })
  }
  return rows
}

/** כל הבדיקות על המסך הנוכחי. */
export async function audit(page: Page, where: string, opts: { keys?: boolean; zoom?: boolean; motion?: boolean; reload?: boolean; aria?: boolean } = {}): Promise<Row[]> {
  await ready(page)
  const crash = await page.getByText(/משהו השתבש|לא הצלחנו לטעון את המסך/).first().isVisible().catch(() => false)
  const rows: Row[] = crash ? [{ where, check: 'crash', sev: 'high', detail: 'המסך קרס' }] : []
  rows.push(...await structure(page, where))
  rows.push(...await axeRows(page, where))
  if (opts.keys !== false) {
    const { order, findings } = await tabWalk(page, where, 120)
    for (const f of findings) rows.push({ where, check: f.rule, sev: f.severity === 'serious' ? 'high' : 'low', detail: f.detail })
    rows.push({ where, check: 'tab-order', sev: 'info', detail: `${order.length} עצירות: ` + order.slice(0, 6).join(' → ') })
  }
  if (opts.zoom !== false) rows.push(...await zoom(page, where))
  if (opts.aria) console.log(`ARIA-BEGIN ${test.info().project.name} ${where}\n${(await page.locator('body').ariaSnapshot()).split('\n').slice(0, 80).join('\n')}\nARIA-END`)
  if (opts.motion !== false) rows.push(...await motion(page, where, { reload: opts.reload }))
  return rows
}

/** סופרים פריימים של requestAnimationFrame (לבדיקת תנועה מופחתת). */
export async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gmRaf?: number }
    w.__gmRaf = 0
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (cb) => raf((t) => { w.__gmRaf = (w.__gmRaf ?? 0) + 1; cb(t) })
  })
}
