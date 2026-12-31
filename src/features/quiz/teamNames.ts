/** The names of the campaign's groups, for a quiz of group against group: the quiz itself carries only their ids. Read from the public file. */
import { createContext, useEffect, useState } from 'react'
import { api } from '../../api'

export const TeamNames = createContext<(id: string) => string>(() => 'קבוצה')

export function useTeamNames(slug: string | undefined, on: boolean): (id: string) => string {
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!slug || !on) return
    return api.watchPublic(slug, (v) => { if (v.status === 'ready') setNames(Object.fromEntries(v.campaign.groups.map((g) => [g.id, g.name]))) })
  }, [slug, on])
  return (id) => names[id] ?? 'קבוצה'
}
