/**
 * The product itself, carrying the visitor's own name: the big screen (as in src/pages/screen) and the campaign page on a phone
 * (as in src/pages/campaign), on the slate arc of the home page. Drawn with the same shapes, sizes and colours; example numbers.
 */
import { useEffect, useState } from 'react'
import { Share2, Sparkles, Timer, Trophy, User } from 'lucide-react'
import { LogoMark as Logo } from '../../components/ui/Logo'
import { Qr } from '../../components/app/Qr'
import { link } from '../../lib/router'
import { still, useOnScreen } from './shared'

export type Unit = { name: string; n: number }
const C = ['sky', 'sun', 'coral', 'spark']
export const fmt = (n: number, d = 0) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)

interface Props {
  title: string; kick: string; units: Unit[]; now: number; goal: number; label: string
  photo?: string
  /** decimals of the units' numbers (averages) */
  dec?: number
  /** no ranks, no leader: everyone together */
  together?: boolean
  /** the small print under the units, as on the real board */
  note?: string
  /** a campaign of one day: hours on the clock, no days */
  oneDay?: boolean
}

export function Stage({ title, kick, units, now, goal, label, photo, dec = 0, together, note, oneDay }: Props) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.2)
  const [t, setT] = useState(0)
  useEffect(() => { if (!on || still()) return; const i = setInterval(() => setT((x) => x + 1), 1000); return () => clearInterval(i) }, [on])
  const live = Math.min(goal, now + Math.floor(t / 3))
  const pct = Math.min(100, Math.round((live / goal) * 100))
  const list = units.map((u, i) => ({ ...u, c: C[i % 4] })).sort((a, b) => (together ? 0 : b.n - a.n))
  const top = Math.max(...units.map((u) => u.n), 1)
  const s = (oneDay ? 3600 * 4 : 86400 * 2 + 3600 * 23) + 59 * 60 + 40 - t
  const clock: [string, string][] = [...(oneDay ? [] : [[String(Math.floor(s / 86400)), 'ימים'] as [string, string]]), [String(Math.floor((s % 86400) / 3600)).padStart(2, '0'), 'שעות'], [String(Math.floor((s % 3600) / 60)).padStart(2, '0'), 'דקות'], [String(s % 60).padStart(2, '0'), 'שניות']]
  const bg = <span className="stg-bg" aria-hidden="true">{photo && <img src={photo} alt="" />}</span>
  return (
    <div className="stg" ref={ref}>
      <svg className="stg__arc" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden="true"><path d="M0 260V110C420 0 1020 0 1440 110V260Z" fill="var(--ink)" /></svg>
      <div className="stg__in" role="img" aria-label={`כך זה נראה במערכת: ${title}. ${fmt(now)} מתוך ${fmt(goal)} ${label}. המספרים לדוגמה.`}>
        <div className="stg-tv" aria-hidden="true"><div className="stg-tv__s">
          {bg}
          <p className="stg-k"><i />{kick} · לדוגמה</p>
          <p className="stg-tv__t">{title}</p>
          <p className="stg-tv__big"><small>הושג עד כה</small><b className="num">{fmt(live)}</b><span>מתוך <b className="num">{fmt(goal)}</b> {label}</span></p>
          <div className="stg-goal"><i><u style={{ transform: `scaleX(${pct / 100})` }} /></i><b className="num" style={{ insetInlineStart: `${pct}%` }}>{pct}%</b></div>
          <ol className="stg-teams">{list.map((u, i) => <li key={u.c} style={{ ['--c' as string]: `var(--${u.c})`, ['--p' as string]: u.n / top }}>{!together && <i className="num">{i + 1}</i>}<span>{u.name}</span><b className="num">{fmt(u.n, dec)}</b></li>)}</ol>
          <div className="stg-foot">
            <div className="stg-join"><Qr value={link.shareUrl('demo')} label="" download={false} /><p><b>סרקו והצטרפו</b><span dir="ltr">givemitz</span></p></div>
            {note && <p className="stg-note">{note}</p>}
          </div>
        </div></div>
        <div className="stg-ph" aria-hidden="true"><div className="stg-ph__s">
          <div className="stg-ph__goal"><p><span>הושג עד כה</span><b className="num">{fmt(live)}</b></p><i><u style={{ transform: `scaleX(${pct / 100})` }} /></i><em className="num" style={{ insetInlineStart: `clamp(12%, ${pct}%, 88%)` }}>{pct}%</em></div>
          <div className="stg-ph__h">{bg}
            <div className="stg-ph__top"><Logo tone="light" /><span><User /> כניסה למשתתפים</span></div>
            <p className="stg-k"><i />{together ? 'כולם יחד' : 'התחרות בעיצומה'}</p>
            <p className="stg-ph__w">ברוכים הבאים</p>
            <p className="stg-ph__t">{title}</p>
            <div className="stg-ph__clk"><p><Timer /> הזמן שנותר</p><div>{clock.map(([v, l]) => <span key={l}><b className="num">{v}</b><small>{l}</small></span>)}</div></div>
            <div className="stg-ph__cta"><b><Sparkles /> דיווח וצבירת נקודות</b><span><Share2 /></span></div>
          </div>
          <div className="stg-ph__board"><p><span><Trophy /></span>לוח התוצאות</p><ol>{list.map((u, i) => <li key={u.c} style={{ ['--c' as string]: `var(--${u.c})`, ['--p' as string]: u.n / top }}><i className="num">{together ? '' : i + 1}</i><span>{u.name}</span><b className="num">{fmt(u.n, dec)}</b></li>)}</ol></div>
        </div></div>
      </div>
    </div>
  )
}
