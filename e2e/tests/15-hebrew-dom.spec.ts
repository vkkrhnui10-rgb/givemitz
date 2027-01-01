import type { Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from '../fixtures'
import { skipTour } from '../flows'

/**
 * סיום 4, חלק ה: מה שמשתמש באמת רואה ושומע, אחרי רינדור, בכל מסך ראשי של ההדגמה, בטלפון ובמחשב.
 * - טקסט גלוי: בלי מילים באנגלית שנשארו (חוץ ממותגים ומונחים, ALLOW) ובלי "..." במקום "…".
 * - שמות נגישים: aria-label, alt, title ו-placeholder בעברית.
 * - התווית הגלויה נמצאת בתוך השם שקורא המסך מקריא (axe label-content-name-mismatch, WCAG 2.5.3): מי שאומר
 *   "לחץ על <הטקסט שעל הכפתור>" בתוכנת דיבור צריך שזה יעבוד.
 * הבדיקה הסטטית המקבילה, על קוד המקור, היא tests/hebrew-copy.test.ts.
 */
test.beforeEach(({}, info) => { test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב בלבד') })

const ALLOW = new Set(('GiveMitz WhatsApp Google Gmail Excel CSV PDF QR URL Instagram Facebook TikTok Telegram Claude MCP Grow Make Supabase '
  + 'iPhone Android PNG JPG JPEG WebP SVG GIF MP4 Zoom YouTube PayBox SMS API OK Cloudflare Chrome Safari iOS PWA Apple AI ChatGPT '
  + 'Canva Word PowerPoint Kahoot Slack Zapier Webhook TXT WCAG Turnstile Heebo Polin Bingo Outfit Ctrl Shift Enter Delete Esc Tab Alt Cmd '
  + 'xlsx xls csv MB KB GB')
  .split(' '))

type Finding = { rule: string; text: string }

async function scan(page: Page): Promise<Finding[]> {
  const raw = await page.evaluate(() => {
    const out: { rule: string; text: string }[] = []
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
    // טקסט ש-aria-hidden, בתוך role=img או בתוך קישור/כפתור עם aria-label (למשל הלוגו) לא מוקרא: השם נבדק כתווית
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement
      if (!p || !n.textContent?.trim() || p.closest('script,style,code,kbd,pre,[dir="ltr"],input,textarea,select,.num,[translate="no"],svg,[aria-hidden="true"],[role="img"],a[aria-label],button[aria-label]')) continue
      if (!visible(p)) continue
      out.push({ rule: 'text', text: n.textContent.replace(/\s+/g, ' ').trim() })
    }
    for (const el of Array.from(document.querySelectorAll('[aria-label],[alt],[title],[placeholder]'))) {
      if (el.closest('svg')) continue
      for (const a of ['aria-label', 'alt', 'title', 'placeholder']) {
        const v = el.getAttribute(a)
        if (v && v.trim()) out.push({ rule: a, text: v.trim() })
      }
    }
    return out
  })
  const f: Finding[] = []
  const latin = (s: string) => (s.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|#\/[\w/-]+|\b[\w-]+\.(com|co\.il|app|org)\b/g, ' ').match(/\b[A-Za-z][A-Za-z'-]{2,}\b/g) ?? []).filter((w) => !ALLOW.has(w))
  for (const r of raw) {
    if (r.rule === 'text') {
      const bad = latin(r.text)
      if (bad.length) f.push({ rule: 'אנגלית בטקסט גלוי', text: `${bad.slice(0, 3).join(', ')} :: ${r.text.slice(0, 80)}` })
      if (/[\u0590-\u05FF][^.]*\.\.\.|\.\.\.[^.]*[\u0590-\u05FF]/.test(r.text)) f.push({ rule: 'שלוש נקודות במקום …', text: r.text.slice(0, 80) })
    } else {
      const plain = r.text.replace(/[\d\s,.:/+\-()#%₪]/g, '')
      if (!plain || /[\u0590-\u05FF]/.test(r.text) || /^[\w.+-]+@[\w.-]+$|^[X\d-]+$/.test(r.text)) continue
      if (r.text.split(/\s+/).every((w) => ALLOW.has(w) || /^[\W\d_]*$/.test(w))) continue
      f.push({ rule: `${r.rule} באנגלית`, text: r.text.slice(0, 80) })
    }
  }
  const axe = await new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).analyze()
  for (const v of axe.violations) for (const n of v.nodes) f.push({ rule: 'שם נגיש שלא כולל את הטקסט הגלוי', text: n.html.slice(0, 120) })
  // אותו ממצא באותו מסך פעם אחת
  return [...new Map(f.map((x) => [x.rule + x.text, x])).values()]
}

const SCREENS: [string, string][] = [
  ['מסך הבית', '/'],
  ['אשף ההרשמה', '/#/start'],
  ['כתיבת קמפיין במילים', '/#/new'],
  ['דף קמפיין', '/#/c/demo'],
  ['מסך גדול', '/#/c/demo/tv'],
  ['דשבורד: סקירה', '/#/dashboard/demo'],
  ['דשבורד: משימות', '/#/dashboard/demo/tasks'],
  ['דשבורד: משתתפים', '/#/dashboard/demo/people'],
  ['דשבורד: נתונים', '/#/dashboard/demo/insights'],
  ['דשבורד: תוספות', '/#/dashboard/demo/features'],
  ['דשבורד: סטודיו', '/#/dashboard/demo/studio'],
  ['דשבורד: הגדרות', '/#/dashboard/demo/settings'],
  ['מסך המורה', '/#/teach/demo'],
  ['ניהול GiveMitz', '/#/control'],
  ['הקמפיינים שלי', '/#/campaigns'],
  ['התחברות', '/#/login'],
  ['מחירים', '/#/pricing'],
  ['בתי ספר', '/#/schools'],
  ['סניפים', '/#/branches'],
  ['עיריות', '/#/for/municipalities'],
  ['יום המעשים הטובים', '/#/for/good-deeds-day'],
  ['עזרה', '/#/help'],
  ['רכישות', '/#/purchases'],
  ['הצטרפות לחידון', '/#/q'],
  ['קמפיין עירוני', '/#/city'],
  ['תנאי שימוש', '/#/terms'],
  ['פרטיות', '/#/privacy'],
  ['נגישות', '/#/accessibility'],
]

test('טקסטים ושמות נגישים בעברית בכל המסכים', async ({ page }) => {
  test.setTimeout(300_000)
  const all: string[] = []
  for (const [name, url] of SCREENS) {
    await page.goto(url)
    if (url.includes('/dashboard/')) await skipTour(page)
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(400)
    for (const x of await scan(page)) all.push(`${name} [${x.rule}] ${x.text}`)
  }
  // הממצאים מודפסים גם ללוג, כדי לקרוא אותם בלי להוריד artifacts
  if (all.length) console.log(`HEBREW-DOM ${test.info().project.name}\n` + all.join('\n'))
  expect(all).toEqual([])
})
