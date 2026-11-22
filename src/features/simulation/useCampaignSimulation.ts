import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ActivityEvent, CampaignDraft, Participant, TaskTemplate } from '../../domain/campaign'

/**
 * UI-only simulation of campaign activity ("החיו את הקמפיין").
 * Everything it produces is flagged `simulated: true` and lives in memory only.
 */

interface Options {
  campaign: CampaignDraft
  participants: Participant[]
  tasks: TaskTemplate[]
  seedScores?: Record<string, number>
  seedCompleted?: number
  intervalMs?: number
  autoStart?: boolean
  feedSize?: number
}

export interface SimGroupRow {
  id: string
  name: string
  color: string
  points: number
  rank: number
  delta: number
}

export function useCampaignSimulation({
  campaign,
  participants,
  tasks,
  seedScores = {},
  seedCompleted = 0,
  intervalMs = 1400,
  autoStart = false,
  feedSize = 6,
}: Options) {
  const groups = campaign.competition.groups
  const initialScores = useMemo(
    () => Object.fromEntries(groups.map((g) => [g.id, seedScores[g.id] ?? 0])),
    [groups, seedScores],
  )
  const [scores, setScores] = useState<Record<string, number>>(initialScores)
  const [people, setPeople] = useState<Record<string, number>>({})
  const [completed, setCompleted] = useState(seedCompleted)
  const [feed, setFeed] = useState<ActivityEvent[]>([])
  const [lastGroup, setLastGroup] = useState<string | null>(null)
  const [running, setRunning] = useState(autoStart)
  const [ticks, setTicks] = useState(0)
  const seq = useRef(0)

  const tick = useCallback(() => {
    const p = participants[Math.floor(Math.random() * participants.length)]
    const t = tasks[Math.floor(Math.random() * tasks.length)]
    seq.current += 1
    const surprise = seq.current % 9 === 0
    const points = surprise ? t.points * 2 : t.points
    const ev: ActivityEvent = {
      id: `sim-${seq.current}`,
      participantId: p.id,
      groupId: p.groupId,
      taskTitle: surprise ? `בונוס כפול: ${t.title}` : t.title,
      points,
      at: Date.now(),
      kind: surprise ? 'surprise' : 'task',
      simulated: true,
    }
    setScores((s) => ({ ...s, [p.groupId]: (s[p.groupId] ?? 0) + points }))
    setPeople((s) => ({ ...s, [p.id]: (s[p.id] ?? 0) + points }))
    setCompleted((c) => c + 1 + (Math.random() < 0.35 ? 1 : 0))
    setFeed((f) => [ev, ...f].slice(0, feedSize))
    setLastGroup(p.groupId)
    setTicks((n) => n + 1)
  }, [participants, tasks, feedSize])

  useEffect(() => {
    if (!running) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const id = window.setInterval(tick, reduce ? intervalMs * 2 : intervalMs)
    return () => window.clearInterval(id)
  }, [running, tick, intervalMs])

  const reset = useCallback(() => {
    setScores(initialScores)
    setPeople({})
    setCompleted(seedCompleted)
    setFeed([])
    setLastGroup(null)
    setTicks(0)
    seq.current = 0
  }, [initialScores, seedCompleted])

  const rows: SimGroupRow[] = useMemo(() => {
    const sorted = [...groups].sort((a, b) => (scores[b.id] ?? 0) - (scores[a.id] ?? 0))
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      color: g.color,
      points: scores[g.id] ?? 0,
      rank: sorted.findIndex((s) => s.id === g.id),
      delta: (scores[g.id] ?? 0) - (initialScores[g.id] ?? 0),
    }))
  }, [groups, scores, initialScores])

  const topPeople = useMemo(
    () =>
      participants
        .map((p) => ({ ...p, points: people[p.id] ?? 0 }))
        .filter((p) => p.points > 0)
        .sort((a, b) => b.points - a.points)
        .slice(0, 3),
    [participants, people],
  )

  const participantById = useMemo(() => Object.fromEntries(participants.map((p) => [p.id, p])), [participants])
  const groupById = useMemo(() => Object.fromEntries(groups.map((g) => [g.id, g])), [groups])

  const start = useCallback(() => setRunning(true), [])
  const pause = useCallback(() => setRunning(false), [])
  const toggle = useCallback(() => setRunning((r) => !r), [])

  return {
    rows,
    topPeople,
    feed,
    completed,
    goal: campaign.goal.target,
    lastGroup,
    ticks,
    running,
    start,
    pause,
    toggle,
    tick,
    reset,
    participantById,
    groupById,
  }
}
