// @vitest-environment node
/** ws-brand: the brand font pipeline (scripts/brand-fonts.ts) and the font gate (scripts/check-font-licence.mjs). */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brandFontCss, POLIN_FILES } from '../scripts/brand-fonts.ts'

describe('brand-fonts', () => {
  it('subsets Bingo to a small Latin WOFF2 logo face and sets --font-logo; text stays on Heebo without Polin files', async () => {
    const { css, report } = await brandFontCss()
    expect(css).toMatch(/@font-face \{ font-family: 'Bingo'; src: url\('\.\.\/assets\/fonts\/\.generated\/bingo-logo\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U\+20-7E; \}/)
    expect(css).toMatch(/--font-logo: 'Bingo', 'Heebo Variable'/)
    expect(report.logo.bytes).toBeGreaterThan(1000)
    expect(report.logo.bytes).toBeLessThan(20_000)
    if (report.polin.length === 0) {
      expect(css).not.toMatch(/Polin/)
      expect(css).not.toMatch(/--font-sans/)
      expect(report.polinMissing).toHaveLength(POLIN_FILES.length)
    }
  }, 30_000)
  it('knows the ten Polin files (8 weights + 2 condensed)', () => {
    expect(POLIN_FILES.map((p) => p.name)).toEqual(['Polin-Extralight', 'Polin-Light', 'Polin-Regular', 'Polin-Medium', 'Polin-Semibold', 'Polin-Bold', 'Polin-Extrabold', 'Polin-Black', 'Polin-CondensedBold', 'Polin-CondensedBlack'])
  })
})

describe('check-font-licence', () => {
  const run = (dir: string) => { try { return { code: 0, out: execFileSync('node', ['scripts/check-font-licence.mjs', dir], { encoding: 'utf8' }) } } catch (e) { const x = e as { status: number; stdout: string }; return { code: x.status, out: x.stdout } } }
  const fixture = (files: Record<string, string>) => {
    const d = mkdtempSync(join(tmpdir(), 'fontgate-'))
    for (const [n, body] of Object.entries(files)) { mkdirSync(join(d, n, '..'), { recursive: true }); writeFileSync(join(d, n), body) }
    return d
  }
  const BINGO_CSS = "@font-face{font-family:Bingo;src:url(./bingo-logo.abcdef0123-AbCd1234.woff2)format(\"woff2\")}"
  it('passes with the Bingo logo face, Heebo and Polin subsets', () => {
    const d = fixture({ 'assets/bingo-logo.abcdef0123-AbCd1234.woff2': 'x', 'assets/heebo-hebrew-wght-normal-AbCd1234.woff2': 'x', 'assets/polin-regular-hebrew.abcdef0123-AbCd1234.woff2': 'x', 'assets/i.css': BINGO_CSS + "@font-face{font-family:Polin;src:url(x.woff2)}" })
    const r = run(d); rmSync(d, { recursive: true })
    expect(r.code, r.out).toBe(0)
    expect(r.out).toMatch(/font bytes: Bingo/)
  })
  it('fails when the logo face is missing', () => {
    const d = fixture({ 'assets/heebo-hebrew-wght-normal-AbCd1234.woff2': 'x', 'assets/i.css': 'body{}' })
    const r = run(d); rmSync(d, { recursive: true })
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/logo face missing/)
  })
  it('fails on a raw (unsubset) brand file and on an unknown family', () => {
    const d = fixture({ 'assets/bingo-logo.abcdef0123-AbCd1234.woff2': 'x', 'assets/Polin-Regular-AbCd1234.otf': 'x', 'assets/Gotham-Book-AbCd1234.woff2': 'x', 'assets/i.css': BINGO_CSS + '@font-face{font-family:Gotham;src:url(g.woff2)}' })
    const r = run(d); rmSync(d, { recursive: true })
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/brand font shipped unsubset/)
    expect(r.out).toMatch(/unknown family: assets\/Gotham/)
    expect(r.out).toMatch(/unknown family "Gotham"/)
  })
  it('allows studio fonts only with a licence text beside them', () => {
    const d = fixture({ 'assets/bingo-logo.abcdef0123-AbCd1234.woff2': 'x', 'assets/i.css': BINGO_CSS, 'studio-fonts/Rubik.woff2': 'x', 'studio-fonts/Mystery.woff2': 'x', 'studio-fonts/licenses/Rubik-OFL.txt': 'OFL' })
    const r = run(d); rmSync(d, { recursive: true })
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/studio font without a licence file: studio-fonts\/Mystery\.woff2/)
    expect(r.out).not.toMatch(/FAIL.*Rubik/)
  })
})
