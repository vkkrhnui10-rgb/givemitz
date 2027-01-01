/**
 * Big screen for events (projector / TV): built only from the public snapshot that the campaign page already reads
 * (one shared subscription, no extra reads, no private data). Numbers are approved points; provisional is labelled.
 */
import { emptyClasses } from '../../domain/app'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Expand, Shrink } from 'lucide-react'
import { usePublicView } from '../../features/live/usePublicView'
import { CountNum, useLeadChange } from '../../features/live/liveFeel'
import { tplClass } from '../../components/app/common'
import { Qr } from '../../components/app/Qr'
import { DoubleHourBanner } from '../../components/campaign/DoubleHour'
import { LogoMark } from '../../components/ui/Logo'
import { StateScreen, Btn, num } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { canFullScreen } from '../../lib/fullscreen'
import { api } from '../../api'
import { placeOf } from '../../domain/place'
import { boardName, privacyOf } from '../../domain/modules'
import { useLobby } from './lobby'
import { SchoolTvStrip } from '../../features/schools/SchoolTvStrip' // ws-schools: staff-only attendance strip
import './screen.css'

const Finale = lazy(() => import('./Finale').then((m) => ({ default: m.Finale })))

/** Same cadence as the public page: the screen never reads more often than the shared CDN snapshot is refreshed. */
const WINDOW_MS = api.mode === 'live' ? 90_000 : 30_000

function useClock() {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => { const i = window.setInterval(() => setT(Date.now()), 1000); return () => window.clearInterval(i) }, [])
  return t
}
const pad = (n: number) => String(n).padStart(2, '0')
const LOBBY_SHOWN = 40

