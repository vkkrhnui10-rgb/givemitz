/**
 * סיום 4, חלק ה: בדיקה סטטית של הטקסטים בעברית בכל src (מחרוזות וטקסט JSX), כדי שהניקוי לא יישחק עם הזמן.
 * - כתיב אחיד: "וואטסאפ" (לא "ווטסאפ"), "WebP" (לא "WEBP").
 * - שלוש נקודות בטקסט עברי הן התו "…", לא "...".
 * - בלי רווח כפול בין מילים, בלי רווח לפני סימן פיסוק, ובלי מילה כפולה ("את את").
 * - aria-label, alt, title ו-placeholder: בעברית (חוץ מדוגמאות פורמט כמו name@example.com).
 * - בלי מילים באנגלית בתוך טקסט עברי, חוץ משמות מותגים ומונחים מוכרים (ALLOW).
 * תוכן לדוגמה (שאלות חידון, ספריית רעיונות) נבדק רק בכללי הפיסוק, כי הוא מצטט מקורות.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..', 'src')
const SKIP_DIR = /[\\/](vendor|mocks)([\\/]|$)/
const files: string[] = []
const walk = (d: string) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    if (statSync(p).isDirectory()) { if (!SKIP_DIR.test(p)) walk(p) } else if (/\.tsx?$/.test(n) && !/\.(test|d)\.tsx?$/.test(n)) files.push(p)
  }
}
walk(SRC)

const HEB = /[\u0590-\u05FF]/
// מחרוזת במירכאות (בשורה אחת) או טקסט JSX בין > ל-<
const LIT = /(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1|>([^<>{}\n]*[\u0590-\u05FF][^<>{}\n]*)</g
const ATTR = /\b(aria-label|alt|title|placeholder)=(?:"([^"]*)"|\{'([^']*)'\}|\{`([^`]*)`\})/g

/** מותגים, פורמטים ומונחים שנשארים באנגלית גם בטקסט עברי. */
const ALLOW = new Set(('GiveMitz WhatsApp Google Gmail Excel CSV PDF QR URL Instagram Facebook TikTok Telegram Claude MCP Grow Make Supabase '
  + 'iPhone Android PNG JPG JPEG WebP SVG GIF MP4 Zoom YouTube PayBox SMS API OK Cloudflare Chrome Safari iOS PWA Apple AI ChatGPT '
  + 'Canva Word PowerPoint Kahoot Slack Zapier Brainerce Outlook Microsoft Discord Spotify LinkedIn Waze NFC Bluetooth TV LED HD FAQ '
  + 'Webhook TXT WCAG Turnstile Heebo Polin Bingo Outfit Ctrl Shift Enter Delete Esc Tab Alt Cmd xlsx xls csv MB KB GB')
  .split(' '))
/** תוכן שמצטט מקורות (שאלות חידון, ספריית רעיונות, מילים שהמשתמש עשוי לכתוב): רק כללי הפיסוק. */
const CONTENT = /[\\/](quiz[\\/](bank|samples)|generator[\\/](catalog|library|analyze|refine)|content[\\/]praise)\.ts$/

type Hit = { file: string; line: number; rule: string; text: string }
const hits: Hit[] = []
const add = (file: string, line: number, rule: string, text: string) => hits.push({ file: relative(SRC, file), line, rule, text: text.slice(0, 90) })

for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n')
  const content = CONTENT.test(f)
  lines.forEach((raw, i) => {
    const t = raw.trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('import ')) return
    for (const m of raw.matchAll(LIT)) {
      const v = m[2] ?? m[3]
      if (!v || !HEB.test(v)) continue
      const plain = v.replace(/\$\{[^}]*\}/g, '·').replace(/&\w+;/g, '').replace(/#\/[\w/-]+/g, ' ')
      const code = /[=(){}]|=>|\|\||&&|\.\w+\(/.test(v)
      if (/ווטסאפ/.test(plain) && !content) add(f, i + 1, 'כתיב: וואטסאפ', v)
      if (/\bWEBP\b/.test(plain)) add(f, i + 1, 'כתיב: WebP', v)
      if (/\.\.\./.test(plain) && !content) add(f, i + 1, 'שלוש נקודות: …', v)
      if (/[\u0590-\u05FF,.] {2,}[\u0590-\u05FF]/.test(plain)) add(f, i + 1, 'רווח כפול', v)
      if (!code && /[\u0590-\u05FF] +[,.;:!?](\s|$)/.test(plain)) add(f, i + 1, 'רווח לפני פיסוק', v)
      const dup = /(?<![\u0590-\u05FF])([\u0590-\u05FF]{2,}) \1(?![\u0590-\u05FF])/.exec(plain)
      if (dup && !content) add(f, i + 1, `מילה כפולה: ${dup[1]}`, v)
      if (!content && !code) {
        // מילים באנגלית בטקסט עברי, בלי שמות משתנים בתוך ${} ובלי כתובות
        const words = plain.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+/g, ' ').match(/\b[A-Za-z][A-Za-z'-]{2,}\b/g) ?? []
        const bad = words.filter((w) => !ALLOW.has(w))
        if (bad.length && !/^[\s\S]*<\/?[a-z]+[\s>]/.test(v)) add(f, i + 1, `אנגלית: ${bad.slice(0, 3).join(', ')}`, v)
      }
    }
    for (const m of raw.matchAll(ATTR)) {
      const v = m[2] ?? m[3] ?? m[4] ?? ''
      const plain = v.replace(/\$\{[^}]*\}/g, '')
      if (!plain.trim() || HEB.test(plain)) continue
      // דוגמאות פורמט: כתובת אימייל, קוד בתבנית XXXX, מספר, כתובת
      if (/^[\w.+-]+@[\w.-]+$|^[X\d-]+$|^[\d\s,.:/+-]*$|^https?:/.test(plain.trim())) continue
      if (plain.split(/\s+/).every((w) => ALLOW.has(w) || /^[\W\d_]*$/.test(w))) continue
      add(f, i + 1, `${m[1]} באנגלית`, v)
    }
  })
}

describe('טקסטים בעברית', () => {
  it('נסרקו קבצים', () => { expect(files.length).toBeGreaterThan(100) })
  it('אין ממצאי כתיב, פיסוק ואנגלית שנשארה', () => {
    expect(hits.map((h) => `${h.file}:${h.line} [${h.rule}] ${h.text}`)).toEqual([])
  })
})
