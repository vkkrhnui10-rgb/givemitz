/**
 * Big screen for events (projector / TV): built only from the public snapshot that the campaign page already reads
 * (one shared subscription, no extra reads, no private data). Numbers are approved points; provisional is labelled.
 */
import { useEffect, useMemo, useState } from 'react'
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
  const { shown } = useFeedStream(s?.feed, 60_000)

  if (view.status === 'loading') return <div className="scr tpl tpl-night" aria-busy="true" />
  if (!c || !s) return <StateScreen icon={<Expand />} title="אין מה להציג" actions={<Btn onClick={retry}>לנסות שוב</Btn>}>לא מצאנו קמפיין פעיל בכתובת הזאת.</StateScreen>

  const top = Math.max(1, ...groups.map((g) => g.points))
  const goal = c.goal ? { value: s.goalValue ?? s.approvedReports, max: c.goal.target, label: c.goal.label } : null
  const p = goal ? Math.min(1, goal.value / Math.max(1, goal.max)) : 0
  const endsIso = c.entitlement.expiresAt
  const left = endsIso ? Math.max(0, Math.floor((Date.parse(endsIso) - now) / 1000)) : null
  const showGroups = groups.length > 1 && (c.competition === 'group' || c.competition === 'both')
  const people = [...s.people].sort((a, b) => b.points - a.points).slice(0, 5)
  const joinUrl = link.shareUrl(c.slug)
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})

  return (
    <div className={`scr ${tplClass(c.template)} ${idle ? 'is-idle' : ''}`}>
      <header className="scr__top">
        <div>
          <p className="scr__kick">{ready.provisional ? 'תוצאות זמניות · מתעדכן אוטומטית' : 'עכשיו בקמפיין'}{s.demo && ' · לדוגמה'}</p>
          <h1>{c.name}</h1>
        </div>
        {left != null && (
          <div className="scr__clock" aria-label="זמן שנותר">
            {left > 0 ? <>
              {left >= 86400 && <span><b className="num">{Math.floor(left / 86400)}</b><small>ימים</small></span>}
              <span><b className="num">{pad(Math.floor((left % 86400) / 3600))}</b><small>שעות</small></span>
              <span><b className="num">{pad(Math.floor((left % 3600) / 60))}</b><small>דקות</small></span>
              <span><b className="num">{pad(left % 60)}</b><small>שניות</small></span>
            </> : <span className="scr__over">הזמן נגמר. התוצאות עדיין זמניות עד אישור המארגנים.</span>}
          </div>
        )}
      </header>

      <main className="scr__main">
        <section className="scr__stage" aria-label={showGroups ? 'מרוץ הקבוצות' : 'התקדמות'}>
          {showGroups ? (
            <ol className="scr__race">
              {groups.map((g, i) => (
                <li key={g.id} className={lead?.id === g.id ? 'is-lead' : ''} style={{ ['--c' as string]: `var(--${g.color})`, ['--p' as string]: g.points / top }}>
                  <span className="scr__pos num">{i + 1}</span>
                  <span className="scr__gn">{g.name}</span>
                  <span className="scr__bar"><i /></span>
                  <b className="scr__pts num"><CountNum value={g.points} /></b>
                </li>
              ))}
            </ol>
          ) : people.length > 0 && (c.competition === 'personal' || c.competition === 'both') ? (
            <ol className="scr__race scr__race--people">
              {people.map((x, i) => (
                <li key={x.name + i} style={{ ['--c' as string]: 'var(--accent)', ['--p' as string]: x.points / Math.max(1, people[0].points) }}>
                  <span className="scr__pos num">{i + 1}</span><span className="scr__gn">{x.name}</span><span className="scr__bar"><i /></span><b className="scr__pts num"><CountNum value={x.points} /></b>
                </li>
              ))}
            </ol>
          ) : (
            <div className="scr__big"><b className="num"><CountNum value={s.approvedPoints} /></b><span>נקודות מאושרות, כולנו יחד</span></div>
          )}
          {goal && (
            <div className="scr__goal" role="progressbar" aria-label={`התקדמות ליעד ${goal.label}`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="scr__goalh"><span>היעד: {num(goal.max)} {goal.label}</span><b className="num">{Math.round(p * 100)}%</b></div>
              <span className="scr__goalbar"><i style={{ transform: `scaleX(${p})` }} /></span>
            </div>
          )}
        </section>

        <aside className="scr__side">
          <div className="scr__join">
            <Qr value={joinUrl} label={`קוד QR להצטרפות לקמפיין ${c.name}`} download={false} />
            <p><b>סרקו והצטרפו</b><span dir="ltr">{joinUrl.replace(/^https?:\/\//, '')}</span></p>
          </div>
          <div className="scr__stats">
            <span><b className="num"><CountNum value={s.participants} /></b><small>משתתפים</small></span>
            <span><b className="num"><CountNum value={s.approvedPoints} /></b><small>נקודות</small></span>
          </div>
          <ul className="scr__feed" aria-label="פעילות אחרונה" aria-live="off">
            {shown.slice(0, 5).map((f) => <li key={f.id}><b>{f.name}</b><span>{f.task}</span><em className="num">+{f.points}</em><small>{ago(f.at)}</small></li>)}
          </ul>
        </aside>
      </main>

      <footer className="scr__foot">
        <span className="logo logo--light" aria-label="GiveMitz"><span className="logo__word scr__brand"><WordMark /></span></span>
        <span>עודכן {ago(ready.generatedAt)}{ready.delayed ? ' · העדכון מתעכב' : ''}</span>
        <button type="button" className="scr__fs" onClick={toggleFull} aria-label={full ? 'יציאה ממסך מלא' : 'מסך מלא'}>{full ? <Shrink /> : <Expand />}</button>
      </footer>
    </div>
  )
}
