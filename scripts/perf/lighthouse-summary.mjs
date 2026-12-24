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
// הצומת הראשון (אלמנט בדף) בתוך פרטי בדיקה, בכל עומק: ב-Lighthouse 13 אלמנט ה-LCP ומקור ה-CLS נמצאים בתוך insights.
const firstNode = (x, d = 0) => { if (!x || typeof x !== 'object' || d > 8) return null; if (typeof x.snippet === 'string') return x.snippet; for (const v of Object.values(x)) { const r = firstNode(v, d + 1); if (r) return r } return null }
const urls = (audit) => (audit?.details?.items ?? []).map((i) => i.url).filter((u) => typeof u === 'string').map((u) => u.split('/').pop().split('?')[0])
const failing = (r, cat) => (r.categories[cat]?.auditRefs ?? []).filter((ref) => ref.weight > 0 && typeof r.audits[ref.id]?.score === 'number' && r.audits[ref.id].score < 1).map((ref) => ref.id)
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
  const lcpEl = firstNode(a['largest-contentful-paint-element']) ?? firstNode(a['lcp-breakdown-insight']) ?? firstNode(a['lcp-discovery-insight'])
  const clsEl = firstNode(a['cls-culprits-insight']) ?? firstNode(a['layout-shifts'])
  const blocking = urls(a['render-blocking-insight']).concat(urls(a['render-blocking-resources']))
  const fails = { seo: failing(r, 'seo'), a11y: failing(r, 'accessibility'), bp: failing(r, 'best-practices') }
  const reqs = (a['network-requests']?.details?.items ?? []).slice().sort((x, y) => (y.transferSize ?? 0) - (x.transferSize ?? 0)).slice(0, 5)
  const bootup = (a['bootup-time']?.details?.items ?? []).slice(0, 3)
  const total = a['total-byte-weight']?.numericValue
  out.push(`### ${name} (${r.finalDisplayedUrl ?? r.finalUrl ?? ''})\n`)
  out.push('| ביצועים | נגישות | שיטות עבודה | SEO |', '|---|---|---|---|', `| ${sc.perf ?? '-'} | ${sc.a11y ?? '-'} | ${sc.bp ?? '-'} | ${sc.seo ?? '-'} |`, '')
  out.push('| FCP | LCP | TBT | CLS | Speed Index | משקל כולל |', '|---|---|---|---|---|---|', `| ${m.fcp ?? '-'}ms | ${m.lcp ?? '-'}ms | ${m.tbt ?? '-'}ms | ${m.cls !== undefined ? m.cls.toFixed(3) : '-'} | ${m.si ?? '-'}ms | ${total ? Math.round(total / 1024) + ' KB' : '-'} |`, '')
  if (lcpEl) out.push(`אלמנט ה-LCP: \`${lcpEl.replace(/\s+/g, ' ').slice(0, 160)}\``, '')
  if (clsEl) out.push(`מקור הזזת התוכן (CLS): \`${clsEl.replace(/\s+/g, ' ').slice(0, 160)}\``, '')
  if (blocking.length) out.push(`חוסמי רינדור: ${blocking.join(', ')}`, '')
  for (const [k, label] of [['seo', 'SEO'], ['a11y', 'נגישות'], ['bp', 'שיטות עבודה']]) if (fails[k].length) out.push(`בדיקות ${label} שנכשלו: ${fails[k].join(', ')}`, '')
  // שגיאות הקונסול עצמן, כי את הדוח המלא לא תמיד אפשר להוריד
  const consoleErr = (a['errors-in-console']?.details?.items ?? []).slice(0, 5).map((i) => `${i.source ?? ''}: ${String(i.description ?? '').slice(0, 160)}${i.sourceLocation?.url ? ` (${String(i.sourceLocation.url).split('/').slice(-2).join('/')})` : ''}`)
  if (consoleErr.length) out.push('שגיאות בקונסול:', '', ...consoleErr.map((e) => `- ${e.replace(/\s+/g, ' ')}`), '')
  if (opps.length || insights.length) {
    out.push('צווארי בקבוק:', '')
    for (const o of opps) out.push(`- ${o.title}: חיסכון משוער ${Math.round(o.details.overallSavingsMs)}ms`)
    for (const o of insights) out.push(`- ${o.title}${o.displayValue ? ` (${o.displayValue})` : ''}`)
    out.push('')
  }
  if (bootup.length) out.push('זמן JavaScript לפי קובץ: ' + bootup.map((b) => `${String(b.url).split('/').pop()} ${Math.round(b.total)}ms`).join(', '), '')
  if (reqs.length) out.push('הקבצים הכבדים ברשת: ' + reqs.map((q) => `${String(q.url).split('/').pop().split('?')[0] || q.url} ${Math.round((q.transferSize ?? 0) / 1024)}KB`).join(', '), '')
  if (notices) {
    const one = (t) => String(t).replace(/\s+/g, ' ').replace(/[\r\n%]/g, ' ')
    const parts = [
      `ביצועים ${sc.perf} נגישות ${sc.a11y} שיטות ${sc.bp} SEO ${sc.seo}`,
      `FCP ${m.fcp} LCP ${m.lcp} TBT ${m.tbt} CLS ${m.cls?.toFixed(3)} SI ${m.si} משקל ${total ? Math.round(total / 1024) : '-'}KB`,
      lcpEl && `LCP: ${one(lcpEl).slice(0, 180)}`,
      clsEl && `CLS: ${one(clsEl).slice(0, 180)}`,
      blocking.length && `חוסמים: ${blocking.slice(0, 6).join(', ')}`,
      (opps.length || insights.length) && `צווארים: ${[...opps.map((o) => `${o.id} ${Math.round(o.details.overallSavingsMs)}ms`), ...insights.map((o) => `${o.id}${o.displayValue ? ' ' + one(o.displayValue) : ''}`)].join('; ')}`,
      fails.seo.length && `SEO נכשל: ${fails.seo.join(', ')}`,
      fails.a11y.length && `נגישות נכשל: ${fails.a11y.join(', ')}`,
      fails.bp.length && `שיטות נכשל: ${fails.bp.join(', ')}`,
      bootup.length && `JS: ${bootup.map((b) => `${String(b.url).split('/').pop()} ${Math.round(b.total)}ms`).join(', ')}`,
      reqs.length && `כבדים: ${reqs.map((q) => `${String(q.url).split('/').pop().split('?')[0] || q.url} ${Math.round((q.transferSize ?? 0) / 1024)}KB`).join(', ')}`,
    ].filter(Boolean)
    console.log(`::notice title=Lighthouse ${key}::${parts.join(' || ')}`)
  }
}
console.log(out.join('\n'))
if (broken) { console.log(`FAIL: ${broken} דוחות לא תקינים`); process.exit(1) }
console.log(`PASS: ${files.length} דוחות נקראו`)
