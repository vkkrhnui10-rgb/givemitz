/**
 * The ops API for the routed (live build) entry point in src/api/index.ts: every call waits for the lazily loaded live
 * adapter. Which parts exist (automations, organization) is a build fact (VITE_GM_ACCEPTED), known synchronously, so a
 * screen never shows a control that this deployment does not have.
 */
import { UnavailableError } from './contracts'
import type { OpsApi } from './ops'

export function routedOps(ready: Promise<{ ops?: OpsApi }>, accepted: { analytics: boolean; automations: boolean; org: boolean }): OpsApi {
  const o = async () => { const x = (await ready).ops; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const a = async () => { const x = (await o()).automations; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const g = async () => { const x = (await o()).org; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  return {
    mode: 'live',
    analytics: async (c, d) => (await o()).analytics(c, d),
    participants: async (c, q) => (await o()).participants(c, q),
    automations: !accepted.automations ? null : {
      read: async (c) => (await a()).read(c),
      save: async (c, op, r) => (await a()).save(c, op, r),
      fire: async (c, r, q) => (await a()).fire(c, r, q),
      runDue: async (c) => (await a()).runDue(c),
      dismissDraft: async (c, d) => (await a()).dismissDraft(c, d),
    },
    org: !accepted.org ? null : {
      overview: async () => (await g()).overview(),
      saveGoal: async (x) => (await g()).saveGoal(x),
      removeGoal: async (i, v) => (await g()).removeGoal(i, v),
      transferStatus: async (c) => (await g()).transferStatus(c),
      startTransfer: async (c, e, n) => (await g()).startTransfer(c, e, n),
      cancelTransfer: async (c) => (await g()).cancelTransfer(c),
      acceptTransfer: async (t) => (await g()).acceptTransfer(t),
      declineTransfer: async (t) => (await g()).declineTransfer(t),
      decideStaff: async (c, u, d) => (await g()).decideStaff(c, u, d),
      pastReceipts: async () => (await g()).pastReceipts(),
    },
  }
}
