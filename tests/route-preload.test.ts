// @vitest-environment node
// FINISH_REPORT P1: the campaign route had no preload ("campaign":null in index.html), because CampaignPage shares its
// chunk with GroupPage and that chunk has no facadeModuleId.
import { describe, expect, it } from 'vitest'
import { fontPreloads, preloadMap, ROUTE_FONTS, type PreloadBundle } from '../scripts/route-preload'

const css = (...f: string[]) => ({ importedCss: new Set(f) })
const bundle: PreloadBundle = {
  'assets/index-a.js': { type: 'chunk', fileName: 'assets/index-a.js', facadeModuleId: '/app/index.html', moduleIds: ['/app/src/main.tsx'], imports: ['assets/vendor-b.js'], isEntry: true },
  'assets/vendor-b.js': { type: 'chunk', fileName: 'assets/vendor-b.js', facadeModuleId: null, moduleIds: ['/app/node_modules/react/index.js'], imports: [], isEntry: false },
  'assets/HomePage-c.js': { type: 'chunk', fileName: 'assets/HomePage-c.js', facadeModuleId: '/app/src/pages/home/HomePage.tsx', moduleIds: ['/app/src/pages/home/HomePage.tsx'], imports: ['assets/vendor-b.js'], isEntry: false, viteMetadata: css('assets/HomePage-c.css') },
  // the shared chunk: both pages live here, so Rollup gives it no facade
  'assets/CampaignPage-d.js': { type: 'chunk', fileName: 'assets/CampaignPage-d.js', facadeModuleId: null, moduleIds: ['/app/src/pages/campaign/CampaignPage.tsx', '/app/src/pages/campaign/GroupPage.tsx'], imports: ['assets/widgets-e.js', 'assets/vendor-b.js'], isEntry: false, viteMetadata: css('assets/CampaignPage-d.css') },
  'assets/widgets-e.js': { type: 'chunk', fileName: 'assets/widgets-e.js', facadeModuleId: null, moduleIds: ['/app/src/components/campaign/widgets.tsx'], imports: [], isEntry: false, viteMetadata: css('assets/widgets-e.css') },
  'assets/ariel-photo-f.webp': { type: 'asset', fileName: 'assets/ariel-photo-f.webp' },
}

describe('route preload map', () => {
  it('finds a page that has its own chunk (home)', () => {
    expect(preloadMap(bundle).home).toEqual({ js: ['assets/HomePage-c.js'], css: ['assets/HomePage-c.css'] })
  })
  it('finds the campaign page inside a chunk it shares with the group page', () => {
    const m = preloadMap(bundle)
    expect(m.campaign).toEqual({ js: ['assets/CampaignPage-d.js', 'assets/widgets-e.js'], css: ['assets/CampaignPage-d.css', 'assets/widgets-e.css'] })
    expect(m.group).toEqual(m.campaign)
  })
  it('never lists what the entry already loads, and gives null for a page that is not in the build', () => {
    const m = preloadMap(bundle, { home: /HomePage\.tsx$/, missing: /Nope\.tsx$/ })
    expect(m.home!.js).not.toContain('assets/vendor-b.js')
    expect(m.missing).toBeNull()
  })
})

describe('the first screen gets its fonts and data early', () => {
  it('finds the text faces by name, Hebrew unless the Latin file is named, and skips what the build does not have', () => {
    const files = ['assets/polin-bold-hebrew.163a9a166b-Dr4Dqfha.woff2', 'assets/polin-condensedbold-hebrew.49-x.woff2', 'assets/polin-regular-latin.44-y.woff2', 'assets/heebo-hebrew-a.woff2']
    expect(fontPreloads(files, { a: ['bold', 'regular-latin', 'light'] })).toEqual({ a: ['assets/polin-bold-hebrew.163a9a166b-Dr4Dqfha.woff2', 'assets/polin-regular-latin.44-y.woff2'] })
    expect(Object.keys(ROUTE_FONTS)).toEqual(['home', 'campaign', 'group', 'audience'])
  })
  it('a character lives in one font file only, and digits, space and punctuation are with the Hebrew letters', async () => {
    const { SUBSETS } = await import('../scripts/brand-fonts')
    const has = (k: 'hebrew' | 'latin', ch: string) => SUBSETS[k].some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b)
    for (let c = 0; c < 0x2200; c++) { const ch = String.fromCodePoint(c); expect(has('hebrew', ch) && has('latin', ch), c.toString(16)).toBe(false) }
    for (const ch of '0123456789 ,.:;!?()"\'%+-–…“”₪את·×') expect(has('hebrew', ch), ch).toBe(true)
    for (const ch of 'GiveMitzé') expect(has('latin', ch), ch).toBe(true)
  })
  it('the answer index.html already asked for is used once; another file, an old answer or a failed one goes to the network', async () => {
    const { withEarly } = await import('../src/api/live/publicWatch')
    let net = 0
    const real = (async () => { net++; return new Response('net') }) as unknown as typeof fetch
    const early = (over = {}) => ({ gmEarly: { url: 'https://x.supabase.co/a.json', at: Date.now(), res: Promise.resolve(new Response('early')), ...over } as never })
    const box = early(), f = withEarly(real, box)
    expect(await (await f('https://x.supabase.co/b.json')).text()).toBe('net')
    expect(await (await f(new URL('https://x.supabase.co/a.json'))).text()).toBe('early')
    expect(await (await f('https://x.supabase.co/a.json')).text()).toBe('net')
    expect(net).toBe(2)
    expect(await (await withEarly(real, early({ at: Date.now() - 60_000 }))('https://x.supabase.co/a.json')).text()).toBe('net')
    expect(await (await withEarly(real, early({ res: Promise.resolve(null) }))('https://x.supabase.co/a.json')).text()).toBe('net')
  })
  it('a missing file at Supabase Storage (400 with statusCode 404 in the body) is a 404: the link is not valid, not a fault', async () => {
    const { storage404 } = await import('../src/api/live/publicWatch')
    const say = (status: number, body: string) => storage404((async () => new Response(body, { status })) as unknown as typeof fetch)('https://x/a.json')
    expect((await say(400, '{"statusCode":"404","error":"not_found","message":"Object not found","code":"NoSuchKey"}')).status).toBe(404)
    expect((await say(400, '{"statusCode":"400","error":"InvalidRequest"}')).status).toBe(400)
    expect((await say(400, '<html>')).status).toBe(400)
    const ok = await say(200, '{"version":2}')
    expect([ok.status, await ok.text()]).toEqual([200, '{"version":2}'])
  })
})
