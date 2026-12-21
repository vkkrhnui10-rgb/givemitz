// @vitest-environment node
// scripts/smoke-staging.mjs (finish-2, part ז): its read-only guard, header check and asset list, without a network.
import { describe, expect, it } from 'vitest'
import { checkHeaders, htmlAssets, main, readOnly, ROUTES } from '../scripts/smoke-staging.mjs'

const headers = (h: Record<string, string>) => (k: string) => h[k.toLowerCase()] ?? null
const GOOD = {
  'content-security-policy': "default-src 'self'; connect-src 'self' https://x.supabase.co wss://x.supabase.co https://challenges.cloudflare.com; frame-ancestors 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN', 'strict-transport-security': 'max-age=15552000',
}

describe('smoke-staging', () => {
  it('passes the headers the build writes, and names each missing one', () => {
    expect(checkHeaders(headers(GOOD))).toEqual([])
    const noWss = { ...GOOD, 'content-security-policy': "default-src 'self'; connect-src 'self' https://x.supabase.co" }
    expect(checkHeaders(headers(noWss)).join(' ')).toContain('wss://')
    expect(checkHeaders(headers({}))).toHaveLength(4)
  })
  it('lets the browser read only', () => {
    expect(readOnly({ method: 'GET', url: 'https://x.supabase.co/storage/v1/object/public/a.json' })).toBe(true)
    expect(readOnly({ method: 'POST', url: 'https://x.supabase.co/functions/v1/campaign-api', body: '{"action":"public-live-teasers","campaign_id":"x"}' })).toBe(true)
    for (const r of [
      { method: 'POST', url: 'https://x.supabase.co/functions/v1/campaign-api', body: '{"action":"participant-report"}' },
      { method: 'POST', url: 'https://x.supabase.co/functions/v1/campaign-api', body: '{"action":"publicX"}' },
      { method: 'POST', url: 'https://x.supabase.co/functions/v1/campaign-api', body: 'not json' },
      { method: 'POST', url: 'https://x.supabase.co/functions/v1/commerce-api', body: '{"action":"public-prices"}' },
      { method: 'POST', url: 'https://x.supabase.co/auth/v1/token?grant_type=password', body: '{}' },
      { method: 'PATCH', url: 'https://x.supabase.co/rest/v1/campaigns' },
      { method: 'DELETE', url: 'https://x.supabase.co/storage/v1/object/a' },
    ]) expect(readOnly(r), JSON.stringify(r)).toBe(false)
  })
  it('lists the same-origin JS and CSS of the page', () => {
    const html = '<script type="module" src="./assets/index-a.js"></script><link rel="stylesheet" href="/assets/index-b.css"><script src="https://challenges.cloudflare.com/x.js"></script>'
    expect(htmlAssets(html, 'https://s.example.dev/')).toEqual(['https://s.example.dev/assets/index-a.js', 'https://s.example.dev/assets/index-b.css'])
  })
  it('covers the public hash routes and refuses to start without an https address', async () => {
    expect(ROUTES).toEqual(expect.arrayContaining(['', 'pricing', 'help', 'login', 'dashboard', 'control', 'q', 'city']))
    const out: string[] = []
    expect(await main({ SMOKE_URL: 'http://plain.example' }, (s) => out.push(s))).toBe(2)
    expect(await main({}, (s) => out.push(s))).toBe(2)
    expect(await main({ SMOKE_URL: 'https://user:pw@s.example.dev' }, (s) => out.push(s))).toBe(2)
  })
})
