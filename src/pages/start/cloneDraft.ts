import type { Campaign } from '../../domain/app'
import type { Draft } from './StartPage'
import { DRAFT_KEY } from '../../lib/seedWizard'
import { localDay } from '../../lib/localDay'

/**
 * Clone = a new wizard draft built from a campaign the organiser owns, then the normal create path
 * (same validation, same idempotent create). Copied: tasks (points, repeat, approval), groups, goal, look, description.
 * Not copied: participants, reports/points, team, images, features, dates, plan. Fresh ids everywhere.
 */
/** The server takes up to 12 tasks when a campaign is created; the rest are added later in the dashboard. */
export const CLONE_TASKS = 12
export function cloneToDraft(c: Campaign): Draft {
  return {
    orgKind: c.orgKind,
    name: `${c.name} (עותק)`.slice(0, 40),
    template: c.template,
    description: c.description ?? '',
    // Schedules belong to the old dates, so they are dropped (the task opens with the campaign).
    tasks: c.tasks.filter((t) => t.active).slice(0, CLONE_TASKS).map((t, i) => ({ ...t, id: `t${i + 1}`, scheduledFrom: undefined })),
    goalOn: !!c.goal,
    goalLabel: c.goal?.label ?? 'מעשים טובים',
    goalTarget: c.goal?.target ?? 1000,
    competition: c.competition,
    groups: c.groups.map((g, i) => ({ id: `g${i + 1}`, name: g.name, color: g.color })),
    startMode: 'now',
    startDate: localDay(),
    plan: 'free',
    durationHours: Math.min(c.durationHours || 72, 72),
    cloneOf: c.name,
    cloneLeft: Math.max(0, c.tasks.filter((t) => t.active).length - CLONE_TASKS),
    cloneQuiz: c.tasks.filter((t) => t.active).slice(0, CLONE_TASKS).some((t) => t.quiz),
  }
}

export function startClone(c: Campaign) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(cloneToDraft(c)))
  window.location.hash = '#/start'
}
