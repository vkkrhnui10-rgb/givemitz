/**
 * ws-commerce: commerce and admin APIs for the routed (live build) entry point in src/api/index.ts. Every call waits
 * for the lazily loaded live adapter; `available()` is answered synchronously from the deployment config (the same
 * gate the live clients check), so screens never show a working control the build has not accepted.
 */
import type { LiveConfig } from '../config/live'
import type { AdminApi, CommerceApi } from './commerceTypes'
import { UnavailableError } from './contracts'

type Has = { commerce?: CommerceApi; admin?: AdminApi }
/** An API object whose async methods wait for `get()`; `sync` answers synchronous members (available, demo) at once. */
export function proxy<T extends object>(get: () => Promise<T>, sync: Partial<T>): T {
  return new Proxy(sync as T, {
    get(target, k: string) {
      if (k in target) return (target as Record<string, unknown>)[k]
      return async (...a: unknown[]) => { const x = (await get()) as Record<string, (...b: unknown[]) => unknown>; return x[k](...a) }
    },
  })
}
export function routedCommerce(ready: Promise<Has>, cfg: LiveConfig): { commerce: CommerceApi; admin: AdminApi } {
  const c = async () => { const x = (await ready).commerce; if (!x) throw new UnavailableError('COMMERCE_NOT_ACCEPTED'); return x }
  const a = async () => { const x = (await ready).admin; if (!x) throw new UnavailableError('ADMIN_NOT_ACCEPTED'); return x }
  return {
    commerce: proxy<CommerceApi>(c, { available: () => !!cfg.accepted?.commerce }),
    admin: proxy<AdminApi>(a, { available: () => !!cfg.accepted?.adminConsole, demo: false }),
  }
}
