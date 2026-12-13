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
  // ws-brand (owner's decision, Dec 2026): every build ships the brand layer, Bingo for the logo, Polin for text when present.
  it('one brand font layer for every build: Heebo fallback + the @brand-fonts marker filled by scripts/brand-fonts.ts', () => {
    const raw = readFileSync('src/styles/fonts.css', 'utf8')
    expect(raw).toContain('/* @brand-fonts */')
    expect(raw).toMatch(/@import '@fontsource-variable\/heebo\/index\.css'/)
    expect(read('src/styles/base.css')).toMatch(/font-feature-settings:\s*var\(--font-features\)/)
    expect(() => statSync('src/styles/fonts-public.css')).toThrow()
  })
  it('vite.config.ts runs the brand-fonts plugin in every build and never swaps the layer or inlines fonts', () => {
    const v = read('vite.config.ts')
    expect(v).toMatch(/plugins: \[brandFonts\(\),/)
    expect(v).not.toMatch(/fonts-public|licensedFontsOnly/)
    // fonts (and, since 84b03e1, the box sounds: CSP connect-src blocks a fetch of data:) are never inlined
    expect(v).toMatch(/assetsInlineLimit: \(file: string\) => \(\/\\\.\(woff2\?\|otf\|ttf(\|[a-z0-9]+)*\)\$\/i\.test\(file\) \? false/)
    const b = read('scripts/brand-fonts.ts')
    expect(b).toMatch(/Polin files missing: add them to src\/assets\/fonts\/polin\//)
    expect(b).toMatch(/font-display: swap/)
    expect(b).toMatch(/rel="preload"[^`]*as="font"/)
  })
  it('the Polin files are tracked (owner takes responsibility for publishing, 13.12.2026); the generated subsets stay out of git', () => {
    const g = readFileSync('.gitignore', 'utf8')
    expect(g).not.toMatch(/^src\/assets\/fonts\/polin\/$/m)
    expect(g).toMatch(/^src\/assets\/fonts\/\.generated\/$/m)
  })
  it('no CSS names a font family directly: the families live in the font layer and are read through tokens', () => {
    const hits = css.filter((f) => !f.endsWith('styles/fonts.css') && /font-family:[^;]*(polin|bingo|'heebo)/i.test(read(f)))
    expect(hits).toEqual([])
  })
  it('the wordmark and the big "g" marks use --font-logo (Bingo), as in the original front', () => {
    for (const [f, sel] of [['src/components/ui/ui.css', '.logo__word'], ['src/components/app/app.css', '.appbar__logo'], ['src/pages/home/closing.css', '.final__mark'], ['src/pages/home/aud.css', '.aud__mark'], ['src/pages/home/hero.css', '.hero__g'], ['src/pages/home/dashboard.css', '.seal__g'], ['src/pages/start/start.css', '.st__logo']] as const)
      expect(read(f), `${f} ${sel}`).toMatch(new RegExp(`${sel.replace('.', '\\.')}[^{]*\\{[^}]*font-family: var\\(--font-logo\\)`))
  })
})

describe('motion', () => {
  it('a global prefers-reduced-motion rule stops CSS animations and transitions everywhere', () => {
    const b = read('src/styles/base.css')
    expect(b).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*animation-duration:\s*\.001ms !important[\s\S]*transition-duration:\s*\.001ms !important/)
    expect(b).toMatch(/prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto/)
  })
})
