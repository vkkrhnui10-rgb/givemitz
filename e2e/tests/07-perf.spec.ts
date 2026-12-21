import { test, expect } from '../fixtures'
import type { Page } from '@playwright/test'

/**
 * ביצועים (סיום 2, חלק ד):
 * - P4: דף הקמפיין לא קופץ בזמן הטעינה. CLS (סכום תזוזות הפריסה בלי פעולה של המשתמש) מתחת ל-0.05.
 * - P2: מסך הבית לא טוען את דף הקמפיין ב-iframe עד שלוחצים על הכפתור בטלפון.
 */
async function cls(page: Page, ms: number) {
  return page.evaluate((wait) => new Promise<{ total: number; worst: string[] }>((done) => {
    let total = 0
    const worst: string[] = []
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`
    new PerformanceObserver((list) => {
      type Src = { node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Src[] })[]) {
        if (e.hadRecentInput) continue
        total += e.value
        // where each moved element was and is (y and height), and when, so a report can tell a font swap from late content
        const moved = (e.sources ?? []).filter((x) => x.node && x.node.nodeType === 1).map((x) => `${name(x.node as Element)} y${Math.round(x.previousRect.y)}→${Math.round(x.currentRect.y)} h${Math.round(x.previousRect.height)}→${Math.round(x.currentRect.height)}`)
        worst.push(`[${Math.round(e.startTime)}ms ${e.value.toFixed(3)}] ${moved.join(', ')}`)
      }
    }).observe({ type: 'layout-shift', buffered: true })
    setTimeout(() => {
      const fonts = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => /\.woff2/.test(r.name)).map((r) => Math.round(r.responseEnd))
      worst.push(`fonts loaded at ${fonts.join(', ') || 'none'} ms`)
      done({ total, worst })
    }, wait)
  }), ms)
}

test('דף הקמפיין לא קופץ בזמן הטעינה (CLS מתחת ל-0.05)', async ({ page }) => {
  await page.goto('/#/c/demo')
  await expect(page.locator('.clk').first()).toBeVisible()
  const r = await cls(page, 4000)
  console.log(`CLS ${test.info().project.name}: ${r.total.toFixed(4)}\n  ${r.worst.join('\n  ')}`)
  expect(r.total, r.worst.join(' | ')).toBeLessThan(0.05)
})

test('מסך הבית לא טוען את דף הקמפיין עד שלוחצים', async ({ page }) => {
  const loaded: string[] = []
  page.on('request', (r) => { if (/CampaignPage/.test(r.url())) loaded.push(r.url()) })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.locator('iframe.phone__live')).toHaveCount(0)
  expect(loaded, 'קובצי דף הקמפיין לא נטענים במסך הבית').toEqual([])
  const open = page.getByRole('button', { name: 'לנסות את דף הקמפיין' })
  await open.scrollIntoViewIfNeeded()
  await open.click()
  await expect(page.locator('iframe.phone__live')).toHaveCount(1)
})
