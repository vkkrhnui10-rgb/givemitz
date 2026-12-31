/**
 * Participant state on this device: profiles (shared family device) and the reports this device sent.
 * A report is shown at once, but its points count only after the server approves it.
 *
 * Demo campaign: local store, auto-retry when back online (it is a simulation).
 * Live campaign: profiles/credentials live in the credential store (api/live/credentials). A report whose
 * outcome is unknown keeps its UUID; it is replayed with that SAME id when the connection returns, on load, or by an
 * explicit "נסו שוב" (the server dedupes by request id, so a replay never doubles a report or its points).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, capsFor, ForbiddenError, NetworkError, RejectedError, UncertainError } from '../../api'
import { changeOutbox, readOutbox, watchOutbox } from './outbox'
import { errorText } from '../../lib/errors'
import { findProfile, forgetProfile, readStore, writeStore } from '../../api/live/credentials'
import { LIVE } from '../../config/live'
import type { Campaign, Profile, Report, Task } from '../../domain/app'
import { COLORS } from '../../domain/app'
import { worthNow } from '../../domain/modules'
import { randomCode } from '../../lib/slug'

type Store = { profiles: Profile[]; activeId?: string }
/** The most reports in one tap: one batch of the report queue. */
export const MANY = 20
/** Reason code of a report refused because the profile is no longer on this device (see errors.ts). */
export const PROFILE_GONE = 'PROFILE_MOVED'
const pkey = (cid: string) => `givemitz:device:${cid}`
const read = <T,>(k: string, f: T): T => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

function readProfiles(cid: string, live: boolean): Store {
  if (!cid) return { profiles: [] }
  if (!live) return read(pkey(cid), { profiles: [] })
  const s = readStore(cid)
  return { profiles: s.profiles.map((p) => ({ id: p.profileId, name: p.name, groupId: p.groupId, color: p.color, restoreCode: p.recoveryKey })), activeId: s.activeId }
}

