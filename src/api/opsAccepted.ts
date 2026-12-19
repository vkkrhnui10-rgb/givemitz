import { acceptedSet } from '../config/live'
/** ws-ops: which R58 parts THIS build accepted (VITE_GM_ACCEPTED: ops-analytics, ops-automations, ops-org). Build fact, never a user choice. */
export function opsAcceptedFrom(env: Record<string, string | undefined> = import.meta.env as Record<string, string | undefined>) {
  const s = acceptedSet(env)
  return { analytics: s.has('ops-analytics'), automations: s.has('ops-automations'), org: s.has('ops-org') }
}
