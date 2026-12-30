/**
 * The public city board (#/cv/<slug>): one shared CDN object per city (live) or this browser (demo). Aggregates per school /
 * branch only; nobody's name. Phone first, RTL, no sign-in.
 */
import { useCallback, useEffect, useState } from 'react'
import { Landmark, Megaphone, MonitorPlay, RefreshCw, Share2 } from 'lucide-react'
import { KIND_LABEL, NORM_LABEL, cityForPublic, fairnessLine, cityLink, cityShareUrl, metricName, type CityPublic, type CityView } from '../../api/city'
import { Btn, DemoBadge, StateScreen, ago, copyText, num, useToast, waHref } from '../../components/ui/kit'
import { WordMark } from '../../components/ui/Logo'
import { Many } from './parts'
import { Skyline, type House } from './Skyline'
import { day } from './text'
import { useFramedDraft } from '../../lib/framedDraft'
import './city.css'
import './city-public.css'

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
  const goalMode = c.mode === 'city_goal', per = c.normalization !== 'none' && !goalMode
  const list = goalMode ? [...d.units].sort((a, b) => b.value - a.value) : d.units
  const top = Math.max(1e-9, ...list.map((u) => (goalMode ? u.value : u.score ?? 0)))
  const houses = list.map((u): House => { const v = goalMode ? u.value : u.score; return { key: u.key, name: u.name, kind: u.kind, people: u.participants, light: v === null ? null : v / top, rank: goalMode ? null : u.rank, value: v === null ? '–' : short(v) } })
  const left = c.phase === 'RUNNING' && c.endsAt ? Math.ceil((Date.parse(c.endsAt) - Date.now()) / 864e5) : 0
  const units = c.mode === 'movements' ? ['סניף אחד', 'תנועות וסניפים'] : c.mode === 'schools' ? ['בית ספר אחד', 'בתי ספר'] : ['מוסד אחד', 'מוסדות']
  return (
    <div className="cty cty--pub cpb">
      <header className="cpb__hero">
        <div className="container cpb__bar">
          <p className="cpb__city"><Landmark aria-hidden="true" /><span><b>{c.cityName}</b><small>המבצע העירוני</small></span></p>
          <div className="cpb__acts">
            <a href={cityLink.screen(d.slug)}><MonitorPlay aria-hidden="true" /><span>מסך גדול</span></a>
            <button type="button" onClick={() => void share()}><Share2 aria-hidden="true" /><span>שיתוף</span></button>
          </div>
        </div>
        <div className="container cpb__top">
          <div className="cpb__t">
            <h1>{c.name}</h1>
            {c.description && <p>{c.description}</p>}
            <p className="cpb__when">{d.demo && <DemoBadge>לדוגמה</DemoBadge>}<span>{c.phase === 'RUNNING' ? (left <= 1 ? 'היום האחרון' : <>נשארו <b className="num">{left}</b> ימים, עד {day(c.endsAt)}</>) : c.phase === 'UPCOMING' ? `מתחיל ב־${day(c.startsAt)}` : 'המבצע הסתיים. התוצאות זמניות עד אישור המארגנים.'}</span></p>
          </div>
          <div className="cpb__sum">
            <p><b className="num">{num(Math.round(d.totals.value))}</b><span>{d.totals.value === 1 && c.metric === 'approved' ? 'דיווח מאושר' : metricName(c)} בכל העיר</span></p>
            {d.goal && <CityGoal value={d.goal.value} amount={d.goal.amount} />}
          </div>
        </div>
        <Skyline houses={houses} goal={goalMode} label="המוסדות בעיר. בכל בניין דולקים יותר חלונות ככל שעשו יותר" />
      </header>
      <main className="container cpb__main" id="main">
        <p className="cpb__key"><i aria-hidden="true" /><span>כל בניין הוא {c.mode === 'schools' ? 'בית ספר' : c.mode === 'movements' ? 'סניף' : 'מוסד'} בעיר. ככל שעושים יותר, נדלקים בו יותר חלונות.</span></p>
        <section aria-labelledby="cty-pub-b">
          <div className="cpb__h"><h2 id="cty-pub-b">{goalMode ? 'מה כל אחד הוסיף' : 'מי מוביל בעיר'}</h2><p><b className="num">{num(d.totals.units)}</b> {d.totals.units === 1 ? units[0].replace(' אחד', '').replace(' אחת', '') : units[1]} · <b className="num">{num(d.totals.participants)}</b> {d.totals.participants === 1 ? 'משתתף' : 'משתתפים'}</p></div>
          <ol className="cpb__list">
            {list.map((u) => { const v = goalMode ? u.value : u.score; return (
              <li key={u.key} className={u.rank === 1 && !goalMode ? 'is-first' : undefined}>
                {!goalMode && <i className="num" aria-label={u.rank ? `מקום ${u.rank}` : 'לא מדורג'}>{u.rank ?? '–'}</i>}
                <span className="cpb__n"><b>{u.name}</b><small>{KIND_LABEL[u.kind]} · <Many n={u.participants} one="משתתף אחד" many="משתתפים" /></small></span>
                <span className="cpb__m" aria-hidden="true"><u style={{ transform: `scaleX(${v === null ? 0 : Math.max(0.02, v / top)})` }} /></span>
                <span className="cpb__v">{v === null ? <small>{c.normalization === 'per_capita' ? 'לא נמסר מספר רשומים' : c.minParticipants > 1 ? `פחות מ־${c.minParticipants} משתתפים` : 'עוד אין משתתפים'}</small> : <><b className="num">{short(v)}</b><small>{per ? NORM_LABEL[c.normalization] : metricName(c)}</small></>}</span>
              </li>) })}
          </ol>
          <p className="cpb__small">מתעדכן לבד{d.demo ? '' : ', כל דקה וחצי לכל היותר'}. עודכן {ago(d.generatedAt)}.</p>
        </section>
        <aside>
          {d.messages.length > 0 && <section className="cpb__note" aria-labelledby="cpb-m"><h2 id="cpb-m"><Megaphone aria-hidden="true" /> לוח המודעות העירוני</h2><ul>{d.messages.map((m, i) => <li key={i}>{m.text}</li>)}</ul></section>}
          <section className="cpb__fair"><h2><b>איך מחושב הדירוג</b></h2><p>{fairnessLine(c)}</p><p>העיר רואה רק מספרים מסוכמים של כל מוסד. שמות של משתתפים לא מופיעים כאן, וגם לא נמסרים לעירייה.</p></section>
          {c.phase !== 'ENDED' && <section className="cpb__join"><h2>המוסד שלכם עוד לא על המפה?</h2><p>מבקשים קוד הצטרפות מהמארגנים בעיר, ומחברים את המבצע שלכם.</p><Btn variant="dark" href={cityLink.hub}>יש לי קוד</Btn></section>}
          <Btn variant="wa" href={waHref(`${c.name}: הלוח העירוני ${url}`)}>שליחה בוואטסאפ</Btn>
          {d.demo && <p className="cpb__small">זה מבצע לדוגמה: המוסדות והמספרים כאן מומצאים.</p>}
        </aside>
      </main>
      <footer className="cpb__foot"><div className="container"><span>המבצע מתנהל ב</span><a href="#" className="logo" aria-label="GiveMitz"><span className="logo__word" aria-hidden="true"><WordMark /></span></a></div></footer>
    </div>
  )
}

const short = (v: number) => (Number.isInteger(v) ? num(v) : v.toFixed(1))
/** The city's one goal as a row of twenty lamps. */
function CityGoal({ value, amount }: { value: number; amount: number }) {
  const p = Math.min(1, amount > 0 ? value / amount : 0), pct = Math.floor(p * 100)
  return (
    <div className="cpb__goal" role="progressbar" aria-label={`התקדמות ליעד העירוני: ${pct}%`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span aria-hidden="true">{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < Math.round(p * 20) ? 'is-on' : undefined} />)}</span>
      <small><b className="num">{pct}%</b> מהיעד העירוני, <span className="num">{num(amount)}</span></small>
    </div>
  )
}
