/**
 * ws-participant: the participant's own state on advanced tasks (R59), read from the server (demo: the local store).
 * `byTask` holds only tasks that have rules. Refresh after every report. A failed read keeps the last good state and
 * never invents a lock: without rules state the page behaves as before (the server still enforces every rule).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { participantKitFor, type MissionProgress } from '../../api/participantKit'
import { pushNote } from './notes'

export function useMissionRules(c: Campaign, profileId: string | undefined) {
  const kit = participantKitFor(c)
  const [byTask, setByTask] = useState<Record<string, MissionProgress>>({})
  const [available, setAvailable] = useState(false)
  const prev = useRef<Record<string, MissionProgress>>({})
  const tasks = useRef(c.tasks); tasks.current = c.tasks
  const refresh = useCallback(async () => {
    if (!kit || !profileId) { setByTask({}); setAvailable(false); return }
    try {
      const r = await kit.rulesMine(c.id, profileId)
      const next = Object.fromEntries(r.rules.map((p) => [p.taskId, p]))
      // In-app note when a group task or a shared challenge becomes complete (once per profile and task).
      for (const p of r.rules) {
        if (p.kind === 'solo' || !p.complete) continue
        const was = prev.current[p.taskId]
        const title = tasks.current.find((t) => t.id === p.taskId)?.title ?? 'משימה'
        if (was && !was.complete) pushNote(c.id, profileId, { key: `done:${p.taskId}`, text: p.kind === 'group' ? `🎉 הקבוצה שלך השלימה את "${title}"!` : `🎉 כל הקמפיין השלים יחד את "${title}"!`, toast: true })
        else if (!was) pushNote(c.id, profileId, { key: `done:${p.taskId}`, text: p.kind === 'group' ? `הקבוצה שלך השלימה את "${title}".` : `הקמפיין השלים את "${title}".`, toast: false })
      }
      prev.current = next
      setByTask(next); setAvailable(true)
    } catch { /* keep the last state; the server enforces rules anyway */ }
  }, [kit, c.id, profileId])
  useEffect(() => { prev.current = {}; void refresh() }, [refresh])
  return { byTask, available, refresh }
}
