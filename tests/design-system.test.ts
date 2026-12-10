/** Static guards for the design system: tokens resolve, fonts stay licensed, reduced motion is global. */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const css = walk('src').filter((f) => f.endsWith('.css'))
const tsx = walk('src').filter((f) => /\.(tsx?|mjs)$/.test(f))
const read = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('design tokens', () => {
  it('every var(--x) used without a fallback is defined somewhere (CSS or an inline style)', () => {
    const defined = new Set<string>()
    for (const f of css) for (const m of read(f).matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1])
    // inline styles: style={{ ['--p' as string]: ... }}, setProperty('--x', ...), template keys `--${...}`
    for (const f of tsx) for (const m of read(f).matchAll(/['"`](--[\w-]+)['"`]/g)) defined.add(m[1])
    const missing: string[] = []
    for (const f of css) for (const m of read(f).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) if (!defined.has(m[1])) missing.push(`${f}: ${m[1]}`)
    expect([...new Set(missing)]).toEqual([])
  })
  it('tokens.css defines the colour, status and radius scales', () => {
    const t = read('src/styles/tokens.css')
    for (const k of ['--on-color', '--ink-deep', '--spark-deep', '--danger-ink', '--sun-ink', '--sky-ink', '--line-dash', '--scrim', '--ink-rgb', '--r-2xs', '--r-btn', '--r-xs', '--r-sm', '--r-md', '--r', '--r-lg', '--r-xl', '--r-pill', '--font-logo', '--font-features'])
      expect(t, k).toMatch(new RegExp(`${k}\\s*:`))
  })
})

describe('fonts', () => {
  it('the build font layer has no Polin or Bingo; the dev layer turns on Polin ss01', () => {
    expect(read('src/styles/fonts-public.css')).not.toMatch(/polin|bingo/i)
    expect(read('src/styles/fonts.css')).toMatch(/--font-features:\s*"ss01"/)
    expect(read('src/styles/base.css')).toMatch(/font-feature-settings:\s*var\(--font-features\)/)
  })
  it('every vite build (build, build:public, build:staging) swaps the trial font layer for the licensed one', () => {
    // (vite.config.ts cannot be imported under jsdom; the built outputs are checked by scripts/check-font-licence.mjs)
    const v = read('vite.config.ts')
    expect(v).toMatch(/const licensedFontsOnly = command === 'build' \|\| PUBLIC_FONT/)
    expect(v).toMatch(/licensedFontsOnly \? \[\{ find: \/\^\\\.\\\/styles\\\/fonts\\\.css\$\/, replacement: [^\n]*fonts-public\.css/)
  })
  it('no CSS names the Polin/Bingo families directly outside the dev font layer (use var(--font-logo))', () => {
    // Files owned by other workers still name Bingo; listed until requests W4-R1 are applied (requests/ws-design.md).
    const PENDING = new Set(['src/pages/start/start.css', 'src/pages/campaign/campaign-page.css', 'src/pages/dashboard/dashboard.css'])
    const hits = css.filter((f) => !f.endsWith('styles/fonts.css') && !PENDING.has(f) && /font-family:[^;]*(polin|bingo)/i.test(read(f)))
    expect(hits).toEqual([])
  })
})

describe('motion', () => {
  it('a global prefers-reduced-motion rule stops CSS animations and transitions everywhere', () => {
    const b = read('src/styles/base.css')
    expect(b).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*animation-duration:\s*\.001ms !important[\s\S]*transition-duration:\s*\.001ms !important/)
    expect(b).toMatch(/prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto/)
  })
})
