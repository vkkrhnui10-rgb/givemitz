/** P6: the dashboard's add-on previews show the real page in a frame. They must not import the campaign page (or parts of
 * it): that would pull its whole chunk (~120 KB gzip) into the add-ons tab. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('P6: FeaturePeek does not pull the campaign page', () => {
  it('imports nothing from the campaign page or its parts, and frames the real page', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/features/peek/FeaturePeek.tsx'), 'utf8')
    expect(src).not.toMatch(/from ['"][./]*(pages\/campaign|components\/campaign)\//)
    expect(src).toMatch(/#\/c\/demo\?peek=/)
  })
})
