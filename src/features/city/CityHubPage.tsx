/**
 * "מבצע עירוני" hub (#/city): the organiser's city campaigns, a new one (optionally prefilled by the generator's city template),
 * and a box to join an earlier city campaign with a code.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { KeyRound, Landmark, Plus } from 'lucide-react'
import { MODE_SHORT, cityApi, cityLink, normalizeInviteCode, validInviteCode, type City, type CitySpec } from '../../api/city'
import { AppBar } from '../../components/app/common'
import { Badge, Btn, Field, BackLink } from '../../components/ui/kit'
import { go } from '../../lib/router'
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
  const [creating, setCreating] = useState(!!draft)
  const [code, setCode] = useState('')
  useEffect(() => { document.title = 'מבצע עירוני · GiveMitz' }, [])

  const okCode = validInviteCode(code)
  return (
    <div className="cty">
      <AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page cty__main" id="main">
        <header className="cty__head">
          <div>
            <h1><Landmark aria-hidden="true" /> מבצע עירוני</h1>
            <p className="cty__sub">מבצע אחד לכל העיר: כל בית ספר או סניף הוא קבוצה בתוכו, עם דף קמפיין אחד וטבלה משותפת.</p>
          </div>
          {!creating && <Btn size="lg" onClick={() => setCreating(true)}><Plus aria-hidden="true" /> מבצע עירוני חדש</Btn>}
        </header>

        {creating && (
          <section className="ui-card" aria-labelledby="cty-new-h">
            <div className="ui-card__head"><h2 id="cty-new-h" className="ui-card__title">מבצע עירוני חדש</h2><Btn size="sm" variant="ghost" onClick={() => setCreating(false)}>ביטול</Btn></div>
            <OneCity cityName={draft?.cityName} />
          </section>
        )}

        {!!list.data?.length && <section aria-labelledby="cty-mine-h" className="ui-stack">
          <h2 id="cty-mine-h" className="cty__h2">המבצעים העירוניים שלי</h2>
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

        <section className="ui-card cty__joinbox" aria-labelledby="cty-join-h">
          <h2 id="cty-join-h" className="ui-card__title"><KeyRound size={18} aria-hidden="true" /> קיבלתם קוד הצטרפות?</h2>
          <p className="ui-muted">בית ספר, תנועה או סניף שהוזמנו למבצע עירוני: הקלידו את הקוד, בחרו את הקמפיין שלכם ואשרו מה משותף.</p>
          <form className="cty__row" onSubmit={(e) => { e.preventDefault(); if (okCode) go(cityLink.join(code)) }}>
            <Field label="קוד הצטרפות" error={code && !okCode && normalizeInviteCode(code).length >= 20 ? 'הקוד לא תקין' : undefined}>
              {(id, d) => <input id={id} aria-describedby={d} className="ui-input ui-input--ltr cty__code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />}
            </Field>
            <Btn type="submit" variant="dark" disabled={!okCode}>המשך</Btn>
          </form>
        </section>

      </main>
    </div>
  )
}
