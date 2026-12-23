/**
 * ws-brand: the brand font layer of EVERY build (dev, build, build:staging, build:public).
 *
 *  - Bingo (logo face): src/assets/fonts/bingo/Bingo-Regular.otf, tracked in the repo. Subset at build time to the
 *    Latin glyphs of the wordmark "givemitz." and the big "g" marks, WOFF2, preloaded. REQUIRED: the build fails
 *    without it (owner's decision: the brand wordmark is Bingo).
 *  - Polin (text face, Hafontia): TRIAL files, gitignored. When src/assets/fonts/polin/Polin-<Weight>.(otf|ttf|woff|woff2)
 *    exist they are subset to WOFF2 (Hebrew + Latin unicode-range files, OpenType features kept so "ss01" works) and
 *    shipped as --font-sans / --font-num. When they are missing the build prints a warning and falls back to Heebo.
 *
 * src/styles/fonts.css holds the Heebo fallback and the marker comment `@brand-fonts`; this plugin replaces the
 * marker with the generated @font-face rules and token overrides. Generated files go to src/assets/fonts/.generated/
 * (gitignored); Vite hashes and emits them like any other asset.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

type SubsetFont = (buf: Buffer, text: string, opts: { targetFormat: 'woff2' }) => Promise<Buffer>
const subsetFont = createRequire(import.meta.url)('subset-font') as SubsetFont

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const FONTS = ROOT + 'src/assets/fonts/'
const OUT = FONTS + '.generated/'
const FONTS_CSS = ROOT + 'src/styles/fonts.css'
export const BRAND_MARKER = '/* @brand-fonts */'

/**
 * Code point ranges. Hebrew file first, Latin file second; the browser downloads a file only when a page uses its range.
 * The Hebrew file also holds the digits, the space and the common punctuation: every Hebrew sentence has them, and when
 * they were in the Latin file each weight on a page cost a second file (15 KB) for a comma. The Latin file is now only
 * for pages that really show Latin letters in that weight. The ranges never overlap, so each character has one home.
 */
type Range = [number, number]
export const SUBSETS: Record<'hebrew' | 'latin', Range[]> = {
  hebrew: [[0x0020, 0x0040], [0x005b, 0x0060], [0x007b, 0x007e], [0x00a0, 0x00a0], [0x00ab, 0x00ab], [0x00b7, 0x00b7], [0x00bb, 0x00bb], [0x00d7, 0x00d7], [0x0590, 0x05ff], [0x200c, 0x203a], [0x20aa, 0x20aa], [0x2212, 0x2212], [0x25cc, 0x25cc], [0xfb1d, 0xfb4f]],
  latin: [[0x0000, 0x001f], [0x0041, 0x005a], [0x0061, 0x007a], [0x007f, 0x009f], [0x00a1, 0x00aa], [0x00ac, 0x00b6], [0x00b8, 0x00ba], [0x00bc, 0x00d6], [0x00d8, 0x00ff], [0x0131, 0x0131], [0x0152, 0x0153], [0x02c6, 0x02c6], [0x02dc, 0x02dc], [0x203b, 0x206f], [0x20ac, 0x20ac], [0x2122, 0x2122]],
}
/** Bingo is the logo face only: the Latin letters, digits and the dot of "givemitz." (no Hebrew in the font). */
const LOGO_RANGE: Range[] = [[0x0020, 0x007e]]

const text = (ranges: Range[]) => ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i))).join('')
const unicodeRange = (ranges: Range[]) => ranges.map(([a, b]) => (a === b ? `U+${a.toString(16).toUpperCase()}` : `U+${a.toString(16).toUpperCase()}-${b.toString(16).toUpperCase()}`)).join(', ')

/**
 * Polin file names (Hafontia's) → family + CSS weights. One file can serve several weights: the owner's set has no
 * Extralight / Semibold / Extrabold, so 200 maps to Thin, 600 to Bold and 800 to Black (the nearest file, heavier on a
 * tie, so emphasis never gets lighter). Every weight the CSS uses (100–900) is then a real face, and the browser never
 * synthesises a faux bold (fonts.css also sets font-synthesis-weight: none). A file named in `alt` is used when the
 * main name is missing (e.g. Polin-Semibold → Polin-Bold). Weights from usWeightClass: Hairline 50, Thin 100.
 */
export const POLIN_FILES: { name: string; family: 'Polin' | 'Polin Condensed'; weights: number[]; alt?: string }[] = [
  { name: 'Polin-Hairline', family: 'Polin', weights: [50] },
  { name: 'Polin-Thin', family: 'Polin', weights: [100] },
  { name: 'Polin-Extralight', family: 'Polin', weights: [200], alt: 'Polin-Thin' },
  { name: 'Polin-Light', family: 'Polin', weights: [300] },
  { name: 'Polin-Regular', family: 'Polin', weights: [400] },
  { name: 'Polin-Medium', family: 'Polin', weights: [500] },
  { name: 'Polin-Semibold', family: 'Polin', weights: [600], alt: 'Polin-Bold' },
  { name: 'Polin-Bold', family: 'Polin', weights: [700] },
  { name: 'Polin-Extrabold', family: 'Polin', weights: [800], alt: 'Polin-Black' },
  { name: 'Polin-Black', family: 'Polin', weights: [900] },
  { name: 'Polin-CondensedBold', family: 'Polin Condensed', weights: [700] },
  { name: 'Polin-CondensedBlack', family: 'Polin Condensed', weights: [900] },
]
const SOURCE_EXT = ['woff2', 'otf', 'ttf', 'woff']

