// @vitest-environment node
/** ws-brand: the brand font pipeline (scripts/brand-fonts.ts) and the font gate (scripts/check-font-licence.mjs). */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brandFontCss, POLIN_FILES } from '../scripts/brand-fonts.ts'

describe('brand-fonts', () => {
  it('subsets Bingo to a small Latin WOFF2 logo face and sets --font-logo; text stays on Heebo without Polin files, Polin first with them', async () => {
    const { css, report } = await brandFontCss()
    expect(css).toMatch(/@font-face \{ font-family: 'Bingo'; src: url\('\.\.\/assets\/fonts\/\.generated\/bingo-logo\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 400; font-style: normal; font-display: swap; unicode-range: U\+20-7E; \}/)
    expect(css).toMatch(/--font-logo: 'Bingo', 'Heebo Variable'/)
    expect(report.logo.bytes).toBeGreaterThan(1000)
    expect(report.logo.bytes).toBeLessThan(20_000)
    if (report.polin.length === 0) {
      expect(css).not.toMatch(/Polin/)
      expect(css).not.toMatch(/--font-sans/)
      expect(report.polinMissing).toHaveLength(POLIN_FILES.filter((p) => !p.alt).length)
    } else {
      // Polin present (the owner's local trial files): it is FIRST in the text and number stacks
      expect(css).toMatch(/--font-sans: 'Polin', 'Heebo Variable'/)
      expect(css).toMatch(/--font-num: (?:'Polin Condensed', )?'Polin', 'Heebo Variable'/)
      expect(css).toMatch(/--font-features: "ss01"/)
      // every CSS weight 100..900 the app uses has a real face (no faux bold): 200/600/800 reuse the nearest file
      const weights = new Set([...css.matchAll(/font-family: 'Polin'; [^}]*font-weight: (\d+);/g)].map((m) => Number(m[1])))
      const present = (n: string) => !report.polinMissing.includes(n)
      if (present('Polin-Regular') && present('Polin-Bold') && present('Polin-Black') && present('Polin-Thin') && present('Polin-Light') && present('Polin-Medium'))
        for (const w of [100, 200, 300, 400, 500, 600, 700, 800, 900]) expect(weights.has(w), `weight ${w}`).toBe(true)
      // the 600 face is its own Semibold file, else the Bold file; the 800 face its own Extrabold file, else the Black file (heavier on a tie)
      if (present('Polin-Semibold')) expect(css).toMatch(/polin-semibold-hebrew\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 600;/)
      else if (present('Polin-Bold')) expect(css).toMatch(/polin-bold-hebrew\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 600;/)
      if (present('Polin-Extrabold')) expect(css).toMatch(/polin-extrabold-hebrew\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 800;/)
      else if (present('Polin-Black')) expect(css).toMatch(/polin-black-hebrew\.[0-9a-f]{10}\.woff2'\) format\('woff2'\); font-weight: 800;/)
    }
  }, 60_000)
  it('knows the Polin files and maps the owner\'s 7 weights (Hairline..Black) onto every CSS weight', () => {
    expect(POLIN_FILES.map((p) => p.name)).toEqual(['Polin-Hairline', 'Polin-Thin', 'Polin-Extralight', 'Polin-Light', 'Polin-Regular', 'Polin-Medium', 'Polin-Semibold', 'Polin-Bold', 'Polin-Extrabold', 'Polin-Black', 'Polin-CondensedBold', 'Polin-CondensedBlack'])
    const w = (n: string) => POLIN_FILES.find((p) => p.name === n)!
    expect(w('Polin-Hairline').weights).toEqual([50])
    expect(w('Polin-Thin').weights).toEqual([100])
    expect(w('Polin-Extralight')).toMatchObject({ weights: [200], alt: 'Polin-Thin' })
    expect(w('Polin-Semibold')).toMatchObject({ weights: [600], alt: 'Polin-Bold' })
    expect(w('Polin-Extrabold')).toMatchObject({ weights: [800], alt: 'Polin-Black' })
  })
  it('Polin is first in the default stacks too, and the body never synthesises a faux bold', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('src/styles/fonts.css', 'utf8')).toMatch(/--font-sans: 'Polin', 'Heebo Variable'/)
    expect(readFileSync('src/styles/fonts.css', 'utf8')).toMatch(/--font-num: 'Polin', 'Heebo Variable'/)
    expect(readFileSync('src/styles/tokens.css', 'utf8')).toMatch(/--font-sans: 'Polin', 'Heebo Variable'/)
    expect(readFileSync('src/styles/base.css', 'utf8')).toMatch(/font-synthesis-weight: none/)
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
