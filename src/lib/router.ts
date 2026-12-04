import { useEffect, useState } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'start' }
  | { name: 'login' }
  | { name: 'campaigns' }
  | { name: 'dashboard'; id?: string; tab?: string }
  | { name: 'campaign'; slug: string }
  | { name: 'group'; slug: string; group: string }
  | { name: 'help' }
  | { name: 'notfound' }

export function parse(hash: string): Route {
  if (!hash.startsWith('#/')) return { name: 'home' }
  const [a, b, c, d] = hash.slice(2).split('?')[0].split('/').map(decodeURIComponent)
  switch (a) {
    case 'start': return { name: 'start' }
    case 'login': return { name: 'login' }
    case 'campaigns': return { name: 'campaigns' }
    case 'dashboard': return { name: 'dashboard', id: b || undefined, tab: c || undefined }
    case 'c': return b && c === 'g' && d ? { name: 'group', slug: b, group: d } : b ? { name: 'campaign', slug: b } : { name: 'notfound' }
    case 'help': return { name: 'help' }
    default: return { name: 'notfound' }
  }
}

export function useRoute() {
  const [r, setR] = useState(() => parse(window.location.hash))
  useEffect(() => {
    const on = () => {
      const next = parse(window.location.hash)
      setR((prev) => {
        if (next.name !== 'home' || prev.name !== 'home') window.scrollTo(0, 0)
        return next
      })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r
}

export const go = (h: string) => { window.location.hash = h }
export const link = {
  campaign: (slug: string) => `#/c/${slug}`,
  group: (slug: string, groupId: string) => `#/c/${slug}/g/${groupId}`,
  dashboard: (id: string, tab?: string) => `#/dashboard/${id}${tab ? `/${tab}` : ''}`,
  publicUrl: (slug: string) => `givemitz.app/c/${slug}`,
}
