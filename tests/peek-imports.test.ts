/** P6: the dashboard's add-on previews (FeaturePeek) must not import the campaign page module, or the Features tab pulls
 * the whole campaign page chunk (~120 KB gzip). Prizes lives in its own component file. Fails before the fix. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('P6: FeaturePeek does not pull the campaign page', () => {
  it('imports Prizes from its own file, never from pages/campaign/CampaignPage', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/features/peek/FeaturePeek.tsx'), 'utf8')
    expect(src).not.toMatch(/from ['"][./]*pages\/campaign\/CampaignPage['"]/)
    expect(src).toMatch(/import \{ Prizes \} from '..\/..\/components\/campaign\/Prizes'/)
  })
})
