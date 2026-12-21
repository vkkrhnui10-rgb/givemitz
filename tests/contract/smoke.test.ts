// @vitest-environment node
import { expect, it } from 'vitest'
import { liveClient } from './client'
it('plumbing', async () => {
  const c = await liveClient()
  c.setDb((name, args) => { console.log('RPC', name, JSON.stringify(args).slice(0, 300)); return [] })
  const r = await c.api.campaigns.list().catch((e) => e)
  console.log(r, c.net.hits)
  expect(c.net.hits.length).toBeGreaterThan(0)
})
