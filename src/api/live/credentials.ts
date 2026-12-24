/**
 * Participant credentials on this device (live only).
 *
 * Policy (owner of the decision: architecture, 2026-12-04):
 * - One namespaced store per campaign: `gm:live:cred:v1:<campaignId>`. Never the demo store, never a URL,
 *   never analytics/logs. Profiles on a shared device are isolated entries; switching is explicit.
 * - device_token authorises reporting for ONE profile only. It is not a management permission.
 * - The recovery key is shown to the person once with a copy action and kept here so they can view it
 *   again on this device. Recovery on another device rotates both secrets (server side).
 * - "Forget on this device" deletes the entry. Nothing here is a source of truth for points.
 * - Enrollment keys (R35) live in sessionStorage only until the server acknowledged the enrollment.
 */
import type { Color } from '../../domain/app'
import { safeLocal, safeTab } from '../../lib/safeStorage'

export interface StoredProfile { profileId: string; runId: string; deviceToken: string; recoveryKey: string; name: string; groupId?: string; color: Color }
interface Store { v: 1; profiles: StoredProfile[]; activeId?: string }

const key = (campaignId: string) => `gm:live:cred:v1:${campaignId.toLowerCase()}`
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function valid(p: unknown): p is StoredProfile {
  const x = p as StoredProfile
  return !!x && UUID.test(x.profileId) && UUID.test(x.runId) && /^[0-9a-f]{64}$/i.test(x.deviceToken) && typeof x.recoveryKey === 'string' && typeof x.name === 'string'
}

export function readStore(campaignId: string, ls: Storage = safeLocal()): Store {
  try {
    const raw = JSON.parse(ls.getItem(key(campaignId)) ?? 'null')
    if (raw?.v === 1 && Array.isArray(raw.profiles)) {
      const profiles = raw.profiles.filter(valid)
      return { v: 1, profiles, activeId: profiles.some((p: StoredProfile) => p.profileId === raw.activeId) ? raw.activeId : undefined }
    }
  } catch { /* corrupted entry: ignore, never guess */ }
  return { v: 1, profiles: [] }
}
export function writeStore(campaignId: string, s: Store, ls: Storage = safeLocal()) {
  if (!s.profiles.length) ls.removeItem(key(campaignId))
  else ls.setItem(key(campaignId), JSON.stringify(s))
}
export function saveProfile(campaignId: string, p: StoredProfile, ls: Storage = safeLocal()) {
  const s = readStore(campaignId, ls)
  writeStore(campaignId, { v: 1, profiles: [...s.profiles.filter((x) => x.profileId !== p.profileId), p], activeId: p.profileId }, ls)
}
export function findProfile(campaignId: string, profileId: string, ls: Storage = safeLocal()) {
  return readStore(campaignId, ls).profiles.find((p) => p.profileId === profileId.toLowerCase()) ?? null
}
export function forgetProfile(campaignId: string, profileId: string, ls: Storage = safeLocal()) {
  const s = readStore(campaignId, ls)
  writeStore(campaignId, { v: 1, profiles: s.profiles.filter((p) => p.profileId !== profileId), activeId: s.activeId === profileId ? undefined : s.activeId }, ls)
}

/** 32 bytes from the Web Crypto CSPRNG, 64 hex chars (R35). Not a UUID, not derived from anything. */
export function newEnrollmentKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
}
const ekey = (campaignId: string) => `gm:live:enroll:v1:${campaignId.toLowerCase()}`
/** The pending enrollment for this tab, if the previous attempt's outcome is unknown. */
export function pendingEnrollment(campaignId: string, ss: Storage = safeTab()): { key: string; alias: string; groupId: string | null; at: number } | null {
  try {
    const x = JSON.parse(ss.getItem(ekey(campaignId)) ?? 'null')
    // The server replay window is one hour; after that the key cannot return credentials.
    return x && /^[0-9a-f]{64}$/.test(x.key) && Date.now() - x.at < 55 * 60_000 ? x : null
  } catch { return null }
}
export function rememberEnrollment(campaignId: string, v: { key: string; alias: string; groupId: string | null }, ss: Storage = safeTab()) {
  ss.setItem(ekey(campaignId), JSON.stringify({ ...v, at: Date.now() }))
}
export function clearEnrollment(campaignId: string, ss: Storage = safeTab()) { ss.removeItem(ekey(campaignId)) }
