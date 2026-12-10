// Local Lighthouse run against built pages served from localhost. NOT a staging or CDN measurement.
// Usage: node tests/acceptance/lighthouse.mjs <out.json> <url> [<url> ...]
// Needs puppeteer (its Chrome) and lighthouse resolvable via NODE_PATH.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const puppeteer = require('puppeteer')
const lighthouse = (await import(require.resolve('lighthouse'))).default
const desktopConfig = (await import(require.resolve('lighthouse/core/config/desktop-config.js'))).default

const [outFile, ...urls] = process.argv.slice(2)
if (!outFile || !urls.length) { console.error('usage: lighthouse.mjs <out.json> <url> [<url> ...]'); process.exit(2) }
const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--no-first-run'] })
const port = Number(new URL(browser.wsEndpoint()).port)
const out = { generated_at: new Date().toISOString(), note: 'Local static server, no CDN or compression; scores are indicative only.', runs: [] }
for (const url of urls) for (const formFactor of ['mobile', 'desktop']) {
  const r = await lighthouse(url, { port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, formFactor === 'desktop' ? desktopConfig : undefined)
  const lhr = r.lhr, a = lhr.audits
  out.runs.push({ url, formFactor,
    scores: Object.fromEntries(Object.entries(lhr.categories).map(([k, v]) => [k, Math.round(v.score * 100)])),
    lcp_ms: Math.round(a['largest-contentful-paint'].numericValue), fcp_ms: Math.round(a['first-contentful-paint'].numericValue),
    tbt_ms: Math.round(a['total-blocking-time'].numericValue), cls: +a['cumulative-layout-shift'].numericValue.toFixed(3),
    transfer_kb: Math.round(a['total-byte-weight'].numericValue / 1024),
    failed: Object.values(lhr.categories).flatMap((c) => c.auditRefs).map((ref) => a[ref.id]).filter((x) => x && x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'notApplicable').map((x) => x.id) })
  console.log(formFactor, url, JSON.stringify(out.runs.at(-1).scores), 'LCP', out.runs.at(-1).lcp_ms)
}
await browser.close()
writeFileSync(outFile, JSON.stringify(out, null, 1))
