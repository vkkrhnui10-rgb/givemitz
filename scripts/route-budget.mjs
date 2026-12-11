#!/usr/bin/env node
/**
 * ws-commerce: bundle size per route after `npm run build` (gzip, like a phone downloads it). Lighthouse-like budget check
 * without a browser: the entry, and each lazily loaded page chunk with its own CSS. Usage: node scripts/route-budget.mjs [dist]
 * Exits 1 when a budget is exceeded.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'

const dist = process.argv[2] ?? 'dist'
const dir = join(dist, 'assets')
const files = readdirSync(dir)
const gz = (f) => gzipSync(readFileSync(join(dir, f)), { level: 9 }).length
const kb = (n) => Math.round(n / 102.4) / 10
const pick = (prefix, ext) => files.filter((f) => f.startsWith(prefix + '-') && f.endsWith(ext))
// Budgets in gzip KB (owner's mobile target: the landing pages must stay light).
const ROUTES = [['entry', 'index', 120], ['audience landing page', 'AudiencePage', 12], ['purchases', 'PurchasesPage', 14], ['control console', 'ControlPage', 30], ['pricing', 'PricingPage', 12], ['home', 'HomePage', 60]]
let bad = 0
const rows = ROUTES.map(([label, prefix, budget]) => {
  const js = pick(prefix, '.js').reduce((a, f) => a + gz(f), 0)
  const css = pick(prefix, '.css').reduce((a, f) => a + gz(f), 0)
  const total = kb(js + css)
  const ok = js > 0 && total <= budget
  if (!ok) bad++
  return { route: label, js_kb: kb(js), css_kb: kb(css), total_kb: total, budget_kb: budget, ok }
})
console.table(rows)
const html = readdirSync(join(dist, 'for'), { withFileTypes: true }).filter((d) => d.isDirectory()).length
console.log(`landing pages written: ${html} (dist/for/<slug>/index.html)`)
process.exit(bad ? 1 : 0)
