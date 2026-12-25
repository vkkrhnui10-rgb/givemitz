import { useCallback, useEffect, useState } from 'react'

/**
 * The inner tab of a dashboard tab, kept in the address (#/dashboard/<id>/people/groups): a refresh, a link sent to a partner and
 * the back button land on the same place. Moving between inner tabs adds no history step, so "back" still leaves the page.
 */
export function useSubTab<T extends string>(tab: string, ids: readonly T[]): [T, (x: T) => void] {
  const read = useCallback((): T | null => {
    const [path, query] = window.location.hash.split('?'), p = path.replace(/^#\/?/, '').split('/')
    if (p[0] !== 'dashboard' || p[2] !== tab) return null
    const v = p[3] ?? new URLSearchParams(query).get('v') // ?v=reports: the bell and older links
    return ids.includes(v as T) ? (v as T) : ids[0]
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const [sub, setSub] = useState<T>(() => read() ?? ids[0])
  useEffect(() => {
    const on = () => { const x = read(); if (x) setSub(x) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [read])
  return [sub, (x) => {
    setSub(x)
    const p = window.location.hash.split('?')[0].split('/')
    if (p[1] === 'dashboard' && p[3] === tab) history.replaceState(history.state, '', `${p.slice(0, 4).join('/')}${x === ids[0] ? '' : `/${x}`}`)
  }]
}