const findSource = (dir: string, base: string) => {
  if (!existsSync(dir)) return null
  const names = readdirSync(dir)
  for (const ext of SOURCE_EXT) {
    const hit = names.find((n) => n.toLowerCase() === `${base}.${ext}`.toLowerCase())
    if (hit) return dir + hit
  }
  return null
}

/** Subset once per (source bytes, ranges); the result is cached by hash in .generated/. */
async function subset(src: string, ranges: Range[], outName: string) {
  const buf = readFileSync(src)
  const key = createHash('sha256').update(buf).update(JSON.stringify(ranges)).digest('hex').slice(0, 10)
  const file = `${outName}.${key}.woff2`
  if (!existsSync(OUT + file)) {
    mkdirSync(OUT, { recursive: true })
    writeFileSync(OUT + file, await subsetFont(buf, text(ranges), { targetFormat: 'woff2' }))
  }
  return { file, bytes: readFileSync(OUT + file).length }
}

export type BrandFontReport = { logo: { file: string; bytes: number }; polin: { file: string; bytes: number }[]; polinMissing: string[] }

/** Builds the @font-face block that replaces the marker in fonts.css. url()s are relative to src/styles/. */
export async function brandFontCss(): Promise<{ css: string; report: BrandFontReport }> {
  const bingoSrc = findSource(FONTS + 'bingo/', 'Bingo-Regular')
  if (!bingoSrc) throw new Error('brand-fonts: src/assets/fonts/bingo/Bingo-Regular.otf is missing; the logo font is required')
  const logo = await subset(bingoSrc, LOGO_RANGE, 'bingo-logo')
  const rules: string[] = [
    `@font-face { font-family: 'Bingo'; src: url('../assets/fonts/.generated/${logo.file}') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; unicode-range: ${unicodeRange(LOGO_RANGE)}; }`,
  ]
  const polin: BrandFontReport['polin'] = []
  const polinMissing: string[] = []
  for (const p of POLIN_FILES) {
    const own = findSource(FONTS + 'polin/', p.name)
    const src = own ?? (p.alt ? findSource(FONTS + 'polin/', p.alt) : null)
    if (!src) { polinMissing.push(p.name); continue }
    const fileName = own ? p.name : p.alt!
    for (const [sub, ranges] of Object.entries(SUBSETS)) {
      const out = await subset(src, ranges, `${fileName.toLowerCase()}-${sub}`)
      if (!polin.some((x) => x.file === out.file)) polin.push(out)
      for (const w of p.weights) rules.push(`@font-face { font-family: '${p.family}'; src: url('../assets/fonts/.generated/${out.file}') format('woff2'); font-weight: ${w}; font-style: normal; font-display: swap; unicode-range: ${unicodeRange(ranges)}; }`)
    }
  }
  const hasPolin = polin.length > 0
  const hasCondensed = POLIN_FILES.some((p) => p.family === 'Polin Condensed' && !polinMissing.includes(p.name))
  // Only the true (non-alias) files count as "missing" in the warning: aliases are filled from the nearest file.
  const missingReal = polinMissing.filter((n) => !POLIN_FILES.find((p) => p.name === n)?.alt)
  rules.push(
    ':root {',
    `  --font-logo: 'Bingo', 'Heebo Variable', system-ui, sans-serif;`,
    ...(hasPolin
      ? [
          `  --font-sans: 'Polin', 'Heebo Variable', system-ui, sans-serif;`,
          `  --font-num: ${hasCondensed ? "'Polin Condensed', " : ''}'Polin', 'Heebo Variable', system-ui, sans-serif;`,
          `  --font-features: "ss01";`,
        ]
      : []),
    '}',
  )
  return { css: rules.join('\n'), report: { logo, polin, polinMissing: missingReal } }
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`

export function brandFonts(): Plugin {
  let report: BrandFontReport | null = null
  let css = ''
  return {
    name: 'brand-fonts',
    enforce: 'pre',
    async buildStart() {
      ;({ css, report } = await brandFontCss())
      if (report.polin.length === 0) {
        this.warn('Polin files missing: add them to src/assets/fonts/polin/ (Polin-Regular.otf etc.). This build falls back to Heebo for text; the logo uses Bingo.')
      } else if (report.polinMissing.length) {
        this.warn(`Polin: ${report.polinMissing.length} of ${POLIN_FILES.length} weights missing in src/assets/fonts/polin/ (${report.polinMissing.join(', ')}); those faces fall back to the nearest Polin face (no faux bold).`)
      }
    },
    transform(code, id) {
      if (id.split('?')[0] !== FONTS_CSS) return null
      if (!code.includes(BRAND_MARKER)) this.error(`brand-fonts: ${BRAND_MARKER} marker missing in src/styles/fonts.css`)
      return { code: code.replace(BRAND_MARKER, css), map: null }
    },
    /** Preload the logo face (it is on every screen's header). */
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!report) return html
        const logo = report.logo.file.replace(/\.woff2$/, '')
        const asset = Object.keys(ctx.bundle ?? {}).find((f) => f.includes(logo.split('.')[0]) && f.endsWith('.woff2'))
        const href = asset ? './' + asset : ctx.server ? '/src/assets/fonts/.generated/' + report.logo.file : null
        if (!href) return html
        return html.replace('</head>', `    <link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>\n  </head>`)
      },
    },
    generateBundle() {
      if (!report) return
      const total = report.logo.bytes + report.polin.reduce((s, f) => s + f.bytes, 0)
      this.info?.(`brand fonts: Bingo logo ${kb(report.logo.bytes)}; Polin ${report.polin.length ? `${report.polin.length} files ${kb(total - report.logo.bytes)}` : 'missing (Heebo fallback)'}; total ${kb(total)}`)
    },
  }
}
