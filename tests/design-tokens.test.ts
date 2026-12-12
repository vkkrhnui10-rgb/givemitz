/** Design contract gate (docs/DESIGN_CONTRACT.md, scripts/check-design-tokens.mjs). */
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs checker
import { check, declarations, loadThemes, scanCss, scanThemeHex, scanTsx, themeListed } from '../scripts/check-design-tokens.mjs'
import { readFileSync } from 'node:fs'
import { TEMPLATE_LABEL } from '../src/domain/app'

type V = { rule: string }
describe('design tokens', () => {
  it('no hex colour, px radius, untokened font or self-styled raw button outside tokens.css, themes and the allowlist', () => {
    const r = check()
    expect(r.fails.map((x: V & { file: string; line: number; text: string }) => `${x.file}:${x.line} [${x.rule}] ${x.text}`)).toEqual([])
    expect(r.allow.every((a: { reason?: string }) => (a.reason ?? '').length > 20)).toBe(true)
  })
  it('catches each kind of deviation, and lets themes and tokens through', () => {
    const rules = (css: string) => scanCss('src/x.css', css).map((v: V) => v.rule)
    expect(rules('.a { color: #fff; }')).toEqual(['hex'])
    expect(rules('.a { border-radius: 12px; }')).toEqual(['radius-px'])
    expect(rules('.a { border-start-end-radius: 0 8px; }')).toEqual(['radius-px'])
    expect(rules(".a { font-family: 'Inter', sans-serif; }")).toEqual(['font-family'])
    expect(rules('.a { color: var(--ink); border-radius: var(--r); font-family: var(--font-sans); }')).toEqual([])
    expect(rules('.tpl-night .a { color: #101a3d; border-radius: 20px; }')).toEqual([])
    expect(rules('.a { border-radius: calc(var(--tpl-r) + 4px); }')).toEqual([])
    expect(rules('.a { mask-image: linear-gradient(#000, transparent); }')).toEqual([])
    expect(rules('@media (max-width: 500px) { .a { background: #123456; } }')).toEqual(['hex'])
    expect(scanCss('src/styles/tokens.css', ':root { --x: #123; }')).toEqual([])
    const tsx = (s: string) => scanTsx('src/pages/x.tsx', s).map((v: V) => v.rule)
    expect(tsx('<button type="button" style={{ background: \'var(--ink)\', padding: 8 }}>x</button>')).toEqual(['raw-button'])
    expect(tsx('<div style={{ color: \'#fff\' }} />')).toEqual(['hex'])
    expect(tsx('<span style={{ fontFamily: \'Arial\' }} />')).toEqual(['font-family'])
    expect(tsx('<button type="button" style={{ width: 20 }}>x</button>')).toEqual([])
  })
  it('campaign theme colours (.tpl-*) are listed per theme with a reason; nothing else in campaign-page.css is hex', () => {
    const themes = loadThemes() as { theme: string; paths: string[]; reason: string }[]
    expect(themes.map((t) => t.theme).sort()).toEqual(Object.keys(TEMPLATE_LABEL).map((k) => `.tpl-${k}`).sort())
    expect(themes.every((t) => t.reason.length > 40 && t.paths.length > 0)).toBe(true)
    // Review 12.12: 137 hex in campaign-page.css = theme palettes + the ticker's alpha mask (#000), no system-UI colour.
    const css = readFileSync('src/pages/campaign/campaign-page.css', 'utf8')
    const total = (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length
    const theme = scanThemeHex('src/pages/campaign/campaign-page.css', css).reduce((n: number, x: { count: number }) => n + x.count, 0)
    const other = (declarations(css) as { sel: string; prop: string; value: string }[]).filter((d) => /#[0-9a-fA-F]{3,8}\b/.test(d.value) && !d.sel.split(',').every((x) => /\.tpl-[\w-]+/.test(x)))
    expect(other.every((d) => /^(-webkit-)?mask/.test(d.prop) && !/#(?!000\b)[0-9a-fA-F]{3,8}\b/.test(d.value))).toBe(true) // alpha mask only
    expect(theme + other.reduce((n, d) => n + d.value.match(/#[0-9a-fA-F]{3,8}\b/g)!.length, 0)).toBe(total)
    expect(scanCss('src/pages/campaign/campaign-page.css', css)).toEqual([])
    // An unlisted theme or file fails the gate.
    const x = scanThemeHex('src/pages/x.css', '.tpl-night .a { color: #101a3d; }')[0]
    expect(themeListed(themes, x)).toBe(false)
    expect(themeListed(themes, { ...x, file: 'src/pages/campaign/campaign-page.css' })).toBe(true)
    expect(themeListed(themes, { ...x, file: 'src/pages/campaign/campaign-page.css', themes: ['.tpl-neon'] })).toBe(false)
    expect(check().themeHex.length).toBeGreaterThan(0)
  })
})
