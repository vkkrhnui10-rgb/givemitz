// @vitest-environment node
// FINISH_REPORT P1: the campaign route had no preload ("campaign":null in index.html), because CampaignPage shares its
// chunk with GroupPage and that chunk has no facadeModuleId.
import { describe, expect, it } from 'vitest'
import { preloadMap, type PreloadBundle } from '../scripts/route-preload'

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
