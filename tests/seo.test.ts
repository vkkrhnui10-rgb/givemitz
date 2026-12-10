import { describe, expect, it } from 'vitest'
import { buildSeo, clip, DESC_MAX, TITLE_MAX, googlePreview } from '../src/lib/seo'

const base = { name: 'סיירת עם כלביא', description: 'קמפיין של סניף', slug: 'siyeret-clavia', state: 'active', origin: 'https://givemitz.example' }

describe('buildSeo', () => {
  it('stays inside Google limits and uses a regular hyphen only', () => {
    const long = buildSeo({ ...base, name: 'שם קמפיין ארוך מאוד '.repeat(8) + '— עוד', description: 'תיאור '.repeat(60) })
    expect(long.title.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(long.description.length).toBeLessThanOrEqual(DESC_MAX)
    expect(long.title + long.description).not.toMatch(/[–—]/)
  })
  it('is noindex unless the owner opted in AND the campaign is public', () => {
    expect(buildSeo(base).robots).toBe('noindex, nofollow')
    expect(buildSeo({ ...base, searchable: true }).indexable).toBe(true)
    expect(buildSeo({ ...base, searchable: true, state: 'draft' }).indexable).toBe(false)
    expect(buildSeo({ ...base, searchable: true, state: 'cancelled' }).robots).toBe('noindex, nofollow')
    expect(buildSeo({ ...base, searchable: true, state: 'ready' }).indexable).toBe(false)
  })
  it('canonical is absolute and uses a real path, not a hash', () => {
    const s = buildSeo({ ...base, origin: 'https://givemitz.example/' })
    expect(s.canonical).toBe('https://givemitz.example/c/siyeret-clavia')
    expect(s.canonical).not.toContain('#')
  })
  it('never puts people, events or invented fields into the structured data', () => {
    const json = JSON.stringify(buildSeo({ ...base, searchable: true }).jsonld)
    expect(json).not.toMatch(/"Event"|"Person"|FAQPage|HowTo|SearchAction|aggregateRating/)
  })
  it('falls back to a generic description and clips on a word boundary', () => {
    expect(buildSeo({ ...base, description: '  ' }).description.length).toBeGreaterThan(10)
    expect(clip('אחת שתיים שלוש ארבע חמש', 14).endsWith('…')).toBe(true)
  })
  it('preview shows host, path crumb, title and description', () => {
    const g = googlePreview(buildSeo(base))
    expect(g.crumb).toBe('givemitz.example › c › siyeret-clavia')
    expect(g.title).toContain('GiveMitz')
  })
})

describe('parity with the server (supabase/functions/_shared/seo-core.mjs)', () => {
  it('gives the same title and description for the shared fixture', () => {
    const s = buildSeo({ name: 'סיירת עם כלביא', description: 'קמפיין של סניף', slug: 'siyeret-clavia', state: 'active', origin: 'https://givemitz.example' })
    expect(s.title).toBe('סיירת עם כלביא - קמפיין מעשים טובים | GiveMitz')
    expect(s.description).toBe('קמפיין של סניף')
  })
})
