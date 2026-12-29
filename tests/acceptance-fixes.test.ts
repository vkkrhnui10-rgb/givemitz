import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

function lum(hex: string) {
  const c = hex.replace('#', '').match(/../g)!.map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const token = (name: string) => read('src/styles/tokens.css').match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))![1]

describe('acceptance run 2026-12-10 fixes', () => {
  const page = read('src/pages/campaign/CampaignPage.tsx')

  it('campaign page shows the "no server" demo banner only in demo mode', () => {
    const i = page.indexOf('מצב הדגמה: הנתונים נשמרים רק בדפדפן הזה.')
    expect(i).toBeGreaterThan(0)
    expect(page.slice(i - 120, i)).toContain("api.mode === 'demo' ?")
  })

  it('report button accessible name starts with its visible text', () => {
    const start = page.indexOf('<button className="cp__do"')
    const tag = page.slice(start, page.indexOf('</button>', start))
    const labels = [...tag.slice(tag.indexOf('aria-label')).matchAll(/`([^`]*)`/g)].map((m) => m[1])
    const visible = [...tag.slice(tag.lastIndexOf('/>') + 2).matchAll(/'([^']*[א-ת][^']*)'/g)].map((m) => m[1])
    expect(visible).toEqual(['נעשה להיום', 'נעשה', 'עשיתי!'])
    visible.forEach((v, i) => expect(labels[i].startsWith(v)).toBe(true))
  })

  it('step numbers of the audience pages use the AA text teal', () => {
    expect(read('src/pages/launch/audience.css')).toMatch(/\.aud-num \{[^}]*color: var\(--spark-ink\)/)
    for (const bg of ['#ffffff', token('paper')]) expect(ratio(token('spark-ink'), bg)).toBeGreaterThanOrEqual(4.5)
  })

  it('public build emits the favicon with a relative link while publicDir stays off', () => {
    const cfg = read('vite.config.ts')
    expect(cfg).toContain("publicDir: PUBLIC_FONT ? false : 'public'")
    expect(cfg).toMatch(/emitFile\(\{ type: 'asset', fileName: 'favicon\.svg'/)
    expect(cfg).toContain(`.replace('href="/favicon.svg"', 'href="./favicon.svg"')`)
  })
})
