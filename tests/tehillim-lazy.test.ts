// FINISH_REPORT P3: psalms.json (all 150 chapters) was a static import of the tehillim store, so it sat in the campaign
// page chunk and every visitor of every campaign downloaded it. The text now loads only when a chapter is shown.
import { describe, expect, it, vi } from 'vitest'

describe('tehillim text loads on demand', () => {
  it('importing the store does not load the book', async () => {
    vi.resetModules()
    vi.doMock('../src/features/tehillim/psalms.json', () => { throw new Error('psalms.json was loaded with the store') })
    const store = await import('../src/features/tehillim/store')
    expect(typeof store.booksDone).toBe('function')
    vi.doUnmock('../src/features/tehillim/psalms.json')
  })
  it('loads the whole book once, when a chapter is asked for', async () => {
    vi.resetModules()
    const store = await import('../src/features/tehillim/store')
    const a = await store.loadChapters()
    expect(a).toHaveLength(150)
    expect(a[22][0]).toContain('מִזְמוֹר לְדָוִד')
    expect(await store.loadChapters()).toBe(a)
  })
})
