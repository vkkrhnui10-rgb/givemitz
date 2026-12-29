/**
 * The public city board (#/cv/<slug>): one shared CDN object per city (live) or this browser (demo). Aggregates per school /
 * branch only; nobody's name. Phone first, RTL, no sign-in.
 */
import { useCallback, useEffect, useState } from 'react'
import { Landmark, Megaphone, MonitorPlay, RefreshCw, Share2, Users } from 'lucide-react'
import { MODE_LABEL, cityForPublic, cityLink, cityShareUrl, metricName, type CityPublic, type CityView } from '../../api/city'
import { Banner, Btn, DemoBadge, StateScreen, ago, copyText, num, useToast, waHref } from '../../components/ui/kit'
import { WordMark } from '../../components/ui/Logo'
import { Fairness, GoalMeter, UnitBoard } from './parts'
import { day } from './text'
import { useFramedDraft } from '../../lib/framedDraft'
import './city.css'

export function useCityView(slug: string) {
  const [view, setView] = useState<CityView>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const c = cityForPublic(slug)
    if (!c) { setView({ status: 'unavailable', code: 'MODULE_NOT_CONNECTED' }); return }
    return c.watchPublic(slug, setView)
  }, [slug, tick])
  const retry = useCallback(() => { setView({ status: 'loading' }); setTick((t) => t + 1) }, [])
  return { view, retry }
}

export type CityLook = Partial<Pick<CityPublic['city'], 'name' | 'cityName' | 'mode' | 'description'>> & { unitNames?: string[]; messages?: string[] }
const dressCity = (d: CityPublic, { unitNames: u, messages: m, ...look }: CityLook): CityPublic => ({
  ...d, city: { ...d.city, ...look },
  units: u ? d.units.slice(0, u.length).map((x, i) => ({ ...x, name: u[i] })) : d.units,
  messages: m ? m.map((text) => ({ text, at: null })) : d.messages,
})

export function CityPublicPage({ slug }: { slug: string }) {
  const { view: read, retry } = useCityView(slug)
  // the example city, dressed by the page for cities: its name, who takes part, and the names of the units
  const draft = useFramedDraft<CityLook>()
  const view = read.status === 'ready' && draft && read.data.demo ? { ...read, data: dressCity(read.data, draft) } : read
  const toast = useToast()
  useEffect(() => { if (view.status === 'ready') document.title = `${view.data.city.name} · ${view.data.city.cityName}` }, [view])
  if (view.status === 'loading') return <div className="cty cty--pub" aria-busy="true" aria-label="טוען" />
  if (view.status === 'unavailable') return <StateScreen alert icon={<Landmark />} color="sky" title="הלוח העירוני לא זמין כרגע" actions={<Btn variant="dark" onClick={retry}><RefreshCw aria-hidden="true" /> לנסות שוב</Btn>}>{view.code === 'NOT_AVAILABLE' ? 'לא מצאנו מבצע עירוני בכתובת הזאת, או שהוא עוד לא פורסם.' : 'נסו שוב בעוד כמה דקות.'}</StateScreen>
  const d = view.data, c = d.city
  const url = cityShareUrl(d.slug)
  const share = async () => { if (navigator.share) { try { await navigator.share({ title: c.name, url }) } catch { /* cancelled */ } } else { await copyText(url); toast('הקישור הועתק') } }
  return (
    <div className="cty cty--pub">
      <header className="cty__hero">
        <div className="container cty__heroin">
          <a href="#" className="cty__brand logo logo--light" aria-label="GiveMitz"><span className="logo__word" aria-hidden="true"><WordMark /></span></a>
          <p className="cty__kick"><Landmark size={16} aria-hidden="true" /> {c.cityName} · {MODE_LABEL[c.mode]} {d.demo && <DemoBadge>לדוגמה</DemoBadge>}</p>
          <h1>{c.name}</h1>
          {c.description && <p className="cty__desc">{c.description}</p>}
          <p className="cty__when">{c.phase === 'RUNNING' ? <><i className="ui-dot ui-dot--live" /> המבצע פעיל עד {day(c.endsAt)}</> : c.phase === 'UPCOMING' ? `מתחיל ב־${day(c.startsAt)}` : 'המבצע הסתיים. התוצאות זמניות עד אישור המארגנים.'}</p>
          <div className="cty__herostats">
            <span><b className="num">{num(d.totals.units)}</b> {d.totals.units === 1 ? (c.mode === 'movements' ? 'סניף' : c.mode === 'schools' ? 'בית ספר' : 'יחידה') : c.mode === 'movements' ? 'תנועות וסניפים' : c.mode === 'schools' ? 'בתי ספר' : 'יחידות'}</span>
            <span><Users size={16} aria-hidden="true" /> <b className="num">{num(d.totals.participants)}</b> {d.totals.participants === 1 ? 'משתתף' : 'משתתפים'}</span>
            <span><b className="num">{num(Math.round(d.totals.value))}</b> {d.totals.value === 1 && c.metric === 'approved' ? 'דיווח מאושר' : metricName(c)}</span>
          </div>
        </div>
      </header>
      <main className="ui-page cty__main" id="main">
        {d.demo && <Banner tone="demo">זה מבצע לדוגמה: היחידות והמספרים כאן מומצאים.</Banner>}
        {d.messages.length > 0 && <section className="ui-card cty__msgs" aria-label="הודעות מהעיר"><Megaphone size={18} aria-hidden="true" /><ul>{d.messages.map((m, i) => <li key={i}>{m.text}</li>)}</ul></section>}
        {d.goal && <section className="ui-card"><GoalMeter value={d.goal.value} amount={d.goal.amount} label={metricName(c)} milestones={d.goal.milestones} /></section>}
        <section className="ui-card ui-stack" aria-labelledby="cty-pub-b">
          <h2 id="cty-pub-b" className="ui-card__title">{c.mode === 'city_goal' ? 'כל היחידות יחד' : 'הדירוג העירוני'}</h2>
          <Fairness c={c} />
          <UnitBoard c={c} units={d.units} />
          <p className="ui-muted cty__small">מתעדכן אוטומטית{d.demo ? '' : ' כל דקה וחצי לכל היותר'} · עודכן {ago(d.generatedAt)}. רק מספרים מסוכמים של כל יחידה, בלי שמות של משתתפים.</p>
        </section>
        <div className="cty__row">
          <Btn variant="ghost" onClick={share}><Share2 aria-hidden="true" /> שיתוף הלוח</Btn>
          <Btn variant="wa" href={waHref(`${c.name}: הלוח העירוני ${url}`)}>וואטסאפ</Btn>
          <Btn variant="ghost" href={cityLink.screen(d.slug)}><MonitorPlay aria-hidden="true" /> מסך גדול</Btn>
        </div>
      </main>
    </div>
  )
}
