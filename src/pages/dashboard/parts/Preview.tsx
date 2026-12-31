/** What the campaign's page will look like, before it is switched on: the real page, wearing this campaign's name, look, missions and groups. Nothing starts. */
import type { Campaign } from '../../../domain/app'
import { Live } from '../../places/Stage'
import '../../places/places.css'

export function CampaignPreview({ c, width = 390 }: { c: Pick<Campaign, 'name' | 'description' | 'template' | 'coverUrl' | 'logoUrl' | 'rules' | 'goal' | 'competition' | 'groups' | 'tasks'>; width?: number }) {
  const groups = c.groups.length ? { groupNames: c.groups.slice(0, 4).map((g) => g.name) } : {}
  const look = { name: c.name, description: c.description, template: c.template, coverUrl: c.coverUrl ?? '', logoUrl: c.logoUrl ?? '', rules: c.rules, competition: c.competition, goalValue: 0, plain: true, ...(c.goal ? { goal: c.goal } : {}), ...groups,
    ...(c.tasks.length ? { taskNames: c.tasks.filter((t) => t.active !== false).slice(0, 6).map((t) => [t.kind, t.title, t.points] as [string, string, number]) } : {}) }
  return <div className="dpv"><Live src={`${window.location.pathname}?stage=preview#/c/demo`} look={look} width={width} open title="תצוגה מקדימה של דף הקמפיין" /></div>
}
