/**
 * City badge on a unit's public campaign page (ws-city): "part of the city campaign X" with a link to the city board.
 * Live: one small public CDN object per unit campaign (city-badges/<campaign id>.json), published only while the unit is an
 * active member of a published city. Nothing is shown when there is none, or when the feature is not connected.
 */
import { useEffect, useState } from 'react'
import { Landmark } from 'lucide-react'
import { cityForCampaign, cityLink, type CityBadge as Badge } from '../../api/city'

/** `initial`: the badge the page already read before it showed (P4, no late shift); undefined means read it here. */
export function CityBadge({ campaignId, demo, initial }: { campaignId: string; demo?: boolean; initial?: Badge | null }) {
  const [b, setB] = useState<Badge | null>(initial ?? null)
  useEffect(() => {
    if (initial !== undefined) { setB(initial); return }
    let live = true
    const c = cityForCampaign({ demo })
    c?.badge(campaignId).then((x) => { if (live) setB(x) }, () => {})
    return () => { live = false }
  }, [campaignId, demo, initial])
  if (!b) return null
  return (
    <a className="cty-badge" href={cityLink.view(b.slug)}>
      <Landmark size={15} aria-hidden="true" />
      <span>חלק מ{/^(מבצע|קמפיין)/.test(b.name) ? '' : 'הקמפיין העירוני '}<b>{b.name}</b>{b.demo && !b.name.includes('לדוגמה') ? ' (לדוגמה)' : ''}</span>
      <span className="cty-badge__go">ללוח העירוני</span>
    </a>
  )
}
