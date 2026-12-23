/** Loaded on demand, only by a live build. Demo/public builds never download the live layer. */
import type { LiveConfig } from '../../config/live'
import { createLiveAdapter } from './liveAdapter'
import type { PublicWatch } from './publicWatch'
import { createSession } from './session'

export function boot(cfg: LiveConfig, publicWatch?: PublicWatch) {
  let adapter: ReturnType<typeof createLiveAdapter> | null = null
  const session = createSession(cfg, (s) => adapter?.notifySession(s))
  adapter = createLiveAdapter(cfg, { session, publicWatch })
  return adapter
}
