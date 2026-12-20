#!/usr/bin/env node
// סיכום תוצאות Lighthouse בעברית (חלק ד). קורא קובצי JSON ש-lighthouse כתב (--output=json) ומדפיס:
// ציונים, מדדים (FCP, LCP, TBT, CLS, Speed Index), צווארי הבקבוק העיקריים, אלמנט ה-LCP והקבצים הכבדים.
// עם --notices מדפיס גם שורות ::notice לכל דף, כדי שהתוצאות יופיעו כהערות על הריצה ב-GitHub Actions.
// שימוש: node scripts/perf/lighthouse-summary.mjs [--notices] report1.json [report2.json ...]
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

const args = process.argv.slice(2)
const notices = args.includes('--notices')
const files = args.filter((a) => !a.startsWith('--'))
if (!files.length) { console.error('שימוש: lighthouse-summary.mjs [--notices] <report.json> ...'); process.exit(2) }

const NAMES = { home: 'מסך הבית', campaign: 'דף קמפיין', dashboard: 'הדשבורד' }
const score = (c) => (c && typeof c.score === 'number' ? Math.round(c.score * 100) : null)
const ms = (a) => (a && typeof a.numericValue === 'number' ? Math.round(a.numericValue) : null)
const out = []
let broken = 0
for (const f of files) {
  const r = JSON.parse(readFileSync(f, 'utf8'))
  const key = basename(f).replace(/\.report\.json$|\.json$/, '')
  const name = NAMES[key] ?? key
  if (!r.categories || !r.audits) { broken++; out.push(`### ${name}\n\nהקובץ ${f} אינו דוח Lighthouse תקין.\n`); continue }
  if (r.runtimeError) { broken++; out.push(`### ${name}\n\nשגיאת ריצה: ${r.runtimeError.code}\n`); continue }
  const a = r.audits, c = r.categories
  const sc = { perf: score(c.performance), a11y: score(c.accessibility), bp: score(c['best-practices']), seo: score(c.seo) }
  const m = { fcp: ms(a['first-contentful-paint']), lcp: ms(a['largest-contentful-paint']), tbt: ms(a['total-blocking-time']), cls: a['cumulative-layout-shift']?.numericValue, si: ms(a['speed-index']) }
  const opps = Object.values(a).filter((x) => x.details?.type === 'opportunity' && (x.details.overallSavingsMs ?? 0) > 0).sort((x, y) => y.details.overallSavingsMs - x.details.overallSavingsMs).slice(0, 5)
  const insights = Object.values(a).filter((x) => x.id?.endsWith('-insight') && x.score !== null && x.score < 1 && x.scoreDisplayMode !== 'notApplicable').slice(0, 6)
  const lcpEl = a['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet ?? a['lcp-discovery-insight']?.details?.items?.[0]?.node?.snippet ?? null
  const reqs = (a['network-requests']?.details?.items ?? []).slice().sort((x, y) => (y.transferSize ?? 0) - (x.transferSize ?? 0)).slice(0, 5)
  const bootup = (a['bootup-time']?.details?.items ?? []).slice(0, 3)
  const total = a['total-byte-weight']?.numericValue
  out.push(`### ${name} (${r.finalDisplayedUrl ?? r.finalUrl ?? ''})\n`)
  out.push('| ביצועים | נגישות | שיטות עבודה | SEO |', '|---|---|---|---|', `| ${sc.perf ?? '-'} | ${sc.a11y ?? '-'} | ${sc.bp ?? '-'} | ${sc.seo ?? '-'} |`, '')
  out.push('| FCP | LCP | TBT | CLS | Speed Index | משקל כולל |', '|---|---|---|---|---|---|', `| ${m.fcp ?? '-'}ms | ${m.lcp ?? '-'}ms | ${m.tbt ?? '-'}ms | ${m.cls !== undefined ? m.cls.toFixed(3) : '-'} | ${m.si ?? '-'}ms | ${total ? Math.round(total / 1024) + ' KB' : '-'} |`, '')
  if (lcpEl) out.push(`אלמנט ה-LCP: \`${lcpEl.replace(/\s+/g, ' ').slice(0, 160)}\``, '')
  if (opps.length || insights.length) {
    out.push('צווארי בקבוק:', '')
    for (const o of opps) out.push(`- ${o.title}: חיסכון משוער ${Math.round(o.details.overallSavingsMs)}ms`)
    for (const o of insights) out.push(`- ${o.title}${o.displayValue ? ` (${o.displayValue})` : ''}`)
    out.push('')
  }
  if (bootup.length) out.push('זמן JavaScript לפי קובץ: ' + bootup.map((b) => `${String(b.url).split('/').pop()} ${Math.round(b.total)}ms`).join(', '), '')
  if (reqs.length) out.push('הקבצים הכבדים ברשת: ' + reqs.map((q) => `${String(q.url).split('/').pop().split('?')[0] || q.url} ${Math.round((q.transferSize ?? 0) / 1024)}KB`).join(', '), '')
  if (notices) {
    console.log(`::notice title=Lighthouse ${key}::ביצועים ${sc.perf} נגישות ${sc.a11y} שיטות ${sc.bp} SEO ${sc.seo} | FCP ${m.fcp} LCP ${m.lcp} TBT ${m.tbt} CLS ${m.cls?.toFixed(3)} SI ${m.si} | משקל ${total ? Math.round(total / 1024) : '-'}KB`)
    const top = [...opps.map((o) => `${o.id} ${Math.round(o.details.overallSavingsMs)}ms`), ...insights.map((o) => `${o.id}${o.displayValue ? ' ' + o.displayValue : ''}`)].slice(0, 6).join('; ')
    if (top) console.log(`::notice title=Lighthouse ${key} bottlenecks::${top}`)
    if (lcpEl) console.log(`::notice title=Lighthouse ${key} LCP::${lcpEl.replace(/\s+/g, ' ').slice(0, 200)}`)
  }
}
console.log(out.join('\n'))
if (broken) { console.log(`FAIL: ${broken} דוחות לא תקינים`); process.exit(1) }
console.log(`PASS: ${files.length} דוחות נקראו`)
