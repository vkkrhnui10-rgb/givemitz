/**
 * City TV screen (#/cv/<slug>/tv): projector / TV mode for a city event. Built only from the public city board (one shared
 * CDN object per city; no extra reads, no private data). Rotating views, readable from far: the leaderboard of schools /
 * movements (or every unit's contribution in a shared-goal city), the city goal meter with milestones, and the city's messages
 * with a QR code to the board. Pause / next with buttons or keys; reduced motion = no animation.
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, Expand, Flag, Megaphone, Pause, Play, Shrink, Trophy } from 'lucide-react'
import { MODE_LABEL, NORM_LABEL, cityShareUrl, fairnessLine, metricName, type CityPublic } from '../../api/city'
import { Qr } from '../../components/app/Qr'
import { Btn, StateScreen, num } from '../../components/ui/kit'
import { LogoMark } from '../../components/ui/Logo'
import { CountNum } from '../live/liveFeel'
import { KindIcon } from './parts'
import { useCityView } from './CityPublicPage'
import { score } from './text'
import { canFullScreen } from '../../lib/fullscreen'
import './city.css'

type View = 'board' | 'goal' | 'messages'
const ROTATE_MS = 14_000
const BOARD_ROWS = 8

export function views(d: CityPublic): View[] {
  return [...(d.units.length ? (['board'] as const) : []), ...(d.goal || d.city.mode === 'city_goal' ? (['goal'] as const) : []), 'messages']
}

export function CityScreenPage({ slug }: { slug: string }) {
  const { view, retry } = useCityView(slug)
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [full, setFull] = useState(false)
  const d = view.status === 'ready' ? view.data : null
  const list = useMemo(() => (d ? views(d) : []), [d])
  const cur = list.length ? list[i % list.length] : null
  useEffect(() => {
    if (paused || list.length < 2) return
    const t = window.setInterval(() => setI((x) => x + 1), ROTATE_MS)
    return () => window.clearInterval(t)
  }, [paused, list.length])
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    const key = (e: KeyboardEvent) => { if (e.key === ' ' && e.target === document.body) { e.preventDefault(); setPaused((p) => !p) } if (e.key === 'ArrowLeft') setI((x) => x + 1); if (e.key === 'ArrowRight') setI((x) => x + list.length - 1) }
    document.addEventListener('fullscreenchange', on); window.addEventListener('keydown', key)
    return () => { document.removeEventListener('fullscreenchange', on); window.removeEventListener('keydown', key) }
  }, [list.length])
  useEffect(() => { if (d) document.title = `${d.city.name} · מסך גדול` }, [d])
  if (view.status === 'loading') return <div className="cscr" aria-busy="true" aria-label="טוען" />
  if (!d) return <StateScreen icon={<Expand />} title="אין מה להציג" actions={<Btn onClick={retry}>לנסות שוב</Btn>}>לא מצאנו לוח עירוני מפורסם בכתובת הזאת.</StateScreen>
  const c = d.city
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {})
  const url = cityShareUrl(d.slug)
  return (
    <div className="cscr">
      <div className="cscr__bg" aria-hidden="true"><i /><i /></div>
      <header className="cscr__top">
        <p className="cscr__kick"><i className="cscr__live" />{c.cityName} · {MODE_LABEL[c.mode]}{d.demo && ' · לדוגמה'}</p>
        <h1>{c.name}</h1>
      </header>

      <main className="cscr__stage" aria-live="polite" aria-label="המסך העירוני">
        {cur === 'board' && <BoardView d={d} />}
        {cur === 'goal' && <GoalView d={d} />}
        {cur === 'messages' && (
          <section className="cscr__msgs" key="m">
            {d.messages.length ? <ul>{d.messages.slice(0, 3).map((m, k) => <li key={k}><Megaphone aria-hidden="true" /> {m.text}</li>)}</ul>
              : <p className="cscr__big2">כל בית ספר, תנועה וסניף בעיר יחד: <b>{count(d.totals.participants, 'משתתף אחד', 'משתתפים')}</b></p>}
            <div className="cscr__join"><Qr value={url} label={`קוד QR ללוח העירוני ${c.name}`} download={false} /><p><b>סרקו לראות את הלוח</b><span dir="ltr">{url.replace(/^https?:\/\//, '')}</span></p></div>
          </section>
        )}
      </main>

      <footer className="cscr__foot">
        <p className="cscr__fair">{fairnessLine(c)}</p>
        <ol className="cscr__dots" aria-label="מסכים">{list.map((v, k) => <li key={v} className={v === cur ? 'is-on' : ''}><button type="button" onClick={() => setI(k)} aria-label={v === 'board' ? 'הדירוג' : v === 'goal' ? 'היעד העירוני' : 'הודעות'} aria-current={v === cur ? 'true' : undefined} /></li>)}</ol>
        <LogoMark tone="light" className="cscr__brand" />
      </footer>
      <div className="cscr__ctl">
        <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'המשך החלפת המסכים' : 'עצירת החלפת המסכים'}>{paused ? <Play /> : <Pause />}</button>
        <button type="button" onClick={() => setI((x) => x + 1)} aria-label="המסך הבא"><ChevronLeft /></button>
        {canFullScreen() && <button type="button" onClick={toggleFull} aria-label={full ? 'יציאה ממסך מלא' : 'מסך מלא'}>{full ? <Shrink /> : <Expand />}</button>}
      </div>
    </div>
  )
}

function BoardView({ d }: { d: CityPublic }) {
  const c = d.city, goalMode = c.mode === 'city_goal'
  const rows = (goalMode ? [...d.units].sort((a, b) => b.value - a.value) : d.units).slice(0, BOARD_ROWS)
  const top = Math.max(1e-9, ...rows.map((u) => (goalMode ? u.value : u.score ?? 0)))
  return (
    <section className="cscr__board" key="b">
      <h2><Trophy aria-hidden="true" /> {goalMode ? 'מי תרם הכי הרבה ליעד' : c.mode === 'movements' ? 'הסניפים המובילים בעיר' : c.mode === 'schools' ? 'בתי הספר המובילים בעיר' : 'המובילים בעיר'}<small>{metricName(c)}{!goalMode && c.normalization !== 'none' ? ` · ${NORM_LABEL[c.normalization]}` : ''}</small></h2>
      <ol>
        {rows.map((u, k) => {
          const v = goalMode ? u.value : u.score
          return (
            <li key={u.key} className={!goalMode && u.rank === 1 ? 'is-first' : ''} style={{ ['--p' as string]: v === null ? 0.02 : Math.max(0.03, v / top), ['--d' as string]: `${k * 70}ms` }}>
              <span className="cscr__pos num">{goalMode ? k + 1 : u.rank ?? '–'}</span>
              <span className="cscr__name"><KindIcon kind={u.kind} size={28} /> {u.name}</span>
              <b className="num">{v === null ? '–' : score(v)}</b>
              <i className="cscr__bar" />
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function GoalView({ d }: { d: CityPublic }) {
  const g = d.goal, c = d.city
  if (!g) return <section className="cscr__goal" key="g"><p className="cscr__big2"><b className="num"><CountNum value={Math.round(d.totals.value)} ms={2000} /></b> {metricName(c)} בכל העיר</p></section>
  const p = Math.min(1, g.value / Math.max(1, g.amount))
  return (
    <section className="cscr__goal" key="g">
      <small><Flag aria-hidden="true" /> היעד העירוני</small>
      <b className="cscr__huge num"><CountNum value={Math.round(g.value)} ms={2400} /></b>
      <span>מתוך <b className="num">{num(g.amount)}</b> {metricName(c)}, כל העיר יחד</span>
      <div className="cscr__meter" role="progressbar" aria-label="התקדמות ליעד העירוני" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ transform: `scaleX(${Math.max(0.01, p)})` }} />
        {g.milestones.map((m) => <span key={m.pct} className={m.reached ? 'is-on' : ''} style={{ insetInlineStart: `${m.pct}%` }}><em className="num">{m.pct}%</em></span>)}
      </div>
      <p className="cscr__ms">{g.milestones.filter((m) => m.reached).length ? `עברנו ${g.milestones.filter((m) => m.reached).length} מתוך ${g.milestones.length} אבני דרך` : 'אבן הדרך הראשונה: 25%'}</p>
    </section>
  )
}
