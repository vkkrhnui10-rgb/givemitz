/**
 * Add-ons (תוספות): which optional tools an owner chose to show in the campaign's management menu.
 * This is a LAYOUT choice only (kept on this device, per campaign). It never deletes data, never changes points, and
 * never grants anything: what a campaign may use is decided by the server. Turning an add-on off just hides its screen;
 * its history stays, and its screen is still reachable from the add-ons center.
 */
import { useEffect, useState } from 'react'

export type AddonId = 'live-quiz'
const key = (cid: string) => `givemitz:addons:v1:${cid}`
const EVENT = 'givemitz-addons'
const read = (cid: string): AddonId[] => { try { return JSON.parse(localStorage.getItem(key(cid)) || 'null') ?? (cid === 'demo' ? ['live-quiz'] : []) } catch { return [] } }

export function setAddon(cid: string, id: AddonId, on: boolean) {
  const cur = read(cid).filter((x) => x !== id)
  try { localStorage.setItem(key(cid), JSON.stringify(on ? [...cur, id] : cur)) } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT))
}
export function useAddons(cid: string): AddonId[] {
  const [v, setV] = useState(() => read(cid))
  useEffect(() => { const on = () => setV(read(cid)); window.addEventListener(EVENT, on); window.addEventListener('storage', on); on(); return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on) } }, [cid])
  return v
}
