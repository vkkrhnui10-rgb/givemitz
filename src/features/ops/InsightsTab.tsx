/** Dashboard tab "נתונים ואוטומציות" (ws-ops): data, automations, organization, end-of-campaign report. */
import { useState } from 'react'
import { SubTabs } from '../../components/ui/kit'
import { Suspense, lazy } from 'react' // ws-city
import { Skel } from '../../components/ui/kit' // ws-city
import { cityForCampaign } from '../../api/city' // ws-city
const CityUnitPanel = lazy(() => import('../city/CityUnitPanel').then((m) => ({ default: m.CityUnitPanel }))) // ws-city
import { opsFor } from '../../api/ops'
import { useDash } from '../../pages/dashboard/ctx'
import { AnalyticsView } from './AnalyticsView'
import { AutomationsView } from './AutomationsView'
import { OrgView } from './OrgView'
import { ReportView } from './ReportView'
import './ops.css'

type Sub = 'data' | 'auto' | 'org' | 'report' | 'city' // ws-city
const SUBS: Sub[] = ['data', 'auto', 'org', 'report', 'city']

export function InsightsTab({ initial }: { initial?: string }) {
  const { c } = useDash()
  const [sub, setSub] = useState<Sub>(SUBS.includes(initial as Sub) ? (initial as Sub) : 'data')
  const ops = opsFor(c)
  const items: { id: Sub; label: string }[] = [
    { id: 'data', label: 'נתונים' },
    ...(ops?.automations ? [{ id: 'auto' as const, label: 'אוטומציות' }] : []),
    ...(ops?.org || c.demo ? [{ id: 'org' as const, label: 'הארגון' }] : []),
    { id: 'report', label: 'דוח סיום' },
    ...(cityForCampaign(c) ? [{ id: 'city' as const, label: 'מבצע עירוני' }] : []), // ws-city
  ]
  return (
    <div className="ui-stack">
      <SubTabs label="נתונים ואוטומציות" value={sub} onChange={setSub} items={items} />
      {sub === 'data' && <AnalyticsView onReport={() => setSub('report')} />}
      {sub === 'auto' && <AutomationsView />}
      {sub === 'org' && <OrgView />}
      {sub === 'report' && <ReportView />}
      {sub === 'city' && <Suspense fallback={<Skel h={160} />}><CityUnitPanel /></Suspense>}{/* ws-city */}
    </div>
  )
}
