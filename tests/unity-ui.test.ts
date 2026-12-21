// @vitest-environment node
/** ws-unity: guards for the fixes made while walking the demo in a real browser (phone 390 px + desktop). */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { slugify } from '../src/lib/slug'

const css = (f: string) => readFileSync(f, 'utf8')

describe('ws-unity', () => {
  it('a campaign address never ends on a hyphen, also when the 30-character cut lands on one', () => {
    expect(slugify('שבוע של חסדשבוע החסד של הסניף')).not.toMatch(/-$/)
    expect(slugify('שבוע של חסדשבוע החסד של הסניף').length).toBeLessThanOrEqual(30)
    expect(slugify('  מבצע חנוכה  ')).toBe('mbtza-chnvkh')
  })
  it('the phone bottom nav of the dashboard has a column for each of its seven destinations', () => {
    const tsx = readFileSync('src/pages/dashboard/DashboardPage.tsx', 'utf8')
    // the nav element itself (the class also appears earlier, in useFocusAboveBar)
    const nav = /className="dsh__bnav"[\s\S]*?\]\s*as const/.exec(tsx)?.[0] ?? ''
    const n = (nav.match(/\['\w+', '/g) ?? []).length
    expect(n).toBe(7)
    expect(css('src/pages/dashboard/dashboard.css')).toMatch(new RegExp(`\\.dsh__bnav \\{[^}]*grid-template-columns: repeat\\(${n}, minmax\\(0, 1fr\\)\\)`))
  })
  it('a scrolled table is the containing block of its hidden labels (they widened the whole page to 504 px)', () => {
    expect(css('src/styles/system.css')).toMatch(/\.ui-scroll-x \{ position: relative; overflow-x: auto;/)
  })
  it('reports are cards on phones, with approve / reject in reach', () => {
    expect(css('src/pages/dashboard/dashboard.css')).toMatch(/@media \(max-width: 640px\) \{\s*\.rp__table thead/)
  })
  it('no animated wrapper keeps a transform after its entrance (a kept transform traps the fixed sheets inside it)', () => {
    expect(css('src/pages/campaign/campaign-page.css')).not.toMatch(/animation: cp-rise[^;]* both/)
  })
  it('the shop sheet never grows past the screen: its grid children may shrink', () => {
    const s = css('src/features/shop/shop.css')
    expect(s).toMatch(/\.shop \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(s).toMatch(/\.shop > \*, \.shop \[role='tabpanel'\] \{ min-width: 0; \}/)
  })
})
