#!/usr/bin/env node
// ws-infra: fails (exit 1) when a build's `_headers` CSP would block the build itself, or is weaker than intended.
// Checks: CSP present on /*; no 'unsafe-eval', no script 'unsafe-inline'; every executable inline <script> of every
// HTML file is allowed by hash; no inline event handler, javascript: URL, <style> element or <base>; every script src is
// same-origin (relative) or Turnstile; no eval / new Function in the JS assets; the other security headers are present.
// Usage: node scripts/check-security-headers.mjs dist [dist-staging ...]
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { inlineScripts, parseCsp, parseHeadersFile, sha256, TURNSTILE } from './security-headers.ts'

const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })

export function checkBuild(dir) {
  const problems = []
  const hf = join(dir, '_headers')
  if (!existsSync(hf)) return [`${dir}: no _headers`]
  const all = parseHeadersFile(readFileSync(hf, 'utf8'))['/*'] ?? {}
  const csp = all['content-security-policy']
  if (!csp) return [`${dir}: no Content-Security-Policy on /*`]
  const p = parseCsp(csp)
  const script = p['script-src'] ?? p['default-src'] ?? []
  if (Object.values(p).some((v) => v.includes("'unsafe-eval'"))) problems.push("'unsafe-eval' present")
  if (script.includes("'unsafe-inline'")) problems.push("script-src allows 'unsafe-inline'")
  if (script.some((s) => s === '*' || s === 'https:' || s === 'http:' || s === 'data:')) problems.push('script-src too wide')
  for (const need of ['object-src', 'base-uri', 'frame-ancestors', 'worker-src', 'connect-src', 'form-action']) if (!p[need]) problems.push(`missing ${need}`)
  if (p['object-src']?.join(' ') !== "'none'") problems.push("object-src is not 'none'")
  if (p['frame-ancestors']?.some((s) => s !== "'self'" && s !== "'none'")) problems.push('frame-ancestors allows another site')
  for (const h of ['x-content-type-options', 'referrer-policy', 'permissions-policy', 'x-frame-options', 'strict-transport-security']) if (!all[h]) problems.push(`missing ${h}`)
  if (!/camera=\(self\), microphone=\(self\), geolocation=\(\)/.test(all['permissions-policy'] ?? '')) problems.push('Permissions-Policy is not the expected one (camera and microphone for our own pages only)')
  const files = walk(dir)
  for (const f of files.filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8'), rel = relative(dir, f)
    for (const body of inlineScripts(html)) if (!script.includes(sha256(body))) problems.push(`${rel}: inline script not allowed by hash ${sha256(body)}`)
    if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html)) problems.push(`${rel}: inline event handler`)
    if (/(href|src|action)\s*=\s*["']?\s*javascript:/i.test(html)) problems.push(`${rel}: javascript: URL`)
    if (/<style[\s>]/i.test(html) && !(p['style-src-elem'] ?? []).includes("'unsafe-inline'")) problems.push(`${rel}: <style> element blocked by style-src-elem`)
    if (/<base\s/i.test(html)) problems.push(`${rel}: <base> element`)
    for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)/gi)) {
      const src = m[1]
      if (/^[a-z]+:/i.test(src) && !src.startsWith(TURNSTILE + '/')) problems.push(`${rel}: script from another origin ${src}`)
    }
  }
  for (const f of files.filter((x) => /\.m?js$/.test(x) && !x.endsWith('sw.js'))) {
    const js = readFileSync(f, 'utf8')
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(js)) problems.push(`${relative(dir, f)}: eval / new Function (needs 'unsafe-eval')`)
  }
  return problems.map((x) => `${dir}: ${x}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dirs = process.argv.slice(2)
  if (!dirs.length) { console.error('usage: check-security-headers.mjs <outDir> [...]'); process.exit(2) }
  let bad = 0
  for (const d of dirs) {
    const problems = checkBuild(d)
    if (problems.length) { bad++; for (const x of problems) console.error('  FAIL ' + x) }
    else {
      const csp = parseCsp(parseHeadersFile(readFileSync(join(d, '_headers'), 'utf8'))['/*']['content-security-policy'])
      console.log(`${d}: CSP OK (${csp['script-src'].filter((s) => s.startsWith("'sha256-")).length} inline script hashes, connect-src ${csp['connect-src'].join(' ')})`)
    }
  }
  process.exit(bad ? 1 : 0)
}
