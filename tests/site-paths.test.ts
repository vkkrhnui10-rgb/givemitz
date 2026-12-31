/** Real addresses for search engines and link previews: the path rules, the pages' tags, and the campaign head of functions/c. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS (a Cloudflare Pages Function)
import { campaignHead, writeHead } from '../functions/_lib/campaign-head.js'
// @ts-expect-error plain JS (a Cloudflare Pages Function)
import { onRequestGet } from '../functions/c/[[path]].js'
import { AUDIENCES } from '../src/content/audiences'
import { HOME_TITLE, PAGE_NAMES, SITE_PAGES } from '../src/content/pages'
import { llmsTxt, pageHead, pagesSitemap } from '../src/lib/marketingSeo'
import { pathOf, readPath, settlePath } from '../src/lib/paths'
import { parse } from '../src/lib/router'
import { buildSeo } from '../src/lib/seo'

const O = 'https://givemitz.co.il'
const SHELL = '<html><head><title>x</title><meta name="description" content="y"><meta name="robots" content="noindex, nofollow"><meta property="og:title" content="z"><script type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>'

describe('paths', () => {
  it('every page name opens its screen, and in-app links have a real address', () => {
    for (const n of PAGE_NAMES) { expect(parse(readPath(`/${n}/`)!.hash).name).toBe(n); expect(pathOf(`#/${n}`)).toBe(`/${n}/`) }
    for (const a of AUDIENCES) expect(pathOf(`#/for/${a.slug}`)).toBe(`/for/${a.slug}/`)
    expect(pathOf('#/terms/cancel')).toBe('/#/terms/cancel'); expect(pathOf('#/login')).toBe('/#/login'); expect(pathOf('#')).toBe('/')
    expect(readPath('/c/my-camp/g/g2')).toEqual({ hash: '#/c/my-camp/g/g2', root: '/' })
    expect(readPath('/sub/folder/pricing/index.html')).toEqual({ hash: '#/pricing', root: '/sub/folder/' })
    expect(readPath('/')).toBeNull(); expect(readPath('/index.html')).toBeNull(); expect(readPath('/c/../x')).toBeNull()
  })
  it('a move inside the app drops the old path; an untouched address stays', () => {
    const go = (pathname: string, hash: string, href = `${O}${pathname}${hash}`) => { const h = { state: null, replaceState: vi.fn() }; settlePath({ pathname, hash, href } as Location, h as unknown as History); return h.replaceState.mock.calls[0]?.[2] }
    expect(go('/pricing/', '#/login')).toBe('/#/login'); expect(go('/c/abc', '', `${O}/c/abc#`)).toBe('/')
    expect(go('/pricing/', '')).toBeUndefined(); expect(go('/', '#/login')).toBeUndefined()
  })
})
describe('page tags', () => {
  it('unique titles up to 60, descriptions up to 155, an image, and the same home title as index.html', () => {
    const all = [...SITE_PAGES, ...AUDIENCES]
    expect(new Set([HOME_TITLE, ...all.map((p) => p.title)]).size).toBe(all.length + 1)
    for (const p of SITE_PAGES) { expect(p.title.length, p.slug).toBeLessThanOrEqual(60); expect(p.description.length, p.slug).toBeLessThanOrEqual(155); expect(p.title + p.description).not.toMatch(/[–—]/); expect(existsSync(join(__dirname, `../src/assets/og/${p.image}.png`))).toBe(true) }
    expect(readFileSync(join(__dirname, '../index.html'), 'utf8')).toContain(`<title>${HOME_TITLE}</title>`)
  })
  it('indexed only with the approved address; the sitemap and llms.txt list every page', () => {
    expect(pageHead(SITE_PAGES[0], O)).toMatchObject({ canonical: `${O}/schools/`, robots: 'index, follow, max-image-preview:large' })
    expect(pageHead(SITE_PAGES[0], null)).toMatchObject({ canonical: null, robots: 'noindex, nofollow' })
    const map = pagesSitemap(O, AUDIENCES.map((a) => a.slug), SITE_PAGES.map((p) => p.slug)), txt = llmsTxt(O, 'x', SITE_PAGES, AUDIENCES)
    for (const p of SITE_PAGES) { expect(map).toContain(`<loc>${O}/${p.slug}/</loc>`); expect(txt).toContain(`(${O}/${p.slug}/)`) }
  })
})
describe('a campaign address', () => {
  const camp = { name: 'מבצע <b>"חנוכה"', description: 'מדליקים אור - כל יום', status: 'LIVE', cover_url: null }
  it('the same title, description and robots as in the app', () => {
    for (const [c, listed] of [[camp, true], [{ ...camp, name: 'מילה '.repeat(30), description: '' }, false]] as const) {
      const h = campaignHead(c, 'my-camp', O, listed), s = buildSeo({ name: c.name, description: c.description, slug: 'my-camp', state: 'active', searchable: listed, origin: O })
      expect([h.title, h.description, h.robots, h.canonical]).toEqual([s.title, s.description, s.robots, s.canonical])
    }
    expect(campaignHead({ ...camp, status: 'DRAFT' }, 'x', O, true).robots).toMatch(/^noindex/)
  })
  it('writes one of each tag, safely', () => {
    const out = writeHead(SHELL, campaignHead(camp, 'my-camp', O, false))
    for (const t of ['<title>', 'name="description"', 'name="robots"', 'og:title', 'ld+json']) expect(out.split(t).length, t).toBe(2)
    expect(out).toContain('og:title" content="מבצע &lt;b&gt;&quot;חנוכה&quot;"'); expect(out).not.toContain('<b>')
  })
  it('reads only the public file; an unknown campaign is a 404 with the app; any trouble is the plain app', async () => {
    const env = { ASSETS: { fetch: async (u: URL) => new Response(u.pathname === '/site.json' ? JSON.stringify({ origin: O, supabase: 'https://abc.supabase.co' }) : SHELL, { headers: { 'content-security-policy': 'x' } }) } }
    const get = (path: string[]) => onRequestGet({ request: new Request(`${O}/c/${path.join('/')}`), env, params: { path } }) as Promise<Response>
    const urls: string[] = []
    const net = (snap: () => Response) => vi.stubGlobal('fetch', async (u: string) => { urls.push(u); return u.includes('campaign-seo') ? new Response(`<loc>${O}/c/my-camp</loc>`) : snap() })
    net(() => Response.json({ campaign: camp }))
    const ok = await get(['my-camp', 'g', 'g1']), html = await ok.text()
    expect(ok.status).toBe(200); expect(ok.headers.get('content-security-policy')).toBe('x'); expect(html).toContain('חנוכה'); expect(html).toContain('index, follow')
    expect(urls.every((u) => /\/storage\/v1\/object\/public\/|\/campaign-seo\/sitemap\.xml$/.test(u))).toBe(true)
    net(() => new Response('', { status: 400 })); expect((await get(['nope-camp'])).status).toBe(404)
    net(() => { throw new Error('down') }); const bad = await get(['my-camp']); expect(bad.status).toBe(200); expect(await bad.text()).toBe(SHELL)
    vi.unstubAllGlobals()
  })
})
