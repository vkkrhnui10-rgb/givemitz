/**
 * Big screen for events (projector / TV): built only from the public snapshot that the campaign page already reads
 * (one shared subscription, no extra reads, no private data). Numbers are approved points; provisional is labelled.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Expand, Shrink } from 'lucide-react'
import { usePublicView } from '../../features/live/usePublicView'
import { CountNum, useFeedStream, useLeadChange } from '../../features/live/liveFeel'
import { tplClass } from '../../components/app/common'
import { Qr } from '../../components/app/Qr'
import { WordMark } from '../../components/ui/Logo'
import { StateScreen, Btn, ago, num } from '../../components/ui/kit'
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
  const { shown, latest } = useFeedStream(s?.feed, 60_000)
  type Feed = NonNullable<typeof s>['feed'][number]
  const [spot, setSpot] = useState<{ f: Feed; k: number; example: boolean } | null>(null)
  const seq = useRef(0)
  const spotTimer = useRef<number | undefined>(undefined)
  const show = (f: Feed, example: boolean) => {
    window.clearTimeout(spotTimer.current)
    setSpot({ f, k: ++seq.current, example })
    spotTimer.current = window.setTimeout(() => setSpot(null), 6500)
  }
  useEffect(() => { if (latest) show(latest, false) }, [latest?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Demo only: walk through the sample feed so the stage can be judged. Labelled "לדוגמה"; real campaigns never do this.
  const demoFeed = s?.demo ? s.feed : undefined
  useEffect(() => {
    if (!demoFeed?.length) return
    let i = 0
    const t0 = window.setTimeout(() => show(demoFeed[i++ % demoFeed.length], true), 2500)
    const t = window.setInterval(() => show(demoFeed[i++ % demoFeed.length], true), 12000)
    return () => { window.clearTimeout(t0); window.clearInterval(t) }
  }, [demoFeed?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(spotTimer.current), [])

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
  const bigValue = goal ? goal.value : s.approvedPoints
  const bigLabel = goal ? goal.label : 'נקודות מאושרות'

  return (
    <div className={`scr ${tplClass(c.template)} ${idle ? 'is-idle' : ''} ${spot ? 'is-spot' : ''}`}>
      <div className="scr__bg" aria-hidden="true">
        {c.coverUrl && <img src={c.coverUrl} alt="" />}
        <i className="scr__glow scr__glow--a" /><i className="scr__glow scr__glow--b" />
      </div>

      <header className="scr__top">
        <p className="scr__kick"><i className="scr__live" />{ready.provisional ? 'תוצאות זמניות · מתעדכן אוטומטית' : 'עכשיו בקמפיין'}{s.demo && ' · לדוגמה'}</p>
        <h1>{c.name}</h1>
      </header>

      <main className="scr__stage" aria-label="התקדמות הקמפיין">
        <div className="scr__big">
          <small>הושג עד כה</small>
          <b className="num"><CountNum value={bigValue} ms={2400} /></b>
          {goal ? <span>מתוך <b className="num">{num(goal.max)}</b> {bigLabel}</span> : <span>{bigLabel}, כולנו יחד</span>}
        </div>
        {goal && (
          <div className="scr__goal" role="progressbar" aria-label={`התקדמות ליעד ${goal.label}`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span className="scr__goalbar"><i style={{ transform: `scaleX(${Math.max(0.01, p)})` }} /></span>
            <b className="scr__pct num" style={{ insetInlineStart: `clamp(3vw, ${p * 100}%, calc(100% - 3vw))` }}><CountNum value={Math.round(p * 100)} ms={2400} />%</b>
          </div>
        )}
        {showGroups && (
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
        <ul className="scr__recent" aria-label="הצטרפו לאחרונה" aria-live="off">
          {shown.slice(0, 3).map((f) => <li key={f.id}><i>{f.name.trim().charAt(0)}</i><span><b>{f.name}</b><small>{f.task}</small></span><em className="num">+{f.points}</em></li>)}
        </ul>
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
      <button type="button" className="scr__fs" onClick={toggleFull} aria-label={full ? 'יציאה ממסך מלא' : 'מסך מלא'}>{full ? <Shrink /> : <Expand />}</button>

      {spot && (
        <div className="scr__spot" key={spot.k} role="status" aria-live="polite">
          <div className="scr__spotcard">
            <span className="scr__conf" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} />)}</span>
            <small className="scr__spotkick">{spot.example ? 'הצטרפות לדוגמה' : 'הצטרפות חדשה!'}</small>
            <span className="scr__spotav">{spot.f.name.trim().charAt(0)}</span>
            <strong>{spot.f.name}</strong>
            <span className="scr__spottask">{spot.f.task}</span>
            <em className="num">+{spot.f.points}</em>
          </div>
        </div>
      )}
    </div>
  )
}
