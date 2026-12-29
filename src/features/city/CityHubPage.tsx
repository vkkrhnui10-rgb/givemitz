/**
 * "מבצע עירוני" hub (#/city): the organiser's city campaigns, a new one (optionally prefilled by the generator's city template),
 * a box to join with a code (for a school or a branch), and the labelled example city.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { Building2, KeyRound, Landmark, MonitorPlay, Plus, RefreshCw } from 'lucide-react'
import { api } from '../../api'
import { DEMO_CITY_SLUG, MODE_SHORT, cityApi, cityLink, normalizeInviteCode, validInviteCode, type City, type CitySpec } from '../../api/city'
import { AppBar } from '../../components/app/common'
import { Badge, Btn, DemoBadge, Empty, Field, Skel, StateScreen, useToast, BackLink } from '../../components/ui/kit'
import { go } from '../../lib/router'
import { AFTER_LOGIN_KEY } from '../../lib/afterLogin'
import { useAsync } from '../../lib/useAsync'
import { CityForm, defaultSpec } from './CityForm'
import { CITY_DRAFT_KEY } from './generatorCity'
import { cityErrorText, day } from './text'
import './city.css'

const STATUS: Record<City['status'], { label: string; tone: 'neutral' | 'spark' | 'ink' }> = { DRAFT: { label: 'טיוטה', tone: 'neutral' }, LIVE: { label: 'פורסם', tone: 'spark' }, ENDED: { label: 'הסתיים', tone: 'ink' } }

function draftFromGenerator(): Partial<CitySpec> | null {
  try { const x = JSON.parse(sessionStorage.getItem(CITY_DRAFT_KEY) ?? 'null'); return x && typeof x === 'object' ? x : null } catch { return null }
}

export function CityHubPage() {
  const city = cityApi()
  const toast = useToast()
  const acc = useAsync(() => api.auth.current(), [])
  const list = useAsync(() => (city ? city.list() : Promise.resolve([] as City[])), [!!city])
  const [draft] = useState(() => (location.hash.includes('new=1') ? draftFromGenerator() : null))
  const [creating, setCreating] = useState(!!draft)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => { document.title = 'מבצע עירוני · GiveMitz' }, [])

  if (!city) return (
    <StateScreen icon={<Landmark />} color="sky" title="מבצע עירוני עוד לא זמין" actions={<Btn variant="ghost" href={cityLink.view(DEMO_CITY_SLUG)}>לראות מבצע עירוני לדוגמה</Btn>}>
      כשהעדכון יופעל, עירייה או מועצה תוכל לפתוח כאן מבצע אחד לכל בתי הספר או התנועות בעיר.
    </StateScreen>
  )
  if (!acc.loading && !acc.data) return (
    <StateScreen icon={<Landmark />} color="sky" title="צריך להתחבר" actions={<><Btn variant="dark" href="#/login" onClick={() => { if (location.hash.includes('new=1')) try { sessionStorage.setItem(AFTER_LOGIN_KEY, '#/city?new=1') } catch { /* back to the campaigns instead */ } }}>התחברות</Btn><Btn variant="ghost" href={cityLink.view(DEMO_CITY_SLUG)}>מבצע עירוני לדוגמה</Btn></>}>
      מבצע עירוני שמור בחשבון של מי שמארגן אותו.
    </StateScreen>
  )
  const create = async (s: CitySpec) => {
    setBusy(true)
    try { const c = await city.create(s); sessionStorage.removeItem(CITY_DRAFT_KEY); toast('המבצע העירוני נוצר. עכשיו מזמינים את היחידות.'); go(cityLink.manage(c.id)) }
    catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(false) }
  }
  const okCode = validInviteCode(code)
  return (
    <div className="cty">
      <AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page cty__main" id="main">
        <header className="cty__head">
          <div>
            <h1><Landmark aria-hidden="true" /> מבצע עירוני {city.mode === 'demo' && <DemoBadge />}</h1>
            <p className="cty__sub">עירייה, מועצה או רשת מארגנת מבצע אחד לכל העיר. כל בית ספר או סניף מריץ את הקמפיין שלו, עם הנתונים והפרטיות שלו, והעיר רואה רק סיכומים.</p>
          </div>
          {!creating && <Btn size="lg" onClick={() => setCreating(true)}><Plus aria-hidden="true" /> מבצע עירוני חדש</Btn>}
        </header>

        {creating && (
          <section className="ui-card" aria-labelledby="cty-new-h">
            <div className="ui-card__head"><h2 id="cty-new-h" className="ui-card__title">מבצע עירוני חדש</h2><Btn size="sm" variant="ghost" onClick={() => setCreating(false)}>ביטול</Btn></div>
            {draft && <p className="cty__note">ההגדרות מולאו מהתבנית שבחרתם. אפשר לשנות הכל.</p>}
            <CityForm initial={defaultSpec(draft ?? {})} submitLabel="יצירת המבצע (טיוטה)" busy={busy} onSubmit={create} />
          </section>
        )}

        <section aria-labelledby="cty-mine-h" className="ui-stack">
          <h2 id="cty-mine-h" className="cty__h2">המבצעים העירוניים שלי</h2>
          {list.error ? <div className="ui-card"><Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={list.reload}>לנסות שוב</Btn>}>{cityErrorText(list.error)}</Empty></div>
            : list.loading ? <div className="cty__grid" aria-busy="true" aria-label="טוען">{[0, 1].map((i) => <div key={i} className="ui-card"><Skel h={22} w="60%" /><Skel h={16} w="40%" /></div>)}</div>
            : !list.data?.length ? <div className="ui-card"><Empty icon={<Building2 />} title="עוד אין מבצע עירוני">פותחים מבצע, שולחים קוד הצטרפות לכל בית ספר או סניף, ורואים את כל העיר בלוח אחד.</Empty></div>
            : (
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
            )}
        </section>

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

        <section className="ui-card cty__example" aria-labelledby="cty-ex-h">
          <h2 id="cty-ex-h" className="ui-card__title">איך זה נראה?</h2>
          <p className="ui-muted">מבצע עירוני לדוגמה, עם בתי ספר מומצאים. כל המספרים בו לדוגמה בלבד.</p>
          <div className="cty__row"><Btn variant="ghost" href={cityLink.view(DEMO_CITY_SLUG)}>הלוח הציבורי לדוגמה</Btn><Btn variant="ghost" href={cityLink.screen(DEMO_CITY_SLUG)}><MonitorPlay aria-hidden="true" /> מסך גדול לדוגמה</Btn></div>
        </section>
      </main>
    </div>
  )
}
