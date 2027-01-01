/**
 * ws-commerce, package 3: audience landing pages. Content rules (real capabilities only, no invented customers or numbers,
 * no raffles), page metadata (title/description/canonical/social image/JSON-LD), friendly URLs, sitemap, and the page in
 * jsdom (not a browser pass; bundle size per route: scripts/route-budget.mjs after a build).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { AUDIENCES, CAPABILITIES } from '../src/content/audiences'
import { audienceHead, audienceShell, clean as mClean, clip as mClip, homeHeadHtml, pagesSitemap, withHomeHead } from '../src/lib/marketingSeo'
import { clean, clip } from '../src/lib/seo'
import { parse } from '../src/lib/router'

const texts = (a: (typeof AUDIENCES)[number]) => [a.title, a.description, a.ogTitle, a.ogLine, a.eyebrow, a.h1, a.h1b, a.lead, ...a.uses.flatMap((u) => [u.t, u.d]), ...a.steps.flat(), ...a.faqs.flat()]

describe('audience content', () => {
  it('twelve audiences with unique friendly slugs that the router opens', () => {
    expect(AUDIENCES.map((a) => a.slug)).toEqual(['youth-branches', 'branch-managers', 'counselors', 'school-principals', 'social-education', 'yeshivot', 'nonprofits', 'communities', 'national-organizations', 'families', 'municipalities', 'good-deeds-day'])
    for (const a of AUDIENCES) expect(parse(`#/for/${a.slug}`)).toEqual({ name: 'audience', slug: a.slug })
    expect(parse('#/for/../../etc')).toEqual({ name: 'notfound' })
    expect(parse('#/for/')).toEqual({ name: 'notfound' })
  })
  it('titles ≤ 60, descriptions ≤ 155, no long dashes, at least 3 uses and 3 capabilities each', () => {
    for (const a of AUDIENCES) {
      expect(a.title.length, a.slug).toBeLessThanOrEqual(60)
      expect(a.description.length, a.slug).toBeLessThanOrEqual(155)
      for (const t of texts(a)) expect(t, a.slug).not.toMatch(/[–—]/)
      expect(a.uses.length).toBeGreaterThanOrEqual(3)
      expect(a.caps.length).toBeGreaterThanOrEqual(3)
      for (const c of a.caps) expect(CAPABILITIES[c], c).toBeTruthy()
    }
  })
  it('no invented numbers, customers or quotes: the only figures are the free plan facts (10 participants, 72 hours)', () => {
    const all = [...AUDIENCES.flatMap(texts), ...Object.values(CAPABILITIES).flatMap((c) => [c.t, c.d])]
    const figures = new Set(all.flatMap((t) => t.match(/\d+/g) ?? []))
    expect([...figures].sort()).toEqual(['10', '72'])
    for (const t of all) { expect(t).not.toMatch(/[“”„]/); expect(t).not.toMatch(/(לקוחות שלנו|ממליצ|סיפור הצלחה|(^|\s)אלפי|(^|\s)מאות\s)/) }
  })
  it('paid chance is never offered: a raffle answer says tickets cannot be bought, and no capability advertises one', () => {
    for (const c of Object.values(CAPABILITIES)) expect(`${c.t} ${c.d}`).not.toMatch(/הגרל|גלגל|פרס/)
    for (const a of AUDIENCES) for (const [q, ans] of a.faqs) if (/הגרל/.test(q + ans)) expect(ans).toContain('אי אפשר לקנות כרטיס')
  })
})

describe('page metadata', () => {
  const a = AUDIENCES[5]
  it('with the approved origin: absolute canonical, social image, index, FAQ and breadcrumb structured data', () => {
    const h = audienceHead(a, 'https://givemitz.co.il/')
    expect(h.canonical).toBe('https://givemitz.co.il/for/yeshivot/')
    expect(h.image).toBe('https://givemitz.co.il/og/yeshivot.png')
    expect(h.robots).toBe('index, follow, max-image-preview:large')
    const graph = (h.jsonld['@graph'] as any[])
    expect(graph.find((g) => g['@type'] === 'FAQPage').mainEntity).toHaveLength(a.faqs.length)
    expect(graph.find((g) => g['@type'] === 'BreadcrumbList').itemListElement[1].item).toBe(h.canonical)
  })
  it('without an approved origin (staging, preview): noindex and no canonical or social image', () => {
    const h = audienceHead(a, null)
    expect(h).toMatchObject({ robots: 'noindex, nofollow', canonical: null, image: null })
  })
  it('the static shell gets one title, the description, relative assets two levels up, and safe JSON-LD', () => {
    const shell = '<html><head><title>x</title>\n<meta\n name="description"\n content="y"\n/><script type="module" src="./assets/index.js"></script><link rel="icon" href="./favicon.svg"></head><body></body></html>'
    const out = audienceShell(shell, audienceHead({ ...a, faqs: [['</script><b>', 'x']] }, 'https://givemitz.co.il'))
    expect(out.match(/<title>/g)).toHaveLength(1)
    expect(out).toContain('src="../../assets/index.js"')
    expect(out).toContain('href="../../favicon.svg"')
    expect(out).toContain('<link rel="canonical" href="https://givemitz.co.il/for/yeshivot/">')
    expect(out).not.toContain('</script><b>')
    expect(out.match(/name="description"/g)).toHaveLength(1)
  })
  it('the sitemap lists the home page and every landing page', () => {
    const xml = pagesSitemap('https://givemitz.co.il', AUDIENCES.map((x) => x.slug))
    expect(xml.match(/<loc>/g)).toHaveLength(AUDIENCES.length + 1)
    expect(xml).toContain('<loc>https://givemitz.co.il/for/families/</loc>')
  })
  it('the build helpers apply the same title/description rules as the campaign SEO', () => {
    for (const s of ['קמפיין — עם מקף ארוך', 'x'.repeat(200), 'מילה '.repeat(40)]) { expect(mClean(s)).toBe(clean(s)); expect(mClip(s, 60)).toBe(clip(s, 60)); expect(mClip(s, 155)).toBe(clip(s, 155)) }
  })
  it('home page (part 12): share preview and canonical only with the approved origin, taken out again in the landing pages', () => {
    const shell = readFileSync(join(__dirname, '../index.html'), 'utf8')
    expect(homeHeadHtml(shell, null)).toBe('')
    expect(withHomeHead(shell, null)).toBe(shell)
    const home = withHomeHead(shell, 'https://givemitz.co.il/')
    const title = /<title>([^<]*)<\/title>/.exec(shell)![1]
    expect(home).toContain('<link rel="canonical" href="https://givemitz.co.il/">')
    expect(home).toContain('<meta property="og:image" content="https://givemitz.co.il/og/home.png">')
    expect(home).toContain(`<meta property="og:title" content="${title}">`)
    expect(home).toContain('<meta name="twitter:card" content="summary_large_image">')
    const desc = /property="og:description" content="([^"]*)"/.exec(home)![1]
    expect(desc.length).toBeGreaterThan(50)
    expect(desc.length).toBeLessThanOrEqual(155)
    expect(home.match(/property="og:title"/g)).toHaveLength(1)
    // a landing page built from this index.html has its own tags only, never the home page's
    const page = audienceShell(home, audienceHead(a, 'https://givemitz.co.il'))
    expect(page.match(/property="og:title"/g)).toHaveLength(1)
    expect(page.match(/rel="canonical"/g)).toHaveLength(1)
    expect(page).not.toContain('/og/home.png')
    expect(page).not.toContain('gm:home-head')
  })
  it('index.html: title ≤ 60, description ≤ 155, and no install links that break on /for/ pages (the build adds ./ ones)', () => {
    const shell = readFileSync(join(__dirname, '../index.html'), 'utf8')
    expect(/<title>([^<]*)<\/title>/.exec(shell)![1].length).toBeLessThanOrEqual(60)
    expect(/name="description"\s+content="([^"]*)"/.exec(shell)![1].length).toBeLessThanOrEqual(155)
    expect(shell).not.toMatch(/href="(?!\.\/|\/|https?:)[^"]*\.(webmanifest|png)"/)
  })
  it('every page has an original social image committed (1200x630 PNG)', () => {
    for (const x of [...AUDIENCES, { slug: 'home' }]) {
      const p = join(__dirname, `../src/assets/og/${x.slug}.png`)
      expect(existsSync(p), x.slug).toBe(true)
      const b = readFileSync(p)
      expect(b.subarray(1, 4).toString()).toBe('PNG')
      expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([1200, 630])
      expect(b.length).toBeLessThan(40_000)
    }
  })
})

describe('the landing page', () => {
  let root: Root | null = null, host: HTMLElement
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
  ;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove() })
  it('renders one h1, the uses, the capabilities, the minors note and an FAQ; CTA starts a free campaign', async () => {
    const { AudiencePage } = await import('../src/pages/launch/AudiencePage')
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<AudiencePage slug="school-principals" />) })
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    expect(host.textContent).toContain('קמפיין אחד לכל בית הספר')
    expect(host.textContent).toContain('פרטיות של המשתתפים')
    expect(host.textContent).toContain('לא מבקשים מהם מייל')
    expect(host.querySelectorAll('details:not(.brh__menu)')).toHaveLength(AUDIENCES[3].faqs.length)
    expect(host.querySelector('a[href="#/start"], a[href*="start"]')).not.toBeNull()
    expect([...host.querySelectorAll('nav a')].map((x) => x.getAttribute('href'))).toContain('#/for/yeshivot')
    expect(document.title).toBe(AUDIENCES[3].title)
  })
  it('an unknown slug shows the not-found page', async () => {
    const { AudiencePage } = await import('../src/pages/launch/AudiencePage')
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<AudiencePage slug="no-such-audience" />) })
    expect(host.querySelector('h1')).not.toBeNull()
    expect(host.textContent).not.toContain('מה מקבלים')
  })
})
