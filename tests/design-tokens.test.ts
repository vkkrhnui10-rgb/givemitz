/** Design contract gate (docs/DESIGN_CONTRACT.md, scripts/check-design-tokens.mjs). */
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs checker
import { check, scanCss, scanTsx } from '../scripts/check-design-tokens.mjs'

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
})
