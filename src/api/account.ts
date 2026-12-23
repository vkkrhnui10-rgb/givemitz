/** R102: the organiser deletes their own account. A request waits 14 days and can be cancelled; the server then empties and closes the account. */
import { api } from './index'
import { UnavailableError } from './contracts'
import { liveAccepted } from '../config/accepted'
import { LIVE } from '../config/live'

export interface AccountDeletion { pending: boolean; cancellable: boolean; dueAt: string | null; blocker: 'OPERATOR' | 'RUNNING_CAMPAIGN' | null; campaigns: number; participants: number }
export interface AccountApi {
  deletion(): Promise<AccountDeletion>
  /** the account's email, typed again */
  requestDeletion(email: string): Promise<AccountDeletion>
  cancelDeletion(): Promise<AccountDeletion>
}
/** Null when this build has not accepted it: the page then offers to write to us instead. */
export const accountApi = (): AccountApi | null => (!LIVE || liveAccepted('accountDeletion') ? (api as typeof api & { account?: AccountApi }).account ?? null : null)

export function createLiveAccount(call: (kind: 'read' | 'write', action: string, body?: Record<string, unknown>) => Promise<any>): AccountApi {
  const go = async (kind: 'read' | 'write', body: Record<string, unknown>): Promise<AccountDeletion> => {
    const x = await call(kind, 'account-deletion', body)
    if (typeof x?.pending !== 'boolean') throw new UnavailableError('MODULE_NOT_CONNECTED')
    return { pending: x.pending, cancellable: x.cancellable === true, dueAt: x.due_at ?? null, blocker: x.blocker ?? null, campaigns: Number(x.campaigns) || 0, participants: Number(x.participants) || 0 }
  }
  return { deletion: () => go('read', { op: 'status' }), requestDeletion: (email) => go('write', { op: 'request', email }), cancelDeletion: () => go('write', { op: 'cancel' }) }
}
export function routedAccount(ready: Promise<{ account?: AccountApi }>): AccountApi {
  const x = async () => { const a = (await ready).account; if (!a) throw new UnavailableError('MODULE_NOT_CONNECTED'); return a }
  return { deletion: async () => (await x()).deletion(), requestDeletion: async (e) => (await x()).requestDeletion(e), cancelDeletion: async () => (await x()).cancelDeletion() }
}
