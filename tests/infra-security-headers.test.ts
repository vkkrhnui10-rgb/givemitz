/**
 * ws-infra (package 2): the static build's `_headers` carries a strict CSP that the build itself satisfies.
 * Builds the app once (vite build, demo mode, into a temp dir), parses `_headers`, and checks every HTML file in jsdom:
 * each inline script is allowed by its sha256, nothing uses inline handlers / javascript: / <style>, scripts are same-origin.
 */
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { contentSecurityPolicy, inlineScripts, PERMISSIONS_POLICY, parseCsp, parseHeadersFile, sha256, supabaseOrigin } from '../scripts/security-headers'
// @ts-expect-error plain .mjs checker (also run by every npm build script)
import { checkBuild } from '../scripts/check-security-headers.mjs'

const root = join(__dirname, '..')
let out = ''
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'gm-csp-'))
  const { build } = await import('vite')
  await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent', mode: 'production', build: { outDir: out, emptyOutDir: true } })
}, 120_000)
afterAll(() => { if (out.startsWith(tmpdir())) rmSync(out, { recursive: true, force: true }) })

describe('Permissions-Policy', () => {
  it('lets the quiz host use the microphone and camera on our own pages, and nothing else', () => {
    expect(readFileSync(join(root, 'src/features/quiz/media.ts'), 'utf8')).toContain('getUserMedia(')
    const open = PERMISSIONS_POLICY.split(', ').filter((x) => !x.endsWith('=()'))
    expect(open).toEqual(['camera=(self)', 'microphone=(self)'])
  })
})
describe('CSP helpers', () => {
  it('only executable inline scripts are hashed (JSON-LD and src scripts are not)', () => {
    const html = '<script>a()</script><script type="module">b()</script><script type="application/ld+json">{"x":1}</script><script src="./x.js"></script>'
    expect(inlineScripts(html)).toEqual(['a()', 'b()'])
  })
  it('the policy never allows eval or inline script, and only this build\'s Supabase project', () => {
    const p = parseCsp(contentSecurityPolicy({ supabase: supabaseOrigin('https://abcdefghijklmnop.supabase.co/x'), scriptHashes: [sha256('a()')] }))
    expect(JSON.stringify(p)).not.toContain('unsafe-eval')
    expect(p['script-src']).not.toContain("'unsafe-inline'")
    expect(p['connect-src']).toEqual(["'self'", 'https://abcdefghijklmnop.supabase.co', 'wss://abcdefghijklmnop.supabase.co', 'https://challenges.cloudflare.com'])
    expect(p['frame-ancestors']).toEqual(["'self'"])
    expect(p['object-src']).toEqual(["'none'"])
    expect(supabaseOrigin('http://x.supabase.co')).toBeNull()
    expect(supabaseOrigin('https://evil.example')).toBeNull()
  })
})

describe('the built _headers', () => {
  it('has CSP + security headers on every page and long cache on hashed assets', () => {
    const h = parseHeadersFile(readFileSync(join(out, '_headers'), 'utf8'))
    expect(h['/assets/*']['cache-control']).toContain('immutable')
    const all = h['/*']
    expect(all['content-security-policy']).toBeTruthy()
    expect(all['x-content-type-options']).toBe('nosniff')
    expect(all['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(all['permissions-policy']).toMatch(/camera=\(self\), microphone=\(self\), geolocation=\(\)/)
    expect(all['strict-transport-security']).toMatch(/max-age=\d+/)
    expect(h['/sw.js']['cache-control']).toBe('no-cache')
  })
  it('jsdom: every inline script of every HTML file is allowed by hash; no inline handlers, styles or foreign scripts', () => {
    const csp = parseCsp(parseHeadersFile(readFileSync(join(out, '_headers'), 'utf8'))['/*']['content-security-policy'])
    const pages = walk(out).filter((f) => f.endsWith('.html'))
    expect(pages.length).toBeGreaterThan(1)
    for (const f of pages) {
      const doc = new JSDOM(readFileSync(f, 'utf8')).window.document
      for (const s of doc.querySelectorAll('script')) {
        const type = (s.getAttribute('type') ?? '').toLowerCase()
        if (type === 'application/ld+json') continue
        if (s.src || s.getAttribute('src')) { expect(s.getAttribute('src')).not.toMatch(/^[a-z]+:/i); continue }
        expect(csp['script-src'], `${f}: ${s.textContent?.slice(0, 40)}`).toContain(sha256(s.textContent ?? ''))
      }
      for (const el of doc.querySelectorAll('*')) {
        for (const a of el.getAttributeNames()) expect(a.startsWith('on'), `${f}: <${el.tagName} ${a}>`).toBe(false)
        expect(el.hasAttribute('style'), `${f}: style attribute on <${el.tagName}>`).toBe(false)
      }
      expect(doc.querySelectorAll('style, base').length).toBe(0)
    }
    expect(checkBuild(out)).toEqual([])
  })
  it('Turnstile stays intact: the widget script URL the app loads is allowed for script, frame and connect', () => {
    const csp = parseCsp(parseHeadersFile(readFileSync(join(out, '_headers'), 'utf8'))['/*']['content-security-policy'])
    const widget = readFileSync(join(root, 'src/components/app/Turnstile.tsx'), 'utf8')
    const url = /s\.src = '([^']+)'/.exec(widget)?.[1] ?? ''
    expect(url.startsWith('https://challenges.cloudflare.com/')).toBe(true)
    for (const d of ['script-src', 'frame-src', 'connect-src']) expect(csp[d]).toContain(new URL(url).origin)
    const edge = readFileSync(join(root, 'backend/unified/supabase/functions/campaign-api/index.ts'), 'utf8')
    expect(edge).toContain('https://challenges.cloudflare.com/turnstile/v0/siteverify')
    expect(edge.indexOf('await verifyHuman(b.challenge,origin)')).toBeGreaterThan(edge.indexOf("abuseGuard!.check(req,rl.route,rl.cred)"))
  })
  it('the checker catches an inline script the policy does not allow', () => {
    const f = join(out, 'index.html'), html = readFileSync(f, 'utf8')
    writeFileSync(f, html.replace('</head>', '<script>alert(1)</script></head>'))
    try { expect((checkBuild(out) as string[]).some((x) => x.includes('inline script not allowed'))).toBe(true) } finally { writeFileSync(f, html) }
  })
})
