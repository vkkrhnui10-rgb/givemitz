/**
 * Big screen for events (projector / TV): built only from the public snapshot that the campaign page already reads
 * (one shared subscription, no extra reads, no private data). Numbers are approved points; provisional is labelled.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Expand, Shrink } from 'lucide-react'
import { usePublicView } from '../../features/live/usePublicView'
import { CountNum, useLeadChange } from '../../features/live/liveFeel'
import { tplClass } from '../../components/app/common'
import { Qr } from '../../components/app/Qr'
import { DoubleHourBanner } from '../../components/campaign/DoubleHour'
import { WordMark } from '../../components/ui/Logo'
import { StateScreen, Btn, num } from '../../components/ui/kit'
import { link } from '../../lib/router'
import './screen.css'

function useClock() {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => { const i = window.setInterval(() => setT(Date.now()), 1000); return () => window.clearInterval(i) }, [])
  return t
}
const pad = (n: number) => String(n).padStart(2, '0')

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
    return c.groups.map((g) => ({ ...g, points: s.groups.find((x) => x.id === g.id)?.points ?? 0 })).sort((a, b) => b.points - a.points)
  }, [c, s])
  const lead = useLeadChange(s?.groups)
  // Two moods. "opening" is for the launch event: the room fills up, so a burst of "N joined" is shown and the count is the hero.
  // "results" is the normal running screen: goal, standings, top people. It never shows individual people joining.
  const [forced, setForced] = useState<'opening' | 'results' | null>(() => {
    const m = /[?&]mode=(opening|results)/.exec(location.hash)
    return m ? (m[1] as 'opening' | 'results') : null
  })
  const startedMs = c ? Date.parse(c.startsAt) : NaN
  const autoOpening = Number.isFinite(startedMs) && now - startedMs < 2 * 3600_000
  const mode: 'opening' | 'results' = forced ?? (autoOpening ? 'opening' : 'results')
  // Lobby wall (opening mode, like a quiz lobby): every participant's name appears as it joins. Names come from the public
  // snapshot and already follow the campaign's privacy setting. New names pop in; the rest are shown from the start.
  const allNames = useMemo(() => (s?.people ?? []).map((x) => x.name), [s?.people])
  const [wall, setWall] = useState<{ name: string; k: number; fresh: boolean }[]>([])
  const seq = useRef(0)
  const seenNames = useRef<Set<string> | null>(null)
  const isDemo = !!s?.demo
  useEffect(() => {
    if (mode !== 'opening' || !allNames.length) return
    if (isDemo) return
    const first = seenNames.current === null
    const seen = seenNames.current ?? (seenNames.current = new Set())
    const add = allNames.filter((n) => !seen.has(n))
    if (!add.length) return
    add.forEach((n) => seen.add(n))
    setWall((w) => [...w, ...add.map((name) => ({ name, k: ++seq.current, fresh: !first }))])
  }, [allNames, mode, isDemo])
  // Demo only: names arrive one by one so the lobby can be judged. Labelled "לדוגמה"; real campaigns never invent joins.
  useEffect(() => {
    if (!isDemo || mode !== 'opening' || !allNames.length) return
    setWall([])
    let i = 0
    const t = window.setInterval(() => {
      setWall((w) => [...w, { name: allNames[i % allNames.length] + (i >= allNames.length ? ` ${Math.floor(i / allNames.length) + 1}` : ''), k: ++seq.current, fresh: true }])
      i++
    }, 1300)
    return () => window.clearInterval(t)
  }, [isDemo, mode, allNames])
  useEffect(() => { if (mode !== 'opening') { setWall([]); seenNames.current = null } }, [mode])
  if (view.status === 'loading') return <div className="scr tpl tpl-night" aria-busy="true" />
  if (!c || !s) return <StateScreen icon={<Expand />} title="אין מה להציג" actions={<Btn onClick={retry}>לנסות שוב</Btn>}>לא מצאנו קמפיין פעיל בכתובת הזאת.</StateScreen>

  const top = Math.max(1, ...groups.map((g) => g.points))
  const goal = c.goal ? { value: s.goalValue ?? s.approvedReports, max: c.goal.target, label: c.goal.label } : null
  const p = goal ? Math.min(1, goal.value / Math.max(1, goal.max)) : 0
  const endsIso = c.entitlement.expiresAt
  const left = endsIso ? Math.max(0, Math.floor((Date.parse(endsIso) - now) / 1000)) : null
  const showGroups = groups.length > 1 && (c.competition === 'group' || c.competition === 'both')
  const joinUrl = link.shareUrl(c.slug)
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})
  const opening = mode === 'opening'
  const bigValue = opening ? s.participants : goal ? goal.value : s.approvedPoints
  const bigLabel = goal ? goal.label : 'נקודות מאושרות'
  const people = [...s.people].sort((a, b) => b.points - a.points).slice(0, 3)

  return (
    <div className={`scr ${tplClass(c.template)} ${idle ? 'is-idle' : ''} ${opening ? 'scr--open' : ''}`}>
      <div className="scr__bg" aria-hidden="true">
        {c.coverUrl && <img src={c.coverUrl} alt="" />}
        <i className="scr__glow scr__glow--a" /><i className="scr__glow scr__glow--b" />
      </div>

      <header className="scr__top">
        <p className="scr__kick"><i className="scr__live" />{ready.provisional ? 'תוצאות זמניות · מתעדכן אוטומטית' : 'עכשיו בקמפיין'}{s.demo && ' · לדוגמה'}</p>
        <h1>{c.name}</h1>
        {!opening && <div className="scr__dh"><DoubleHourBanner w={c.doubleHour} big /></div>}
      </header>

      <main className="scr__stage" aria-label="התקדמות הקמפיין">
        {opening && (
          <div className="scr__lobby">
            <ul className="scr__wall" aria-label="מי כבר הצטרף" aria-live="polite">
              {wall.slice(-48).map((w) => <li key={w.k} className={w.fresh ? 'is-new' : ''}>{w.name}</li>)}
              {wall.length === 0 && <li className="scr__waiting">מחכים למצטרפים הראשונים...</li>}
            </ul>
          </div>
        )}
        <div className={`scr__big${opening ? ' scr__big--open' : ''}`}>
          <small>{opening ? 'כבר בפנים' : 'הושג עד כה'}</small>
          <b className="num"><CountNum value={bigValue} ms={2400} /></b>
          {opening ? <span>משתתפים<br />סורקים את הקוד ונכנסים!</span> : goal ? <span>מתוך <b className="num">{num(goal.max)}</b> {bigLabel}</span> : <span>{bigLabel}, כולנו יחד</span>}
        </div>
        {goal && !opening && (
          <div className="scr__goal" role="progressbar" aria-label={`התקדמות ליעד ${goal.label}`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span className="scr__goalbar"><i style={{ transform: `scaleX(${Math.max(0.01, p)})` }} /></span>
            <b className="scr__pct num" style={{ insetInlineStart: `clamp(3vw, ${p * 100}%, calc(100% - 3vw))` }}><CountNum value={Math.round(p * 100)} ms={2400} />%</b>
          </div>
        )}
        {showGroups && !opening && (
          <ol className="scr__teams" aria-label="מרוץ הקבוצות">
            {groups.slice(0, 6).map((g, i) => (
              <li key={g.id} className={lead?.id === g.id ? 'is-lead' : ''} style={{ ['--c' as string]: `var(--${g.color})`, ['--p' as string]: g.points / top }}>
                <span className="scr__pos num">{i + 1}</span>
                <span className="scr__gn">{g.name}</span>
                <b className="num"><CountNum value={g.points} /></b>
                <i className="scr__tbar" />
              </li>
            ))}
          </ol>
        )}
      </main>

      <footer className="scr__foot">
        <div className="scr__join">
          <Qr value={joinUrl} label={`קוד QR להצטרפות לקמפיין ${c.name}`} download={false} />
          <p><b>סרקו והצטרפו</b><span dir="ltr">{joinUrl.replace(/^https?:\/\//, '')}</span></p>
        </div>
        {!opening && people.length > 0 ? (
          <ol className="scr__recent" aria-label="המובילים">
            {people.map((x, i) => <li key={x.name + i}><i>{i + 1}</i><span><b>{x.name}</b></span><em className="num">{num(x.points)}</em></li>)}
          </ol>
        ) : <span />}
        <div className="scr__end">
          {left != null && (
            <div className="scr__clock" aria-label="זמן שנותר">
              {left > 0 ? <>
                {left >= 86400 && <span><b className="num">{Math.floor(left / 86400)}</b><small>ימים</small></span>}
                <span><b className="num">{pad(Math.floor((left % 86400) / 3600))}</b><small>שעות</small></span>
                <span><b className="num">{pad(Math.floor((left % 3600) / 60))}</b><small>דקות</small></span>
                <span><b className="num">{pad(left % 60)}</b><small>שניות</small></span>
              </> : <span className="scr__over">הזמן נגמר. התוצאות זמניות עד אישור המארגנים.</span>}
            </div>
          )}
          <span className="logo logo--light" aria-label="GiveMitz"><span className="logo__word scr__brand"><WordMark /></span></span>
        </div>
      </footer>
      <button type="button" className="scr__mode" onClick={() => setForced(opening ? 'results' : 'opening')}>{opening ? 'מעבר לתוצאות' : 'מצב פתיחה'}</button>
      <button type="button" className="scr__fs" onClick={toggleFull} aria-label={full ? 'יציאה ממסך מלא' : 'מסך מלא'}>{full ? <Shrink /> : <Expand />}</button>

    </div>
  )
}