/** `guest`: a preview acts as this example person; nothing about who is playing on this device is read or changed. */
export function useParticipant(c: Campaign | null | undefined, guest?: Profile) {
  const cid = c?.id ?? ''
  const live = !!c && !c.demo
  const [store, setStore] = useState<Store>(() => (guest ? { profiles: [guest], activeId: guest.id } : readProfiles(cid, live)))
  const [outbox, setOutbox] = useState<Report[]>(() => readOutbox(cid))
  const editOutbox = useCallback((fn: (l: Report[]) => Report[]) => setOutbox(changeOutbox(cid, fn)), [cid])
  const [server, setServer] = useState<Report[]>([])
  const [total, setTotal] = useState<number | null>(null) // the server's own number; the list holds only the latest reports
  /** this device's key to the profile no longer works: it was opened on another device with its recovery code, or removed */
  const [moved, setMoved] = useState(false)
  const flushing = useRef(false)

  useEffect(() => { if (cid && !guest) { setStore(readProfiles(cid, live)); setOutbox(readOutbox(cid)) } }, [cid, live])
  useEffect(() => (cid ? watchOutbox(cid, setOutbox) : undefined), [cid])
  useEffect(() => {
    if (!cid || guest) return
    if (!live) { write(pkey(cid), store); return }
    // Live: only the active choice is written here; credentials are written by the adapter on enroll/recover.
    const s = readStore(cid)
    if (s.activeId !== store.activeId) try { writeStore(cid, { ...s, activeId: store.activeId }) } catch { /* full storage: the choice holds on this page */ }
  }, [cid, live, store])

  const active = store.profiles.find((p) => p.id === store.activeId)

  // an answer for the profile that was open before must not land on the one that is open now
  const shown = useRef(active?.id)
  shown.current = active?.id
  const refresh = useCallback(async () => {
    if (!cid || !active) { setServer([]); setTotal(null); return }
    try { const l = await api.reports.forProfile(cid, active.id); if (shown.current !== active.id) return; setServer(l); setTotal(l.total ?? null); setMoved(false); if (l.groupId !== undefined && (l.groupId ?? undefined) !== active.groupId) setStore((s) => ({ ...s, profiles: s.profiles.map((x) => (x.id === active.id ? { ...x, groupId: l.groupId ?? undefined } : x)) })) } catch (e) { if (shown.current === active.id) setMoved(live && e instanceof ForbiddenError) /* otherwise the history is only a view: keep the last one */ }
  }, [cid, active])
  useEffect(() => { refresh() }, [refresh])

  const createProfile = async (name: string, groupId?: string, challenge?: string) => {
    const draft: Profile = { id: crypto.randomUUID(), name: name.trim(), groupId, color: COLORS[store.profiles.length % 4], restoreCode: randomCode() }
    // Live: the server issues the profile id and the recovery key; demo emulates it.
    const made = (await api.profiles.register(cid, draft, { challenge })) ?? draft
    setStore((s) => ({ profiles: [...s.profiles.filter((p) => p.id !== made.id), made], activeId: made.id }))
    return made
  }
  // Live: a profile's unresolved report must settle before another profile reports (the runtime enforces it).
  // Switching is an explicit action, so it is the moment to retry that profile's unsent reports (same ids).
  const switchTo = async (id: string): Promise<boolean> => {
    const open = readOutbox(cid).filter((r) => r.profileId === store.activeId && r.status !== 'failed')
    if (live && store.activeId && store.activeId !== id && open.length) {
      let unknown = false
      for (const r of open) if ((await send(r)) === null) unknown = true
      // Still unknown: stay on this profile (the server outcome must be known before another profile reports).
      if (unknown) return false
    }
    setStore((s) => ({ ...s, activeId: id }))
    return true
  }
  const restore = async (code: string) => {
    const p = await api.profiles.restore(cid, code)
    if (p) setStore((s) => ({ profiles: [...s.profiles.filter((x) => x.id !== p.id), p], activeId: p.id }))
    return p
  }
  const forget = (id: string) => {
    if (live) forgetProfile(cid, id)
    setStore((s) => ({ profiles: s.profiles.filter((p) => p.id !== id), activeId: s.activeId === id ? undefined : s.activeId }))
  }

  const send = useCallback(async (r: Report, more?: string[]) => {
    editOutbox((o) => o.map((x) => (x.id === r.id ? { ...x, status: 'sending' } : x)))
    try {
      const sent = await api.reports.submit({ id: r.id, campaignId: r.campaignId, taskId: r.taskId, profileId: r.profileId, profileName: r.profileName, groupId: r.groupId, createdAt: r.createdAt, points: r.points }, more)
      // a task that needs nobody's approval is approved by the server in the same moment (R39)
      const auto = live && sent.status === 'pending' && capsFor(cid).autoApproval && c?.tasks?.find((t) => t.id === r.taskId)?.approval === 'auto'
      // the server refuses the profile itself: it was recovered on another device, or removed
      const saved: Report = auto ? { ...sent, status: 'approved' } : sent.reason === 'FORBIDDEN' ? { ...sent, reason: PROFILE_GONE } : sent
      if (saved.reason === PROFILE_GONE) setMoved(true)
      editOutbox((o) => o.filter((x) => x.id !== r.id))
      setServer((s) => [...s.filter((x) => x.id !== saved.id), saved])
      if (saved.status === 'approved') setTotal((t) => (t === null ? t : t + saved.points))
      return saved
    } catch (e) {
      // Unknown outcome: keep the SAME id for an explicit retry. A refusal is final and is shown as such.
      const unsure = e instanceof NetworkError || e instanceof UncertainError
      const gone = e instanceof ForbiddenError || (e instanceof RejectedError && e.code === 'FORBIDDEN')
      if (gone) setMoved(true)
      const reason = unsure ? undefined : errorText(gone ? new RejectedError(PROFILE_GONE) : e)
      editOutbox((o) => o.map((x) => (x.id === r.id ? { ...x, status: unsure ? 'queued' : 'failed', reason } : x)))
      return unsure ? null : { ...r, status: 'failed' as const, reason }
    }
  }, [editOutbox, live, cid, c?.tasks])

  /** `o.id`: a fixed report id (a retry after an unsure photo upload reuses it). `o.before`: runs first with that id
   *  (the private photo upload); if it throws, nothing is queued and the error goes back to the caller. */
  const report = async (taskId: string, o?: { id?: string; before?: (reportId: string) => Promise<void>; task?: Task }) => {
    if (!c || !active) return null
    if (live && !findProfile(cid, active.id)) return null
    // ws-glue: a bonus task a box unlocked is hidden from the public list (R56); the page passes it in (the server gates it)
    const task = c.tasks.find((t) => t.id === taskId) ?? (o?.task?.id === taskId ? o.task : undefined)
    if (!task) return null
    const r: Report = { id: o?.id ?? crypto.randomUUID(), campaignId: c.id, taskId, profileId: active.id, profileName: active.name, groupId: active.groupId, createdAt: Date.now(), points: live ? worthNow(c, task) : task.points, status: navigator.onLine ? 'sending' : 'queued' }
    if (o?.before) await o.before(r.id)
    editOutbox((q) => [...q.filter((x) => x.id !== r.id), r])
    if (!navigator.onLine) return r
    const saved = await send(r)
    // In live, the runtime's flush already carried earlier unsent reports (same ids) with this one.
    // Settle them now so the "not sent yet" banner does not linger for reports that landed.
    if (saved && saved.status !== 'failed' && live) for (const q of readOutbox(cid)) if (q.id !== r.id && (q.status === 'queued' || q.status === 'sending')) await send(q)
    return saved ?? { ...r, status: 'queued' as const }
  }

  /** The same task several times in one tap: a report for each (the server counts and limits each one), sent together. */
  const reportMany = async (taskId: string, times: number): Promise<{ done: number; r: Report } | null> => {
    if (!c || !active || (live && !findProfile(cid, active.id))) return null
    const task = c.tasks.find((t) => t.id === taskId)
    if (!task) return null
    const at = Date.now(), n = Math.max(1, Math.min(MANY, Math.floor(times)))
    const all: Report[] = Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), campaignId: c.id, taskId, profileId: active.id, profileName: active.name, groupId: active.groupId, createdAt: at + i, points: live ? worthNow(c, task) : task.points, status: navigator.onLine ? 'sending' : 'queued' }))
    editOutbox((q) => [...q, ...all])
    if (!navigator.onLine) return { done: n, r: { ...all[0], points: all[0].points * n } }
    const got: (Report | null)[] = [await send(all[0], all.slice(1).map((x) => x.id))]
    // an unknown outcome: all of them wait with their own ids for the retry
    if (!got[0]) { for (const x of all.slice(1)) editOutbox((o) => o.map((y) => (y.id === x.id ? { ...y, status: 'queued' } : y))); return { done: n, r: { ...all[0], status: 'queued', points: all[0].points * n } } }
    for (const x of all.slice(1)) got.push(await send(x))
    const kept = got.filter((x): x is Report => !!x && x.status !== 'failed' && x.status !== 'rejected')
    return { done: kept.length, r: kept.length ? { ...kept[0], points: kept.reduce((s, x) => s + x.points, 0) } : got[0] }
  }

  /** Explicit retry of unsent/uncertain reports with their original ids. */
  const flush = useCallback(async () => {
    if (flushing.current) return
    flushing.current = true
    try { for (const r of readOutbox(cid)) if (r.status === 'queued' || r.status === 'sending') await send(r) }
    finally { flushing.current = false }
  }, [cid, send])
  // Offline queue: replay unsent reports when the connection returns (and on load), each with its ORIGINAL id. The server
  // keeps one report per (run, profile, request id), so a replay never creates a second report or scores twice.
  // (ws-participant: owner's spec, live too. A refused report is final and never replayed.)
  useEffect(() => {
    const on = () => flush()
    window.addEventListener('online', on)
    if (navigator.onLine) flush()
    return () => window.removeEventListener('online', on)
  }, [flush, live])

  // the server gives a waiting report no points yet: what it will be worth is the task's own number
  const worth = (r: Report): Report => (r.status === 'pending' && !r.points ? { ...r, points: c?.tasks?.find((t) => t.id === r.taskId)?.points ?? 0 } : r)
  const mine = active ? [...outbox.filter((r) => r.profileId === active.id), ...server.filter((s) => !outbox.some((o) => o.id === s.id)).map(worth)].sort((a, b) => b.createdAt - a.createdAt) : []
  const approved = total ?? server.filter((r) => r.status === 'approved').reduce((s, r) => s + r.points, 0)
  // a refused report ('failed') stays in the list with its reason, but nobody will approve it
  const waiting = mine.filter((r) => r.status !== 'approved' && r.status !== 'rejected' && r.status !== 'failed').reduce((s, r) => s + r.points, 0)

  return { profiles: store.profiles, active, createProfile, switchTo, restore, forget, report, reportMany, retry: flush, moved, mine, approved, waiting, refresh, live,
    /** The photo-proof flow may run: the demo (local simulation) or a live campaign whose deployment accepted 'private-proof'. */
    proofReady: !!c && (!live || LIVE?.accepted?.privateProof === true) }
}
