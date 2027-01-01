/**
 * "מבצע עירוני" hub (#/city): the organiser's city campaigns, and a new one (optionally prefilled by the generator's city template).
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { Landmark, Plus } from 'lucide-react'
import { MODE_SHORT, cityApi, cityLink, type City, type CitySpec } from '../../api/city'
import { AppBar } from '../../components/app/common'
import { Badge, Btn, BackLink } from '../../components/ui/kit'
import { useAsync } from '../../lib/useAsync'
import { OneCity } from './OneCity'
import { CITY_DRAFT_KEY } from './generatorCity'
import { day } from './text'
import './city.css'

const STATUS: Record<City['status'], { label: string; tone: 'neutral' | 'spark' | 'ink' }> = { DRAFT: { label: 'טיוטה', tone: 'neutral' }, LIVE: { label: 'פורסם', tone: 'spark' }, ENDED: { label: 'הסתיים', tone: 'ink' } }

function draftFromGenerator(): Partial<CitySpec> | null {
  try { const x = JSON.parse(sessionStorage.getItem(CITY_DRAFT_KEY) ?? 'null'); return x && typeof x === 'object' ? x : null } catch { return null }
}

export function CityHubPage() {
  const city = cityApi()
  const list = useAsync(() => (city ? city.list().catch(() => [] as City[]) : Promise.resolve([] as City[])), [!!city])
  const [draft] = useState(() => (location.hash.includes('new=1') ? draftFromGenerator() : null))
  const [creating, setCreating] = useState(!!draft || location.hash.includes('new=1'))
  useEffect(() => { document.title = 'קמפיין עירוני · GiveMitz' }, [])

  return (
    <div className="cty">
      <AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page cty__main" id="main">
        <header className="cty__head">
          <div>
            <h1><Landmark aria-hidden="true" /> קמפיין עירוני</h1>
            <p className="cty__sub">קמפיין אחד לכל העיר: כל בית ספר או סניף הוא קבוצה בתוכו, עם דף קמפיין אחד וטבלה משותפת.</p>
          </div>
          {!creating && <Btn size="lg" onClick={() => setCreating(true)}><Plus aria-hidden="true" /> קמפיין עירוני חדש</Btn>}
        </header>

        {creating && (
          <section className="ui-card" aria-labelledby="cty-new-h">
            <div className="ui-card__head"><h2 id="cty-new-h" className="ui-card__title">קמפיין עירוני חדש</h2><Btn size="sm" variant="ghost" onClick={() => setCreating(false)}>ביטול</Btn></div>
            <OneCity cityName={draft?.cityName} />
          </section>
        )}

        {!!list.data?.length && <section aria-labelledby="cty-mine-h" className="ui-stack">
          <h2 id="cty-mine-h" className="cty__h2">הקמפיינים העירוניים שלי</h2>
          <ul className="cty__grid">
            {list.data.map((c) => (
                  <li key={c.id} className="ui-card cty__cc">
                    <a href={cityLink.manage(c.id)} className="cty__ccl">
                      <span className="cty__ccrow"><Badge tone={STATUS[c.status].tone} live={c.status === 'LIVE' && c.phase === 'RUNNING'}>{STATUS[c.status].label}</Badge><small>{MODE_SHORT[c.mode]}</small></span>
                      <b>{c.name}</b>
                      <small>{c.cityName} · {day(c.startsAt)} עד {day(c.endsAt)}</small>
                      <small><span>{count(c.units ?? 0, 'יחידה אחת', 'יחידות')}</span>{c.requests ? <> · <span className="num">{c.requests}</span> מחכות לאישור</> : null}</small>
                    </a>
                  </li>
                ))}
          </ul>
        </section>}


      </main>
    </div>
  )
}
