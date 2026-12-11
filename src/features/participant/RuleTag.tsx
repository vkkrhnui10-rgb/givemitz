/** ws-participant: the advanced-task state on a task card (lock, steps, group or shared progress). Server state only. */
import { Lock, Users, Globe2, Layers } from 'lucide-react'
import { lockText, progressOf, type MissionProgress } from '../../api/participantKit'

export function RuleTag({ p, titleOf }: { p: MissionProgress | undefined; titleOf: (id: string) => string }) {
  if (!p) return null
  const why = lockText(p, titleOf)
  const pr = progressOf(p)
  const Icon = !p.unlocked ? Lock : p.kind === 'group' ? Users : p.kind === 'shared' ? Globe2 : Layers
  return (
    <span className={`md-flash pa-tag${!p.unlocked ? ' is-locked' : p.complete ? ' is-done' : ''}`}>
      <Icon aria-hidden="true" />
      {why ?? (pr ? <>{pr.label}: <span className="num">{pr.value}/{pr.max}</span></> : null)}
    </span>
  )
}

/** Should the "done" button be blocked for this task (locked, or nothing left to report)? */
export function ruleBlocks(p: MissionProgress | undefined): boolean {
  if (!p) return false
  if (!p.unlocked) return true
  if (p.kind !== 'solo') return p.complete
  return p.steps > 1 && p.done + p.pending >= p.steps
}