const RACE = ['spark', 'sky', 'sun', 'coral'] as const
export function ScreenPage({ slug }: { slug: string }) {
  const { view, retry } = usePublicView(slug)
  const now = useClock()
  const [full, setFull] = useState(false)
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    let t = window.setTimeout(() => setIdle(true), 3000)
    const move = () => { setIdle(false); window.clearTimeout(t); t = window.setTimeout(() => setIdle(true), 3000) }
    window.addEventListener('pointermove', move)
    window.addEventListener('keydown', move)
    return () => { document.removeEventListener('fullscreenchange', on); window.removeEventListener('pointermove', move); window.removeEventListener('keydown', move); window.clearTimeout(t) }
  }, [])
  const ready = view.status === 'ready' ? view : null
  const c = ready?.campaign, s = ready?.snapshot
  const groups = useMemo(() => {
    if (!c || !s) return []
    return c.groups.filter((g) => !emptyClasses(c, s).has(g.id)).map((g) => ({ ...g, points: s.groups.find((x) => x.id === g.id)?.points ?? 0 })).sort((a, b) => b.points - a.points)
  }, [c, s])
  const lead = useLeadChange(s?.groups)
  // Two moods. "opening" is for the launch event: the room fills up, so a burst of "N joined" is shown and the count is the hero.
  // "results" is the normal running screen: goal, standings, top people. It never shows individual people joining.
  // "finale" is the closing ceremony. It never starts by itself: the host opens it.
  const [forced, setForced] = useState<'opening' | 'results' | 'finale' | null>(() => {
    const m = /[?&]mode=(opening|results|finale)/.exec(location.hash)
    return m ? (m[1] as 'opening' | 'results' | 'finale') : null
  })
  const startedMs = c ? Date.parse(c.startsAt) : NaN
  const autoOpening = Number.isFinite(startedMs) && now - startedMs < 2 * 3600_000
  const mode: 'opening' | 'results' | 'finale' = forced ?? (autoOpening ? 'opening' : 'results')
  // Lobby (opening mode only): small calm bursts of real arrivals from the public snapshot. Results mode shows no joins.
  const allNames = useMemo(() => [...new Set([...(s?.people ?? []).map((x) => x.name), ...(s?.feed ?? []).map((f) => f.name)])], [s?.people, s?.feed])
  const privacy = c ? privacyOf(c) : 'hidden'
  const lobby = useLobby({ enabled: mode === 'opening' && !!s, participants: s?.participants ?? 0, names: allNames, privacy, windowMs: WINDOW_MS, demo: !!s?.demo })
  if (view.status === 'loading') return <div className="scr tpl tpl-night" aria-busy="true" />
  if (!c || !s) return <StateScreen icon={<Expand />} title="אין מה להציג" actions={<Btn onClick={retry}>לנסות שוב</Btn>}>לא מצאנו קמפיין פעיל בכתובת הזאת.</StateScreen>

  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})
  // iPhone Safari has no full screen for pages (only for video): no button that does nothing there
  const fullBtn = canFullScreen() && <button type="button" className="scr__fs" onClick={toggleFull} aria-label={full ? 'יציאה ממסך מלא' : 'מסך מלא'}>{full ? <Shrink /> : <Expand />}</button>
  if (mode === 'finale') return <Suspense fallback={<div className="scr" aria-busy="true" />}><Finale campaign={c} snapshot={s} provisional={ready.provisional} idle={idle} onExit={() => setForced('results')}>{fullBtn}</Finale></Suspense>

  const top = Math.max(1, ...groups.map((g) => g.points))
  const goal = c.goal ? { value: s.goalValue ?? s.approvedReports, max: c.goal.target, label: c.goal.label } : null
  const p = goal ? Math.min(1, goal.value / Math.max(1, goal.max)) : 0
  const endsIso = c.entitlement.expiresAt
  const left = endsIso ? Math.max(0, Math.floor((Date.parse(endsIso) - now) / 1000)) : null
  const over = left === 0 || c.state === 'results'
  const showGroups = groups.length > 1 && (c.competition === 'group' || c.competition === 'both')
  // more groups than fit: the screen turns the page by itself every 10 seconds, the leaders twice as long
  const pages = Math.max(1, Math.ceil(groups.length / 6)), turn = Math.floor(now / 10_000) % (pages + 1), page = pages > 1 ? Math.max(0, turn - 1) : 0
  const joinUrl = link.shareUrl(c.slug)
  const opening = mode === 'opening'
  const room = c.entitlement.maxParticipants, full2 = !!room && s.participants >= room // no more places: the code still shows the results, and does not invite
  const bigValue = opening ? s.participants : goal ? goal.value : s.approvedPoints
  const bigLabel = goal ? goal.label : 'נקודות מאושרות'
  // Top people only when the campaign's privacy allows names (hidden → no names on the screen at all).
  const people = [...s.people].sort((a, b) => b.points - a.points).map((x) => ({ ...x, name: boardName(x.name, privacy) })).filter((x): x is typeof x & { name: string } => !!x.name)
  // everyone for their own place: the race on the stage is between people (only where names may be shown)
  const racers = c.competition === 'personal' && people.length > 1 ? people.slice(0, 6) : []
  const wall = lobby.wall.slice(-LOBBY_SHOWN)

  return (
    <div className={`scr ${tplClass(c.template)} ${idle ? 'is-idle' : ''} ${opening ? 'scr--open' : ''}`}>
      <div className="scr__bg" aria-hidden="true">
        {c.coverUrl && <img src={c.coverUrl} alt="" />}
        <i className="scr__glow scr__glow--a" /><i className="scr__glow scr__glow--b" />
      </div>

      <header className="scr__top">
        <p className="scr__kick"><i className="scr__live" />{over ? 'הקמפיין הסתיים' : ready.provisional ? 'תוצאות זמניות · מתעדכן אוטומטית' : 'עכשיו בקמפיין'}{s.demo && ' · לדוגמה'}</p>
        <h1>{c.name}</h1>
        {!opening && !over && <div className="scr__dh"><DoubleHourBanner w={c.doubleHour} big /></div>}
      </header>

      <main className={`scr__stage${!opening && showGroups && groups.length > 4 ? ' is-many' : ''}`} aria-label="התקדמות הקמפיין">
        {opening && (
          <div className="scr__lobby">
            <ul className="scr__wall" aria-label="מי כבר הצטרף">
              {wall.map((w) => <li key={w.k} className={`${w.fresh ? 'is-new' : ''}${w.name ? '' : ' is-anon'}`}>{w.name ?? <span className="scr__anon" aria-hidden="true" />}</li>)}
              {wall.length === 0 && s.participants === 0 && <li className="scr__waiting">מחכים למצטרפים הראשונים…</li>}
            </ul>
            <p className="scr__burst" aria-live="polite">{lobby.burst && <span key={lobby.burst.k}>{lobby.burst.n === 1 ? 'עוד משתתף/ת הצטרף/ה' : <><span className="num">+{lobby.burst.n}</span> הצטרפו עכשיו</>}</span>}</p>
          </div>
        )}
        <div className={`scr__big${opening ? ' scr__big--open' : ''}`}>
          <small>{opening ? (c.orgKind === 'school' ? 'רשומים לקמפיין' : 'כבר בפנים') : 'הושג עד כה'}</small>
          <b className="num"><CountNum value={bigValue} ms={2400} /></b>
          {opening ? <span>משתתפים{!full2 && !over && <><br />סורקים את הקוד ונכנסים!</>}</span> : goal ? <span>מתוך <b className="num">{num(goal.max)}</b> {bigLabel}</span> : <span>{bigLabel}, כולנו יחד</span>}
        </div>
        {goal && !opening && (
          <div className="scr__goal" role="progressbar" aria-label={`התקדמות ליעד ${goal.label}`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span className="scr__goalbar"><i style={{ transform: `scaleX(${Math.max(0.01, p)})` }} /></span>
            <b className="scr__pct num" style={{ insetInlineStart: `clamp(3vw, ${p * 100}%, calc(100% - 3vw))` }}><CountNum value={Math.round(p * 100)} ms={2400} />%</b>
          </div>
        )}
        {showGroups && !opening && (
          <ol className="scr__teams" key={page} aria-label="מרוץ הקבוצות">
            {groups.slice(page * 6, page * 6 + 6).map((g) => (
              <li key={g.id} className={lead?.id === g.id ? 'is-lead' : ''} style={{ ['--c' as string]: `var(--${g.color})`, ['--p' as string]: g.points / top }}>
                <span className="scr__pos num">{placeOf(groups, g)}</span>
                <span className="scr__gn">{g.name}</span>
                <b className="num"><CountNum value={g.points} /></b>
                <i className="scr__tbar" />
              </li>
            ))}
          </ol>
        )}
        {showGroups && !opening && pages > 1 && <p className="scr__pages" aria-hidden="true">{Array.from({ length: pages }, (_, i) => <i key={i} className={i === page ? 'is-on' : ''} />)}</p>}
        {racers.length > 0 && !opening && (
          <ol className="scr__teams" aria-label="מרוץ המשתתפים">
            {racers.map((x, i) => (
              <li key={x.name + i} style={{ ['--c' as string]: `var(--${RACE[i % RACE.length]})`, ['--p' as string]: x.points / Math.max(1, racers[0].points) }}>
                <span className="scr__pos num">{i + 1}</span>
                <span className="scr__gn">{x.name}</span>
                <b className="num"><CountNum value={x.points} /></b>
                <i className="scr__tbar" />
              </li>
            ))}
          </ol>
        )}
        {!opening && c.orgKind === 'school' && c.groups.length > 0 && <SchoolTvStrip campaignId={c.id} demo={!!c.demo} />}{/* ws-schools */}
      </main>

      <footer className="scr__foot">
        <div className="scr__join">
          <Qr value={joinUrl} label={`קוד QR לדף הקמפיין ${c.name}`} download={false} />
          <p><b>{over ? 'סרקו לתוצאות המלאות' : full2 ? 'סרקו לצפייה בקמפיין' : 'סרקו והצטרפו'}</b>{!over && !full2 && c.orgKind === 'school' && <small>יש לכם קוד כיתה? בוחרים ״יש לי קוד כיתה״</small>}<span dir="ltr">{joinUrl.replace(/^https?:\/\//, '')}</span></p>
        </div>
        {!opening && people.length > 0 && !racers.length ? (
          <ol className="scr__recent" aria-label="המובילים">
            {people.slice(0, 3).map((x, i) => <li key={x.name + i}><i>{i + 1}</i><span><b>{x.name}</b></span><em className="num">{num(x.points)}</em></li>)}
          </ol>
        ) : <span />}
        <div className="scr__end">
          {left != null && (
            <div className="scr__clock" role="timer" aria-label="זמן שנותר">
              {left > 0 ? <>
                {left >= 86400 && <span><b className="num">{Math.floor(left / 86400)}</b><small>{left < 2 * 86400 ? 'יום' : 'ימים'}</small></span>}
                <span><b className="num">{pad(Math.floor((left % 86400) / 3600))}</b><small>שעות</small></span>
                <span><b className="num">{pad(Math.floor((left % 3600) / 60))}</b><small>דקות</small></span>
                <span><b className="num">{pad(left % 60)}</b><small>שניות</small></span>
              </> : <span className="scr__over">הזמן נגמר. תודה לכל מי שהשתתף!</span>}
            </div>
          )}
          <LogoMark tone="light" className="scr__brand" />
        </div>
      </footer>
      <button type="button" className="scr__mode" onClick={() => setForced(opening ? 'results' : 'opening')}>{opening ? 'מעבר לתוצאות' : 'מצב פתיחה'}</button>
      {!opening && <button type="button" className="scr__mode scr__mode--fin" onClick={() => setForced('finale')}>טקס סיום</button>}
      {fullBtn}
    </div>
  )
}
