/**
 * Participant state on this device: local profiles (shared family device),
 * and an outbox of reports. A report is shown instantly, but its points count
 * only after the API returns `approved`. Offline reports wait and sync later.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, NetworkError } from '../../api'
import type { Campaign, Profile, Report } from '../../domain/app'
import { COLORS } from '../../domain/app'
import { randomCode } from '../../lib/slug'

type Store = { profiles: Profile[]; activeId?: string }
const pkey = (cid: string) => `givemitz:device:${cid}`
const okey = (cid: string) => `givemitz:outbox:${cid}`
const read = <T,>(k: string, f: T): T => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

export function useParticipant(c: Campaign | null | undefined) {
  const cid = c?.id ?? ''
  const [store, setStore] = useState<Store>(() => read(pkey(cid), { profiles: [] }))
  const [outbox, setOutbox] = useState<Report[]>(() => read(okey(cid), []))
  const [server, setServer] = useState<Report[]>([])
  const flushing = useRef(false)

  useEffect(() => { if (cid) { setStore(read(pkey(cid), { profiles: [] })); setOutbox(read(okey(cid), [])) } }, [cid])
  useEffect(() => { if (cid) write(pkey(cid), store) }, [cid, store])
  useEffect(() => { if (cid) write(okey(cid), outbox) }, [cid, outbox])

  const active = store.profiles.find((p) => p.id === store.activeId)

  const refresh = useCallback(async () => {
    if (!cid || !active) { setServer([]); return }
    setServer(await api.reports.forProfile(cid, active.id))
  }, [cid, active])
  useEffect(() => { refresh() }, [refresh])

  const createProfile = async (name: string, groupId?: string) => {
    const p: Profile = { id: `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: name.trim(), groupId, color: COLORS[store.profiles.length % 4], restoreCode: randomCode() }
    await api.profiles.register(cid, p) // throws 'limit' when the plan is full
    setStore((s) => ({ profiles: [...s.profiles, p], activeId: p.id }))
    return p
  }
  const switchTo = (id: string) => setStore((s) => ({ ...s, activeId: id }))
  const restore = async (code: string) => {
    const p = await api.profiles.restore(cid, code)
    if (p) setStore((s) => ({ profiles: s.profiles.some((x) => x.id === p.id) ? s.profiles : [...s.profiles, p], activeId: p.id }))
    return p
  }
  const forget = (id: string) => setStore((s) => ({ profiles: s.profiles.filter((p) => p.id !== id), activeId: s.activeId === id ? undefined : s.activeId }))

  const send = useCallback(async (r: Report) => {
    setOutbox((o) => o.map((x) => (x.id === r.id ? { ...x, status: 'sending' } : x)))
    try {
      const saved = await api.reports.submit({ id: r.id, campaignId: r.campaignId, taskId: r.taskId, profileId: r.profileId, profileName: r.profileName, groupId: r.groupId, createdAt: r.createdAt, points: r.points })
      setOutbox((o) => o.filter((x) => x.id !== r.id))
      setServer((s) => [...s.filter((x) => x.id !== saved.id), saved])
      return saved
    } catch (e) {
      setOutbox((o) => o.map((x) => (x.id === r.id ? { ...x, status: e instanceof NetworkError ? 'queued' : 'failed' } : x)))
      return null
    }
  }, [])

  const report = async (taskId: string) => {
    if (!c || !active) return null
    const task = c.tasks.find((t) => t.id === taskId)!
    const r: Report = { id: `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, campaignId: c.id, taskId, profileId: active.id, profileName: active.name, groupId: active.groupId, createdAt: Date.now(), points: task.points, status: navigator.onLine ? 'sending' : 'queued' }
    setOutbox((o) => [...o, r])
    if (!navigator.onLine) return r
    return (await send(r)) ?? { ...r, status: 'queued' as const }
  }

  const flush = useCallback(async () => {
    if (flushing.current) return
    flushing.current = true
    for (const r of read<Report[]>(okey(cid), [])) if (r.status === 'queued' || r.status === 'failed') await send(r)
    flushing.current = false
  }, [cid, send])
  useEffect(() => {
    const on = () => flush()
    window.addEventListener('online', on)
    if (navigator.onLine) flush()
    return () => window.removeEventListener('online', on)
  }, [flush])

  const mine = active ? [...outbox.filter((r) => r.profileId === active.id), ...server].sort((a, b) => b.createdAt - a.createdAt) : []
  const approved = server.filter((r) => r.status === 'approved').reduce((s, r) => s + r.points, 0)
  const waiting = mine.filter((r) => r.status !== 'approved' && r.status !== 'rejected').reduce((s, r) => s + r.points, 0)

  return { profiles: store.profiles, active, createProfile, switchTo, restore, forget, report, retry: flush, mine, approved, waiting, refresh }
}
