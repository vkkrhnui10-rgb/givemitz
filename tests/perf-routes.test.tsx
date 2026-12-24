// Worker 5 (perf): the first screen is a lazy chunk, and index.html preloads it from an inline copy of the
// route rules. These tests keep that copy equal to src/lib/router.ts and check the lazy screens still render.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from '../src/lib/router'
import { ROUTE_KEY_JS } from '../scripts/route-key'

const routeKey = new Function(`return (${ROUTE_KEY_JS})`)() as (h: string, path: string) => [string, string]
const expected = (h: string, path: string) => {
  // the same order as initialHash in src/lib/router.ts: /c/<slug>, then /for/<slug>/
  const m = /^\/c\/([a-z0-9-]{6,100})\/?$/.exec(path), f = /\/for\/([a-z-]{3,40})\/?(?:index\.html)?$/.exec(path)
  const r = parse(h.startsWith('#/') ? h : m ? `#/c/${m[1]}` : f ? `#/for/${f[1]}` : h)
  return r.name === 'home' || r.name === 'campaign' || r.name === 'group' || r.name === 'screen' || r.name === 'audience' ? r.name : ''
}

describe('inline route preload rules', () => {
  const hashes = ['', '#', '#/', '#/?x=1', '#/c/demo', '#/c/demo?ref=wa', '#/c/my-camp/g/abc', '#/c/my-camp/g', '#/c/my-camp/tv',
    '#/c/my-camp/other', '#/c', '#/c/', '#/start', '#/dashboard/x/y', '#/branches', '#/login', '#/nope', '#/c/%D7%90', '#/c/%E0%A4%A', '#/%',
    '#/for/yeshivot', '#/for/youth-branches?x=1', '#/for/Bad', '#/for/', '#/for']
  const paths = ['/', '/index.html', '/c/my-campaign', '/c/my-campaign/', '/c/ab', '/x/y',
    '/for/yeshivot/', '/for/youth-branches/index.html', '/for/families', '/for/x/', '/for/']
  it('picks the same screen as the router for every hash and path', () => {
    for (const h of hashes) for (const p of paths) expect([h, p, routeKey(h, p)[0]]).toEqual([h, p, expected(h, p)])
  })
  it('passes the slug so only the example campaign preloads its cover photo', () => {
    expect(routeKey('#/c/demo', '/')).toEqual(['campaign', 'demo'])
    expect(routeKey('', '/c/my-campaign')).toEqual(['campaign', 'my-campaign'])
  })
})

describe('lazy first screens', () => {
  let host: HTMLDivElement | null = null
  afterEach(() => { host?.remove(); host = null; window.location.hash = '' })

  const open = async (hash: string) => {
    // jsdom has neither; the home page's reveal/motion hooks use them.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
    ;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
    window.location.hash = hash
    const { default: App } = await import('../src/App')
    host = document.createElement('div'); document.body.append(host)
    const root = createRoot(host)
    await act(async () => { root.render(<App />) })
    for (let i = 0; i < 100 && !host.querySelector('h1'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    return host
  }

  it('home renders after its chunk loads', async () => {
    const h = await open('#/')
    expect(h.querySelector('h1')).not.toBeNull()
    expect(h.querySelector('.route-wait')).toBeNull()
  })
  it('the example campaign renders after its chunk loads', async () => {
    const h = await open('#/c/demo')
    expect(h.querySelector('h1')).not.toBeNull()
  })
  it('a broken link shows the "not found" page: on the first load, and when it arrives while the app is open', async () => {
    const h = await open('#/c/%E0%A4%A')
    const title = h.querySelector('h1')?.textContent
    expect(title).toBeTruthy()
    const go = (hash: string) => act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); await new Promise((r) => setTimeout(r, 20)) })
    await go('#/nope') // the same page as any address that does not exist
    expect(h.querySelector('h1')?.textContent).toBe(title)
    await go('#/help')
    expect(h.querySelector('h1')?.textContent).not.toBe(title)
    await go('#/dashboard/%')
    expect(h.querySelector('h1')?.textContent).toBe(title)
  })
})

describe('bundled images', () => {
  it('every WebP copy in the manifest exists and is smaller than its original', () => {
    const dir = join(__dirname, '..', 'src/assets/img')
    const m = JSON.parse(readFileSync(join(dir, 'webp-manifest.json'), 'utf8')) as Record<string, { webp: string; webp_bytes: number; src_bytes: number }>
    for (const [src, v] of Object.entries(m)) {
      expect(readFileSync(join(dir, v.webp)).length, src).toBe(v.webp_bytes)
      expect(v.webp_bytes, src).toBeLessThan(v.src_bytes)
    }
  })
})
